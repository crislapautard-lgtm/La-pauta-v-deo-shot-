import { useEffect, useMemo, useRef, useState } from 'react';
import { actingForTurn, emotionForTurn, detectFaceAndPose, drawPortrait, loadVision, makeEnvelope, sampleEnvelope } from './acting-engine.js';

const FORMATS = { '9:16': [720, 1280], '16:9': [1280, 720] };
const NAMES = ['RUBEN', 'LUISA', 'ALVARO', 'PLATANO'];
const VOICES = {
  RUBEN: [{ voice: 'Pedro', engine: 'neural', language: 'es-US' }, { voice: 'Miguel', engine: 'standard', language: 'es-US' }],
  LUISA: [{ voice: 'Lupe', engine: 'neural', language: 'es-US' }, { voice: 'Penelope', engine: 'standard', language: 'es-US' }],
  ALVARO: [{ voice: 'Sergio', engine: 'neural', language: 'es-ES' }, { voice: 'Enrique', engine: 'standard', language: 'es-ES' }],
  PLATANO: [{ voice: 'Andres', engine: 'neural', language: 'es-MX' }, { voice: 'Miguel', engine: 'standard', language: 'es-US' }],
};
const COLORS = ['#ff9a42', '#ff6f9c', '#83d67a', '#ffd45c', '#78c8ff', '#c69bff'];
const normalize = (value) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const splitText = (text) => {
  const bits = text.match(/[^.!?…]+[.!?…]*/g) || [text];
  const out = [];
  let current = '';
  for (const bit of bits) {
    if ((current + bit).length <= 110) current += bit;
    else { if (current.trim()) out.push(current.trim()); current = bit.trim(); }
  }
  if (current.trim()) out.push(current.trim());
  return out.length ? out : [text];
};

function parseScript(text, count) {
  const shots = Array.from({ length: count }, () => []);
  let current = 0;
  for (const raw of text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)) {
    const header = raw.match(/^TOMA\s*(\d+)\s*:??$/i);
    if (header) { current = Number(header[1]) - 1; if (current < 0 || current >= count) return { shots, error: `El encabezado ${raw} no existe.` }; continue; }
    const line = raw.match(/^\[?\s*([\p{L}][\p{L}0-9 _-]{0,29})\s*\]?\s*:\s*(.+)$/iu);
    if (!line) return { shots, error: `Formato incorrecto: “${raw}”. Usa PERSONAJE: diálogo.` };
    const rawText = line[2].trim();
    const cue = rawText.match(/\[\s*(?:ACCI[ÓO]N\s*:\s*)?([^\]]+)\s*\]\s*$/i);
    const dialogue = cue ? rawText.slice(0, cue.index).trim() : rawText;
    if (!dialogue) return { shots, error: `Falta el diálogo de ${line[1]}.` };
    shots[current].push({ voice: normalize(line[1].trim()), text: dialogue, action: cue?.[1]?.trim() || '' });
  }
  return { shots, error: '' };
}

let puterPromise;
async function getPuter() {
  if (window.puter) return window.puter;
  if (!puterPromise) puterPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://js.puter.com/v2/';
    script.onload = () => window.puter ? resolve(window.puter) : reject(new Error('Puter.js no está disponible.'));
    script.onerror = () => { puterPromise = null; reject(new Error('No se pudo cargar el servicio de voz. Comprueba tu conexión.')); };
    document.head.appendChild(script);
  });
  return puterPromise;
}

async function getVoice(puter, context, name, text) {
  const failures = [];
  const voices = VOICES[name] || VOICES.LUISA;

  for (const voice of voices) {
    let audio = null;
    let synthesisError = null;

    // Puter puede sufrir fallos de red transitorios. Reintenta la misma voz
    // una vez antes de pasar a la voz alternativa.
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        try {
          audio = await puter.ai.txt2speech(text, {
            provider: 'aws-polly',
            voice: voice.voice,
            engine: voice.engine,
            language: voice.language
          });
        } catch (optionsError) {
          // Compatibilidad con versiones del SDK que exponen la firma posicional.
          try {
            audio = await puter.ai.txt2speech(text, voice.language, voice.voice, voice.engine);
          } catch (positionalError) {
            throw new Error(
              `API por opciones: ${optionsError?.message || 'fallo desconocido'}; API posicional: ${positionalError?.message || 'fallo desconocido'}`
            );
          }
        }
        if (!audio || typeof audio !== 'object') {
          throw new Error('Puter no devolvió un elemento de audio válido.');
        }
        synthesisError = null;
        break;
      } catch (error) {
        synthesisError = error;
        if (attempt < 2 && navigator.onLine !== false) {
          await new Promise((resolve) => setTimeout(resolve, 1400));
        }
      }
    }

    if (synthesisError) {
      const message = synthesisError?.message || 'error desconocido';
      failures.push(`${voice.voice}: falló la solicitud de síntesis en Puter después de 2 intentos (${message}).`);
      continue;
    }

    const source = audio?.src || audio?.currentSrc || audio?.toString?.();
    if (!source || source === '[object HTMLAudioElement]' || source === '[object Object]') {
      failures.push(`${voice.voice}: Puter devolvió el audio sin una dirección válida.`);
      continue;
    }

    let response;
    try {
      response = await fetch(source);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    } catch (browserError) {
      // Los audios remotos pueden bloquear fetch por CORS.
      if (/^https?:\/\//i.test(source) && typeof puter.net?.fetch === 'function') {
        try {
          response = await puter.net.fetch(source);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
        } catch (puterError) {
          failures.push(`${voice.voice}: se generó la voz, pero no se pudo leer el audio (navegador: ${browserError?.message || 'fallo de red'}; Puter: ${puterError?.message || 'fallo de red'}).`);
          continue;
        }
      } else {
        failures.push(`${voice.voice}: se generó la voz, pero el navegador no pudo leer el audio (${browserError?.message || 'fallo de red'}).`);
        continue;
      }
    }

    try {
      const data = await response.arrayBuffer();
      if (!data.byteLength) throw new Error('el archivo de audio llegó vacío');
      return await context.decodeAudioData(data);
    } catch (error) {
      failures.push(`${voice.voice}: el audio recibido no se pudo decodificar (${error?.message || 'formato no válido'}).`);
    }
  }

  if (navigator.onLine === false) {
    throw new Error('El dispositivo aparece sin conexión a internet. Conéctate y vuelve a generar las voces.');
  }
  throw new Error(
    failures.join(' ') ||
    'Puter no pudo completar la generación de voz. Comprueba la conexión y vuelve a intentarlo.'
  );
}

function imageFromFile(file) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`No se pudo abrir ${file.name}.`));
    image.src = URL.createObjectURL(file);
  });
}


function drawOrchardBackdrop(ctx, width, height) {
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, '#8fd2e8'); sky.addColorStop(0.58, '#d8edc1'); sky.addColorStop(1, '#6b9b4c');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#f6df91'; ctx.beginPath(); ctx.arc(width * 0.78, height * 0.16, Math.min(width, height) * 0.055, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#789d55'; ctx.beginPath(); ctx.moveTo(0, height * 0.62); ctx.quadraticCurveTo(width * 0.5, height * 0.48, width, height * 0.62); ctx.lineTo(width, height); ctx.lineTo(0, height); ctx.fill();
  [0.06, 0.22, 0.79, 0.95].forEach((x, i) => {
    const cx = width * x, base = height * (0.68 + (i % 2) * 0.035), radius = Math.min(width, height) * (0.075 + (i % 2) * 0.012);
    ctx.fillStyle = '#765238'; ctx.fillRect(cx - radius * 0.13, base - radius * 0.35, radius * 0.26, radius * 1.05);
    for (const [dx, dy, scale] of [[0, 0, 1], [-0.55, 0.12, 0.72], [0.52, 0.1, 0.75], [-0.12, -0.48, 0.78], [0.36, -0.42, 0.68]]) {
      ctx.fillStyle = ['#397c42', '#4c9149', '#5b9e50'][i % 3]; ctx.beginPath(); ctx.arc(cx + radius * dx, base - radius * 0.55 + radius * dy, radius * scale * 0.58, 0, Math.PI * 2); ctx.fill();
    }
    for (let fruit = 0; fruit < 3; fruit += 1) { ctx.fillStyle = fruit % 2 ? '#e85b45' : '#f4c64d'; ctx.beginPath(); ctx.arc(cx + radius * ((fruit - 1) * 0.42), base - radius * (0.55 + (fruit % 2) * 0.25), radius * 0.12, 0, Math.PI * 2); ctx.fill(); }
  });
  ctx.fillStyle = '#477c3e'; ctx.fillRect(0, height * 0.88, width, height * 0.12);
}

export default function App() {
  const [format, setFormat] = useState('9:16');
  const [count, setCount] = useState(2);
  const [characters, setCharacters] = useState([{ name: 'RUBÉN', file: null }, { name: 'LUISA', file: null }]);
  const [shots, setShots] = useState([null, null]);
  const [script, setScript] = useState('TOMA 1\nRUBÉN: Luisa, tenemos que hablar.\nLUISA: Te escucho, Rubén.\n\nTOMA 2\nLUISA: Adiós, Rubén.\nRUBÉN: No te vayas, por favor.');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [video, setVideo] = useState('');
  const [extension, setExtension] = useState('webm');
  const canvasRef = useRef(null);
  const dimensions = FORMATS[format];
  const parsed = useMemo(() => parseScript(script, count), [script, count]);
  const speakers = useMemo(() => [...new Set(parsed.shots.flat().map((line) => line.voice))], [parsed.shots]);

  useEffect(() => () => { if (video) URL.revokeObjectURL(video); }, [video]);

  function updateCharacter(index, changes) {
    setCharacters((old) => old.map((person, i) => i === index ? { ...person, ...changes } : person));
    setVideo('');
  }

  async function generate() {
    setError(''); setStatus(''); setVideo('');
    if (parsed.error) { setError(parsed.error); return; }
    if (parsed.shots.some((shot) => !shot.length)) { setError('Cada toma debe tener al menos una línea.'); return; }
    const names = characters.map((person) => normalize(person.name.trim()));
    const missingName = speakers.find((name) => !names.includes(name));
    if (missingName) { setError(`Agrega el personaje ${missingName} en la lista.`); return; }
    const missingPhoto = parsed.shots.findIndex((shot) => shot.some((line) => !characters[names.indexOf(line.voice)]?.file));
    if (missingPhoto >= 0) {
      const missingSpeaker = parsed.shots[missingPhoto].find((line) => !characters[names.indexOf(line.voice)]?.file)?.voice;
      setError(`La toma ${missingPhoto + 1} no tiene video animado y falta la foto de ${missingSpeaker}.`);
      return;
    }
    if (!window.MediaRecorder || !canvasRef.current?.captureStream) { setError('Este navegador no permite grabar video. Prueba Chrome, Edge o Safari actualizado.'); return; }

    setBusy(true);
    let audioContext;
    let stream;
    let raf;
    let recorder;
    try {
      audioContext = new (window.AudioContext || window.webkitAudioContext)();
      await audioContext.resume();
      setStatus('Generando voces…');
      const puter = await getPuter();
      const photos = {};
      for (const person of characters) if (person.file) photos[normalize(person.name.trim())] = await imageFromFile(person.file);
      const shotImages = await Promise.all(shots.slice(0, count).map((file) => file ? imageFromFile(file) : Promise.resolve(null)));
      const itemsByShot = [];
      for (let index = 0; index < count; index += 1) {
        let cursor = 0.25;
        const items = [];
        for (const line of parsed.shots[index]) {
          for (const text of splitText(line.text)) {
            setStatus(`Generando voz: ${line.voice}…`);
            const buffer = await getVoice(puter, audioContext, line.voice, text);
            const rate = 1;
            const item = { ...line, text, buffer, rate, env: makeEnvelope(buffer), start: cursor, end: cursor + buffer.duration / rate };
            items.push(item);
            cursor = item.end + 0.32;
          }
        }
        itemsByShot.push({ items, duration: Math.max(2.5, cursor + 0.25) });
      }
      let elapsed = 0;
      itemsByShot.forEach((shot) => { shot.start = elapsed; elapsed += shot.duration; });
      const total = elapsed;

      setStatus('Analizando rostros para expresiones y sincronización…');
      const faceData = {};
      let vision = null;
      try {
        vision = await loadVision();
        const namesNeedingPortrait = new Set();
        parsed.shots.forEach((shot) => shot.forEach((line) => namesNeedingPortrait.add(line.voice)));
        for (const name of namesNeedingPortrait) {
          const image = photos[name];
          const detected = detectFaceAndPose(vision, image);
          if (!detected.face) throw new Error(`No pude detectar el rostro de ${name}. Usa una foto frontal y bien iluminada.`);
          if (!detected.pose || detected.pose.length < 29) throw new Error(`No pude detectar el cuerpo completo de ${name}. La foto debe mostrar cabeza, hombros, codos, manos, caderas, rodillas y pies.`);
          const requiredJoints = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
          const missingJoint = requiredJoints.some((index) => !detected.pose[index] || (detected.pose[index].visibility ?? 1) < 0.25);
          if (missingJoint) throw new Error(`La pose de ${name} está incompleta. Sube una foto de cuerpo entero, sin brazos ni piernas tapados.`);
          if (!detected.mask) throw new Error(`No pude separar a ${name} del fondo. Prueba una foto con contraste claro entre personaje y fondo.`);
          faceData[name] = detected;
        }
      } catch (visionError) {
        console.error('No se pudo preparar la animación del personaje:', visionError);
        throw new Error(visionError?.message || 'No se pudo analizar el personaje. No se exportará una foto estática como si fuera una animación.');
      }

      const canvas = canvasRef.current;
      const [width, height] = dimensions;
      const ctx = canvas.getContext('2d');
      const offscreen = document.createElement('canvas');
      offscreen.width = width; offscreen.height = height;
      const stage = offscreen.getContext('2d');
      const drawShot = (index, time) => {
        const plan = itemsByShot[index];
        const local = Math.max(0, time - plan.start);
        const current = plan.items.find((item) => local >= item.start && local < item.end);
        const previous = [...plan.items].reverse().find((item) => item.end <= local);
        const activeName = current?.voice;
        const bg = shotImages[index];
        if (bg) {
          const bgScale = Math.max(width / bg.width, height / bg.height);
          stage.drawImage(bg, (width - bg.width * bgScale) / 2, (height - bg.height * bgScale) / 2, bg.width * bgScale, bg.height * bgScale);
        } else {
          drawOrchardBackdrop(stage, width, height);
        }
        // La escena usa el reparto completo una sola vez, no solo al personaje que habla.
        // RUBÉN queda a la izquierda y LUISA a la derecha en el encuentro; al despedirse
        // LUISA queda delante/izquierda y RUBÉN detrás/derecha. Cada foto se dibuja una vez.
        const cast = ['RUBEN', 'LUISA'].filter((name) => photos[name] && faceData[name]);
        const directedCast = index === 1 ? ['LUISA', 'RUBEN'].filter((name) => cast.includes(name)) : cast;
        const people = directedCast.length ? directedCast : [...new Set(plan.items.map((item) => item.voice).filter(Boolean))].slice(0, 2);
        const portraitHeight = height * 0.90;
        const slots = people.length > 1
          ? (index === 0
            ? [{ x: 0.025, width: 0.465 }, { x: 0.51, width: 0.465 }]
            : [{ x: 0.055, width: 0.43 }, { x: 0.535, width: 0.43 }])
          : [{ x: 0.09, width: 0.82 }];
        people.forEach((name, personIndex) => {
          const photo = photos[name];
          if (!photo || !faceData[name]) return;
          const slot = slots[personIndex] || slots[0];
          const box = { x: width * slot.x, y: height * 0.035, width: width * slot.width, height: portraitHeight };
          const isSpeaking = name === activeName;
          const item = isSpeaking ? current : previous;
          const elapsedLine = item ? Math.max(0, local - item.start) : 0;
          const level = isSpeaking && item ? sampleEnvelope(item.env, elapsedLine, item.rate) : 0;
          let action = isSpeaking
            ? (item?.action ? actingForTurn(item.action, true) : 'talk')
            : 'listen';
          let emotion = isSpeaking && item ? emotionForTurn(item.text) : 'neutral';

          // Dirección escénica fija para esta historia: encuentro y despedida.
          if (people.includes('RUBEN') && people.includes('LUISA') && index === 0) {
            action = isSpeaking ? 'talk' : 'listen';
          } else if (people.includes('RUBEN') && people.includes('LUISA') && index === 1) {
            action = name === 'LUISA' ? 'walk-cry' : 'reach';
            emotion = 'sad';
          }
          const actorRig = faceData[name]?.bodyRig;
          if (!actorRig) throw new Error(`No se pudo inicializar el rig corporal de ${name}.`);
          drawPortrait(stage, photo, faceData[name]?.face, box, {
            time: local,
            actionTime: local,
            speech: level,
            action,
            emotion,
            isSpeaking,
            pose: faceData[name]?.pose,
            mask: faceData[name]?.mask,
            rig: actorRig
          });
          stage.fillStyle = COLORS[names.indexOf(name) % COLORS.length];
          stage.font = `800 ${Math.round(width * 0.035)}px system-ui, sans-serif`;
          stage.textAlign = 'center'; stage.fillText(name, box.x + box.width / 2, height * 0.83);
        });
      };
      const render = (time) => {
        const index = Math.min(count - 1, Math.max(0, itemsByShot.findIndex((shot) => time < shot.start + shot.duration)));
        drawShot(index, time);
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(offscreen, 0, 0);
        const item = itemsByShot[index].items.find((candidate) => time - itemsByShot[index].start >= candidate.start && time - itemsByShot[index].start < candidate.end);
        if (item) {
          ctx.fillStyle = 'rgba(12,10,14,.78)';
          const font = Math.round(width * 0.047); ctx.font = `800 ${font}px system-ui, sans-serif`;
          const lines = item.text.match(/.{1,34}(?:\s|$)/g) || [item.text];
          const boxHeight = (lines.length + 1) * font * 1.35 + 22;
          ctx.fillRect(width * 0.045, height - boxHeight - height * 0.055, width * 0.91, boxHeight);
          ctx.fillStyle = COLORS[names.indexOf(item.voice) % COLORS.length]; ctx.textAlign = 'left';
          ctx.fillText(item.voice, width * 0.075, height - boxHeight + font * 1.15 - height * 0.055);
          ctx.fillStyle = '#fff';
          lines.slice(0, 4).forEach((line, row) => ctx.fillText(line.trim(), width * 0.075, height - boxHeight + font * (2.35 + row * 1.3) - height * 0.055));
        }
      };

      setStatus('Preparando grabación…');
      const canvasStream = canvas.captureStream(30);
      const destination = audioContext.createMediaStreamDestination();
      stream = new MediaStream([...canvasStream.getVideoTracks(), ...destination.stream.getAudioTracks()]);
      const options = [
        ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'mp4'], ['video/mp4', 'mp4'],
        ['video/webm;codecs=vp9,opus', 'webm'], ['video/webm;codecs=vp8,opus', 'webm'], ['video/webm', 'webm'],
      ].find(([type]) => MediaRecorder.isTypeSupported(type));
      if (!options) throw new Error('Este navegador no ofrece un formato de video compatible. Prueba Chrome o Safari actualizado.');
      const [mime, ext] = options; setExtension(ext);
      const chunks = [];
      recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4500000 });
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      const done = new Promise((resolve, reject) => { recorder.onstop = resolve; recorder.onerror = () => reject(new Error('Falló la grabación.')); });
      recorder.start(250);
      const audioStart = audioContext.currentTime + 0.15;
      itemsByShot.forEach((shot) => shot.items.forEach((item) => {
        const source = audioContext.createBufferSource(); source.buffer = item.buffer; source.playbackRate.value = item.rate;
        source.connect(destination); source.start(audioStart + shot.start + item.start);
      }));
      setStatus('Grabando escenas, voces y actuación sincronizadas… Mantén esta pestaña abierta.');
      await new Promise((resolve) => {
        const tick = () => {
          const time = audioContext.currentTime - audioStart;
          render(Math.min(total - 0.001, Math.max(0, time)));
          if (time >= total) resolve();
          else raf = requestAnimationFrame(tick);
        };
        tick();
      });
      if (recorder.state === 'recording') recorder.stop();
      await done;
      stream.getTracks().forEach((track) => track.stop());
      await audioContext.close();
      setVideo(URL.createObjectURL(new Blob(chunks, { type: mime })));
      setStatus(`Video listo · ${count} tomas · ${Math.round(total)} s · ${ext.toUpperCase()}.`);
    } catch (caught) {
      console.error(caught);
      if (raf) cancelAnimationFrame(raf);
      if (recorder?.state === 'recording') recorder.stop();
      stream?.getTracks().forEach((track) => track.stop());
      if (audioContext && audioContext.state !== 'closed') await audioContext.close();
      setError(caught?.message || 'No se pudo crear el video.'); setStatus('');
    } finally { setBusy(false); }
  }

  const panel = { background: 'linear-gradient(145deg,rgba(30,27,43,.96),rgba(18,17,27,.98))', border: '1px solid rgba(255,255,255,.1)', borderRadius: 22, padding: 20, marginBottom: 18 };
  const button = { background: 'linear-gradient(135deg,#ffdf75,#ff9b69)', color: '#21131a', border: 0, borderRadius: 999, padding: '12px 18px', fontWeight: 800, cursor: 'pointer' };
  return <main style={{ maxWidth: 820, margin: '0 auto', padding: 22, color: '#fff', minHeight: '100vh', background: 'radial-gradient(ellipse at 12% 0%,rgba(130,62,125,.28),transparent 38%),#111018', fontFamily: 'system-ui,sans-serif' }}>
    <h1>La Pauta VideoShot</h1>
    <p style={{ color: '#b9b6c4' }}>Sube las fotos, escribe los diálogos y crea una historia con voz, expresiones faciales y vídeo sincronizado.</p>
    <section style={panel}><b>Formato y tomas</b><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>{Object.keys(FORMATS).map((key) => <button key={key} style={{ ...button, background: format === key ? '#ffd45c' : '#33313d', color: format === key ? '#111' : '#fff' }} onClick={() => { setFormat(key); setVideo(''); }}>{key} {key === '9:16' ? 'vertical' : 'horizontal'}</button>)}{[2, 3, 6].map((number) => <button key={number} style={{ ...button, background: count === number ? '#ffd45c' : '#33313d', color: count === number ? '#111' : '#fff' }} onClick={() => { setCount(number); setShots((old) => Array.from({ length: number }, (_, i) => old[i] || null)); setVideo(''); }}>{number} tomas</button>)}</div></section>
    <section style={panel}><b>Personajes</b><p style={{ color: '#b9b6c4' }}>Cada nombre del guion necesita una fotografía. Usa una imagen nítida y con el rostro visible.</p><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 12 }}>{characters.map((person, index) => <div key={index} style={{ padding: 12, background: '#211f2c', borderRadius: 14 }}><input value={person.name} disabled={busy} onChange={(event) => updateCharacter(index, { name: event.target.value })} placeholder="Nombre" style={{ width: '100%', boxSizing: 'border-box', padding: 9, background: '#111014', color: '#fff', border: '1px solid #494555', borderRadius: 8 }} /><label style={{ display: 'block', marginTop: 10, padding: 10, background: '#393247', borderRadius: 8, cursor: 'pointer' }}>📷 Elegir fotografía<input type="file" accept="image/*" disabled={busy} onChange={(event) => updateCharacter(index, { file: event.target.files?.[0] || null })} style={{ display: 'block', width: '100%', marginTop: 8 }} /></label>{person.file && <div style={{ color: '#83d67a', fontSize: 12, marginTop: 6 }}>{person.file.name}</div>}</div>)}</div><button style={{ ...button, marginTop: 12 }} disabled={busy} onClick={() => setCharacters((old) => [...old, { name: '', file: null }])}>+ Agregar personaje</button></section>
    <section style={panel}><b>Fotos de toma (opcionales)</b><p style={{ color: '#b9b6c4' }}>Si no cargas una foto de escena, se genera un huerto ilustrado nítido como fondo. Sube una foto de cuerpo entero para cada personaje; el motor anima las articulaciones detectadas en esa fotografía.</p><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 10 }}>{Array.from({ length: count }, (_, index) => <label key={index} style={{ padding: 10, background: '#211f2c', borderRadius: 12 }}>Toma {index + 1}<input type="file" accept="image/*" disabled={busy} onChange={(event) => setShots((old) => old.map((file, i) => i === index ? event.target.files?.[0] || null : file))} style={{ display: 'block', width: '100%', marginTop: 8 }} /></label>)}</div></section>
    <section style={panel}><b>Guion</b><p style={{ color: '#b9b6c4' }}>Usa TOMA 1, TOMA 2… y escribe PERSONAJE: diálogo. Los nombres se crean aquí y deben coincidir con los de las tarjetas.</p><textarea value={script} disabled={busy} onChange={(event) => { setScript(event.target.value); setVideo(''); const found = [...new Set([...event.target.value.matchAll(/^\s*([\p{L}][\p{L}0-9 _-]{0,29})\s*:/gimu)].map((match) => normalize(match[1].trim())))]; setCharacters((old) => { const known = new Set(old.map((item) => normalize(item.name.trim()))); return [...old, ...found.filter((name) => !known.has(name)).map((name) => ({ name, file: null }))]; }); }} rows={9} style={{ width: '100%', boxSizing: 'border-box', padding: 14, color: '#fff', background: '#111014', border: '1px solid #33313d', borderRadius: 12, font: '15px system-ui' }} /><div style={{ color: parsed.error ? '#ff6f9c' : '#83d67a', marginTop: 8 }}>{parsed.error || `${parsed.shots.reduce((sum, shot) => sum + shot.length, 0)} líneas · ${speakers.join(', ')}`}</div></section>
    <section style={panel}><b>Qué puede animar esta versión</b><p style={{ color: '#d2d0da', lineHeight: 1.55 }}>El motor sincroniza la boca con el audio, añade parpadeos y expresiones, y aplica movimiento procedural de postura, balanceo, gestos y desplazamiento. Para dirigir una acción sin que la voz la lea, agrega al final de la línea una indicación entre corchetes: [ACCIÓN: CAMINAR], [ACCIÓN: GIRARSE], [ACCIÓN: SALIR], [ACCIÓN: SALUDAR], [ACCIÓN: SEÑALAR] o [ACCIÓN: USAR TELÉFONO]. La foto original sigue siendo la base: esto no reconstruye un cuerpo 3D ni inventa partes ocultas, así que todavía no alcanza el realismo de la referencia.</p><p style={{ color: '#ffcf82' }}>La generación de voz usa el servicio Puter.js ya utilizado por el proyecto y requiere conexión a internet; no es una síntesis de voz local.</p></section>
    <button onClick={generate} disabled={busy} style={{ ...button, width: '100%', fontSize: 16, opacity: busy ? .65 : 1 }}>{busy ? 'Generando…' : 'Generar video'}</button>
    {status && <p style={{ color: '#83d67a' }}>{status}</p>}{error && <p style={{ color: '#ff6f9c' }}>{error}</p>}
    <canvas ref={canvasRef} width={dimensions[0]} height={dimensions[1]} style={{ width: '100%', maxWidth: format === '9:16' ? 380 : '100%', aspectRatio: `${dimensions[0]}/${dimensions[1]}`, display: busy ? 'block' : 'none', margin: '16px auto', background: '#000' }} />
    {video && <section style={panel}><video src={video} controls playsInline style={{ width: '100%', maxWidth: format === '9:16' ? 380 : '100%', display: 'block', margin: 'auto' }} /><a href={video} download={`la-pauta-videoshot-${format.replace(':', 'x')}.${extension}`} style={{ ...button, display: 'inline-block', marginTop: 12, textDecoration: 'none' }}>Descargar {extension.toUpperCase()}</a>{extension !== 'mp4' && <p style={{ color: '#ffcf82' }}>Este navegador no pudo codificar MP4; se generó WebM, un formato compatible alternativo.</p>}</section>}
  </main>;
}

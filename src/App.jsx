import { useEffect, useMemo, useRef, useState } from 'react';
import { analyzeVoice } from './animation/audio.js';
import { loadVision, detectCharacter } from './animation/vision.js';
import { buildRig, drawRig, placementMatrix } from './animation/rig.js';
import { makeFaceKit, drawFace } from './animation/face.js';
import { Animator } from './animation/motion.js';
import { planShot } from './animation/director.js';

const FORMATS = { '9:16': [720, 1280], '16:9': [1280, 720] };
const NAMES = ['RUBEN', 'LUISA', 'ALVARO', 'PLATANO'];
const VOICES = {
  RUBEN: [{ voice: 'Pedro', engine: 'neural', language: 'es-US' }, { voice: 'Miguel', engine: 'standard', language: 'es-US' }],
  LUISA: [{ voice: 'Lupe', engine: 'neural', language: 'es-US' }, { voice: 'Penelope', engine: 'standard', language: 'es-US' }],
  ALVARO: [{ voice: 'Sergio', engine: 'neural', language: 'es-ES' }, { voice: 'Enrique', engine: 'standard', language: 'es-ES' }],
  PLATANO: [{ voice: 'Andres', engine: 'neural', language: 'es-MX' }, { voice: 'Miguel', engine: 'standard', language: 'es-US' }],
};
const QUALITY = { auto: 'Automática', ligera: 'Ligera (equipos modestos)', normal: 'Normal (720p)' };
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
  let failure;
  for (const voice of VOICES[name] || VOICES.LUISA) {
    try {
      const audio = await puter.ai.txt2speech(text, voice);
      const response = await fetch(audio.src);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await context.decodeAudioData(await response.arrayBuffer());
    } catch (error) { failure = error; }
  }
  throw failure || new Error('No se pudo generar la voz.');
}

function imageFromFile(file) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`No se pudo abrir ${file.name}.`));
    image.src = URL.createObjectURL(file);
  });
}


export default function App() {
  const [format, setFormat] = useState('9:16');
  const [count, setCount] = useState(2);
  const [characters, setCharacters] = useState([{ name: 'CARLOS', file: null }, { name: 'MARÍA', file: null }]);
  const [shots, setShots] = useState([null, null]);
  const [script, setScript] = useState('TOMA 1\nCARLOS: ¿Qué tú haces aquí?\nMARÍA: Vine a buscarte.\nCARLOS: ¡No puedo creerlo!\n\nTOMA 2\nMARÍA: Tenemos que hablar.\nCARLOS: Te escucho.');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [video, setVideo] = useState('');
  const [extension, setExtension] = useState('webm');
  const [quality, setQuality] = useState('auto');
  const canvasRef = useRef(null);
  const lite = quality === 'ligera' || (quality === 'auto' && ((navigator.hardwareConcurrency || 4) <= 4 || (navigator.deviceMemory || 8) <= 4));
  const dimensions = FORMATS[format].map((value) => Math.round(value * (lite ? 0.75 : 1)));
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
      setError(`La toma ${missingPhoto + 1} necesita la foto de cuerpo entero de ${missingSpeaker}.`);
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
      const shotImages = await Promise.all(shots.slice(0, count).map((file, index) => file ? imageFromFile(file) : Promise.resolve(photos[parsed.shots[index][0].voice] || null)));
      const itemsByShot = [];
      for (let index = 0; index < count; index += 1) {
        let cursor = 0.25;
        const items = [];
        for (const [lineId, line] of parsed.shots[index].entries()) {
          for (const text of splitText(line.text)) {
            setStatus(`Generando voz: ${line.voice}…`);
            const buffer = await getVoice(puter, audioContext, line.voice, text);
            const rate = 1;
            const item = { ...line, lineId, text, buffer, rate, track: analyzeVoice(buffer), start: cursor, end: cursor + buffer.duration / rate };
            items.push(item);
            cursor = item.end + 0.32;
          }
        }
        itemsByShot.push({ items, duration: Math.max(2.5, cursor + 0.25) });
      }
      let elapsed = 0;
      itemsByShot.forEach((shot) => { shot.start = elapsed; elapsed += shot.duration; });
      const total = elapsed;

      setStatus('Construyendo el esqueleto de cada personaje…');
      const rigs = {};
      const noFace = [];
      try {
        const vision = await loadVision();
        const speakingNames = new Set();
        parsed.shots.forEach((shot) => shot.forEach((line) => speakingNames.add(line.voice)));
        for (const name of speakingNames) {
          const detected = detectCharacter(vision, photos[name]);
          if (!detected.pose || detected.pose.length < 29) throw new Error(`No pude detectar el cuerpo completo de ${name}. La foto debe mostrar cabeza, hombros, codos, manos, caderas, rodillas y pies.`);
          const requiredJoints = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
          if (requiredJoints.some((joint) => !detected.pose[joint] || (detected.pose[joint].visibility ?? 1) < 0.25)) throw new Error(`La pose de ${name} está incompleta. Sube una foto de cuerpo entero, sin brazos ni piernas tapados.`);
          const person = characters[names.indexOf(name)];
          const rig = buildRig(photos[name], detected, { maxSide: lite ? 640 : 768, longDress: person.dress ? true : undefined });
          rig.faceKit = makeFaceKit(rig);
          if (!detected.face) noFace.push(name);
          rigs[name] = { rig, animator: new Animator(rig, name, total + 10) };
        }
      } catch (visionError) {
        console.error('No se pudo preparar la animación del personaje:', visionError);
        throw new Error(visionError?.message || 'No se pudo analizar el personaje. No se exportará una foto estática como si fuera una animación.');
      }
      const plans = itemsByShot.map((shot) => planShot({ items: shot.items, duration: shot.duration, people: [...new Set(shot.items.map((item) => item.voice))].slice(0, 2), width: dimensions[0], height: dimensions[1] }));

      const canvas = canvasRef.current;
      const [width, height] = dimensions;
      const ctx = canvas.getContext('2d');
      const backgrounds = shotImages.slice(0, count).map((bg) => {
        const layer = document.createElement('canvas'); layer.width = width; layer.height = height;
        const lc = layer.getContext('2d'); lc.fillStyle = '#1c1720'; lc.fillRect(0, 0, width, height);
        if (bg) {
          lc.filter = 'blur(24px) brightness(.42) saturate(.8)';
          const bgScale = Math.max(width / bg.width, height / bg.height) * 1.15;
          lc.drawImage(bg, (width - bg.width * bgScale) / 2, (height - bg.height * bgScale) / 2, bg.width * bgScale, bg.height * bgScale);
        }
        return layer;
      });
      const drawShot = (index, time) => {
        const plan = plans[index];
        const local = Math.max(0, time - itemsByShot[index].start);
        ctx.drawImage(backgrounds[index], 0, 0);
        const states = plan.people.map((name) => ({ name, state: plan.sample(name, local) })).sort((a, b) => Number(a.state.speaking) - Number(b.state.speaking));
        for (const { name, state } of states) {
          if (!state.visible || !rigs[name]) continue;
          const { rig, animator } = rigs[name];
          const place = { x: state.stageX, y: state.stageY, scale: state.charH / rig.restHeight, flip: state.flip };
          const pose = animator.pose(state, local, placementMatrix(rig, place));
          drawRig(ctx, rig, pose, place, (layer) => drawFace(layer, rig.faceKit, pose.face));
          ctx.fillStyle = COLORS[names.indexOf(name) % COLORS.length];
          ctx.font = `800 ${Math.round(width * 0.035)}px system-ui, sans-serif`;
          ctx.textAlign = 'center'; ctx.fillText(name, state.stageX, Math.min(height * 0.9, state.stageY + width * 0.045));
        }
      };
      const render = (time) => {
        const index = Math.min(count - 1, Math.max(0, itemsByShot.findIndex((shot) => time < shot.start + shot.duration)));
        drawShot(index, time);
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
      recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: lite ? 3000000 : 4500000 });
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
      setStatus(`Video listo · ${count} tomas · ${Math.round(total)} s · ${ext.toUpperCase()}.${noFace.length ? ` Sin malla facial en ${noFace.join(', ')}: se usó boca y ojos básicos.` : ''}`);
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
    <section style={panel}><b>Formato y tomas</b><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>{Object.keys(FORMATS).map((key) => <button key={key} style={{ ...button, background: format === key ? '#ffd45c' : '#33313d', color: format === key ? '#111' : '#fff' }} onClick={() => { setFormat(key); setVideo(''); }}>{key} {key === '9:16' ? 'vertical' : 'horizontal'}</button>)}{[2, 3, 6].map((number) => <button key={number} style={{ ...button, background: count === number ? '#ffd45c' : '#33313d', color: count === number ? '#111' : '#fff' }} onClick={() => { setCount(number); setShots((old) => Array.from({ length: number }, (_, i) => old[i] || null)); setVideo(''); }}>{number} tomas</button>)}<select value={quality} disabled={busy} onChange={(event) => { setQuality(event.target.value); setVideo(''); }} style={{ ...button, background: '#33313d', color: '#fff' }} aria-label="Calidad de video">{Object.entries(QUALITY).map(([key, label]) => <option key={key} value={key}>Calidad: {label}</option>)}</select></div></section>
    <section style={panel}><b>Personajes</b><p style={{ color: '#b9b6c4' }}>Cada nombre del guion necesita una fotografía. Usa una imagen nítida y con el rostro visible.</p><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 12 }}>{characters.map((person, index) => <div key={index} style={{ padding: 12, background: '#211f2c', borderRadius: 14 }}><input value={person.name} disabled={busy} onChange={(event) => updateCharacter(index, { name: event.target.value })} placeholder="Nombre" style={{ width: '100%', boxSizing: 'border-box', padding: 9, background: '#111014', color: '#fff', border: '1px solid #494555', borderRadius: 8 }} /><label style={{ display: 'block', marginTop: 10, padding: 10, background: '#393247', borderRadius: 8, cursor: 'pointer' }}>📷 Elegir fotografía<input type="file" accept="image/*" disabled={busy} onChange={(event) => updateCharacter(index, { file: event.target.files?.[0] || null })} style={{ display: 'block', width: '100%', marginTop: 8 }} /></label>{person.file && <div style={{ color: '#83d67a', fontSize: 12, marginTop: 6 }}>{person.file.name}</div>}<label style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 8, fontSize: 12, color: '#d2d0da' }}><input type="checkbox" checked={!!person.dress} disabled={busy} onChange={(event) => updateCharacter(index, { dress: event.target.checked })} />Vestido largo (sin piernas visibles)</label></div>)}</div><button style={{ ...button, marginTop: 12 }} disabled={busy} onClick={() => setCharacters((old) => [...old, { name: '', file: null }])}>+ Agregar personaje</button></section>
    <section style={panel}><b>Fotos de toma (opcionales)</b><p style={{ color: '#b9b6c4' }}>Si no cargas una foto de escena, se usa el primer personaje que habla en esa toma como fondo.</p><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 10 }}>{Array.from({ length: count }, (_, index) => <label key={index} style={{ padding: 10, background: '#211f2c', borderRadius: 12 }}>Toma {index + 1}<input type="file" accept="image/*" disabled={busy} onChange={(event) => setShots((old) => old.map((file, i) => i === index ? event.target.files?.[0] || null : file))} style={{ display: 'block', width: '100%', marginTop: 8 }} /></label>)}</div></section>
    <section style={panel}><b>Guion</b><p style={{ color: '#b9b6c4' }}>Usa TOMA 1, TOMA 2… y escribe PERSONAJE: diálogo. Los nombres se crean aquí y deben coincidir con los de las tarjetas.</p><textarea value={script} disabled={busy} onChange={(event) => { setScript(event.target.value); setVideo(''); const found = [...new Set([...event.target.value.matchAll(/^\s*([\p{L}][\p{L}0-9 _-]{0,29})\s*:/gimu)].map((match) => normalize(match[1].trim())))]; setCharacters((old) => { const known = new Set(old.map((item) => normalize(item.name.trim()))); return [...old, ...found.filter((name) => !known.has(name)).map((name) => ({ name, file: null }))]; }); }} rows={9} style={{ width: '100%', boxSizing: 'border-box', padding: 14, color: '#fff', background: '#111014', border: '1px solid #33313d', borderRadius: 12, font: '15px system-ui' }} /><div style={{ color: parsed.error ? '#ff6f9c' : '#83d67a', marginTop: 8 }}>{parsed.error || `${parsed.shots.reduce((sum, shot) => sum + shot.length, 0)} líneas · ${speakers.join(', ')}`}</div></section>
    <section style={panel}><b>Cómo se anima</b><p style={{ color: '#d2d0da', lineHeight: 1.55 }}>Cada foto de cuerpo entero se corta en piezas (cabeza, torso, brazos, antebrazos, piernas o falda) y se mueve con un esqueleto 2D, sin zoom ni deformar la imagen. Los gestos siguen los acentos de la voz y la emoción del texto; la boca sigue el sonido, los ojos parpadean y miran al otro personaje, y quien escucha reacciona. Todo se procesa en tu navegador: las fotos no se envían a ningún sitio. Para dirigir una acción agrega al final de la línea [ACCIÓN: …]: CAMINAR o ACERCARSE, ALEJARSE, SALIR, ENTRAR, SENTARSE, LEVANTARSE, GIRARSE, SALUDAR, SEÑALAR, USAR TELÉFONO, ENCOGER HOMBROS, MANOS EN LA CINTURA, CRUZAR BRAZOS o CUBRIRSE.</p><p style={{ color: '#b9b6c4', lineHeight: 1.5 }}>Límites: es un esqueleto 2D de vista frontal, no un modelo 3D; los giros son aproximados, sentarse se simula acortando los muslos y no hay objetos (silla, teléfono). Equipos modestos: usa “Calidad: Ligera”.</p><p style={{ color: '#ffcf82' }}>Solo la generación de voz usa el servicio Puter.js y requiere conexión a internet; no es una síntesis de voz local.</p></section>
    <button onClick={generate} disabled={busy} style={{ ...button, width: '100%', fontSize: 16, opacity: busy ? .65 : 1 }}>{busy ? 'Generando…' : 'Generar video'}</button>
    {status && <p style={{ color: '#83d67a' }}>{status}</p>}{error && <p style={{ color: '#ff6f9c' }}>{error}</p>}
    <canvas ref={canvasRef} width={dimensions[0]} height={dimensions[1]} style={{ width: '100%', maxWidth: format === '9:16' ? 380 : '100%', aspectRatio: `${dimensions[0]}/${dimensions[1]}`, display: busy ? 'block' : 'none', margin: '16px auto', background: '#000' }} />
    {video && <section style={panel}><video src={video} controls playsInline style={{ width: '100%', maxWidth: format === '9:16' ? 380 : '100%', display: 'block', margin: 'auto' }} /><a href={video} download={`la-pauta-videoshot-${format.replace(':', 'x')}.${extension}`} style={{ ...button, display: 'inline-block', marginTop: 12, textDecoration: 'none' }}>Descargar {extension.toUpperCase()}</a>{extension !== 'mp4' && <p style={{ color: '#ffcf82' }}>Este navegador no pudo codificar MP4; se generó WebM, un formato compatible alternativo.</p>}</section>}
  </main>;
}

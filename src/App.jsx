import { useEffect, useMemo, useRef, useState } from 'react';
import { actingForTurn, emotionForTurn, detectFaceAndPose, drawPortrait, loadVision, loadPoseReferenceModel, makeEnvelope, sampleEnvelope, visemeAt, shotComposition } from './acting-engine.js';
import { createRiggedStage } from './rigged-stage.js';
import { directScene } from './scene-director.js';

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
  for (const voice of VOICES[name] || VOICES.LUISA) {
    let audio;
    try {
      audio = await puter.ai.txt2speech(text, voice);
    } catch (error) {
      failures.push(`${voice.voice}: Puter no pudo sintetizar la voz (${error?.message || 'error de conexión'}).`);
      continue;
    }

    const source = audio?.src || audio?.currentSrc;
    if (!source) {
      failures.push(`${voice.voice}: Puter devolvió el audio sin una dirección válida.`);
      continue;
    }

    let response;
    try {
      response = await fetch(source);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    } catch (browserError) {
      // Los audios alojados fuera del sitio pueden bloquear fetch por CORS.
      // Puter.net.fetch obtiene el mismo recurso sin esa restricción.
      if (/^https?:\/\//i.test(source) && typeof puter.net?.fetch === 'function') {
        try {
          response = await puter.net.fetch(source);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
        } catch (puterError) {
          failures.push(`${voice.voice}: la voz se generó, pero no se pudo descargar el audio (navegador: ${browserError?.message || 'fallo de red'}; Puter: ${puterError?.message || 'fallo de red'}).`);
          continue;
        }
      } else {
        failures.push(`${voice.voice}: la voz se generó, pero el navegador no pudo leer el audio (${browserError?.message || 'fallo de red'}).`);
        continue;
      }
    }

    try {
      const data = await response.arrayBuffer();
      if (!data.byteLength) throw new Error('el archivo de audio llegó vacío');
      return await context.decodeAudioData(data);
    } catch (error) {
      failures.push(`${voice.voice}: el audio descargado no se pudo decodificar (${error?.message || 'formato no válido'}).`);
    }
  }
  throw new Error(failures.join(' ') || 'No se pudo generar la voz. Comprueba tu conexión e inténtalo de nuevo.');
}

function imageFromFile(file) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`No se pudo abrir ${file.name}.`));
    image.src = URL.createObjectURL(file);
  });
}


function drawSceneBackdrop(ctx, width, height, shotIndex, image = null) {
  if (image) {
    const scale = Math.max(width / image.width, height / image.height);
    const drawWidth = image.width * scale;
    const drawHeight = image.height * scale;
    const cropShift = ((shotIndex % 4) - 1.5) * width * 0.035;
    ctx.drawImage(image, (width - drawWidth) / 2 + cropShift, (height - drawHeight) / 2, drawWidth, drawHeight);
    return;
  }

  const palettes = [
    ['#9bc9df', '#e8d7ad', '#648c53', '#34533b'],
    ['#8fc2d4', '#f0d2a2', '#769653', '#3c5d3d'],
    ['#a8c9d7', '#e6c99b', '#5e8751', '#2e4c38'],
    ['#83b5ce', '#e7d2ae', '#6f9255', '#38553b'],
    ['#9bc3cf', '#ead6b2', '#77975b', '#3a593f'],
    ['#8ebed0', '#e5c89d', '#64844c', '#304c35'],
  ];
  const colors = palettes[Math.abs(shotIndex) % palettes.length];
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, colors[0]);
  sky.addColorStop(0.62, colors[1]);
  sky.addColorStop(0.63, colors[2]);
  sky.addColorStop(1, colors[3]);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  const horizon = height * (0.57 + (shotIndex % 3) * 0.018);
  ctx.fillStyle = '#b8c995';
  ctx.beginPath();
  ctx.moveTo(0, horizon);
  ctx.quadraticCurveTo(width * 0.28, horizon - height * 0.07, width * 0.52, horizon + height * 0.005);
  ctx.quadraticCurveTo(width * 0.78, horizon + height * 0.045, width, horizon - height * 0.045);
  ctx.lineTo(width, height);
  ctx.lineTo(0, height);
  ctx.closePath();
  ctx.fill();

  const rowShift = ((shotIndex % 4) - 1.5) * width * 0.025;
  for (let row = 0; row < 2; row += 1) {
    const y = horizon - height * (0.04 + row * 0.12);
    const count = row === 0 ? 7 : 6;
    for (let i = 0; i < count; i += 1) {
      const x = ((i + 0.5) / count) * width + (row ? rowShift : -rowShift);
      const scale = row === 0 ? 0.72 : 1.08;
      const trunkW = width * 0.012 * scale;
      const trunkH = height * 0.10 * scale;
      ctx.fillStyle = '#654a35';
      ctx.fillRect(x - trunkW / 2, y, trunkW, trunkH);
      ctx.fillStyle = row ? '#416c42' : '#5c8147';
      ctx.beginPath();
      ctx.arc(x, y - height * 0.025 * scale, width * 0.045 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#86a95b';
      ctx.beginPath();
      ctx.arc(x - width * 0.018 * scale, y - height * 0.042 * scale, width * 0.018 * scale, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.fillStyle = 'rgba(255,239,196,.25)';
  ctx.beginPath();
  ctx.ellipse(width * (0.18 + (shotIndex % 3) * 0.25), height * 0.13, width * 0.09, height * 0.035, -0.12, 0, Math.PI * 2);
  ctx.fill();
}


export default function App() {
  const [format, setFormat] = useState('9:16');
  const [count, setCount] = useState(2);
  const [characters, setCharacters] = useState([{ name: 'CARLOS', file: null, modelFile: null }, { name: 'MARÍA', file: null, modelFile: null }]);
  const [shots, setShots] = useState([null, null]);
  const [script, setScript] = useState('TOMA 1\nCARLOS: ¿Qué tú haces aquí?\nMARÍA: Vine a buscarte.\nCARLOS: ¡No puedo creerlo!\n\nTOMA 2\nMARÍA: Tenemos que hablar.\nCARLOS: Te escucho.');
  const [auto3D, setAuto3D] = useState(true);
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
    const missingPhoto = parsed.shots.findIndex((shot) => shot.some((line) => { const person = characters[names.indexOf(line.voice)]; return !person?.file && !person?.modelFile && !auto3D; }));
    if (missingPhoto >= 0) {
      const missingSpeaker = parsed.shots[missingPhoto].find((line) => { const person = characters[names.indexOf(line.voice)]; return !person?.file && !person?.modelFile && !auto3D; })?.voice;
      setError(`Falta un recurso visual para ${missingSpeaker} en la toma ${missingPhoto + 1}.`);
      return;
    }
    if (!window.MediaRecorder || !canvasRef.current?.captureStream) { setError('Este navegador no permite grabar video. Prueba Chrome, Edge o Safari actualizado.'); return; }

    setBusy(true);
    let audioContext;
    let riggedStage;
    let poseReferenceModel;
    let stream;
    let raf;
    let recorder;
    try {
      audioContext = new (window.AudioContext || window.webkitAudioContext)();
      await audioContext.resume();
      setStatus('Generando voces…');
      const puter = await getPuter();
      const photos = {};
      const models = {};
      for (const person of characters) {
        const name = normalize(person.name.trim());
        if (person.file) photos[name] = await imageFromFile(person.file);
        if (person.modelFile) models[name] = person.modelFile;
      }
      const shotImages = await Promise.all(shots.slice(0, count).map((file) => file ? imageFromFile(file) : Promise.resolve(null)));
      const poseReferences = {};
      if (auto3D && Object.keys(photos).length) {
        setStatus('Analizando proporciones corporales de las fotografías…');
        poseReferenceModel = await loadPoseReferenceModel();
        for (const [name, photo] of Object.entries(photos)) poseReferences[name] = poseReferenceModel.detect(photo);
      }
      if (Object.keys(models).length || auto3D) {
        setStatus('Cargando modelos 3D y sus animaciones…');
        riggedStage = createRiggedStage({ width: dimensions[0], height: dimensions[1], pixelRatio: 1 });
        for (const person of characters) {
          const name = normalize(person.name.trim());
          if (!name) continue;
          if (models[name]) {
            const modelInfo = await riggedStage.addCharacter(name, models[name]);
            if (!modelInfo.hasAnimations) throw new Error(`El modelo 3D de ${name} no contiene clips de animación. Sube un GLB riggeado con animaciones de caminar, hablar, gesticular o similares.`);
          } else if (auto3D) {
            riggedStage.addProceduralCharacter(name, characters.indexOf(person), photos[name] || null, poseReferences[name] || null);
          }
        }
      }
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
        const namesNeedingPortrait = new Set();
        parsed.shots.forEach((shot) => shot.forEach((line) => { if (!models[line.voice] && !auto3D) namesNeedingPortrait.add(line.voice); }));
        if (namesNeedingPortrait.size) vision = await loadVision();
        for (const name of namesNeedingPortrait) {
          const image = photos[name];
          const detected = detectFaceAndPose(vision, image);
          if (!detected.face) throw new Error(`No pude detectar el rostro de ${name}. Usa una foto frontal y bien iluminada.`);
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
        drawSceneBackdrop(stage, width, height, index, bg);
        const shotPeople = [...new Set(plan.items.map((item) => item.voice).filter(Boolean))].slice(0, 2);
        const people = activeName && !shotPeople.includes(activeName) ? [activeName, ...shotPeople].slice(0, 2) : shotPeople;
        if (riggedStage) {
          const modelStates = {};
          const composition = shotComposition(index, people.length, width / height);
          people.forEach((name, personIndex) => {
            if (!models[name] && !auto3D) return;
            const isSpeaking = name === activeName;
            const item = isSpeaking ? current : previous;
            const elapsedLine = item ? Math.max(0, local - item.start) : 0;
            const actorX = composition.positions[personIndex] ?? 0;
            const partnerX = composition.positions.length > 1 ? composition.positions[personIndex === 0 ? 1 : 0] : 0;
            const activeItem = current || item;
            const activeItemIndex = activeItem ? plan.items.indexOf(activeItem) : -1;
            const contextBefore = activeItemIndex > 0
              ? plan.items.slice(Math.max(0, activeItemIndex - 3), activeItemIndex).map((entry) => entry.text).join(' ')
              : '';
            const contextAfter = activeItemIndex >= 0
              ? plan.items.slice(activeItemIndex + 1, activeItemIndex + 3).map((entry) => entry.text).join(' ')
              : '';
            const direction = directScene({
              text: current?.text || item?.text || '',
              explicitAction: current?.action || item?.action || '',
              isSpeaking,
              listenerText: current?.text || '',
              contextBefore,
              contextAfter,
            });
            modelStates[name] = {
              x: actorX,
              z: composition.depths[personIndex] ?? 0,
              lookAtX: partnerX,
              action: direction.action,
              actionTime: elapsedLine,
              time: elapsedLine + index * 0.73,
              speechLevel: isSpeaking && item ? sampleEnvelope(item.env, elapsedLine, item.rate) : 0,
              viseme: isSpeaking && item ? visemeAt(item.text, elapsedLine, item.buffer.duration / item.rate) : 'rest',
              emotion: direction.emotion,
              intensity: direction.intensity,
              cameraAngle: composition.cameraAngle,
              cameraHeight: composition.cameraHeight,
              cameraDistance: composition.cameraDistance,
              cameraTargetY: composition.cameraTargetY,
            };
          });
          riggedStage.render(modelStates);
          stage.drawImage(riggedStage.canvas, 0, 0, width, height);
        }
        const portraitHeight = height * (people.length > 1 ? 0.68 : 0.76);
        people.forEach((name, personIndex) => {
          const photo = photos[name];
          if (models[name] || auto3D || !photo || !faceData[name]) return;
          const boxWidth = width * (people.length > 1 ? 0.48 : 0.78);
          const boxHeight = portraitHeight;
          const box = { x: people.length > 1 ? (personIndex === 0 ? width * 0.02 : width * 0.50) : width * 0.11, y: height * 0.06, width: boxWidth, height: boxHeight };
          const isSpeaking = name === activeName;
          const item = isSpeaking ? current : previous;
          const elapsedLine = item ? Math.max(0, local - item.start) : 0;
          const level = isSpeaking && item ? sampleEnvelope(item.env, elapsedLine, item.rate) : 0;
          const action = isSpeaking
            ? (item?.action ? actingForTurn(item.action, true) : 'talk')
            : 'listen';
          const emotion = isSpeaking && item ? emotionForTurn(item.text) : 'neutral';
          drawPortrait(stage, photo, faceData[name]?.face, box, {
            time: local,
            actionTime: elapsedLine,
            speech: level,
            action,
            emotion,
            isSpeaking,
            pose: faceData[name]?.pose,
            mask: faceData[name]?.mask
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
    } finally { poseReferenceModel?.close(); riggedStage?.dispose(); setBusy(false); }
  }

  const panel = { background: 'linear-gradient(145deg,rgba(30,27,43,.96),rgba(18,17,27,.98))', border: '1px solid rgba(255,255,255,.1)', borderRadius: 22, padding: 20, marginBottom: 18 };
  const button = { background: 'linear-gradient(135deg,#ffdf75,#ff9b69)', color: '#21131a', border: 0, borderRadius: 999, padding: '12px 18px', fontWeight: 800, cursor: 'pointer' };
  return <main style={{ maxWidth: 820, margin: '0 auto', padding: 22, color: '#fff', minHeight: '100vh', background: 'radial-gradient(ellipse at 12% 0%,rgba(130,62,125,.28),transparent 38%),#111018', fontFamily: 'system-ui,sans-serif' }}>
    <h1>La Pauta VideoShot</h1>
    <p style={{ color: '#b9b6c4' }}>Sube las fotos, escribe los diálogos y crea una historia con voz, expresiones faciales y vídeo sincronizado.</p>
    <section style={panel}><b>Formato y tomas</b><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>{Object.keys(FORMATS).map((key) => <button key={key} style={{ ...button, background: format === key ? '#ffd45c' : '#33313d', color: format === key ? '#111' : '#fff' }} onClick={() => { setFormat(key); setVideo(''); }}>{key} {key === '9:16' ? 'vertical' : 'horizontal'}</button>)}{[2, 3, 6].map((number) => <button key={number} style={{ ...button, background: count === number ? '#ffd45c' : '#33313d', color: count === number ? '#111' : '#fff' }} onClick={() => { setCount(number); setShots((old) => Array.from({ length: number }, (_, i) => old[i] || null)); setVideo(''); }}>{number} tomas</button>)}</div></section>
    <section style={panel}><b>Personajes</b><label style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '10px 0', padding: 12, borderRadius: 10, background: '#26343a' }}><input type="checkbox" checked={auto3D} disabled={busy} onChange={(event) => { setAuto3D(event.target.checked); setVideo(''); }} /> Crear cuerpos 3D automáticos cuando no suba un GLB</label><p style={{ color: '#ffcf82', fontSize: 13 }}>El modo automático usa tu fotografía como referencia visual para adaptar tono de piel, cabello y colores de ropa al personaje 3D. El rostro puede cambiar para que el modelo quede completo y coherente. No se recortan ni pegan partes de la foto.</p><p style={{ color: '#b9b6c4' }}>Sube una fotografía de cada personaje: el motor la analiza como referencia de apariencia y crea un cuerpo 3D completo articulado. Si cargas un GLB riggeado, ese modelo tiene prioridad.</p><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 12 }}>{characters.map((person, index) => <div key={index} style={{ padding: 12, background: '#211f2c', borderRadius: 14 }}><input value={person.name} disabled={busy} onChange={(event) => updateCharacter(index, { name: event.target.value })} placeholder="Nombre" style={{ width: '100%', boxSizing: 'border-box', padding: 9, background: '#111014', color: '#fff', border: '1px solid #494555', borderRadius: 8 }} /><button type="button" disabled={busy} onClick={() => setCharacters((old) => old.filter((_, i) => i !== index))} style={{ display: 'block', marginTop: 7, padding: '6px 9px', borderRadius: 7, border: '1px solid #69404a', background: '#2b1d25', color: '#ffb0bd', fontSize: 11 }}>Quitar personaje</button><label style={{ display: 'block', marginTop: 10, padding: 10, background: '#393247', borderRadius: 8, cursor: 'pointer' }}>📷 Elegir fotografía<input type="file" accept="image/*" disabled={busy} onChange={(event) => updateCharacter(index, { file: event.target.files?.[0] || null })} style={{ display: 'block', width: '100%', marginTop: 8 }} /></label>{person.file && <div style={{ color: '#83d67a', fontSize: 12, marginTop: 6 }}>Foto: {person.file.name}</div>}<label style={{ display: 'block', marginTop: 8, padding: 10, background: '#26343a', borderRadius: 8, cursor: 'pointer' }}>🧍 Modelo 3D animado (.glb)<input type="file" accept=".glb,model/gltf-binary" disabled={busy} onChange={(event) => updateCharacter(index, { modelFile: event.target.files?.[0] || null })} style={{ display: 'block', width: '100%', marginTop: 8 }} /></label>{person.modelFile && <div style={{ color: '#83d67a', fontSize: 12, marginTop: 6 }}>3D: {person.modelFile.name}</div>}</div>)}</div><button style={{ ...button, marginTop: 12 }} disabled={busy} onClick={() => setCharacters((old) => [...old, { name: '', file: null, modelFile: null }])}>+ Agregar personaje</button></section>
    <section style={panel}><b>Fotos de toma (opcionales)</b><p style={{ color: '#b9b6c4' }}>Si no cargas una imagen de escena, el motor crea un fondo nítido y cambia la composición del escenario entre tomas. La fotografía del personaje nunca se usa como fondo ni se pega detrás del cuerpo 3D.</p><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 10 }}>{Array.from({ length: count }, (_, index) => <label key={index} style={{ padding: 10, background: '#211f2c', borderRadius: 12 }}>Toma {index + 1}<input type="file" accept="image/*" disabled={busy} onChange={(event) => setShots((old) => old.map((file, i) => i === index ? event.target.files?.[0] || null : file))} style={{ display: 'block', width: '100%', marginTop: 8 }} /></label>)}</div></section>
    <section style={panel}><b>Guion</b><p style={{ color: '#b9b6c4' }}>Usa TOMA 1, TOMA 2… y escribe PERSONAJE: diálogo. Los nombres se crean aquí y deben coincidir con los de las tarjetas.</p><textarea value={script} disabled={busy} onChange={(event) => { setScript(event.target.value); setVideo(''); const found = [...new Set([...event.target.value.matchAll(/^\s*([\p{L}][\p{L}0-9 _-]{0,29})\s*:/gimu)].map((match) => normalize(match[1].trim())))]; setCharacters((old) => { const known = new Set(old.map((item) => normalize(item.name.trim()))); return [...old, ...found.filter((name) => !known.has(name)).map((name) => ({ name, file: null, modelFile: null }))]; }); }} rows={9} style={{ width: '100%', boxSizing: 'border-box', padding: 14, color: '#fff', background: '#111014', border: '1px solid #33313d', borderRadius: 12, font: '15px system-ui' }} /><div style={{ color: parsed.error ? '#ff6f9c' : '#83d67a', marginTop: 8 }}>{parsed.error || `${parsed.shots.reduce((sum, shot) => sum + shot.length, 0)} líneas · ${speakers.join(', ')}`}</div></section>
    <section style={panel}><b>Animación y límites de esta versión</b><p style={{ color: '#d2d0da', lineHeight: 1.55 }}>El motor 3D puede crear cuerpos articulados automáticamente o cargar modelos GLB con animaciones. Los cuerpos automáticos son estilizados y genéricos; los GLB permiten conservar modelos personalizados. Ambos se componen en el mismo video con diálogo, audio y subtítulos. Los nombres de clips recomendados incluyen Walk, Idle, Talk, Wave, Point, Sit y Turn. Una foto por sí sola no reconstruye geometría 3D.</p><p style={{ color: '#ffcf82' }}>La voz todavía usa Puter.js y requiere internet. La alternativa local existe como script de escritorio, pero aún no está conectada a esta página.</p></section>
    <button onClick={generate} disabled={busy} style={{ ...button, width: '100%', fontSize: 16, opacity: busy ? .65 : 1 }}>{busy ? 'Generando…' : 'Generar video'}</button>
    {status && <p style={{ color: '#83d67a' }}>{status}</p>}{error && <p style={{ color: '#ff6f9c' }}>{error}</p>}
    <canvas ref={canvasRef} width={dimensions[0]} height={dimensions[1]} style={{ width: '100%', maxWidth: format === '9:16' ? 380 : '100%', aspectRatio: `${dimensions[0]}/${dimensions[1]}`, display: busy ? 'block' : 'none', margin: '16px auto', background: '#000' }} />
    {video && <section style={panel}><video src={video} controls playsInline style={{ width: '100%', maxWidth: format === '9:16' ? 380 : '100%', display: 'block', margin: 'auto' }} /><a href={video} download={`la-pauta-videoshot-${format.replace(':', 'x')}.${extension}`} style={{ ...button, display: 'inline-block', marginTop: 12, textDecoration: 'none' }}>Descargar {extension.toUpperCase()}</a>{extension !== 'mp4' && <p style={{ color: '#ffcf82' }}>Este navegador no pudo codificar MP4; se generó WebM, un formato compatible alternativo.</p>}</section>}
  </main>;
}

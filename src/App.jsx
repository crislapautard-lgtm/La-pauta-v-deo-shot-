import { useEffect, useRef, useState } from 'react';

const FORMATS = {
  '9:16': { label: '9:16 vertical', width: 720, height: 1280 },
  '16:9': { label: '16:9 horizontal', width: 1280, height: 720 },
};
const ALLOWED_COUNTS = [2, 3, 6];
const MIN_SHOT_SECONDS = 2.5;
const LINE_GAP = 0.15;
const CHUNK_GAP = 0.05;
const SHOT_PAD = 0.2;
const TRANSITION = 0.22;
const FPS = 30;

// Voces de Puter.js (Amazon Polly). Si la voz "neural" falla, prueba la siguiente de la lista.
// "rate" cambia velocidad y tono para diferenciar personajes.
const CHARACTERS = {
  RUBEN: {
    color: '#ff9a42',
    rate: 1,
    voices: [
      { voice: 'Pedro', engine: 'neural', language: 'es-US' },
      { voice: 'Miguel', engine: 'standard', language: 'es-US' },
    ],
  },
  LUISA: {
    color: '#ff6f9c',
    rate: 1,
    voices: [
      { voice: 'Lupe', engine: 'neural', language: 'es-US' },
      { voice: 'Penelope', engine: 'standard', language: 'es-US' },
    ],
  },
  ALVARO: {
    color: '#83d67a',
    rate: 0.96,
    voices: [
      { voice: 'Sergio', engine: 'neural', language: 'es-ES' },
      { voice: 'Enrique', engine: 'standard', language: 'es-ES' },
    ],
  },
  PLATANO: {
    color: '#ffd45c',
    rate: 1.1,
    voices: [
      { voice: 'Andres', engine: 'neural', language: 'es-MX' },
      { voice: 'Miguel', engine: 'standard', language: 'es-US' },
    ],
  },
};

const DIALOGUE = /^\s*\[?\s*(RUB[EÉ]N|LU[IÍ]SA|[ÁA]LVARO|PL[AÁ]TANO)\s*\]?\s*:\s*(.+)$/i;
const HEADER = /^\s*TOMA\s*(\d+)\s*:?\s*$/i;

const normalizeName = (name) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const errText = (caught) => caught?.message || caught?.error?.message || (typeof caught === 'string' ? caught : '') || 'error desconocido';
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2);

const emptyShots = (count) => Array.from({ length: count }, (_, i) => ({ id: i + 1, image: null, preview: '' }));

// Devuelve { shots: [[{voice,text}]], total, error }.
// Con encabezados "TOMA 1", "TOMA 2"... cada línea va a su toma. Sin encabezados, se reparten en partes iguales.
function parseScript(script, count) {
  const result = { shots: Array.from({ length: count }, () => []), total: 0, error: '' };
  const rows = script
    .split(/\r?\n/)
    .map((raw, index) => ({ raw: raw.trim(), n: index + 1 }))
    .filter((row) => row.raw);
  if (!rows.length) return result;

  const invalid = (row) => `La línea ${row.n} debe empezar con un personaje: RUBEN, LUISA, ALVARO o PLATANO (ejemplo: RUBEN: Hola).`;

  if (rows.some((row) => HEADER.test(row.raw))) {
    let current = -1;
    for (const row of rows) {
      const header = row.raw.match(HEADER);
      if (header) {
        const index = Number(header[1]) - 1;
        if (index < 0 || index >= count) {
          result.error = `"${row.raw}" no existe: elegiste ${count} tomas.`;
          return result;
        }
        current = index;
        continue;
      }
      const dialogue = row.raw.match(DIALOGUE);
      if (!dialogue) { result.error = invalid(row); return result; }
      if (current < 0) { result.error = 'Escribe un encabezado "TOMA 1" antes de la primera línea.'; return result; }
      result.shots[current].push({ voice: normalizeName(dialogue[1]), text: dialogue[2].trim() });
      result.total += 1;
    }
    return result;
  }

  const entries = [];
  for (const row of rows) {
    const dialogue = row.raw.match(DIALOGUE);
    if (!dialogue) { result.error = invalid(row); return result; }
    entries.push({ voice: normalizeName(dialogue[1]), text: dialogue[2].trim() });
  }
  if (entries.length < count) {
    result.error = `Necesitas al menos ${count} líneas (una por toma). Tienes ${entries.length}.`;
    return result;
  }
  const base = Math.floor(entries.length / count);
  const extra = entries.length % count;
  let cursor = 0;
  for (let i = 0; i < count; i += 1) {
    const size = base + (i < extra ? 1 : 0);
    result.shots[i] = entries.slice(cursor, cursor + size);
    cursor += size;
  }
  result.total = entries.length;
  return result;
}

// Parte textos largos en trozos cortos (mejor voz y subtítulos más legibles).
function splitText(text, max = 110) {
  const sentences = text.match(/[^.!?…]+[.!?…]*/g) || [text];
  const out = [];
  let current = '';
  const flush = () => { if (current.trim()) out.push(current.trim()); current = ''; };
  for (const sentence of sentences) {
    if ((current + sentence).length <= max) { current += sentence; continue; }
    flush();
    if (sentence.length <= max) { current = sentence; continue; }
    for (const word of sentence.split(/\s+/)) {
      if ((`${current} ${word}`).length > max) flush();
      current += (current ? ' ' : '') + word;
    }
  }
  flush();
  return out.length ? out : [text];
}

let puterPromise = null;
function loadPuter() {
  if (window.puter) return Promise.resolve(window.puter);
  if (!puterPromise) {
    puterPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://js.puter.com/v2/';
      script.onload = () => (window.puter ? resolve(window.puter) : reject(new Error('Puter.js cargó pero no está disponible.')));
      script.onerror = () => { puterPromise = null; reject(new Error('No se pudo cargar Puter.js. Revisa tu conexión.')); };
      document.head.appendChild(script);
    });
  }
  return puterPromise;
}

async function synthesize(puter, audioContext, character, text) {
  let lastError;
  for (const option of character.voices) {
    try {
      const audio = await puter.ai.txt2speech(text, { voice: option.voice, engine: option.engine, language: option.language });
      const response = await fetch(audio.src);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await audioContext.decodeAudioData(await response.arrayBuffer());
    } catch (caught) {
      lastError = caught;
    }
  }
  throw lastError || new Error('sin respuesta del servicio de voz');
}

function peakOf(buffer) {
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c += 1) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i += 16) {
      const value = Math.abs(data[i]);
      if (value > peak) peak = value;
    }
  }
  return peak || 1;
}

// Dibuja la foto llenando el cuadro y hace el zoom hacia un punto de enfoque (anchorY = altura de la cara, 0 a 1).
function drawCover(ctx, image, w, h, zoom, dx, dy, rotation, anchorY = 0.5) {
  const base = Math.max(w / image.width, h / image.height);
  const iw = image.width * base;
  const ih = image.height * base;
  const ax = w / 2;
  const ay = h * anchorY;
  ctx.save();
  ctx.translate(ax + dx, ay + dy);
  if (rotation) ctx.rotate(rotation);
  ctx.scale(zoom, zoom);
  ctx.drawImage(image, (w - iw) / 2 - ax, (h - ih) / 2 - ay, iw, ih);
  ctx.restore();
}

// Fuerza de la voz a 60 muestras por segundo (0 a 1), para mover la imagen al ritmo de lo que se dice.
function envelopeOf(buffer) {
  const data = buffer.getChannelData(0);
  const win = Math.max(1, Math.floor(buffer.sampleRate / 60));
  const raw = new Float32Array(Math.ceil(data.length / win));
  let max = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const start = i * win;
    const end = Math.min(data.length, start + win);
    let sum = 0;
    let n = 0;
    for (let j = start; j < end; j += 4) { sum += data[j] * data[j]; n += 1; }
    raw[i] = Math.sqrt(sum / Math.max(1, n));
    if (raw[i] > max) max = raw[i];
  }
  const out = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    const smooth = ((raw[i - 1] || raw[i]) + raw[i] * 2 + (raw[i + 1] || raw[i])) / 4;
    out[i] = max > 0 ? Math.min(1, smooth / max) : 0;
  }
  return out;
}

function wrapWords(ctx, text, maxWidth) {
  const lines = [];
  let line = [];
  for (const word of text.split(/\s+/)) {
    const test = [...line, word].join(' ');
    if (ctx.measureText(test).width > maxWidth && line.length) { lines.push(line); line = [word]; } else line.push(word);
  }
  if (line.length) lines.push(line);
  return lines;
}

const easeOutBack = (t) => 1 + 2.9 * ((t - 1) ** 3) + 1.9 * ((t - 1) ** 2);

function roundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

// Subtítulo que "salta" al aparecer y resalta la palabra que se está diciendo.
function drawCaption(ctx, w, h, item, age, progress) {
  const color = CHARACTERS[item.voice].color;
  const fontSize = Math.round(Math.min(w, h) * 0.056);
  const pad = fontSize * 0.75;
  ctx.font = `800 ${fontSize}px system-ui, sans-serif`;
  const boxWidth = w * 0.9;
  let lines = wrapWords(ctx, item.text, boxWidth - pad * 2);
  if (lines.length > 4) lines = lines.slice(0, 4);
  const lineHeight = fontSize * 1.25;
  const boxHeight = pad * 2 + fontSize * 1.2 + lines.length * lineHeight;
  const x = (w - boxWidth) / 2;
  const y = h - boxHeight - (h > w ? h * 0.12 : h * 0.06);
  const pop = age < 0.2 ? easeOutBack(Math.max(0, age) / 0.2) : 1;
  const totalWords = lines.reduce((sum, line) => sum + line.length, 0);
  const current = Math.min(totalWords - 1, Math.floor(Math.max(0, Math.min(1, progress)) * totalWords));

  ctx.save();
  ctx.translate(w / 2, y + boxHeight / 2);
  ctx.scale(0.8 + 0.2 * pop, 0.8 + 0.2 * pop);
  ctx.translate(-w / 2, -(y + boxHeight / 2));
  ctx.globalAlpha = Math.min(1, 0.3 + Math.max(0, age) / 0.12);
  ctx.fillStyle = 'rgba(12, 11, 16, 0.8)';
  roundedRect(ctx, x, y, boxWidth, boxHeight, fontSize * 0.6);
  ctx.fill();
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = color;
  ctx.font = `900 ${fontSize}px system-ui, sans-serif`;
  ctx.fillText(item.voice, x + pad, y + pad + fontSize);
  ctx.font = `800 ${fontSize}px system-ui, sans-serif`;
  const space = ctx.measureText(' ').width;
  let wordIndex = 0;
  lines.forEach((line, row) => {
    let cursorX = x + pad;
    const baseline = y + pad + fontSize * 1.2 + (row + 1) * lineHeight - fontSize * 0.25;
    line.forEach((word) => {
      if (wordIndex === current) ctx.fillStyle = color;
      else if (wordIndex < current) ctx.fillStyle = '#fff';
      else ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillText(word, cursorX, baseline);
      cursorX += ctx.measureText(word).width + space;
      wordIndex += 1;
    });
  });
  ctx.restore();
}


let visionPromise = null;
async function loadCharacterVision() {
  if (!visionPromise) {
    visionPromise = (async () => {
      const vision = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm');
      const files = await vision.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm');
      const [face, pose] = await Promise.all([
        vision.FaceLandmarker.createFromOptions(files, {
          baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task' },
          runningMode: 'IMAGE',
          numFaces: 1,
          outputFaceBlendshapes: false,
        }),
        vision.PoseLandmarker.createFromOptions(files, {
          baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task' },
          runningMode: 'IMAGE',
          numPoses: 1,
        }),
      ]);
      return { face, pose };
    })().catch((error) => {
      visionPromise = null;
      throw error;
    });
  }
  return visionPromise;
}

function projectTrackedPoint(point, image, w, h, zoom, dx, dy, anchorY) {
  if (!point) return null;
  const base = Math.max(w / image.width, h / image.height);
  const iw = image.width * base;
  const ih = image.height * base;
  const ax = w / 2;
  const ay = h * anchorY;
  return {
    x: ax + dx + zoom * ((w - iw) / 2 - ax + point.x * iw),
    y: ay + dy + zoom * ((h - ih) / 2 - ay + point.y * ih),
  };
}

function drawCharacterMotion(ctx, image, w, h, t, talk, vertical, tracking, zoom, dx, dy, anchorY) {
  const intensity = Math.max(0, Math.min(1, talk));
  const unit = Math.min(w, h) / 720;
  const face = tracking?.face;
  const pose = tracking?.pose;
  const point = (index) => face?.[index] ? projectTrackedPoint(face[index], image, w, h, zoom, dx, dy, anchorY) : null;

  // La boca se coloca usando los puntos reales detectados en la cara, no en el centro fijo de la foto.
  const left = point(61);
  const right = point(291);
  const upper = point(13);
  const lower = point(14);
  if (left && right && upper && lower) {
    const cx = (left.x + right.x) / 2;
    const cy = (upper.y + lower.y) / 2;
    const width = Math.max(3 * unit, Math.hypot(right.x - left.x, right.y - left.y) * 0.5);
    const natural = Math.hypot(lower.x - upper.x, lower.y - upper.y);
    const audioOpen = intensity * width * 0.23 * (0.35 + 0.65 * Math.abs(Math.sin(t * 12.8)));
    const height = Math.max(1.2 * unit, natural + audioOpen);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.atan2(right.y - left.y, right.x - left.x));
    ctx.fillStyle = 'rgba(35, 5, 12, 0.88)';
    ctx.beginPath();
    ctx.ellipse(0, 0, width, height, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(130, 35, 52, 0.8)';
    ctx.lineWidth = 1.4 * unit;
    ctx.stroke();
    if (height > width * 0.2) {
      ctx.fillStyle = 'rgba(218, 90, 112, 0.65)';
      ctx.beginPath();
      ctx.ellipse(0, height * 0.48, width * 0.48, height * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else {
    // Respaldo para ilustraciones o fotos donde el detector no encuentre una cara.
    const faceX = w * 0.5;
    const faceY = h * (vertical ? 0.335 : 0.39);
    const mouthOpen = (0.12 + intensity * 0.88) * (0.35 + 0.65 * Math.abs(Math.sin(t * 13.5)));
    ctx.save();
    ctx.translate(faceX, faceY);
    ctx.fillStyle = 'rgba(32, 5, 12, 0.78)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 13 * unit, (1.2 + mouthOpen * 7) * unit, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Parpadeo sobre la ubicación real de ambos ojos.
  const blinkCycle = t % 4.1;
  const blink = blinkCycle > 3.88 ? Math.sin(((blinkCycle - 3.88) / 0.22) * Math.PI) : 0;
  if (blink > 0.05 && face) {
    [[159, 145], [386, 374]].forEach(([top, bottom]) => {
      const a = point(top);
      const b = point(bottom);
      if (!a || !b) return;
      const x = (a.x + b.x) / 2;
      const y = (a.y + b.y) / 2;
      ctx.save();
      ctx.strokeStyle = 'rgba(35, 20, 20, 0.82)';
      ctx.lineWidth = 2.8 * unit;
      ctx.beginPath();
      ctx.moveTo(x - 7 * unit, y);
      ctx.quadraticCurveTo(x, y + blink * 5 * unit, x + 7 * unit, y);
      ctx.stroke();
      ctx.restore();
    });
  }

  // Gestos de brazos guiados por hombro, codo y muñeca detectados en la foto.
  // Es un rig 2D superpuesto: no reemplaza una reconstrucción 3D ni separa los brazos del fondo.
  if (pose && pose.length > 16) {
    const limbPairs = [[11, 13, 15, -1], [12, 14, 16, 1]];
    const shoulderSpan = Math.max(24 * unit, Math.hypot(
      (pose[11].x - pose[12].x) * w,
      (pose[11].y - pose[12].y) * h
    ));
    limbPairs.forEach(([shoulderId, elbowId, wristId, side]) => {
      const a = projectTrackedPoint(pose[shoulderId], image, w, h, zoom, dx, dy, anchorY);
      const b = projectTrackedPoint(pose[elbowId], image, w, h, zoom, dx, dy, anchorY);
      const c = projectTrackedPoint(pose[wristId], image, w, h, zoom, dx, dy, anchorY);
      if (!a || !b || !c) return;
      const gesture = Math.sin(t * 4.4 + side * 0.9) * shoulderSpan * 0.11 * (0.25 + intensity);
      const elbow = { x: b.x + side * gesture * 0.35, y: b.y - Math.abs(gesture) * 0.2 };
      const wrist = { x: c.x + side * gesture, y: c.y - gesture * 0.45 };
      ctx.save();
      ctx.globalAlpha = 0.52;
      ctx.strokeStyle = 'rgba(255, 211, 164, 0.9)';
      ctx.lineWidth = Math.max(5 * unit, shoulderSpan * 0.105);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(elbow.x, elbow.y, wrist.x, wrist.y);
      ctx.stroke();
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = 'rgba(255, 220, 178, 0.85)';
      ctx.beginPath();
      ctx.arc(wrist.x, wrist.y, Math.max(3 * unit, shoulderSpan * 0.055), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
  }
}

function App() {
  const [count, setCount] = useState(3);
  const [format, setFormat] = useState('9:16');
  const [shots, setShots] = useState(() => emptyShots(3));
  const [script, setScript] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const canvasRef = useRef(null);

  const { width: canvasWidth, height: canvasHeight } = FORMATS[format];
  const vertical = canvasHeight > canvasWidth;

  useEffect(() => () => {
    shots.forEach((shot) => shot.preview && URL.revokeObjectURL(shot.preview));
    if (videoUrl) URL.revokeObjectURL(videoUrl);
  // Keep the URLs owned by this component and release them on unmount.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function clearVideo() {
    setVideoUrl((old) => { if (old) URL.revokeObjectURL(old); return ''; });
    setError('');
    setStatus('');
  }

  function updateCount(value) {
    const next = Number(value);
    shots.slice(next).forEach((shot) => shot.preview && URL.revokeObjectURL(shot.preview));
    setShots((old) => Array.from({ length: next }, (_, i) => old[i] || { id: i + 1, image: null, preview: '' }));
    setCount(next);
    clearVideo();
  }

  function updateFormat(value) {
    setFormat(value);
    clearVideo();
  }

  function updateScript(value) {
    setScript(value);
    clearVideo();
  }

  function setImage(index, file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) { setError('Elige un archivo de imagen.'); return; }
    const preview = URL.createObjectURL(file);
    if (shots[index]?.preview) URL.revokeObjectURL(shots[index].preview);
    setShots((old) => old.map((shot, i) => (i === index ? { ...shot, image: file, preview } : shot)));
    clearVideo();
  }

  async function createVideo() {
    clearVideo();
    if (!script.trim()) { setError('Escribe el guion antes de generar el video.'); return; }
    const parsed = parseScript(script, count);
    if (parsed.error) { setError(parsed.error); return; }
    const emptyShot = parsed.shots.findIndex((shotLines) => !shotLines.length);
    if (emptyShot >= 0) { setError(`La toma ${emptyShot + 1} no tiene diálogo.`); return; }
    const missingImage = shots.findIndex((shot) => !shot.image);
    if (missingImage >= 0) { setError(`Falta la foto de la toma ${missingImage + 1}.`); return; }
    if (!window.MediaRecorder || !canvasRef.current?.captureStream) {
      setError('Este navegador no permite exportar video. Prueba Chrome, Edge o Safari actualizado.');
      return;
    }

    setBusy(true);
    let recorder;
    let stream;
    let frameId;
    let audioContext;
    const stopAudio = [];
    try {
      audioContext = new (window.AudioContext || window.webkitAudioContext)();
      await audioContext.resume();

      // 1) Voces: una por línea, cada personaje con su voz.
      setStatus('Cargando el servicio de voz…');
      const puter = await loadPuter();
      const totalChunks = parsed.shots.reduce((sum, shotLines) => sum + shotLines.reduce((s, line) => s + splitText(line.text).length, 0), 0);
      let done = 0;
      const plan = [];
      for (let i = 0; i < count; i += 1) {
        const items = [];
        let cursor = 0.1;
        for (const line of parsed.shots[i]) {
          const character = CHARACTERS[line.voice];
          const parts = splitText(line.text);
          for (let p = 0; p < parts.length; p += 1) {
            setStatus(`Generando voces ${done + 1} de ${totalChunks}…`);
            let buffer;
            try {
              buffer = await synthesize(puter, audioContext, character, parts[p]);
            } catch (caught) {
              throw new Error(`Falló la voz de la toma ${i + 1} (${line.voice}) con Puter.js: ${errText(caught)}`);
            }
            done += 1;
            const length = buffer.duration / character.rate;
            items.push({
              voice: line.voice,
              text: parts[p],
              buffer,
              gain: Math.min(4, 0.85 / peakOf(buffer)),
              env: envelopeOf(buffer),
              dramatic: /[!?¡¿]|\.\.\.|…/.test(parts[p]),
              rate: character.rate,
              start: cursor,
              end: cursor + length,
            });
            cursor += length + (p === parts.length - 1 ? LINE_GAP : CHUNK_GAP);
          }
        }
        plan.push({ items, duration: Math.max(MIN_SHOT_SECONDS, cursor + SHOT_PAD), start: 0 });
      }
      let accumulated = 0;
      plan.forEach((shot) => { shot.start = accumulated; accumulated += shot.duration; });
      const total = accumulated;

      // 2) Fotos y capas de dibujo.
      setStatus('Preparando fotos…');
      const images = await Promise.all(shots.map((shot) => new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error(`No se pudo abrir la foto de la toma ${shot.id}.`));
        image.src = shot.preview;
      })));

      setStatus('Analizando rostros y poses para animar los personajes…');
      let vision = null;
      const tracking = images.map(() => ({ face: null, pose: null }));
      try {
        vision = await loadCharacterVision();
        images.forEach((image, index) => {
          const faceResult = vision.face.detect(image);
          const poseResult = vision.pose.detect(image);
          tracking[index] = {
            face: faceResult.faceLandmarks?.[0] || null,
            pose: poseResult.landmarks?.[0] || null,
          };
        });
      } catch (visionError) {
        console.warn('El análisis facial/corporal no estuvo disponible; se usará la animación básica.', visionError);
      }

      const canvas = canvasRef.current;
      const w = canvas.width;
      const h = canvas.height;
      const ctx = canvas.getContext('2d');
      const makeLayer = () => { const layer = document.createElement('canvas'); layer.width = w; layer.height = h; return layer; };
      const shotCanvas = makeLayer();
      const fgCanvas = makeLayer();
      const maskCanvas = makeLayer();
      const shotCtx = shotCanvas.getContext('2d');
      const fgCtx = fgCanvas.getContext('2d');

      // Máscara de primer plano: centro opaco, bordes transparentes (da la sensación de profundidad).
      const maskCtx = maskCanvas.getContext('2d');
      const mask = maskCtx.createRadialGradient(w / 2, h * 0.48, Math.min(w, h) * 0.12, w / 2, h * 0.48, Math.max(w, h) * 0.5);
      mask.addColorStop(0, 'rgba(0,0,0,1)');
      mask.addColorStop(0.6, 'rgba(0,0,0,0.85)');
      mask.addColorStop(1, 'rgba(0,0,0,0)');
      maskCtx.fillStyle = mask;
      maskCtx.fillRect(0, 0, w, h);

      // Grano de película, viñeta y corrección de color.
      const grain = document.createElement('canvas');
      grain.width = 192;
      grain.height = 192;
      const grainCtx = grain.getContext('2d');
      const grainData = grainCtx.createImageData(192, 192);
      for (let k = 0; k < grainData.data.length; k += 4) {
        const value = Math.random() * 255;
        grainData.data[k] = value;
        grainData.data[k + 1] = value;
        grainData.data[k + 2] = value;
        grainData.data[k + 3] = 255;
      }
      grainCtx.putImageData(grainData, 0, 0);
      const grainPattern = ctx.createPattern(grain, 'repeat');
      const vignette = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
      vignette.addColorStop(0, 'rgba(0,0,0,0)');
      vignette.addColorStop(1, 'rgba(0,0,0,0.55)');
      const grade = ctx.createLinearGradient(0, 0, 0, h);
      grade.addColorStop(0, 'rgb(70,120,160)');
      grade.addColorStop(1, 'rgb(255,160,90)');

      // 3) Una toma con movimiento 2.5D: fondo lento + primer plano más rápido (parallax).
      // Cámara estilo fruti-novela: empuje dramático hacia la cara, "crash zoom" en las frases fuertes
      // y la imagen respira con la fuerza de la voz.
      // "kick" = zoom extra al entrar una toma; "shakeBoost" = sacudida extra en el corte.
      const renderShot = (index, local, t, kick = 0, shakeBoost = 0) => {
        const shot = plan[index];
        const image = images[index];
        const progress = Math.min(1, Math.max(0, local / shot.duration));
        const e = easeInOutCubic(progress);
        const k = e - 0.5;
        const anchorY = vertical ? 0.22 : 0.34;

        // Línea que se está diciendo ahora y cómo cambia el encuadre entre líneas.
        let prevTarget = 0;
        let target = 0;
        let since = 0;
        let cur = null;
        shot.items.forEach((item, j) => {
          if (local >= item.start) {
            prevTarget = target;
            target = (j % 2 === 0 ? 0.1 : 0.02) + (item.dramatic ? 0.08 : 0);
            since = local - item.start;
            cur = item;
          }
        });
        const grow = 1 - Math.exp(-since * 12);
        const step = cur ? prevTarget + (target - prevTarget) * grow : 0;
        const dramatic = Boolean(cur && cur.dramatic);
        const punch = cur ? (dramatic ? 0.16 : 0.05) * Math.exp(-since * (dramatic ? 7 : 9)) : 0;
        const tilt = dramatic ? 0.025 * grow + 0.03 * Math.sin(since * 20) * Math.exp(-since * 5) : 0;

        // Voz a movimiento: la imagen respira con lo que se dice.
        let talk = 0;
        if (cur && local <= cur.end) {
          const at = Math.floor((local - cur.start) * cur.rate * 60);
          talk = cur.env[Math.min(cur.env.length - 1, Math.max(0, at))] || 0;
        }

        let zoomBase = 1.14;
        let baseX = 0;
        let baseY = 0;
        let rotation = 0;
        switch (index % 3) {
          case 0: // empuje dramático hacia la cara
            zoomBase = 1.12 + 0.2 * e;
            baseX = 0.012 * w * k;
            break;
          case 1: // revelación: empieza cerca y se abre
            zoomBase = 1.32 - 0.16 * e;
            baseX = -0.012 * w * k;
            baseY = 0.008 * h * k;
            break;
          default: // empuje con inclinación lenta
            zoomBase = 1.14 + 0.16 * e;
            baseX = 0.02 * w * k;
            rotation = 0.02 * k;
            break;
        }
        const extra = step + punch + kick;
        const zoomBack = zoomBase + extra + talk * 0.01;
        const zoomFront = zoomBase * 1.08 + extra * 1.5 + talk * 0.03;
        rotation += tilt;
        const frontX = baseX * 2;
        const unit = w / 720;
        const bob = -talk * 4 * unit;
        const walk = Math.sin(t * 5.2 + index * 0.8) * (0.0025 * h);\n        const frontY = baseY * 2 + bob * 1.6 + walk;
        const amount = (1.2 + shakeBoost * 6) * unit;
        const shakeX = (Math.sin(t * 2.3) * 1.2 + Math.sin(t * 5.1) * 0.6 + Math.sin(t * 47) * shakeBoost) * amount;
        const shakeY = (Math.cos(t * 1.9) * 1.0 + Math.sin(t * 4.3) * 0.5 + Math.cos(t * 53) * shakeBoost) * amount + bob;

        shotCtx.globalAlpha = 1;
        shotCtx.fillStyle = '#000';
        shotCtx.fillRect(0, 0, w, h);
        drawCover(shotCtx, image, w, h, zoomBack, baseX + shakeX, baseY + shakeY, rotation, anchorY);

        fgCtx.globalCompositeOperation = 'source-over';
        fgCtx.clearRect(0, 0, w, h);
        drawCover(fgCtx, image, w, h, zoomFront, frontX + shakeX, frontY + shakeY, rotation * 1.3, anchorY);
        fgCtx.globalCompositeOperation = 'destination-in';
        fgCtx.drawImage(maskCanvas, 0, 0);
        fgCtx.globalCompositeOperation = 'source-over';
        shotCtx.drawImage(fgCanvas, 0, 0);\n        if (cur && local >= cur.start && local <= cur.end) {\n          drawCharacterMotion(shotCtx, image, w, h, local - cur.start, talk, vertical, tracking[index], zoomFront, frontX + shakeX, frontY + shakeY, anchorY);\n        }
      };

      const renderFrame = (t) => {
        let index = plan.findIndex((shot) => t < shot.start + shot.duration);
        if (index < 0) index = plan.length - 1;
        const shot = plan[index];
        const local = Math.min(shot.duration, Math.max(0, t - shot.start));

        ctx.globalAlpha = 1;
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, w, h);
        let flash = 0;
        if (index > 0 && local < TRANSITION) {
          // Corte rápido: la toma nueva entra con golpe de zoom, sacudida y destello.
          const amount = 1 - local / TRANSITION;
          renderShot(index - 1, plan[index - 1].duration, t);
          ctx.drawImage(shotCanvas, 0, 0);
          renderShot(index, local, t, amount * amount * 0.18, amount);
          ctx.globalAlpha = Math.min(1, local / (TRANSITION * 0.6));
          ctx.drawImage(shotCanvas, 0, 0);
          ctx.globalAlpha = 1;
          flash = amount * 0.4;
        } else {
          renderShot(index, local, t);
          ctx.drawImage(shotCanvas, 0, 0);
        }

        ctx.save();
        ctx.globalCompositeOperation = 'soft-light';
        ctx.globalAlpha = 0.3;
        ctx.fillStyle = grade;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
        ctx.fillStyle = vignette;
        ctx.fillRect(0, 0, w, h);
        if (grainPattern) {
          ctx.save();
          ctx.globalAlpha = 0.05;
          ctx.translate(Math.random() * 192, Math.random() * 192);
          ctx.fillStyle = grainPattern;
          ctx.fillRect(-192, -192, w + 192, h + 192);
          ctx.restore();
        }

        if (flash > 0) {
          ctx.fillStyle = `rgba(255,255,255,${flash})`;
          ctx.fillRect(0, 0, w, h);
        }

        let current = null;
        for (const item of shot.items) { if (local >= item.start - 0.05) current = item; }
        if (current && current.dramatic) {
          // Frase fuerte: los bordes se oscurecen un momento para dar tensión.
          ctx.save();
          ctx.globalAlpha = Math.exp(-(local - current.start) * 2.5) * 0.9;
          ctx.fillStyle = vignette;
          ctx.fillRect(0, 0, w, h);
          ctx.restore();
        }
        if (current && local <= current.end + 0.3) {
          const progress = (local - current.start) / Math.max(0.1, current.end - current.start);
          drawCaption(ctx, w, h, current, local - current.start, progress);
        }
      };

      // 4) Grabación: audio y video salen del mismo reloj para que queden sincronizados.
      const canvasStream = canvas.captureStream(FPS);
      const destination = audioContext.createMediaStreamDestination();
      stream = new MediaStream([...canvasStream.getVideoTracks(), ...destination.stream.getAudioTracks()]);
      const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error('Este navegador no permite exportar video. Prueba Chrome o Edge actualizado.');

      const chunks = [];
      recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6000000 });
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      const finished = new Promise((resolve, reject) => {
        recorder.onstop = resolve;
        recorder.onerror = () => reject(new Error('Falló la grabación del video.'));
      });
      recorder.start(250);

      const startTime = audioContext.currentTime + 0.2;
      plan.forEach((shot) => shot.items.forEach((item) => {
        const source = audioContext.createBufferSource();
        source.buffer = item.buffer;
        source.playbackRate.value = item.rate;
        const gain = audioContext.createGain();
        gain.gain.value = item.gain;
        source.connect(gain);
        gain.connect(destination);
        source.start(startTime + shot.start + item.start);
        stopAudio.push(() => { try { source.stop(); } catch { /* ya terminó */ } });
      }));

      let lastSecond = -1;
      await new Promise((resolve, reject) => {
        const tick = () => {
          try {
            const t = audioContext.currentTime - startTime;
            if (t >= total) { renderFrame(total - 0.001); resolve(); return; }
            renderFrame(Math.max(0, t));
            const second = Math.floor(Math.max(0, t));
            if (second !== lastSecond) {
              lastSecond = second;
              setStatus(`Grabando video… ${second} de ${Math.round(total)} s. Deja esta pestaña abierta y la pantalla encendida.`);
            }
            frameId = requestAnimationFrame(tick);
          } catch (caught) {
            reject(caught);
          }
        };
        tick();
      });

      if (recorder.state === 'recording') recorder.stop();
      await finished;
      stream.getTracks().forEach((track) => track.stop());
      canvasStream.getTracks().forEach((track) => track.stop());
      await audioContext.close();
      const blob = new Blob(chunks, { type: mimeType });
      if (!blob.size || !chunks.length) throw new Error('No se pudo crear el archivo de video.');
      setVideoUrl(URL.createObjectURL(blob));
      setStatus(`Video listo: ${count} tomas, ${Math.round(total)} segundos, formato ${format}.`);
    } catch (caught) {
      console.error(caught);
      stopAudio.forEach((stop) => stop());
      if (frameId) cancelAnimationFrame(frameId);
      if (recorder?.state === 'recording') recorder.stop();
      if (stream) stream.getTracks().forEach((track) => track.stop());
      if (audioContext && audioContext.state !== 'closed') audioContext.close();
      setError(errText(caught) || 'No se pudo generar el video.');
      setStatus('');
    } finally {
      if (frameId) cancelAnimationFrame(frameId);
      setBusy(false);
    }
  }

  const parsed = parseScript(script, count);
  const perShot = parsed.shots.map((shotLines, index) => `Toma ${index + 1}: ${shotLines.length}`).join(' · ');

  const box = { background: 'linear-gradient(145deg, rgba(30,27,43,.96), rgba(18,17,27,.98))', border: '1px solid rgba(255,255,255,.10)', borderRadius: 22, padding: 20, marginBottom: 18, boxShadow: '0 14px 38px rgba(0,0,0,.28)' };
  const btn = { background: 'linear-gradient(135deg, #ffdf75, #ff9b69)', color: '#21131a', border: '1px solid rgba(255,255,255,.18)', borderRadius: 999, padding: '13px 21px', fontWeight: 850, cursor: 'pointer', boxShadow: '0 8px 22px rgba(255,151,105,.18)', transition: 'transform .18s ease, filter .18s ease' };
  const mediaStyle = {
    width: '100%',
    maxWidth: vertical ? 380 : '100%',
    aspectRatio: `${canvasWidth} / ${canvasHeight}`,
    margin: '16px auto 0',
    borderRadius: 12,
    background: '#000',
  };

  return (
    <main className="app-shell" style={{ maxWidth: 820, margin: '0 auto', padding: 22, color: '#fff', background: 'radial-gradient(ellipse at 12% 0%, rgba(130,62,125,.28), transparent 38%), radial-gradient(ellipse at 95% 20%, rgba(255,126,96,.16), transparent 32%), #0b0a12', minHeight: '100vh', fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif' }}>\n      <style>{`.app-shell h1{font-size:clamp(30px,6vw,46px);letter-spacing:-1.7px;line-height:1.04;background:linear-gradient(100deg,#fff 15%,#ffd77c 55%,#ff8ea7);-webkit-background-clip:text;background-clip:text;color:transparent;margin-bottom:10px}.app-shell p{line-height:1.55}.app-shell button:hover{filter:brightness(1.08);transform:translateY(-1px)}.app-shell button:disabled{cursor:wait;filter:saturate(.5)}.app-shell textarea{outline:none;transition:border .2s,box-shadow .2s}.app-shell textarea:focus{border-color:#ffb879!important;box-shadow:0 0 0 3px rgba(255,184,121,.13)}.app-shell label{border:1px solid rgba(255,255,255,.08);background:linear-gradient(145deg,#292538,#191722)!important;border-radius:18px!important;box-shadow:0 8px 24px rgba(0,0,0,.2);transition:transform .2s,border-color .2s}.app-shell label:hover{transform:translateY(-2px);border-color:rgba(255,190,130,.5)}.app-shell img{box-shadow:0 5px 18px rgba(0,0,0,.3)}.app-shell video{box-shadow:0 15px 40px rgba(0,0,0,.35)}@media(max-width:560px){.app-shell{padding:15px!important}.app-shell section{padding:16px!important}}`}</style>
      <h1 style={{ marginTop: 0 }}>La Pauta VideoShot</h1>\n      <div style={{display:'inline-flex',alignItems:'center',gap:8,padding:'7px 13px',borderRadius:999,background:'rgba(255,255,255,.07)',border:'1px solid rgba(255,255,255,.1)',color:'#ffd58a',fontSize:12,fontWeight:800,letterSpacing:'.08em',textTransform:'uppercase',marginBottom:8}}>🎬 Fruti novela · Studio</div>
      <p style={{ color: '#b9b6c4' }}>
        Sube una foto por toma, escribe el guion y genera el video con la voz de cada personaje.
      </p>

      <section style={box}>
        <strong>Formato del video</strong>
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          {Object.entries(FORMATS).map(([key, item]) => (
            <button
              key={key}
              type="button"
              disabled={busy}
              onClick={() => updateFormat(key)}
              style={{ ...btn, background: key === format ? '#ffd45c' : '#33313d', color: key === format ? '#111014' : '#fff' }}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div style={{ height: 14 }} />
        <strong>Número de tomas</strong>
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          {ALLOWED_COUNTS.map((n) => (
            <button
              key={n}
              type="button"
              disabled={busy}
              onClick={() => updateCount(n)}
              style={{ ...btn, background: n === count ? '#ffd45c' : '#33313d', color: n === count ? '#111014' : '#fff' }}
            >
              {n} tomas
            </button>
          ))}
        </div>
      </section>

      <section style={box}>
        <strong>Fotos</strong>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12, marginTop: 10 }}>
          {shots.map((shot, index) => (
            <label key={shot.id} style={{ display: 'block', background: 'linear-gradient(145deg,#292538,#191722)', borderRadius: 18, padding: 12, cursor: 'pointer' }}>
              <div style={{ marginBottom: 6, fontWeight: 700 }}>Toma {shot.id}</div>
              {shot.preview ? (
                <img src={shot.preview} alt={`Toma ${shot.id}`} style={{ width: '100%', height: 120, objectFit: 'cover', borderRadius: 8 }} />
              ) : (
                <div style={{ height: 120, display: 'grid', placeItems: 'center', border: '2px dashed #4a4757', borderRadius: 8, color: '#8b879a' }}>
                  Elegir foto
                </div>
              )}
              <input
                type="file"
                accept="image/*"
                disabled={busy}
                style={{ display: 'none' }}
                onChange={(event) => { setImage(index, event.target.files?.[0]); event.target.value = ''; }}
              />
            </label>
          ))}
        </div>
      </section>

      <section style={box}>
        <strong>Guion</strong>
        <p style={{ color: '#b9b6c4', margin: '6px 0' }}>
          Escribe varias líneas por toma. Usa encabezados TOMA 1, TOMA 2, etc.; sin encabezados, las líneas se reparten entre las tomas. Personajes: RUBEN, LUISA, ALVARO, PLATANO.
        </p>
        <textarea
          value={script}
          disabled={busy}
          onChange={(event) => updateScript(event.target.value)}
          rows={Math.max(8, count * 3)}
          placeholder={'TOMA 1\nRUBEN: Hola, bienvenidos.\nLUISA: Hoy vamos a probar algo nuevo.\n\nTOMA 2\nALVARO: Empecemos.'}
          style={{ width: '100%', boxSizing: 'border-box', background: '#111014', color: '#fff', border: '1px solid #33313d', borderRadius: 14, padding: 14, fontFamily: 'inherit', fontSize: 15, lineHeight: 1.55 }}
        />
        <div style={{ color: parsed.error ? '#ff6f9c' : '#83d67a', marginTop: 6 }}>
          {parsed.error || `${parsed.total} líneas válidas · ${perShot}`}
        </div>
      </section>

      <button type="button" onClick={createVideo} disabled={busy} style={{ ...btn, opacity: busy ? 0.6 : 1, width: '100%', fontSize: 16 }}>
        {busy ? 'Generando…' : 'Generar video'}
      </button>

      {status && <p style={{ color: '#83d67a' }}>{status}</p>}
      {error && <p style={{ color: '#ff6f9c' }}>{error}</p>}

      <canvas
        ref={canvasRef}
        width={canvasWidth}
        height={canvasHeight}
        style={{ ...mediaStyle, display: busy ? 'block' : 'none' }}
      />

      {videoUrl && (
        <section style={{ ...box, marginTop: 16 }}>
          <video src={videoUrl} controls playsInline style={{ ...mediaStyle, marginTop: 0, display: 'block' }} />
          <a
            href={videoUrl}
            download={`la-pauta-videoshot-${format.replace(':', 'x')}.webm`}
            style={{ ...btn, display: 'inline-block', marginTop: 12, textDecoration: 'none' }}
          >
            Descargar video
          </a>
        </section>
      )}
    </main>
  );
}

export default App;

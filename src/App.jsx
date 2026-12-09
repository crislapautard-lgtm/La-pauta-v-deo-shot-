import { useEffect, useRef, useState } from 'react';
import { strToU8, zipSync } from 'fflate';

const FORMATS = {
  '9:16': { label: '9:16 vertical', width: 720, height: 1280 },
  '16:9': { label: '16:9 horizontal', width: 1280, height: 720 },
};
const ALLOWED_COUNTS = [2, 3, 6];
const MIN_SHOT_SECONDS = 2.5;
const LINE_GAP = 0.15;
const CHUNK_GAP = 0.05;
const SHOT_PAD = 0.2;
const TRANSITION = 0.65;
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

const DIALOGUE = /^\s*\[?\s*([\p{L}][\p{L}0-9 _-]{0,29})\s*\]?\s*:\s*(.+)$/iu;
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

  const invalid = (row) => `La línea ${row.n} debe empezar con el nombre de un personaje seguido de dos puntos (ejemplo: MI PERSONAJE: Hola).`;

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
  const color = CHARACTERS[item.voice]?.color || ['#ff9a42','#ff6f9c','#83d67a','#ffd45c','#78c8ff','#c69bff'][Array.from(item.voice).reduce((a,c)=>a+c.charCodeAt(0),0)%6];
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
  ctx.fillStyle = 'rgba(25, 15, 17, 0.66)';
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
      if (wordIndex === current) ctx.fillStyle = '#FFE34D';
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
      const [face, pose, segmenter] = await Promise.all([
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
        vision.ImageSegmenter.createFromOptions(files, {
          baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite' },
          runningMode: 'IMAGE',
          outputCategoryMask: true,
          outputConfidenceMasks: false,
        }),
      ]);
      return { face, pose, segmenter };
    })().catch((error) => {
      visionPromise = null;
      throw error;
    });
  }
  return visionPromise;
}

// Separa el personaje del fondo y conserva las dimensiones para alinear la pose.
function makeForegroundLayer(image, segmenter) {
  const result = segmenter.segment(image);
  const mask = result.categoryMask;
  if (!mask) throw new Error('El modelo no devolvió una máscara de personaje.');
  const labels = mask.getAsUint8Array();
  const maskWidth = mask.width;
  const maskHeight = mask.height;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  for (let y = 0; y < canvas.height; y += 1) {
    const my = Math.min(maskHeight - 1, Math.floor((y / canvas.height) * maskHeight));
    for (let x = 0; x < canvas.width; x += 1) {
      const mx = Math.min(maskWidth - 1, Math.floor((x / canvas.width) * maskWidth));
      const label = labels[my * maskWidth + mx];
      pixels.data[(y * canvas.width + x) * 4 + 3] = label === 0 ? 0 : 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  result.close?.();
  return canvas;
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



function drawWarpedCharacter(ctx, image, w, h, t, tracking, zoom, dx, dy, anchorY) {
  const pose = tracking?.pose;
  if (!pose || pose.length < 29) {
    drawCover(ctx, image, w, h, zoom, dx, dy, 0, anchorY);
    return false;
  }
  const base = Math.max(w / image.width, h / image.height);
  const iw = image.width * base;
  const ih = image.height * base;
  const ax = w / 2;
  const ay = h * anchorY;
  const map = (x, y) => ({
    x: ax + dx + zoom * ((w - iw) / 2 - ax + x * iw),
    y: ay + dy + zoom * ((h - ih) / 2 - ay + y * ih),
  });

  // Desplazamientos de articulaciones: se deforman píxeles de la foto original.
  // No se dibujan brazos, piernas ni cuerpos nuevos.
  // Ciclo corporal continuo: balanceo al hablar y pasos alternos suaves.
  // Los puntos siguen las articulaciones detectadas en la foto original.
  const phase = t * 5.2;
  const stride = Math.sin(phase);
  const breath = Math.sin(t * 2.1);
  const joints = [
    // Animación corporal moderada para evitar que la cara y el torso se retuerzan.
    { i: 11, x: -stride * w * 0.004, y: breath * h * 0.005, r: 0.18 },
    { i: 12, x: -stride * w * 0.004, y: breath * h * 0.005, r: 0.18 },
    { i: 23, x: stride * w * 0.005, y: -breath * h * 0.004, r: 0.17 },
    { i: 24, x: stride * w * 0.005, y: -breath * h * 0.004, r: 0.17 },
    // Balanceo de brazos y manos: solo si las articulaciones se ven en la foto.
    { i: 13, x: -stride * w * 0.018, y: Math.cos(phase) * h * 0.014, r: 0.13 },
    { i: 15, x: -stride * w * 0.042, y: Math.cos(phase + 0.45) * h * 0.032, r: 0.11 },
    { i: 14, x: stride * w * 0.018, y: Math.cos(phase + Math.PI) * h * 0.014, r: 0.13 },
    { i: 16, x: stride * w * 0.042, y: Math.cos(phase + Math.PI + 0.45) * h * 0.032, r: 0.11 },
    // Pasos pequeños: solo se activan si rodillas y tobillos fueron detectados.
    { i: 25, x: -stride * w * 0.012, y: Math.max(0, stride) * h * 0.018, r: 0.10 },
    { i: 27, x: -stride * w * 0.022, y: Math.max(0, stride) * h * 0.025, r: 0.08 },
    { i: 26, x: stride * w * 0.012, y: Math.max(0, -stride) * h * 0.018, r: 0.10 },
    { i: 28, x: stride * w * 0.022, y: Math.max(0, -stride) * h * 0.025, r: 0.08 },
  ].filter((joint) => pose[joint.i] && (pose[joint.i].visibility == null || pose[joint.i].visibility > 0.45));

  const cols = 14;
  const rows = 20;
  const points = [];
  for (let y = 0; y <= rows; y += 1) {
    for (let x = 0; x <= cols; x += 1) {
      const sx = (x / cols) * image.width;
      const sy = (y / rows) * image.height;
      const nx = sx / image.width;
      const ny = sy / image.height;
      let moveX = 0;
      let moveY = 0;
      let totalWeight = 0;
      joints.forEach((joint) => {
        const landmark = pose[joint.i];
        const ddx = (nx - landmark.x) * iw;
        const ddy = (ny - landmark.y) * ih;
        const radius = Math.max(w, h) * joint.r;
        const weight = Math.exp(-(ddx * ddx + ddy * ddy) / (2 * radius * radius));
        moveX += joint.x * weight;
        moveY += joint.y * weight;
        totalWeight += weight;
      });
      const damp = Math.min(1, totalWeight);
      const dest = map(nx, ny);
      points.push({ sx, sy, dx: dest.x + moveX * damp, dy: dest.y + moveY * damp });
    }
  }

  const triangle = (a, b, c) => {
    const x0 = a.sx, y0 = a.sy, x1 = b.sx, y1 = b.sy, x2 = c.sx, y2 = c.sy;
    const X0 = a.dx, Y0 = a.dy, X1 = b.dx, Y1 = b.dy, X2 = c.dx, Y2 = c.dy;
    const det = x0 * (y1 - y2) + x1 * (y2 - y0) + x2 * (y0 - y1);
    if (Math.abs(det) < 0.001) return;
    const aa = (X0 * (y1-y2) + X1 * (y2-y0) + X2 * (y0-y1)) / det;
    const cc = (X0 * (x2-x1) + X1 * (x0-x2) + X2 * (x1-x0)) / det;
    const ee = (X0 * (x1*y2-x2*y1) + X1 * (x2*y0-x0*y2) + X2 * (x0*y1-x1*y0)) / det;
    const bb = (Y0 * (y1-y2) + Y1 * (y2-y0) + Y2 * (y0-y1)) / det;
    const dd = (Y0 * (x2-x1) + Y1 * (x0-x2) + Y2 * (x1-x0)) / det;
    const ff = (Y0 * (x1*y2-x2*y1) + Y1 * (x2*y0-x0*y2) + Y2 * (x0*y1-x1*y0)) / det;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(X0, Y0);
    ctx.lineTo(X1, Y1);
    ctx.lineTo(X2, Y2);
    ctx.closePath();
    ctx.clip();
    ctx.setTransform(aa, bb, cc, dd, ee, ff);
    ctx.drawImage(image, 0, 0);
    ctx.restore();
  };

  ctx.save();
  ctx.globalAlpha = 1;
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const a = points[y * (cols + 1) + x];
      const b = points[y * (cols + 1) + x + 1];
      const c = points[(y + 1) * (cols + 1) + x];
      const d = points[(y + 1) * (cols + 1) + x + 1];
      triangle(a, b, c);
      triangle(b, d, c);
    }
  }
  ctx.restore();
  return true;
}

function drawCharacterMotion(ctx, image, w, h, t, talk, vertical, tracking, zoom, dx, dy, anchorY) {
  const face = tracking?.face;
  if (!face) return;
  const unit = Math.min(w, h) / 720;
  const project = (index) => projectTrackedPoint(face[index], image, w, h, zoom, dx, dy, anchorY);
  const left = project(61);
  const right = project(291);
  const upper = project(13);
  const lower = project(14);
  if (!left || !right || !upper || !lower) return;

  // Ajuste pequeño y centrado dentro de los labios detectados.
  const cx = (left.x + right.x) / 2;
  const cy = (upper.y + lower.y) / 2;
  const rx = Math.max(2 * unit, Math.hypot(right.x - left.x, right.y - left.y) * 0.22);
  const baseRy = Math.max(1.1 * unit, Math.hypot(lower.x - upper.x, lower.y - upper.y) * 0.48);
  const audio = Math.max(0, Math.min(1, talk));
  const syllable = 0.25 + 0.75 * Math.abs(Math.sin(t * 10.5));
  const ry = Math.min(rx * 0.32, baseRy + audio * rx * 0.12 * syllable);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(Math.atan2(right.y - left.y, right.x - left.x));
  ctx.fillStyle = 'rgba(38, 8, 15, 0.82)';
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(120, 48, 58, 0.5)';
  ctx.lineWidth = 0.8 * unit;
  ctx.stroke();
  ctx.restore();

  // Parpadeo discreto sobre los ojos detectados.
  const phase = t % 4.3;
  const blink = phase > 4.08 ? Math.sin(((phase - 4.08) / 0.22) * Math.PI) : 0;
  if (blink > 0.05) {
    [[159,145],[386,374]].forEach(([top,bottom]) => {
      const p = project(top);
      const q = project(bottom);
      if (!p || !q) return;
      const x = (p.x + q.x) / 2;
      const y = (p.y + q.y) / 2;
      ctx.save();
      ctx.strokeStyle = 'rgba(45, 25, 25, 0.75)';
      ctx.lineWidth = 1.6 * unit;
      ctx.beginPath();
      ctx.moveTo(x - 5 * unit, y);
      ctx.quadraticCurveTo(x, y + blink * 3 * unit, x + 5 * unit, y);
      ctx.stroke();
      ctx.restore();
    });
  }
}


function drawLiveFace(ctx, image, w, h, t, audioLevel, tracking, zoom, dx, dy, anchorY, romantic = false) {
  const face = tracking?.face;
  if (!face) return;
  const unit = Math.min(w, h) / 720;
  const point = (index) => projectTrackedPoint(face[index], image, w, h, zoom, dx, dy, anchorY);
  const left = point(61), right = point(291), upper = point(13), lower = point(14);
  if (!left || !right || !upper || !lower) return;
  const cx = (left.x + right.x) / 2;
  const cy = (upper.y + lower.y) / 2;
  // Apertura más visible y ligada al volumen de la voz, con pulsos rápidos
  // para que se note el habla incluso cuando el audio está comprimido.
  const mouthWidth = Math.max(3.2 * unit, Math.hypot(right.x - left.x, right.y - left.y) * 0.22);
  const level = Math.max(0, Math.min(1, audioLevel * 5.2));
  const syllable = 0.18 + 0.82 * Math.abs(Math.sin(t * 15.5));
  const mouthHeight = Math.max(1.8 * unit, mouthWidth * (0.075 + level * 0.38 * syllable));
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(Math.atan2(right.y - left.y, right.x - left.x));
  ctx.fillStyle = 'rgba(34, 3, 12, 0.97)';
  ctx.beginPath();
  ctx.ellipse(0, 0, mouthWidth, mouthHeight, 0, 0, Math.PI * 2);
  ctx.fill();
  // Interior rojizo y destello de dientes cuando la boca se abre bastante.
  if (mouthHeight > mouthWidth * 0.13) {
    ctx.fillStyle = 'rgba(176, 42, 62, 0.88)';
    ctx.beginPath();
    ctx.ellipse(0, mouthHeight * 0.30, mouthWidth * 0.68, mouthHeight * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 235, 222, 0.9)';
    ctx.beginPath();
    ctx.ellipse(0, -mouthHeight * 0.38, mouthWidth * 0.53, Math.max(unit, mouthHeight * 0.18), 0, Math.PI, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255, 185, 165, 0.9)';
  ctx.lineWidth = Math.max(1, 1.5 * unit);
  ctx.stroke();
  ctx.restore();

  if (romantic) {
    // Expresión romántica ligera para la primera toma: sonrisa y pequeños corazones.
    const smileY = Math.max(upper.y, lower.y) + mouthWidth * 0.45;
    ctx.save();
    ctx.strokeStyle = 'rgba(112, 35, 43, 0.9)';
    ctx.lineWidth = Math.max(1.4, 2.2 * unit);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - mouthWidth * 0.82, smileY);
    ctx.quadraticCurveTo(cx, smileY + mouthWidth * 0.38, cx + mouthWidth * 0.82, smileY);
    ctx.stroke();
    const float = Math.sin(t * 1.8) * 3 * unit;
    ctx.font = `${Math.max(12, 22 * unit)}px system-ui, sans-serif`;
    ctx.globalAlpha = 0.72;
    ctx.fillText('♥', cx + mouthWidth * 1.25, cy - mouthWidth * 0.9 + float);
    ctx.fillText('♥', cx - mouthWidth * 1.5, cy - mouthWidth * 1.2 - float);
    ctx.restore();
  }

  // Parpadeo suave aproximadamente cada 2.5 segundos.
  const phase = (t + 0.35) % 2.55;
  const blink = phase > 2.38 ? Math.sin(((phase - 2.38) / 0.17) * Math.PI) : 0;
  if (blink > 0.04) {
    [[159,145],[386,374]].forEach(([top,bottom]) => {
      const a = point(top), b = point(bottom);
      if (!a || !b) return;
      ctx.save();
      ctx.strokeStyle = 'rgba(70, 28, 30, 0.88)';
      ctx.lineWidth = Math.max(1.2, 2.1 * unit);
      ctx.beginPath();
      ctx.moveTo(a.x, (a.y + b.y) / 2);
      ctx.quadraticCurveTo((a.x + b.x) / 2, (a.y + b.y) / 2 + blink * 3 * unit, b.x, (a.y + b.y) / 2);
      ctx.stroke();
      ctx.restore();
    });
  }
}


function audioBufferToWavBlob(buffer) {
  const channels = Math.min(2, buffer.numberOfChannels);
  const frames = buffer.length;
  const bytesPerSample = 2;
  const dataSize = frames * channels * bytesPerSample;
  const output = new ArrayBuffer(44 + dataSize);
  const view = new DataView(output);
  const writeText = (offset, value) => {
    for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i));
  };
  writeText(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeText(8, 'WAVE');
  writeText(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * channels * bytesPerSample, true);
  view.setUint16(32, channels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeText(36, 'data');
  view.setUint32(40, dataSize, true);
  let offset = 44;
  for (let i = 0; i < frames; i += 1) {
    for (let channel = 0; channel < channels; channel += 1) {
      const sample = Math.max(-1, Math.min(1, buffer.getChannelData(channel)[i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([output], { type: 'audio/wav' });
}

function App() {
  const [count, setCount] = useState(3);
  const [format, setFormat] = useState('9:16');
  const [shots, setShots] = useState(() => emptyShots(3));
  const [characterList, setCharacterList] = useState([{ id: 1, name: '' }]);
  const [nextCharacterId, setNextCharacterId] = useState(2);
  const [characterPhotos, setCharacterPhotos] = useState({});
  const [script, setScript] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [audioUrl, setAudioUrl] = useState('');
  const [productionData, setProductionData] = useState(null);
  const [packBusy, setPackBusy] = useState(false);
  const [viggleWorkerUrl, setViggleWorkerUrl] = useState('');
  const [viggleAccessToken, setViggleAccessToken] = useState('');
  const [viggleMotionFile, setViggleMotionFile] = useState(null);
  const [viggleBusy, setViggleBusy] = useState(false);
  const [viggleProgress, setViggleProgress] = useState('');
  const [viggleResults, setViggleResults] = useState([]);
  const [videoExtension, setVideoExtension] = useState('webm');
  const canvasRef = useRef(null);

  const { width: canvasWidth, height: canvasHeight } = FORMATS[format];
  const vertical = canvasHeight > canvasWidth;

  useEffect(() => () => {
    shots.forEach((shot) => shot.preview && URL.revokeObjectURL(shot.preview));
    Object.values(characterPhotos).forEach((photo) => photo.preview && URL.revokeObjectURL(photo.preview));
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    if (audioUrl) URL.revokeObjectURL(audioUrl);
  // Keep the URLs owned by this component and release them on unmount.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function clearVideo() {
    setVideoUrl((old) => { if (old) URL.revokeObjectURL(old); return ''; });
    setAudioUrl((old) => { if (old) URL.revokeObjectURL(old); return ''; });
    setProductionData(null);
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

    // Crea automáticamente una tarjeta por cada nombre que aparezca hablando
    // en el guion. Así el usuario solo tiene que subir la foto, sin registrar
    // el mismo nombre manualmente en dos lugares.
    const detectedNames = [];
    value.split(/\r?\n/).forEach((raw) => {
      const match = raw.trim().match(DIALOGUE);
      if (!match) return;
      const name = normalizeName(match[1].trim());
      if (name && !detectedNames.includes(name)) detectedNames.push(name);
    });

    setCharacterList((current) => {
      const existing = new Set(current.map((person) => normalizeName(person.name.trim())).filter(Boolean));
      const missing = detectedNames.filter((name) => !existing.has(name));
      if (!missing.length) return current;
      const additions = missing.map((name, index) => ({ id: nextCharacterId + index, name }));
      setNextCharacterId((id) => id + additions.length);
      return [...current, ...additions];
    });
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

  function setCharacterImage(name, file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) { setError('Elige una imagen válida para el personaje.'); return; }
    const preview = URL.createObjectURL(file);
    setCharacterPhotos((old) => {
      if (old[name]?.preview) URL.revokeObjectURL(old[name].preview);
      return { ...old, [name]: { file, preview } };
    });
    clearVideo();
  }

  async function exportAiProductionPack() {
    if (!productionData || packBusy) return;
    setPackBusy(true);
    setStatus('Preparando imágenes, diálogos y audios para el motor de IA…');
    try {
      const files = {};
      const manifest = {
        app: 'La Pauta VideoShot',
        version: 1,
        format: productionData.format,
        fps: 24,
        note: 'Cada clip corresponde a una intervención de un personaje. Usa la imagen indicada como referencia y conserva el diseño del personaje.',
        characters: {},
        scenes: [],
      };
      const extensionOf = (file) => {
        const fromName = file.name?.match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toLowerCase();
        if (fromName) return fromName;
        if (file.type === 'image/png') return 'png';
        if (file.type === 'image/webp') return 'webp';
        return 'jpg';
      };
      const safeName = (value) => String(value || 'personaje').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '') || 'personaje';

      for (const [name, photo] of Object.entries(productionData.characterPhotos)) {
        if (!photo?.file) continue;
        const ext = extensionOf(photo.file);
        const path = `personajes/${safeName(name)}.${ext}`;
        files[path] = new Uint8Array(await photo.file.arrayBuffer());
        manifest.characters[name] = path;
      }

      for (let shotIndex = 0; shotIndex < productionData.plan.length; shotIndex += 1) {
        const shot = productionData.plan[shotIndex];
        const sceneNumber = String(shotIndex + 1).padStart(2, '0');
        const scene = { scene: shotIndex + 1, clips: [] };
        const scenePhoto = productionData.shots[shotIndex]?.image;
        if (scenePhoto) {
          const ext = extensionOf(scenePhoto);
          const path = `escenas/escena-${sceneNumber}/referencia.${ext}`;
          files[path] = new Uint8Array(await scenePhoto.arrayBuffer());
          scene.reference = path;
        }
        for (let clipIndex = 0; clipIndex < shot.items.length; clipIndex += 1) {
          const item = shot.items[clipIndex];
          const clipNumber = String(clipIndex + 1).padStart(3, '0');
          const audioPath = `escenas/escena-${sceneNumber}/audio/clip-${clipNumber}.wav`;
          const wav = audioBufferToWavBlob(item.buffer);
          files[audioPath] = new Uint8Array(await wav.arrayBuffer());
          const dialogue = String(item.text || '');
          const mood = /[!?¡¿]/.test(dialogue) || /por qué|qué\?|cómo\?|dónde\?/i.test(dialogue)
            ? 'The character reacts with a clear expressive face, eyebrows and head movement, then speaks with visible natural mouth motion.'
            : /jaja|ríe|😂|🤣/i.test(dialogue)
              ? 'The character laughs naturally, shoulders and upper body bounce subtly, hands react playfully, mouth opens and closes.'
              : /no!|basta|vete|maldito|odio|cállate|mentira/i.test(dialogue)
                ? 'The character speaks emphatically with a firm expression, decisive hand gestures and a brief forward body movement.'
                : /hola|buenos días|buenas|ven|mira/i.test(dialogue)
                  ? 'The character greets warmly, raises one hand, makes a small welcoming gesture and speaks with clear mouth movement.'
                  : 'The character speaks naturally, moves both hands in expressive conversational gestures, shifts weight slightly and makes small head movements.';
          const imageToVideoPrompt = [
            'Create a high-quality cinematic 3D animated fruit-character scene, vertical 9:16.',
            'Use the uploaded reference image as the exact identity and appearance guide. Preserve the same fruit species, face, eyes, mouth, colors, clothing, body proportions and accessories. Do not redesign or replace the character.',
            mood,
            'Show visible full upper-body acting: shoulders, elbows, forearms and hands move in a coordinated natural way; clear readable gestures timed to the spoken line; subtle breathing and body weight shifts; natural blinking and eye focus.',
            'The character remains in the same scene and environment, with coherent anatomy and smooth continuous motion. Keep the face unobstructed and centered enough to read the expression.',
            'Camera: stable medium shot, gentle cinematic depth, no random zoom, no jump cuts, no scene changes.',
            'Spoken dialogue in Spanish: ' + dialogue,
            'The character is the speaker; animate the mouth as if delivering this exact Spanish line.'
          ].join(' ');
          const negativePrompt = 'static photograph, frozen pose, slideshow, still image, random zoom, camera-only movement, scene cut, character morphing, different fruit, face replacement, extra limbs, extra fingers, broken hands, deformed mouth, floating objects, flicker, jitter, text, subtitles, watermark, low resolution.';
          const promptPath = `escenas/escena-${sceneNumber}/prompts/clip-${clipNumber}.txt`;
          files[promptPath] = strToU8('IMAGE-TO-VIDEO PROMPT\\n\\n' + imageToVideoPrompt + '\\n\\nNEGATIVE PROMPT\\n\\n' + negativePrompt);
          scene.clips.push({
            speaker: item.voice,
            text: dialogue,
            audio: audioPath,
            characterImage: manifest.characters[item.voice] || null,
            prompt: promptPath,
            imageToVideoPrompt,
            negativePrompt,
            startSeconds: Number(item.start.toFixed(3)),
            endSeconds: Number(item.end.toFixed(3)),
            durationSeconds: Number((item.end - item.start).toFixed(3)),
            playbackRate: item.rate,
            actingDirection: mood,
          });
        }
        manifest.scenes.push(scene);
      }

      files['proyecto.json'] = strToU8(JSON.stringify(manifest, null, 2));
      files['LEEME.txt'] = strToU8(
        'LA PAUTA VIDEOSHOT - PAQUETE DE ESCENAS PARA IA\n\n' +
        'Incluye fotos originales, un WAV por intervención, guion con tiempos y prompts cinematográficos individuales.\n' +
        'Cada prompt pide conservar la identidad del personaje y mostrar gestos de manos, brazos, rostro y postura; evita depender solo del zoom.\n' +
        'VIGGLE AI (recomendado para transferir movimientos de cuerpo completo): https://viggle.ai/\n' +
        'En Viggle, abre Mix/Motion Transfer, sube la foto del personaje y un video de referencia donde se vean claramente brazos, piernas y caminata. Elige el personaje y genera el clip. Para cada personaje/toma repite el proceso con su foto y el movimiento adecuado.\n' +
        'Descarga el MP4 de Viggle. Después sincroniza labios con el WAV de la intervención si hace falta y monta los clips en orden. La sincronización facial puede modificar parte del movimiento: revisa cada resultado.\n' +
        'Viggle API para una futura integración automática: https://viggle.ai/developers (requiere cuenta, clave API y créditos; nunca pegues la clave en esta app pública).\n' +
        'Alternativa experimental: MediaForge en Google Colab: https://colab.research.google.com/github/bigmo6286/mediaforge/blob/main/colab/MediaForge_FreeGPU.ipynb\n' +
        'IMPORTANTE: este ZIP prepara los recursos; no ejecuta Viggle ni monta automáticamente el video final. Viggle ofrece uso gratuito limitado sujeto a sus condiciones y límites.\n'
      );
      const zipped = zipSync(files, { level: 0 });
      const url = URL.createObjectURL(new Blob([zipped], { type: 'application/zip' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'la-pauta-videoshot-paquete-ia.zip';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
      setStatus('Paquete IA descargado: contiene fotos, WAV por intervención y guion con tiempos.');
    } catch (caught) {
      console.error(caught);
      setError('No se pudo preparar el paquete IA: ' + errText(caught));
      setStatus('');
    } finally {
      setPackBusy(false);
    }
  }

  async function animateWithViggle() {
    if (!productionData || viggleBusy) return;
    const base = viggleWorkerUrl.trim().replace(/\/$/, '');
    const token = viggleAccessToken.trim();
    if (!/^https:\/\//i.test(base)) { setError('Pega primero la URL HTTPS de tu Worker de Cloudflare.'); return; }
    if (!token) { setError('Escribe el token privado que configuraste en Cloudflare.'); return; }
    if (!viggleMotionFile) { setError('Selecciona un video de movimiento (MP4, MOV o WebM).'); return; }
    const speakers = [...new Set(productionData.plan.flatMap((shot) => shot.items.map((item) => item.voice)))];
    const missing = speakers.find((name) => !productionData.characterPhotos[name]?.file);
    if (missing) { setError('Falta la foto del personaje ' + missing + '.'); return; }

    const wait = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));
    const request = async (path, options = {}) => {
      const response = await fetch(base + path, {
        ...options,
        headers: { ...(options.headers || {}), 'X-Worker-Token': token },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || ('Error HTTP ' + response.status + ' en ' + path));
      return data;
    };
    const waitForAsset = async (kind, id, label) => {
      for (let attempt = 0; attempt < 120; attempt += 1) {
        setViggleProgress('Preparando ' + label + ' en Viggle… ' + Math.floor(attempt * 5 / 60) + ' min.');
        await wait(5000);
        const asset = await request('/api/' + kind + '/' + encodeURIComponent(id));
        if (asset.status === 'ready') return asset;
        if (asset.status === 'failed' || asset.status === 'cancelled') {
          throw new Error('Viggle no pudo preparar ' + label + ': ' + (typeof asset.error === 'string' ? asset.error : JSON.stringify(asset.error || asset)));
        }
      }
      throw new Error('Viggle tardó demasiado preparando ' + label + '. ID: ' + id);
    };
    const waitForRender = async (jobId, name) => {
      for (let attempt = 0; attempt < 180; attempt += 1) {
        setViggleProgress('Renderizando ' + name + '… ' + Math.floor(attempt * 5 / 60) + ' min.');
        await wait(5000);
        const job = await request('/api/render/' + encodeURIComponent(jobId));
        if (job.status === 'complete' && job.video_url) return job;
        if (job.status === 'failed' || job.status === 'cancelled') {
          throw new Error('Falló el render de ' + name + ': ' + (typeof job.error === 'string' ? job.error : JSON.stringify(job.error || job)));
        }
      }
      throw new Error('Se agotó el tiempo esperando el MP4 de ' + name + '. Trabajo: ' + jobId);
    };

    setViggleBusy(true);
    setViggleResults([]);
    setError('');
    const results = [];
    try {
      setViggleProgress('Subiendo el video de movimiento y preparando la escena…');
      const sceneForm = new FormData();
      sceneForm.append('name', 'La Pauta VideoShot - movimiento');
      sceneForm.append('video', viggleMotionFile, viggleMotionFile.name || 'movimiento.mp4');
      const sceneCreated = await request('/api/scenes', { method: 'POST', body: sceneForm });
      await waitForAsset('scenes', sceneCreated.id, 'el video de movimiento');

      for (let index = 0; index < speakers.length; index += 1) {
        const name = speakers[index];
        setViggleProgress('Subiendo foto y preparando personaje ' + (index + 1) + ' de ' + speakers.length + ': ' + name + '…');
        const characterForm = new FormData();
        characterForm.append('name', name);
        characterForm.append('image', productionData.characterPhotos[name].file, productionData.characterPhotos[name].file.name || (name + '.png'));
        const characterCreated = await request('/api/characters', { method: 'POST', body: characterForm });
        await waitForAsset('characters', characterCreated.id, 'el personaje ' + name);

        setViggleProgress('Creando el render de ' + name + '…');
        const render = await request('/api/render', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ character_id: characterCreated.id, scene_id: sceneCreated.id }),
        });
        if (!render.job_id) throw new Error('Viggle no devolvió un ID de render para ' + name + '.');
        const completed = await waitForRender(render.job_id, name);
        results.push({ name, id: render.job_id, url: completed.video_url });
        setViggleResults([...results]);
      }
      setViggleProgress('¡Listo! Viggle generó ' + results.length + ' MP4 independientes. Descárgalos cuanto antes.');
      setStatus('Animación corporal de Viggle terminada. Los clips están disponibles por personaje; el audio y la sincronización de labios aún deben montarse por separado.');
    } catch (caught) {
      setError('No se completó la animación: ' + errText(caught));
      setViggleProgress('El proceso se detuvo. Los clips terminados siguen disponibles abajo.');
    } finally {
      setViggleBusy(false);
    }
  }

  async function createVideo() {
    clearVideo();
    if (!script.trim()) { setError('Escribe el guion antes de generar el video.'); return; }
    const parsed = parseScript(script, count);
    if (parsed.error) { setError(parsed.error); return; }
    const emptyShot = parsed.shots.findIndex((shotLines) => !shotLines.length);
    if (emptyShot >= 0) { setError(`La toma ${emptyShot + 1} no tiene diálogo.`); return; }
    const speakers = [...new Set(parsed.shots.flat().map((line) => line.voice))];
    const configuredNames = characterList.map((item) => normalizeName(item.name.trim())).filter(Boolean);
    const unknownCharacter = speakers.find((name) => !configuredNames.includes(name));
    if (unknownCharacter) { setError(`El personaje ${unknownCharacter} no está creado. Agrégalo en “Mis personajes” y sube su foto.`); return; }
    const missingCharacter = speakers.find((name) => !characterPhotos[name]?.file);
    if (missingCharacter) { setError(`Falta la foto del personaje ${missingCharacter}. Sube su imagen en “Fotos reales de tus personajes”.`); return; }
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
          const character = CHARACTERS[line.voice] || { rate: 1, voices: [{ voice: 'Lupe', engine: 'neural', language: 'es-US' }, { voice: 'Penelope', engine: 'standard', language: 'es-US' }] };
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
      const loadImage = (src, description) => new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error(`No se pudo abrir ${description}.`));
        image.src = src;
      });
      const characterImages = {};
      for (const [name, photo] of Object.entries(characterPhotos)) {
        if (photo.preview) characterImages[name] = await loadImage(photo.preview, `la foto de ${name}`);
      }
      // La foto de la toma es opcional: si no se sube, usa la foto del primer
      // personaje que habla en esa toma. Así basta con cargar los retratos.
      const images = await Promise.all(shots.map(async (shot, index) => {
        if (shot.preview) return loadImage(shot.preview, `la foto de la toma ${shot.id}`);
        const firstSpeaker = parsed.shots[index]?.[0]?.voice;
        const fallback = firstSpeaker ? characterImages[firstSpeaker] : null;
        if (fallback) return fallback;
        throw new Error(`Sube la foto de ${firstSpeaker || 'un personaje'} o una imagen para la toma ${shot.id}.`);
      }));

      setStatus('Analizando rostros y poses de los personajes…');
      let vision = null;
      const tracking = images.map(() => ({ face: null, pose: null }));
      const characterTracking = {};
      try {
        vision = await loadCharacterVision();
        images.forEach((image, index) => {
          const faceResult = vision.face.detect(image);
          const poseResult = vision.pose.detect(image);
          tracking[index] = { face: faceResult.faceLandmarks?.[0] || null, pose: poseResult.landmarks?.[0] || null };
        });
        Object.entries(characterImages).forEach(([name, image]) => {
          const faceResult = vision.face.detect(image);
          const poseResult = vision.pose.detect(image);
          characterTracking[name] = { face: faceResult.faceLandmarks?.[0] || null, pose: poseResult.landmarks?.[0] || null };
        });
      } catch (visionError) {
        console.warn('El análisis de personajes no estuvo disponible; se usará el movimiento suave de cámara.', visionError);
      }

      // Recorte automático del personaje: si falla en una foto, se conserva esa foto.
      const characterLayers = {};
      if (vision?.segmenter) {
        for (const [name, image] of Object.entries(characterImages)) {
          try {
            characterLayers[name] = makeForegroundLayer(image, vision.segmenter);
          } catch (segmentationError) {
            console.warn('No se pudo separar el fondo de ' + name + '; se usará la foto original.', segmentationError);
            characterLayers[name] = image;
          }
        }
      } else {
        Object.assign(characterLayers, characterImages);
      }

      const canvas = canvasRef.current;
      const w = canvas.width;
      const h = canvas.height;
      const ctx = canvas.getContext('2d');
      const shotCanvas = document.createElement('canvas');
      shotCanvas.width = w;
      shotCanvas.height = h;
      const shotCtx = shotCanvas.getContext('2d');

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
      grade.addColorStop(0, 'rgb(255,185,125)');
      grade.addColorStop(1, 'rgb(255,112,72)');

      // 3) Movimiento discreto y estable: sin crash zoom, doble capa ni sacudidas.
      const renderShot = (index, local, t) => {
        const shot = plan[index];
        const sceneImage = images[index];
        const progress = Math.min(1, Math.max(0, local / shot.duration));

        let cur = null;
        shot.items.forEach((item) => {
          if (local >= item.start && local <= item.end) cur = item;
        });

        let talk = 0;
        if (cur) {
          const at = Math.floor((local - cur.start) * cur.rate * 60);
          talk = cur.env[Math.min(cur.env.length - 1, Math.max(0, at))] || 0;
        }
        // Usa la foto real del personaje que está hablando. La foto de la
        // toma queda como fondo cuando no hay diálogo activo.
        // No deformamos la imagen ni pintamos una boca artificial encima:
        // eso causaba caras y extremidades retorcidas.
        const image = (cur && characterLayers[cur.voice]) ? characterLayers[cur.voice] : sceneImage;
        const faceTrack = cur ? characterTracking[cur.voice] : null;
        const anchorY = vertical ? 0.34 : 0.42;
        const speaking = Boolean(cur);
        const breath = Math.sin(t * 2.4 + index * 0.7);
        const walkCycle = Math.sin(t * 3.1 + index * 1.2);
        const headNod = Math.sin(t * 1.65 + index) * (speaking ? 0.0025 : 0.0012);
        // Simula un pequeño avance de cámara y balanceo de pasos sin retorcer la foto.
        const walkPush = Math.max(0, Math.sin(t * 1.55 + index * 0.8)) * 0.004;
        const zoom = 1.018 + progress * 0.009 + breath * 0.0018 + walkPush;
        const swayX = Math.sin(t * 0.42 + index) * w * 0.0011 + walkCycle * w * 0.00055;
        const swayY = (breath * 0.0015 + headNod + Math.abs(walkCycle) * 0.00065) * h;
        shotCtx.save();
        shotCtx.fillStyle = '#241b20';
        shotCtx.fillRect(0, 0, w, h);
        // Fondo suave desenfocado para separar al personaje del escenario.
        shotCtx.save();
        shotCtx.filter = 'blur(22px) saturate(1.22)';
        shotCtx.globalAlpha = 0.82;
        drawCover(shotCtx, sceneImage, w, h, 1.12, 0, 0, 0, 0.5);
        shotCtx.restore();
        // Si el detector encuentra cuerpo y articulaciones visibles, anima suavemente
        // brazos y piernas sobre la propia foto. En retratos o detección dudosa,
        // conserva la imagen intacta para evitar deformaciones extrañas.
        shotCtx.filter = 'saturate(1.16) contrast(1.035) brightness(1.045)';
        const visibleBody = faceTrack?.pose?.length >= 29
          && [11, 12, 13, 14, 15, 16].filter((id) => faceTrack.pose[id] && (faceTrack.pose[id].visibility == null || faceTrack.pose[id].visibility > 0.55)).length >= 4;
        if (!visibleBody || !drawWarpedCharacter(shotCtx, image, w, h, t, faceTrack, zoom, swayX, swayY, anchorY)) {
          drawCover(shotCtx, image, w, h, zoom, swayX, swayY, headNod * 0.35, anchorY);
        }
        shotCtx.filter = 'none';
        if (speaking && faceTrack?.face) {
          drawLiveFace(shotCtx, image, w, h, t, talk, faceTrack, zoom, swayX, swayY, anchorY, index === 0);
        }
        shotCtx.restore();
      };

      const renderFrame = (t) => {
        let index = plan.findIndex((shot) => t < shot.start + shot.duration);
        if (index < 0) index = plan.length - 1;
        const shot = plan[index];
        const local = Math.min(shot.duration, Math.max(0, t - shot.start));

        ctx.globalAlpha = 1;
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, w, h);
        if (index > 0 && local < TRANSITION) {
          const amount = Math.max(0, Math.min(1, local / TRANSITION));
          renderShot(index - 1, plan[index - 1].duration, t);
          ctx.drawImage(shotCanvas, 0, 0);
          renderShot(index, local, t);
          ctx.globalAlpha = amount;
          ctx.drawImage(shotCanvas, 0, 0);
          ctx.globalAlpha = 1;
        } else {
          renderShot(index, local, t);
          ctx.drawImage(shotCanvas, 0, 0);
        }

        ctx.save();
        ctx.globalCompositeOperation = 'soft-light';
        ctx.globalAlpha = 0.16;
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
      // Prioriza MP4 real cuando el navegador puede codificar H.264 + AAC.
      // Si no está disponible, conserva WebM y muestra la extensión verdadera.
      const supportedType = [
        { type: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4' },
        { type: 'video/mp4', extension: 'mp4' },
        { type: 'video/webm;codecs=vp9,opus', extension: 'webm' },
        { type: 'video/webm;codecs=vp8,opus', extension: 'webm' },
        { type: 'video/webm', extension: 'webm' },
      ].find((item) => MediaRecorder.isTypeSupported(item.type));
      if (!supportedType) throw new Error('Este navegador no permite exportar video. Prueba Chrome, Edge o Safari actualizado.');
      const mimeType = supportedType.type;
      setVideoExtension(supportedType.extension);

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

      // Exporta también la mezcla de voces como WAV para usarla en el lip-sync externo.
      setStatus('Preparando audio WAV para sincronizar los labios…');
      const OfflineContext = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (OfflineContext) {
        const sampleRate = 44100;
        const offline = new OfflineContext(2, Math.ceil(total * sampleRate), sampleRate);
        plan.forEach((shot) => shot.items.forEach((item) => {
          const source = offline.createBufferSource();
          source.buffer = item.buffer;
          source.playbackRate.value = item.rate;
          const gain = offline.createGain();
          gain.gain.value = item.gain;
          source.connect(gain);
          gain.connect(offline.destination);
          source.start(shot.start + item.start);
        }));
        const mixedAudio = await offline.startRendering();
        const wavBlob = audioBufferToWavBlob(mixedAudio);
        setAudioUrl(URL.createObjectURL(wavBlob));
      } else {
        setAudioUrl('');
      }

      setProductionData({ plan, characterPhotos: { ...characterPhotos }, shots: [...shots], script, format });
      setVideoUrl(URL.createObjectURL(blob));
      setStatus(`Video listo: ${count} tomas, ${Math.round(total)} segundos, formato ${format}, archivo ${videoExtension.toUpperCase()}.`);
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
        <strong>Mis personajes</strong>
        <p style={{ color: '#b9b6c4', margin: '6px 0 12px' }}>Crea los personajes que quieras: escribe el nombre de cada uno y carga su foto. Luego usa exactamente ese nombre antes de los dos puntos en el guion. Cada persona puede crear sus propios personajes.</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(145px, 1fr))', gap: 10, marginBottom: 18 }}>
          {characterList.map((person) => {
            const name = normalizeName(person.name.trim());
            const color = CHARACTERS[name]?.color || ['#ff9a42','#ff6f9c','#83d67a','#ffd45c','#78c8ff','#c69bff'][person.id % 6];
            return (
              <div key={person.id} style={{ display: 'block', padding: 10, border: '1px solid rgba(255,255,255,.12)', borderRadius: 16, background: '#211f2c' }}>
                <input
                  value={person.name}
                  disabled={busy}
                  maxLength={30}
                  placeholder="Nombre del personaje"
                  onChange={(event) => {
                    const value = event.target.value;
                    const oldName = normalizeName(person.name.trim());
                    const newName = normalizeName(value.trim());
                    setCharacterList((old) => old.map((entry) => entry.id === person.id ? { ...entry, name: value } : entry));
                    if (oldName && oldName !== newName && characterPhotos[oldName]) {
                      setCharacterPhotos((old) => { const copy = { ...old }; delete copy[oldName]; return copy; });
                    }
                    clearVideo();
                  }}
                  style={{ width: '100%', boxSizing: 'border-box', marginBottom: 9, padding: 9, borderRadius: 9, color: '#fff', background: '#111014', border: '1px solid #494555' }}
                />
                {name && characterPhotos[name]?.preview
                  ? <img src={characterPhotos[name].preview} alt={name} style={{ width: '100%', height: 116, objectFit: 'cover', borderRadius: 10 }} />
                  : <div style={{ height: 116, display: 'grid', placeItems: 'center', border: '2px dashed #4a4757', borderRadius: 10, color: '#8b879a', fontSize: 12 }}>Foto del personaje</div>}
                <label style={{ display: 'block', position: 'relative', overflow: 'hidden', textAlign: 'center', padding: 12, marginTop: 8, borderRadius: 12, cursor: busy ? 'not-allowed' : 'pointer', color: '#17131c', background: color, fontWeight: 800 }}>
                  {name ? '📷 Elegir foto del personaje' : 'Escribe primero el nombre arriba'}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={busy || !name}
                    onChange={(event) => { const file = event.target.files?.[0]; if (file) setCharacterImage(name, file); event.target.value = ''; }}
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer' }}
                  />
                </label>
                {characterList.length > 1 && (
                  <button type="button" disabled={busy} onClick={() => {
                    setCharacterList((old) => old.filter((entry) => entry.id !== person.id));
                    if (name && characterPhotos[name]?.preview) URL.revokeObjectURL(characterPhotos[name].preview);
                    setCharacterPhotos((old) => { const copy = { ...old }; delete copy[name]; return copy; });
                    clearVideo();
                  }} style={{ ...btn, width: '100%', padding: 8, background: '#40303a', color: '#fff' }}>Quitar personaje</button>
                )}
              </div>
            );
          })}
          <button type="button" disabled={busy} onClick={() => {
            setCharacterList((old) => [...old, { id: nextCharacterId, name: '' }]);
            setNextCharacterId((id) => id + 1);
          }} style={{ ...btn, width: '100%', marginBottom: 16 }}>+ Agregar personaje</button>
        </div>
        <strong>Fotos opcionales por toma</strong>
        <p style={{ color: '#b9b6c4', margin: '6px 0 10px' }}>No tienes que subirlas obligatoriamente. Si dejas una toma vacía, se usará automáticamente la foto del primer personaje que habla en esa toma.</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12, marginTop: 10 }}>
          {shots.map((shot, index) => (
            <div key={shot.id} style={{ display: 'block', background: 'linear-gradient(145deg,#292538,#191722)', borderRadius: 18, padding: 12 }}>
              <div style={{ marginBottom: 6, fontWeight: 700 }}>Toma {shot.id}</div>
              {shot.preview ? (
                <img src={shot.preview} alt={`Toma ${shot.id}`} style={{ width: '100%', height: 120, objectFit: 'cover', borderRadius: 8 }} />
              ) : (
                <div style={{ height: 120, display: 'grid', placeItems: 'center', border: '2px dashed #4a4757', borderRadius: 8, color: '#8b879a' }}>
                  Elegir foto
                </div>
              )}
              <label style={{ display: 'block', position: 'relative', overflow: 'hidden', textAlign: 'center', padding: 12, marginTop: 8, borderRadius: 10, background: '#393247', color: '#fff', fontWeight: 700, cursor: busy ? 'not-allowed' : 'pointer' }}>
                📷 Elegir foto para Toma {shot.id}
                <input
                  type="file"
                  accept="image/*"
                  disabled={busy}
                  onChange={(event) => { const file = event.target.files?.[0]; if (file) setImage(index, file); event.target.value = ''; }}
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer' }}
                />
              </label>
            </div>
          ))}
        </div>
      </section>

      <section style={box}>
        <strong>Guion</strong>
        <p style={{ color: '#b9b6c4', margin: '6px 0' }}>
          Escribe varias líneas por toma. Usa encabezados TOMA 1, TOMA 2, etc.; sin encabezados, las líneas se reparten entre las tomas. Personajes: escribe el nombre que creaste, seguido de dos puntos.
        </p>
        <textarea
          value={script}
          disabled={busy}
          onChange={(event) => updateScript(event.target.value)}
          rows={Math.max(8, count * 3)}
          placeholder={'TOMA 1\nMI PERSONAJE: Hola, bienvenidos.\nOTRO PERSONAJE: ¿Cómo estás?\n\nTOMA 2\nMI PERSONAJE: Empecemos.'}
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
            download={`la-pauta-videoshot-${format.replace(':', 'x')}.${videoExtension}`}
            style={{ ...btn, display: 'inline-block', marginTop: 12, textDecoration: 'none' }}
          >
            Descargar video
          </a>
          {productionData && (
            <div style={{ marginTop: 18, padding: 14, borderRadius: 14, background: 'rgba(75,145,255,.10)', border: '1px solid rgba(120,170,255,.28)' }}>
              <strong>Animación corporal con Viggle AI</strong>
              <p style={{ color: '#d2d0da', margin: '7px 0 12px', lineHeight: 1.5 }}>
                Usa el flujo oficial de Viggle: prepara el video de movimiento una vez, registra cada foto como personaje, crea un render por personaje y espera el MP4. Necesitas configurar un Worker privado de Cloudflare y una clave API de Viggle.
              </p>
              <div style={{ margin: '12px 0', padding: 14, borderRadius: 12, background: 'rgba(0,0,0,.24)', border: '1px solid rgba(120,170,255,.28)' }}>
                <strong>Generación automática con Viggle</strong>
                <p style={{ color: '#d2d0da', fontSize: 13 }}>Pega la dirección del Worker y el token privado que configuraste en Cloudflare. Luego elige un video de referencia con los movimientos que quieres copiar.</p>
                <input value={viggleWorkerUrl} onChange={(event) => setViggleWorkerUrl(event.target.value)} placeholder="https://tu-worker.tuusuario.workers.dev" disabled={viggleBusy} style={{ width: '100%', boxSizing: 'border-box', margin: '6px 0', padding: 11, borderRadius: 9, background: '#111014', color: '#fff', border: '1px solid #555' }} />
                <input type="password" value={viggleAccessToken} onChange={(event) => setViggleAccessToken(event.target.value)} placeholder="Token privado del Worker" disabled={viggleBusy} style={{ width: '100%', boxSizing: 'border-box', margin: '6px 0', padding: 11, borderRadius: 9, background: '#111014', color: '#fff', border: '1px solid #555' }} />
                <label style={{ display: 'block', padding: 12, margin: '8px 0', cursor: viggleBusy ? 'wait' : 'pointer', color: '#fff', background: '#30394b', borderRadius: 10 }}>
                  🎞️ Elegir video con el movimiento de brazos, piernas o caminata
                  <input type="file" accept="video/mp4,video/quicktime,video/webm,video/*" disabled={viggleBusy} onChange={(event) => setViggleMotionFile(event.target.files?.[0] || null)} style={{ display: 'block', marginTop: 8, width: '100%' }} />
                </label>
                {viggleMotionFile && <p style={{ color: '#9fe6c5', fontSize: 12 }}>Video seleccionado: {viggleMotionFile.name}</p>}
                <button type="button" disabled={viggleBusy} onClick={animateWithViggle} style={{ ...btn, width: '100%', background: 'linear-gradient(135deg,#a7f0d0,#56c99b)', color: '#10251e', opacity: viggleBusy ? .6 : 1 }}>
                  {viggleBusy ? 'Animando personajes…' : '🚀 Animar personajes con Viggle'}
                </button>
                {viggleProgress && <p style={{ color: '#9fe6c5', fontSize: 13 }}>{viggleProgress}</p>}
                {viggleResults.map((result) => <div key={result.id} style={{ marginTop: 8, padding: 10, borderRadius: 9, background: '#171c25' }}>
                  <strong>{result.name}</strong> — <a href={result.url} target="_blank" rel="noreferrer" style={{ color: '#8fc4ff' }}>Ver / descargar MP4</a>
                </div>)}
                <p style={{ color: '#aaa6b5', fontSize: 11, lineHeight: 1.4 }}>Cada personaje genera un MP4 independiente con el mismo movimiento. Viggle consume créditos al preparar personajes y escenas, y puede cobrar por render; revisa el saldo y las tarifas de tu cuenta antes de iniciar. Este proceso corporal no sincroniza por sí solo los labios con el WAV.</p>
                <a href="https://github.com/crislapautard-lgtm/La-pauta-v-deo-shot-/blob/main/VIGGLE_SETUP.md" target="_blank" rel="noreferrer" style={{ color: '#9ecbff', fontSize: 13 }}>Ver guía para conectar Cloudflare y Viggle</a>
              </div>
              <button type="button" disabled={packBusy} onClick={exportAiProductionPack} style={{ ...btn, display: 'inline-block', background: 'linear-gradient(135deg,#a8d7ff,#78aaff)', opacity: packBusy ? .65 : 1 }}>
                {packBusy ? 'Preparando paquete…' : 'Descargar fotos y audios para Viggle (ZIP)'}
              </button>
              <a href="https://viggle.ai/" target="_blank" rel="noreferrer" style={{ ...btn, display: 'inline-block', marginLeft: 8, textDecoration: 'none', background: 'linear-gradient(135deg,#a7f0d0,#56c99b)', color: '#10251e' }}>
                Abrir Viggle AI
              </a>
              <a href="https://viggle.ai/developers" target="_blank" rel="noreferrer" style={{ ...btn, display: 'inline-block', marginLeft: 8, textDecoration: 'none', background: '#30394b', color: '#fff' }}>
                API e integración automática
              </a>
              <div style={{ marginTop: 12, padding: 12, borderRadius: 12, background: 'rgba(0,0,0,.22)', color: '#e4e1eb', lineHeight: 1.55 }}>
                <strong>Cómo usarlo:</strong>
                <ol style={{ margin: '7px 0 0', paddingLeft: 20 }}>
                  <li>Descarga el ZIP y extrae la foto del personaje que quieres animar.</li>
                  <li>Abre Viggle y entra en Mix / Motion Transfer.</li>
                  <li>Sube la foto y un video de referencia donde se vean el cuerpo entero y los pasos o gestos.</li>
                  <li>Genera y descarga el MP4. Repite con cada personaje o toma.</li>
                  <li>Usa los WAV del ZIP para sincronizar las voces y montar las escenas.</li>
                </ol>
              </div>
              <p style={{ color: '#aaa6b5', fontSize: 12, margin: '9px 0 0', lineHeight: 1.45 }}>
                Viggle no es gratis ilimitado. La API necesita una clave privada y créditos; esta app la protege dentro del Worker de Cloudflare, nunca en la web pública.
              </p>
              <details style={{ marginTop: 10, color: '#c8c4d2' }}>
                <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Alternativa experimental: MediaForge</summary>
                <p style={{ margin: '8px 0', lineHeight: 1.5 }}>También puedes probar el motor de Colab, pero requiere una sesión con GPU disponible y no garantiza resultados.</p>
                <a href="https://colab.research.google.com/github/bigmo6286/mediaforge/blob/main/colab/MediaForge_FreeGPU.ipynb" target="_blank" rel="noreferrer" style={{ ...btn, display: 'inline-block', textDecoration: 'none', background: '#30394b', color: '#fff' }}>Abrir MediaForge</a>
              </details>
            </div>
          )}
          {audioUrl && (
            <a
              href={audioUrl}
              download="la-pauta-videoshot-audio.wav"
              style={{ ...btn, display: 'inline-block', marginTop: 12, marginLeft: 8, textDecoration: 'none', background: 'linear-gradient(135deg,#8ff0c3,#42c99b)' }}
            >
              Descargar audio WAV
            </a>
          )}
          <div style={{ marginTop: 18, padding: 14, borderRadius: 14, background: 'rgba(35,190,140,.10)', border: '1px solid rgba(90,230,180,.25)' }}>
            <strong>Mejorar sincronización de labios con IA gratis</strong>
            <p style={{ color: '#d2d0da', margin: '7px 0 10px', lineHeight: 1.5 }}>
              Descarga el video y el audio WAV. Abre el cuaderno gratuito, selecciona GPU T4 si está disponible y sube los dos archivos: el video como rostro/video y el WAV como audio. El resultado se descarga en MP4.
            </p>
            <a
              href="https://colab.research.google.com/github/htunh/free-lipsync-colab/blob/main/free-lipsync-colab.ipynb"
              target="_blank"
              rel="noreferrer"
              style={{ ...btn, display: 'inline-block', textDecoration: 'none', background: 'linear-gradient(135deg,#a8d7ff,#78aaff)' }}
            >
              Abrir sincronizador IA gratuito
            </a>
            <p style={{ color: '#aaa6b5', fontSize: 12, margin: '9px 0 0', lineHeight: 1.45 }}>
              Nota: el cuaderno procesa una cara por ejecución y necesita GPU; la disponibilidad gratis de Colab no está garantizada. Esto mejora la boca, no crea caminatas ni gestos corporales nuevos.
            </p>
          </div>
        </section>
      )}
    </main>
  );
}

export default App;

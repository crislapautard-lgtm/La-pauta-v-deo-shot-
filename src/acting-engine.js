import * as vision from '@mediapipe/tasks-vision';


const TAU = Math.PI * 2;
const maskCache = new WeakMap();

export const ACTING = Object.freeze({
  surprise: /[¿¡]|\b(que|como|increible|sorpresa|no puede ser|en serio)\b/i,
  laugh: /\b(jaja|jeje|reir|riendo|carcajada)\b|😂|🤣/i,
  sad: /\b(triste|llorar|perdon|lo siento|extrano|pena|me duele)\b/i,
  angry: /\b(basta|vete|mentira|callate|jamas|enojado|enfadado|furioso)\b/i,
  walk: /\b(caminar|camina|caminando|corre|vamos|sigueme|ven conmigo)\b/i,
  greet: /\b(hola|buenos dias|buenas|bienvenido|adios|hasta luego|saluda)\b/i,
  point: /\b(mira|senala|ahi|alli|ese|esa|esto)\b/i,
  emphatic: /\b(escucha|ahora mismo|te lo digo|nunca|siempre)\b|!{2,}/i,
});
const smooth = (v) => { const x = Math.max(0, Math.min(1, v)); return x * x * (3 - 2 * x); };

export function emotionForTurn(text = '') {
  const normalized = text.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().trim();
  for (const [name, pattern] of Object.entries(ACTING)) {
    if (['surprise', 'laugh', 'sad', 'angry', 'emphatic'].includes(name) && pattern.test(normalized)) return name;
  }
  return 'neutral';
}
export function actingFor(text = '') {
  const normalized = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const command = normalized.replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ');
  const commands = [
    [/\b(caminar|camina|caminando|walk|andar|andate)\b/, 'walk'], [/\b(salir|sale|salte|alejarse|alejate|irse|vete|exit)\b/, 'exit'],
    [/\b(girarse|girar|voltearse|voltear|darse vuelta|date vuelta|turn)\b/, 'turn'], [/\b(usar telefono|usa telefono|mirar telefono|mira telefono|mostrar telefono|telefono|celular|movil|phone)\b/, 'phone'],
    [/\b(saludar|saluda|saludo|despedirse|hola|buenas|greet|wave)\b/, 'greet'], [/\b(senalar|senala|apuntar|apunta|mira|ahi|alli|point)\b/, 'point'],
    [/\b(escuchar|escucha|esperar|espera|reaccionar|reacciona|listen)\b/, 'listen'], [/\b(sentarse|sientate|sentado|sit)\b/, 'sit'], [/\b(levantarse|levantate|ponte de pie|stand)\b/, 'stand'],
  ];
  for (const [pattern, action] of commands) if (pattern.test(command)) return action;
  for (const [name, pattern] of Object.entries(ACTING)) if (pattern.test(normalized)) return name;
  return 'talk';
}
export function makeEnvelope(buffer, samplesPerSecond = 60) {
  const channel = buffer.getChannelData(0), size = Math.max(1, Math.floor(buffer.sampleRate / samplesPerSecond));
  const result = new Float32Array(Math.ceil(channel.length / size)); let peak = 0;
  for (let i = 0; i < result.length; i += 1) { let sum = 0, n = 0; for (let j = i * size; j < Math.min(channel.length, (i + 1) * size); j += 3) { sum += channel[j] * channel[j]; n += 1; } result[i] = Math.sqrt(sum / Math.max(1, n)); peak = Math.max(peak, result[i]); }
  if (peak) for (let i = 0; i < result.length; i += 1) { const a = result[Math.max(0, i - 1)], b = result[Math.min(result.length - 1, i + 1)]; result[i] = Math.min(1, ((a + 2 * result[i] + b) / 4) / peak); }
  return result;
}
export function sampleEnvelope(env, seconds, rate = 1) { if (!env?.length || seconds < 0) return 0; const p = seconds * rate * 60, a = Math.min(env.length - 1, Math.floor(p)), b = Math.min(env.length - 1, a + 1), f = p - a; return env[a] * (1 - f) + env[b] * f; }
const VISemeForChar = (char) => {
  if (/[mbp]/.test(char)) return 'closed';
  if (/[fv]/.test(char)) return 'teeth';
  if (char === 'a') return 'A';
  if (char === 'e') return 'E';
  if (char === 'i' || char === 'y') return 'I';
  if (char === 'o') return 'O';
  if (char === 'u') return 'U';
  return 'neutral';
};

/** Estima formas de boca a lo largo de la línea; no sustituye alineación fonética por audio. */
export function visemeAt(text = '', seconds = 0, duration = 1) {
  const chars = text.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().match(/[a-zñ]/g) || [];
  if (!chars.length || seconds < 0 || seconds >= duration) return 'rest';
  const weighted = chars.map((char) => ({ shape: VISemeForChar(char), weight: /[aeiou]/.test(char) ? 1.35 : 0.78 }));
  const totalWeight = weighted.reduce((sum, item) => sum + item.weight, 0);
  let cursor = (seconds / Math.max(0.08, duration)) * totalWeight;
  for (const item of weighted) { cursor -= item.weight; if (cursor <= 0) return item.shape; }
  return weighted[weighted.length - 1].shape;
}
function mapPoint(p, image, box) { if (!p) return null; const s = Math.min(box.width / image.width, box.height / image.height), w = image.width * s, h = image.height * s; return { x: box.x + (box.width - w) / 2 + p.x * w, y: box.y + (box.height - h) / 2 + p.y * h }; }
function makeCutout(image, mask) {
  if (!mask?.data || !mask.width || !mask.height) return image;
  if (maskCache.has(image)) return maskCache.get(image);
  const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true }); ctx.drawImage(image, 0, 0);
  const alpha = document.createElement('canvas'); alpha.width = image.width; alpha.height = image.height; const ac = alpha.getContext('2d'), id = ac.createImageData(image.width, image.height);
  for (let y = 0; y < image.height; y += 1) { const my = Math.min(mask.height - 1, Math.floor(y * mask.height / image.height)); for (let x = 0; x < image.width; x += 1) { const mx = Math.min(mask.width - 1, Math.floor(x * mask.width / image.width)), k = (y * image.width + x) * 4, a = Math.max(0, Math.min(255, Math.round(mask.data[my * mask.width + mx] * 255))); id.data[k] = id.data[k + 1] = id.data[k + 2] = 255; id.data[k + 3] = a; } }
  ac.putImageData(id, 0, 0); ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(alpha, 0, 0); maskCache.set(image, canvas); return canvas;
}
function drawMouth(ctx, face, image, box, speech, emotion, speaking) {
  if (!face?.length) return; const p = (i) => mapPoint(face[i], image, box), l = p(61), r = p(291), u = p(13), d = p(14); if (!l || !r || !u || !d) return;
  const cx = (l.x + r.x) / 2, cy = (u.y + d.y) / 2, rx = Math.max(2, Math.hypot(r.x - l.x, r.y - l.y) * 0.48); let open = speaking ? 0.025 + Math.pow(Math.max(0, speech), 0.72) * 0.38 : 0.008;
  if (emotion === 'surprise') open = Math.max(open, 0.27); if (emotion === 'angry' || emotion === 'emphatic') open = Math.max(open, 0.12);
  const ry = Math.max(1.2, rx * Math.min(0.45, open + 0.025)); ctx.save(); ctx.translate(cx, cy); ctx.rotate(Math.atan2(r.y - l.y, r.x - l.x)); ctx.fillStyle = '#321018'; ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, TAU); ctx.fill();
  if (ry > rx * 0.09) { ctx.fillStyle = '#d65370'; ctx.beginPath(); ctx.ellipse(0, ry * 0.42, rx * 0.65, ry * 0.3, 0, 0, TAU); ctx.fill(); ctx.fillStyle = '#fff2ed'; ctx.beginPath(); ctx.ellipse(0, -ry * 0.65, rx * 0.55, Math.max(0.8, ry * 0.15), 0, 0, TAU); ctx.fill(); } ctx.restore();
}
function drawExpression(ctx, face, image, box, time, emotion) {
  if (!face?.length) return; const p = (i) => mapPoint(face[i], image, box), blink = (time % 4.3) > 4.08 ? Math.sin(((time % 4.3) - 4.08) / 0.22 * Math.PI) : 0;
  if (blink > 0.04) for (const [a, b] of [[159, 145], [386, 374]]) { const x = p(a), y = p(b); if (x && y) { ctx.strokeStyle = '#382126'; ctx.lineWidth = Math.max(1, image.width * 0.002); ctx.beginPath(); ctx.moveTo(x.x, x.y); ctx.quadraticCurveTo((x.x + y.x) / 2, (x.y + y.y) / 2 + image.height * 0.012 * blink, y.x, y.y); ctx.stroke(); } }
  if (['surprise', 'sad', 'angry', 'emphatic'].includes(emotion)) for (const [a, b] of [[70, 105], [300, 334]]) { const x = p(a), y = p(b); if (x && y) { ctx.strokeStyle = 'rgba(45,24,27,.8)'; ctx.lineWidth = Math.max(1.2, image.width * 0.003); ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x.x, x.y); ctx.quadraticCurveTo((x.x + y.x) / 2, (x.y + y.y) / 2 + (emotion === 'surprise' ? -1 : 1) * image.height * 0.008, y.x, y.y); ctx.stroke(); } }
}
export function drawPortrait(ctx, image, face, box, options = {}) {
  const { time = 0, actionTime = time, speech = 0, emotion = 'listen', action = null, isSpeaking = false, mask = null } = options;
  // Renderiza la fotografía completa como una sola pieza. No separa brazos,
  // piernas, cabeza ni torso: así se evitan caras duplicadas y fragmentos flotantes.
  const bodyAction = action || 'listen';
  const phase = Math.max(0, actionTime) * 2.2;
  const bob = bodyAction === 'walk' || bodyAction === 'exit' ? Math.abs(Math.sin(phase * 2)) * box.height * 0.008 : 0;
  const sway = bodyAction === 'turn' ? Math.sin(phase) * 0.045 : bodyAction === 'greet' || bodyAction === 'point' ? Math.sin(phase * 1.8) * 0.012 : Math.sin(phase) * 0.004;
  const rotation = bodyAction === 'turn' ? Math.sin(phase) * 0.045 : 0;
  const scale = 1 + (bodyAction === 'walk' || bodyAction === 'exit' ? Math.abs(Math.sin(phase)) * 0.006 : 0);
  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2 + bob;
  ctx.save();
  ctx.translate(centerX + sway * box.width, centerY);
  ctx.rotate(rotation);
  ctx.scale(scale, scale);
  const fitted = Math.min(box.width / image.width, box.height / image.height);
  const drawWidth = image.width * fitted;
  const drawHeight = image.height * fitted;
  const drawX = -drawWidth / 2;
  const drawY = -drawHeight / 2;
  ctx.drawImage(makeCutout(image, mask), drawX, drawY, drawWidth, drawHeight);
  const faceBox = {
    x: centerX - drawWidth / 2,
    y: centerY - drawHeight / 2,
    width: drawWidth,
    height: drawHeight,
  };
  // Mantiene los labios y expresiones en la misma transformación que la foto.
  ctx.restore();
  ctx.save();
  ctx.translate(centerX + sway * box.width, centerY);
  ctx.rotate(rotation);
  ctx.scale(scale, scale);
  ctx.translate(-centerX - sway * box.width, -centerY);
  drawMouth(ctx, face, image, faceBox, speech, emotion, isSpeaking);
  drawExpression(ctx, face, image, faceBox, time, emotion);
  ctx.restore();
}
export function detectFaceAndPose(visionTasks, image) {
  const face = visionTasks.face.detect(image).faceLandmarks?.[0] || null;
  let mask = null;
  try {
    const result = visionTasks.segmenter.segment(image);
    const item = result.confidenceMasks?.[0];
    if (item) mask = { data: item.getAsFloat32Array(), width: item.width, height: item.height };
  } catch (error) {
    console.warn('No se pudo separar el fondo del personaje:', error);
  }
  return { face, mask };
}
export async function loadVision() {
  const assetBase = `${import.meta.env.BASE_URL}models/`, wasmBase = `${import.meta.env.BASE_URL}mediapipe/wasm`, files = await vision.FilesetResolver.forVisionTasks(wasmBase);
  const [face, segmenter] = await Promise.all([
    vision.FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: `${assetBase}face_landmarker.task` }, runningMode: 'IMAGE', numFaces: 1 }),
    vision.ImageSegmenter.createFromOptions(files, { baseOptions: { modelAssetPath: `${assetBase}selfie_segmenter.tflite` }, runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true }),
  ]);
  return { face, segmenter };
}
export function transitionValue(from, to, elapsed, duration = 0.28) { return from + (to - from) * smooth(elapsed / duration); }
export function actingForTurn(text, isSpeaking) { if (!isSpeaking) { const result = actingFor(text); return ['walk', 'point', 'greet'].includes(result) ? 'listen' : result; } return actingFor(text); }

export async function loadPoseReferenceModel() {
  const assetBase = `${import.meta.env.BASE_URL}models/`;
  const wasmBase = `${import.meta.env.BASE_URL}mediapipe/wasm`;
  const files = await vision.FilesetResolver.forVisionTasks(wasmBase);
  const landmarker = await vision.PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: `${assetBase}pose_landmarker_lite.task` },
    runningMode: 'IMAGE',
    numPoses: 1,
    minPoseDetectionConfidence: 0.45,
    minPosePresenceConfidence: 0.45,
    minTrackingConfidence: 0.45,
  });
  return {
    detect(image) {
      try {
        return landmarker.detect(image).landmarks?.[0] || null;
      } catch (error) {
        console.warn('No se pudo estimar la postura de referencia:', error);
        return null;
      }
    },
    close() { landmarker.close(); },
  };
}


/** Plan de encuadre por toma: alterna eje, profundidad y distribución sin cortar cuerpos. */
export function shotComposition(index = 0, peopleCount = 2, aspectRatio = 16 / 9) {
  const layouts = [
    { positions: [-1.12, 1.12], depths: [0.08, 0.08], angle: 0, height: 2.12, distance: 9.15, targetY: 1.02 },
    { positions: [1.22, -1.22], depths: [-0.12, 0.16], angle: -0.22, height: 2.30, distance: 9.45, targetY: 1.06 },
    { positions: [-1.38, 0.86], depths: [0.20, -0.18], angle: 0.24, height: 2.04, distance: 9.05, targetY: 1.00 },
    { positions: [0.92, -1.38], depths: [-0.18, 0.22], angle: -0.14, height: 2.24, distance: 9.35, targetY: 1.08 },
    { positions: [-0.82, 1.42], depths: [0.24, -0.20], angle: 0.18, height: 2.16, distance: 9.25, targetY: 1.04 },
    { positions: [1.42, -0.82], depths: [-0.20, 0.24], angle: -0.26, height: 2.32, distance: 9.50, targetY: 1.10 },
  ];
  const layout = layouts[Math.abs(Math.trunc(index)) % layouts.length];
  return {
    positions: peopleCount > 1 ? [...layout.positions] : [layout.positions[0] * 0.42],
    depths: peopleCount > 1 ? [...layout.depths] : [0],
    cameraAngle: layout.angle,
    cameraHeight: layout.height,
    // En vertical, dos cuerpos necesitan más distancia horizontal para
    // conservar cabezas, manos y pies dentro del encuadre.
    cameraDistance: peopleCount > 1 && aspectRatio < 0.8 ? Math.max(layout.distance, 10.8) : layout.distance,
    cameraTargetY: layout.targetY,
  };
}

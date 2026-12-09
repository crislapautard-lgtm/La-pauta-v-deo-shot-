const TAU = Math.PI * 2;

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

export function actingFor(text = '') {
  const normalized = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  for (const [name, pattern] of Object.entries(ACTING)) if (pattern.test(normalized)) return name;
  return 'talk';
}

export function makeEnvelope(buffer, samplesPerSecond = 60) {
  const channel = buffer.getChannelData(0);
  const windowSize = Math.max(1, Math.floor(buffer.sampleRate / samplesPerSecond));
  const result = new Float32Array(Math.ceil(channel.length / windowSize));
  let peak = 0;
  for (let i = 0; i < result.length; i += 1) {
    const begin = i * windowSize;
    const end = Math.min(channel.length, begin + windowSize);
    let energy = 0;
    let count = 0;
    for (let j = begin; j < end; j += 3) {
      energy += channel[j] * channel[j];
      count += 1;
    }
    result[i] = Math.sqrt(energy / Math.max(1, count));
    peak = Math.max(peak, result[i]);
  }
  if (!peak) return result;
  for (let i = 0; i < result.length; i += 1) {
    const previous = result[Math.max(0, i - 1)];
    const next = result[Math.min(result.length - 1, i + 1)];
    const smoothed = (previous + 2 * result[i] + next) / 4;
    result[i] = Math.min(1, smoothed / peak);
  }
  return result;
}

export function sampleEnvelope(envelope, seconds, rate = 1) {
  if (!envelope?.length || seconds < 0) return 0;
  const position = seconds * rate * 60;
  const low = Math.min(envelope.length - 1, Math.floor(position));
  const high = Math.min(envelope.length - 1, low + 1);
  const fraction = position - low;
  return envelope[low] * (1 - fraction) + envelope[high] * fraction;
}

const smoothStep = (value) => {
  const x = Math.max(0, Math.min(1, value));
  return x * x * (3 - 2 * x);
};

function mapFacePoint(point, source, box) {
  if (!point) return null;
  const scale = Math.min(box.width / source.width, box.height / source.height);
  const width = source.width * scale;
  const height = source.height * scale;
  return {
    x: box.x + (box.width - width) / 2 + point.x * width,
    y: box.y + (box.height - height) / 2 + point.y * height,
  };
}

function drawMouth(ctx, points, imageWidth, speech, emotion, isSpeaking) {
  const left = points(61);
  const right = points(291);
  const upper = points(13);
  const lower = points(14);
  if (!left || !right || !upper || !lower) return;

  const centerX = (left.x + right.x) / 2;
  const centerY = (upper.y + lower.y) / 2;
  const cornerDistance = Math.hypot(right.x - left.x, right.y - left.y);
  const radiusX = Math.max(2, cornerDistance * 0.49);
  const base = Math.max(0.025, Math.hypot(lower.x - upper.x, lower.y - upper.y) / Math.max(1, radiusX * 2));

  // The jaw follows the measured audio envelope. No independent fake sine-wave speech.
  let opening = isSpeaking ? 0.035 + Math.pow(Math.max(0, speech), 0.72) * 0.42 : 0.012;
  if (emotion === 'surprise') opening = Math.max(opening, 0.30);
  if (emotion === 'laugh') opening = Math.max(opening, 0.18 + Math.abs(Math.sin(Date.now() / 180)) * 0.08);
  if (emotion === 'sad') opening *= 0.65;
  if (emotion === 'angry' || emotion === 'emphatic') opening = Math.max(opening, 0.13);
  const radiusY = Math.max(1.4, radiusX * Math.min(0.48, base + opening));

  ctx.save();
  ctx.translate(centerX, centerY);
  ctx.rotate(Math.atan2(right.y - left.y, right.x - left.x));
  ctx.fillStyle = '#321018';
  ctx.beginPath();
  ctx.ellipse(0, 0, radiusX, radiusY, 0, 0, TAU);
  ctx.fill();

  if (radiusY > radiusX * 0.095) {
    ctx.fillStyle = 'rgba(214,83,111,.94)';
    ctx.beginPath();
    ctx.ellipse(0, radiusY * 0.43, radiusX * 0.67, radiusY * 0.32, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#fff4ed';
    ctx.beginPath();
    ctx.ellipse(0, -radiusY * 0.64, radiusX * 0.58, Math.max(0.8, radiusY * 0.16), 0, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawBrows(ctx, points, emotion, imageWidth, imageHeight) {
  if (!['angry', 'sad', 'surprise', 'emphatic'].includes(emotion)) return;
  const pairs = [[70, 105], [300, 334]];
  pairs.forEach(([innerIndex, outerIndex], index) => {
    const inner = points(innerIndex);
    const outer = points(outerIndex);
    if (!inner || !outer) return;
    const amount = emotion === 'surprise' ? -1 : emotion === 'sad' ? 1 : 0.75;
    const direction = index === 0 ? 1 : -1;
    ctx.save();
    ctx.strokeStyle = 'rgba(45,24,27,.78)';
    ctx.lineWidth = Math.max(1.2, imageWidth * 0.0035);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(outer.x, outer.y + direction * amount * imageHeight * 0.006);
    ctx.quadraticCurveTo(
      (outer.x + inner.x) / 2,
      (outer.y + inner.y) / 2 - amount * imageHeight * 0.009,
      inner.x,
      inner.y + direction * amount * imageHeight * 0.006
    );
    ctx.stroke();
    ctx.restore();
  });
}

function drawBlink(ctx, points, time, imageWidth, imageHeight, emotion) {
  const cycle = (time + (emotion === 'listen' ? 0.7 : 0)) % 4.1;
  const blink = cycle > 3.88 ? Math.sin(((cycle - 3.88) / 0.22) * Math.PI) : 0;
  if (blink < 0.04) return;
  [[159, 145], [386, 374]].forEach(([aIndex, bIndex]) => {
    const a = points(aIndex);
    const b = points(bIndex);
    if (!a || !b) return;
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2;
    ctx.save();
    ctx.strokeStyle = '#382126';
    ctx.lineWidth = Math.max(1.2, imageWidth * 0.004);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(a.x, cy);
    ctx.quadraticCurveTo(cx, cy + blink * Math.max(2, imageHeight * 0.012), b.x, cy);
    ctx.stroke();
    ctx.restore();
  });
}

export function drawPortrait(ctx, image, face, box, options = {}) {
  const { time = 0, speech = 0, emotion = 'listen', isSpeaking = false } = options;
  const scale = Math.min(box.width / image.width, box.height / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  const x = box.x + (box.width - width) / 2;
  const y = box.y + (box.height - height) / 2;

  // Keep the original image intact; animate only tracked facial features.
  ctx.save();
  ctx.globalAlpha = emotion === 'listen' ? 0.94 : 1;
  ctx.drawImage(image, x, y, width, height);
  ctx.restore();
  if (!face?.length) return;

  const point = (index) => mapFacePoint(face[index], image, box);
  drawMouth(ctx, point, width, speech, emotion, isSpeaking);
  drawBrows(ctx, point, emotion, width, height);
  drawBlink(ctx, point, time, width, height, emotion);
}

export function detectFaceAndPose(vision, image) {
  const face = vision.face.detect(image).faceLandmarks?.[0] || null;
  const pose = vision.pose.detect(image).landmarks?.[0] || null;
  const visibleJoints = pose?.filter((joint) => (joint.visibility ?? 1) > 0.45).length || 0;
  return { face, pose, bodyRigReady: visibleJoints >= 10 };
}

export async function loadVision() {
  const vision = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm');
  const files = await vision.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm');
  const [face, pose] = await Promise.all([
    vision.FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task' },
      runningMode: 'IMAGE',
      numFaces: 1,
    }),
    vision.PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task' },
      runningMode: 'IMAGE',
      numPoses: 1,
    }),
  ]);
  return { face, pose };
}

export function transitionValue(from, to, elapsed, duration = 0.28) {
  return from + (to - from) * smoothStep(elapsed / duration);
}

export function actingForTurn(text, isSpeaking) {
  // Listeners keep an emotional reaction to the last line instead of all looking neutral.
  if (!isSpeaking) {
    const reaction = actingFor(text);
    return reaction === 'walk' || reaction === 'point' || reaction === 'greet' ? 'listen' : reaction;
  }
  return actingFor(text);
}

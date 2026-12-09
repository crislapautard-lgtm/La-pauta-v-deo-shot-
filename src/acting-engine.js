const TAU = Math.PI * 2;

export const ACTING = Object.freeze({
  walk: /\b(caminar|camina|caminando|corre|vamos|sígueme|ven conmigo)\b/i,
  greet: /\b(hola|buenos días|buenas|bienvenid|adiós|hasta luego|saluda)\b/i,
  laugh: /\b(jaja|jeje|reír|riendo)\b|😂|🤣/i,
  angry: /\b(basta|vete|mentira|cállate|jamás|enfado|enojad)\b|!{1,}/i,
  sad: /\b(triste|llorar|perdón|lo siento|extraño|pena)\b/i,
  surprise: /[¡¿]|\b(qué|cómo|increíble|sorpresa|no puede ser)\b/i,
  point: /\b(mira|señala|ahí|allí|ese|esa|esto)\b/i,
});

export function actingFor(text = '') {
  for (const [name, pattern] of Object.entries(ACTING)) if (pattern.test(text)) return name;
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
    for (let j = begin; j < end; j += 4) { energy += channel[j] ** 2; count += 1; }
    result[i] = Math.sqrt(energy / Math.max(1, count));
    peak = Math.max(peak, result[i]);
  }
  for (let i = 0; i < result.length; i += 1) {
    const previous = result[Math.max(0, i - 1)];
    const next = result[Math.min(result.length - 1, i + 1)];
    result[i] = peak ? Math.min(1, (previous + 2 * result[i] + next) / (4 * peak)) : 0;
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

function mapFacePoint(point, source, target, box) {
  if (!point) return null;
  const scale = Math.min(box.width / source.width, box.height / source.height);
  const width = source.width * scale;
  const height = source.height * scale;
  const x = box.x + (box.width - width) / 2 + point.x * width;
  const y = box.y + (box.height - height) / 2 + point.y * height;
  return { x, y };
}

export function drawPortrait(ctx, image, face, box, options = {}) {
  const { time = 0, speech = 0, emotion = 'listen', isSpeaking = false } = options;
  const scale = Math.min(box.width / image.width, box.height / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  const x = box.x + (box.width - width) / 2;
  const y = box.y + (box.height - height) / 2;

  // Keep the source photograph rigid: a single still cannot reveal occluded limbs or joints.
  // Expression overlays use tracked facial landmarks and never warp the character pixels.
  ctx.save();
  ctx.globalAlpha = emotion === 'listen' ? 0.88 : 1;
  ctx.drawImage(image, x, y, width, height);
  ctx.restore();
  if (!face?.length) return;

  const point = (index) => mapFacePoint(face[index], image, null, box);
  const left = point(61), right = point(291), upper = point(13), lower = point(14);
  if (left && right && upper && lower) {
    const centerX = (left.x + right.x) / 2;
    const centerY = (upper.y + lower.y) / 2;
    const mouthWidth = Math.max(2, Math.hypot(right.x - left.x, right.y - left.y) * 0.22);
    const talkPulse = isSpeaking ? 0.12 + 0.88 * Math.abs(Math.sin(time * 13.7)) : 0;
    const open = isSpeaking ? 0.025 + speech * 0.28 * talkPulse : 0;
    const surprise = emotion === 'surprise' ? 0.24 : 0;
    const laugh = emotion === 'laugh' ? 0.12 + 0.08 * Math.abs(Math.sin(time * 8)) : 0;
    const sad = emotion === 'sad' ? -0.035 : 0;
    const mouthHeight = Math.max(1, mouthWidth * (0.025 + open + surprise + laugh + sad));
    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.rotate(Math.atan2(right.y - left.y, right.x - left.x));
    ctx.fillStyle = '#351019';
    ctx.beginPath();
    ctx.ellipse(0, 0, mouthWidth, mouthHeight, 0, 0, TAU);
    ctx.fill();
    if (mouthHeight > mouthWidth * 0.12) {
      ctx.fillStyle = 'rgba(207,72,93,.9)';
      ctx.beginPath();
      ctx.ellipse(0, mouthHeight * 0.35, mouthWidth * 0.65, mouthHeight * 0.34, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#fff0e8';
      ctx.fillRect(-mouthWidth * 0.48, -mouthHeight * 0.53, mouthWidth * 0.96, Math.max(1, mouthHeight * 0.18));
    }
    ctx.restore();
  }

  const blinkCycle = (time + (emotion === 'listen' ? 0.65 : 0)) % 3.8;
  const blink = blinkCycle > 3.62 ? Math.sin(((blinkCycle - 3.62) / 0.18) * Math.PI) : 0;
  if (blink > 0.04) {
    [[159, 145], [386, 374]].forEach(([top, bottom]) => {
      const a = point(top), b = point(bottom);
      if (!a || !b) return;
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      ctx.save();
      ctx.strokeStyle = '#382126';
      ctx.lineWidth = Math.max(1, width * 0.004);
      ctx.beginPath();
      ctx.moveTo(a.x, cy);
      ctx.quadraticCurveTo(cx, cy + blink * Math.max(2, height * 0.012), b.x, cy);
      ctx.stroke();
      ctx.restore();
    });
  }

  if (emotion === 'angry' || emotion === 'sad' || emotion === 'surprise') {
    const eyePairs = [[159, 145], [386, 374]];
    eyePairs.forEach(([aIndex, bIndex]) => {
      const a = point(aIndex), b = point(bIndex);
      if (!a || !b) return;
      const amount = emotion === 'surprise' ? -1 : emotion === 'sad' ? 1 : 0.7;
      ctx.strokeStyle = 'rgba(48,22,25,.75)';
      ctx.lineWidth = Math.max(1, width * 0.005);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y + amount * height * 0.006);
      ctx.lineTo(b.x, b.y - amount * height * 0.006);
      ctx.stroke();
    });
  }

  // Root movement is deliberately disabled: it is not a substitute for body animation.
  void smoothStep;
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
      runningMode: 'IMAGE', numFaces: 1,
    }),
    vision.PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task' },
      runningMode: 'IMAGE', numPoses: 1,
    }),
  ]);
  return { face, pose };
}

export function transitionValue(from, to, elapsed, duration = 0.28) {
  return from + (to - from) * smoothStep(elapsed / duration);
}

export function actingForTurn(text, isSpeaking) {
  if (!isSpeaking) return 'listen';
  return actingFor(text);
}

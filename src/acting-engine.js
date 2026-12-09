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


const pixelCache = new WeakMap();

function getCharacterColors(image) {
  if (pixelCache.has(image)) return pixelCache.get(image);
  const canvas = document.createElement('canvas');
  canvas.width = 96; canvas.height = 96;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, 96, 96);
  const data = context.getImageData(0, 0, 96, 96).data;
  const sample = (point) => {
    const x = Math.max(0, Math.min(95, Math.round(point.x * 95)));
    const y = Math.max(0, Math.min(95, Math.round(point.y * 95)));
    const offset = (y * 96 + x) * 4;
    return [data[offset], data[offset + 1], data[offset + 2]];
  };
  const colors = { sample };
  pixelCache.set(image, colors);
  return colors;
}

function rotatePoint(origin, point, angle) {
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  return { x: origin.x + dx * cosine - dy * sine, y: origin.y + dx * sine + dy * cosine };
}

function drawBone(ctx, from, to, color, width) {
  if (!from || !to) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(24,15,20,.48)';
  ctx.lineWidth = width * 1.28;
  ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke();
  ctx.restore();
}

function drawArticulatedMotion(ctx, image, pose, box, time, emotion, isSpeaking) {
  if (!pose || pose.length < 29) return;
  const point = (index) => mapFacePoint(pose[index], image, box);
  const leftShoulder = point(11), rightShoulder = point(12);
  const leftElbow0 = point(13), rightElbow0 = point(14);
  const leftWrist0 = point(15), rightWrist0 = point(16);
  const leftHip = point(23), rightHip = point(24);
  const leftKnee0 = point(25), rightKnee0 = point(26);
  const leftAnkle0 = point(27), rightAnkle0 = point(28);
  if (![leftShoulder, rightShoulder, leftElbow0, rightElbow0].every(Boolean)) return;

  const confidence = (index) => (pose[index]?.visibility ?? 1) > 0.45;
  const colors = getCharacterColors(image);
  const colorAt = (p) => {
    const [r, g, b] = colors.sample({ x: (p.x - box.x) / box.width, y: (p.y - box.y) / box.height });
    return `rgb(${r},${g},${b})`;
  };
  const shoulderWidth = Math.max(5, Math.hypot(rightShoulder.x - leftShoulder.x, rightShoulder.y - leftShoulder.y));
  const armWidth = Math.max(5, shoulderWidth * 0.17);
  const legWidth = Math.max(6, shoulderWidth * 0.22);
  const phase = time * (emotion === 'walk' || emotion === 'exit' ? 8.2 : 3.1);
  const energy = isSpeaking ? 1 : 0.42;
  const gesture = emotion === 'greet' || emotion === 'phone' ? 0.9 : emotion === 'emphatic' || emotion === 'angry' ? 0.75 : emotion === 'point' || emotion === 'hug' ? 0.62 : 0.34;
  const swing = Math.sin(phase) * gesture * energy;

  // Pose-guided limb overlays add visible, timed joint movement without warping the face or body.
  const armSets = [
    { shoulder: leftShoulder, elbow: leftElbow0, wrist: leftWrist0, side: -1, e: 13, w: 15 },
    { shoulder: rightShoulder, elbow: rightElbow0, wrist: rightWrist0, side: 1, e: 14, w: 16 },
  ];
  armSets.forEach(({ shoulder, elbow, wrist, side, e, w }) => {
    if (!elbow || !wrist || !confidence(e) || !confidence(w)) return;
    const actionLift = emotion === 'greet' || emotion === 'phone' ? -0.48 : emotion === 'point' ? -0.32 : emotion === 'hug' ? 0.38 : 0;\n    const amount = swing * side + actionLift * (side > 0 ? 1 : -1);
    const movedElbow = rotatePoint(shoulder, elbow, amount * 0.22);
    const movedWrist = rotatePoint(elbow, wrist, amount * 0.52 + Math.sin(phase * 1.7 + side) * 0.12);
    const upperColor = colorAt({ x: (shoulder.x + elbow.x) / 2, y: (shoulder.y + elbow.y) / 2 });
    const lowerColor = colorAt({ x: (elbow.x + wrist.x) / 2, y: (elbow.y + wrist.y) / 2 });
    drawBone(ctx, shoulder, movedElbow, upperColor, armWidth);
    drawBone(ctx, movedElbow, movedWrist, lowerColor, armWidth * 0.84);
    ctx.fillStyle = lowerColor; ctx.beginPath(); ctx.arc(movedWrist.x, movedWrist.y, armWidth * 0.38, 0, TAU); ctx.fill();
  });

  if ((emotion === 'walk' || emotion === 'exit') && leftHip && rightHip) {
    [
      { hip: leftHip, knee: leftKnee0, ankle: leftAnkle0, side: -1, k: 25, a: 27 },
      { hip: rightHip, knee: rightKnee0, ankle: rightAnkle0, side: 1, k: 26, a: 28 },
    ].forEach(({ hip, knee, ankle, side, k, a }) => {
      if (!knee || !ankle || !confidence(k) || !confidence(a)) return;
      const phaseLeg = phase + (side > 0 ? Math.PI : 0);
      const movedKnee = rotatePoint(hip, knee, Math.sin(phaseLeg) * 0.20);
      const movedAnkle = rotatePoint(knee, ankle, Math.sin(phaseLeg + 0.8) * 0.30);
      drawBone(ctx, hip, movedKnee, colorAt({ x: (hip.x + knee.x) / 2, y: (hip.y + knee.y) / 2 }), legWidth);
      drawBone(ctx, movedKnee, movedAnkle, colorAt({ x: (knee.x + ankle.x) / 2, y: (knee.y + ankle.y) / 2 }), legWidth * 0.9);
    });
  }
}

export function drawPortrait(ctx, image, face, box, options = {}) {
  const { time = 0, speech = 0, emotion = 'listen', isSpeaking = false, pose = null } = options;
  const scale = Math.min(box.width / image.width, box.height / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  const baseX = box.x + (box.width - width) / 2;
  const baseY = box.y + (box.height - height) / 2;

  // Procedural blocking: continuous breathing, weight shifts, walking bounce and exits.
  const activeWalk = emotion === 'walk' || emotion === 'exit';
  const phase = time * (activeWalk ? 8.2 : 2.4);
  const bob = activeWalk ? Math.abs(Math.sin(phase)) * height * 0.012 : Math.sin(phase) * height * 0.004;
  const sway = activeWalk ? Math.sin(phase * 0.5) * box.width * 0.018 : Math.sin(phase) * box.width * 0.006;
  const turn = emotion === 'turn' ? 1 - Math.min(1, Math.max(0, (time % 1.8) / 0.9)) : 0;
  const flip = emotion === 'turn' && Math.floor(time / 1.8) % 2 === 1 ? -1 : 1;
  const exitProgress = emotion === 'exit' ? Math.min(1, Math.max(0, (time % 5.5) / 3.2)) : 0;
  const exitX = emotion === 'exit' ? -box.width * 1.25 * exitProgress : 0;
  const movingBox = { ...box, x: box.x + sway + exitX, y: box.y + bob, width: box.width * (1 - turn * 0.72), height: box.height };
  const drawScale = Math.min(movingBox.width / image.width, movingBox.height / image.height);
  const drawWidth = image.width * drawScale;
  const drawHeight = image.height * drawScale;
  const x = movingBox.x + (movingBox.width - drawWidth) / 2;
  const y = movingBox.y + (movingBox.height - drawHeight) / 2;

  ctx.save();
  ctx.globalAlpha = emotion === 'listen' ? 0.97 : 1;
  if (flip < 0) {
    ctx.translate(x + drawWidth / 2, 0);
    ctx.scale(-1, 1);
    ctx.translate(-(x + drawWidth / 2), 0);
  }
  ctx.drawImage(image, x, y, drawWidth, drawHeight);
  ctx.restore();

  // Keep facial/body overlays aligned with the character's current screen position.
  drawArticulatedMotion(ctx, image, pose, movingBox, time, emotion, isSpeaking);
  if (!face?.length) return;
  const point = (index) => mapFacePoint(face[index], image, movingBox);
  drawMouth(ctx, point, drawWidth, speech, emotion, isSpeaking);
  drawBrows(ctx, point, emotion, drawWidth, drawHeight);
  drawBlink(ctx, point, time, drawWidth, drawHeight, emotion);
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

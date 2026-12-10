import { createContinuousMesh, deformContinuousMesh, drawContinuousMesh } from './continuous-mesh.js';

const TAU = Math.PI * 2;
const JOINTS = {
  leftShoulder: 11, rightShoulder: 12, leftElbow: 13, rightElbow: 14,
  leftWrist: 15, rightWrist: 16, leftHip: 23, rightHip: 24,
  leftKnee: 25, rightKnee: 26, leftAnkle: 27, rightAnkle: 28,
};
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const smooth = (value) => { const x = clamp(value, 0, 1); return x * x * (3 - 2 * x); };
const distance = (a, b) => Math.hypot((b.x - a.x), (b.y - a.y));
const angle = (a, b, image) => Math.atan2((b.y - a.y) * image.height, (b.x - a.x) * image.width);
const clonePoint = (p) => ({ x: p.x, y: p.y });

function pointFor(pose, index) {
  const p = pose?.[index];
  return p && (p.visibility ?? 1) >= 0.1 && Number.isFinite(p.x) && Number.isFinite(p.y) ? clonePoint(p) : null;
}

/** Pose channels are radians; time is seconds since the current action began. */
export function calculateRigPose(pose, action = 'listen', time = 0) {
  const safeTime = Number.isFinite(time) ? Math.max(0, time) : 0;
  const joints = Object.fromEntries(Object.entries(JOINTS).map(([name, index]) => [name, pointFor(pose?.[name] ? { [index]: pose[name] } : pose, index)]));
  const walk = action === 'walk' || action === 'exit';
  const phone = action === 'phone';
  const sad = action === 'sad' || action === 'cry';
  const laughing = action === 'laugh';
  const phase = safeTime * (walk ? 6.4 : 1.8);
  const stride = Math.sin(phase);
  const sitting = action === 'sit' ? smooth(safeTime / 0.65) : action === 'stand' ? 1 - smooth(safeTime / 0.8) : 0;
  const leftSwing = walk ? stride * 0.42 : 0;
  const rightSwing = -leftSwing;
  const leftArm = walk ? -leftSwing * 0.72 : phone ? 0.12 : sad ? 0.16 : laughing ? -0.24 + Math.sin(safeTime * 7) * 0.08 : action === 'greet' ? -0.75 + Math.sin(safeTime * 8) * 0.2 : action === 'point' ? -0.95 : action === 'surprise' ? -0.5 : action === 'angry' ? 0.42 : 0.035 * Math.sin(phase);
  const rightArm = walk ? -rightSwing * 0.72 : phone ? -0.78 : sad ? -0.12 : laughing ? 0.24 + Math.sin(safeTime * 7 + 0.7) * 0.08 : action === 'greet' ? 0.45 : action === 'point' ? -0.9 : action === 'surprise' ? 0.5 : action === 'angry' ? -0.4 : -0.035 * Math.sin(phase);
  const gesture = action === 'greet' ? Math.sin(safeTime * 8) * 0.42 : action === 'point' ? 0.04 : 0;
  return {
    action, phase, stride, torsoRotation: action === 'turn' ? Math.sin(safeTime * 2) * 0.28 : walk ? Math.sin(phase) * 0.04 : sad ? 0.07 + Math.sin(safeTime * 5) * 0.018 : laughing ? Math.sin(safeTime * 7) * 0.055 : sitting * 0.1 + Math.sin(safeTime * 1.2) * 0.015,
    headRotation: action === 'turn' ? Math.sin(safeTime * 2) * 0.32 : sad ? 0.16 + Math.sin(safeTime * 6) * 0.025 : laughing ? Math.sin(safeTime * 7) * 0.07 : action === 'listen' ? Math.sin(safeTime * 1.5) * 0.035 : Math.sin(safeTime * 2) * 0.02,
    leftUpperArm: leftArm, rightUpperArm: rightArm,
    leftForearm: phone ? 0.08 : action === 'greet' ? gesture : action === 'point' ? 0.04 : walk ? 0.1 + Math.max(0, Math.sin(phase)) * 0.14 : sad ? 0.12 : 0.06,
    rightForearm: phone ? 0.92 : action === 'greet' ? 0.12 : action === 'point' ? -0.04 : walk ? 0.1 + Math.max(0, -Math.sin(phase)) * 0.14 : sad ? -0.08 : -0.06,
    leftThigh: walk ? leftSwing : sitting * 0.48,
    rightThigh: walk ? rightSwing : sitting * 0.48,
    leftKnee: walk ? Math.max(0, Math.cos(phase)) * 0.72 : sitting * 1.12,
    rightKnee: walk ? Math.max(0, -Math.cos(phase)) * 0.72 : sitting * 1.12,
    sit: sitting,
    // Walking advances the root while feet alternate; exit walks steadily out of frame.
    rootX: walk ? Math.min(action === 'exit' ? 1.6 : 0.42, (action === 'exit' ? 0.62 : 0.14) * safeTime) : 0,
    rootY: walk ? Math.abs(Math.cos(phase * 2)) * 0.008 : laughing ? Math.abs(Math.sin(safeTime * 7)) * 0.012 : sad ? Math.abs(Math.sin(safeTime * 6)) * 0.004 : 0,
    joints,
  };
}

const ANGLE_CHANNELS = ['leftUpperArm', 'rightUpperArm', 'leftForearm', 'rightForearm', 'leftThigh', 'rightThigh', 'leftKnee', 'rightKnee', 'torsoRotation', 'headRotation', 'sit', 'rootX', 'rootY'];
export function blendRigPose(from, to, progress) {
  const t = smooth(progress), blended = { ...to };
  for (const key of ANGLE_CHANNELS) blended[key] = (from?.[key] ?? 0) + ((to?.[key] ?? 0) - (from?.[key] ?? 0)) * t;
  return blended;
}

function makeSprite(image, mask, points, shape) {
  const xs = points.map((p) => p.x * image.width), ys = points.map((p) => p.y * image.height);
  const pad = shape === 'limb' ? Math.max(8, image.width * 0.025) : Math.max(8, image.width * 0.018);
  const x = clamp(Math.floor(Math.min(...xs) - pad), 0, image.width - 1), y = clamp(Math.floor(Math.min(...ys) - pad), 0, image.height - 1);
  const right = clamp(Math.ceil(Math.max(...xs) + pad), x + 1, image.width), bottom = clamp(Math.ceil(Math.max(...ys) + pad), y + 1, image.height);
  const canvas = document.createElement('canvas'); canvas.width = right - x; canvas.height = bottom - y;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('El navegador no pudo crear una capa Canvas para el rig.');
  ctx.drawImage(image, x, y, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = 'destination-in'; ctx.beginPath();
  if (shape === 'limb') {
    const [a, b] = points.map((p) => ({ x: p.x * image.width - x, y: p.y * image.height - y }));
    const radius = Math.max(3, pad * 0.66);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#fff'; ctx.lineWidth = radius * 2; ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.fillStyle = '#fff'; for (const p of [a, b]) { ctx.beginPath(); ctx.arc(p.x, p.y, radius, 0, TAU); ctx.fill(); }
  } else if (shape === 'head') {
    const [a, b] = points; const cx = (a.x + b.x) * image.width / 2 - x, cy = (a.y + b.y) * image.height / 2 - y;
    ctx.ellipse(cx, cy, Math.max(8, Math.abs(a.x - b.x) * image.width * 0.68), Math.max(8, Math.abs(a.y - b.y) * image.height * 0.72), 0, 0, TAU); ctx.fill();
  } else {
    const [ls, rs, rh, lh] = points;
    ctx.moveTo(ls.x * image.width - x, ls.y * image.height - y); ctx.lineTo(rs.x * image.width - x, rs.y * image.height - y);
    ctx.lineTo(rh.x * image.width - x, rh.y * image.height - y); ctx.lineTo(lh.x * image.width - x, lh.y * image.height - y); ctx.closePath(); ctx.fill();
  }
  if (mask?.data && mask.width && mask.height) {
    const alphaCanvas = document.createElement('canvas'); alphaCanvas.width = canvas.width; alphaCanvas.height = canvas.height;
    const alphaCtx = alphaCanvas.getContext('2d'), alpha = alphaCtx.createImageData(canvas.width, canvas.height);
    for (let sy = 0; sy < canvas.height; sy += 1) {
      const my = clamp(Math.floor((y + sy) * mask.height / image.height), 0, mask.height - 1);
      for (let sx = 0; sx < canvas.width; sx += 1) {
        const mx = clamp(Math.floor((x + sx) * mask.width / image.width), 0, mask.width - 1), k = (sy * canvas.width + sx) * 4;
        alpha.data[k] = alpha.data[k + 1] = alpha.data[k + 2] = 255;
        alpha.data[k + 3] = clamp(Math.round(mask.data[my * mask.width + mx] * 255), 0, 255);
      }
    }
    alphaCtx.putImageData(alpha, 0, 0); ctx.drawImage(alphaCanvas, 0, 0);
  }
  return { canvas, x, y };
}

function rotateAround(p, center, radians, image) {
  const dx = (p.x - center.x) * image.width, dy = (p.y - center.y) * image.height, c = Math.cos(radians), s = Math.sin(radians);
  return { x: center.x + (dx * c - dy * s) / image.width, y: center.y + (dx * s + dy * c) / image.height };
}
function fitPoint(p, image, box) {
  const scale = Math.min(box.width / image.width, box.height / image.height);
  return { x: box.x + (box.width - image.width * scale) / 2 + p.x * image.width * scale, y: box.y + (box.height - image.height * scale) / 2 + p.y * image.height * scale, scale };
}

export function createBodyRig(image, pose, mask = null) {
  if (!image || !Number.isFinite(image.width) || !Number.isFinite(image.height) || !pose || pose.length < 29) throw new Error('El rig requiere una imagen y landmarks corporales MediaPipe (al menos 29 puntos).');
  const joints = Object.fromEntries(Object.entries(JOINTS).map(([name, index]) => [name, pointFor(pose, index)]));
  if (Object.values(joints).some((joint) => !joint)) throw new Error('Faltan puntos visibles de hombros, codos, muñecas, caderas, rodillas o tobillos.');
  const nose = pointFor(pose, 0) || { x: (joints.leftShoulder.x + joints.rightShoulder.x) / 2, y: joints.leftShoulder.y - 0.12 };
  const headCenter = { x: nose.x, y: nose.y - 0.025 };
  const shoulderCenter = { x: (joints.leftShoulder.x + joints.rightShoulder.x) / 2, y: (joints.leftShoulder.y + joints.rightShoulder.y) / 2 };
  const hipCenter = { x: (joints.leftHip.x + joints.rightHip.x) / 2, y: (joints.leftHip.y + joints.rightHip.y) / 2 };
  const texture = document.createElement('canvas');
  texture.width = image.width; texture.height = image.height;
  const textureContext = texture.getContext('2d', { willReadFrequently: true });
  if (!textureContext) throw new Error('El navegador no pudo crear la textura del personaje.');
  textureContext.drawImage(image, 0, 0);
  if (mask?.data && mask.width && mask.height) {
    const alpha = document.createElement('canvas'); alpha.width = image.width; alpha.height = image.height;
    const alphaContext = alpha.getContext('2d'), pixels = alphaContext.createImageData(image.width, image.height);
    for (let y = 0; y < image.height; y += 1) {
      const my = clamp(Math.floor(y * mask.height / image.height), 0, mask.height - 1);
      for (let x = 0; x < image.width; x += 1) {
        const mx = clamp(Math.floor(x * mask.width / image.width), 0, mask.width - 1);
        const offset = (y * image.width + x) * 4;
        pixels.data[offset] = pixels.data[offset + 1] = pixels.data[offset + 2] = 255;
        pixels.data[offset + 3] = clamp(Math.round(mask.data[my * mask.width + mx] * 255), 0, 255);
      }
    }
    alphaContext.putImageData(pixels, 0, 0);
    textureContext.globalCompositeOperation = 'destination-in';
    textureContext.drawImage(alpha, 0, 0);
    textureContext.globalCompositeOperation = 'source-over';
  }
  return {
    image, joints, texture, mesh: createContinuousMesh(image.width, image.height, 10, 20),
    shoulderCenter, hipCenter, headCenter, ready: true, transition: null,
    action: null, drawTime: null, lastPose: null,
  };
}

function drawLimb(ctx, rig, name, start, end, box) {
  const part = rig.parts.find((entry) => entry.name === name); if (!part || !start || !end) return;
  const a = fitPoint(start, rig.image, box), b = fitPoint(end, rig.image, box), targetLength = Math.hypot(b.x - a.x, b.y - a.y);
  const ratio = targetLength / Math.max(0.001, part.sourceLength * a.scale), rotation = Math.atan2(b.y - a.y, b.x - a.x) - part.sourceAngle;
  ctx.save(); ctx.translate(a.x, a.y); ctx.rotate(rotation); ctx.scale(a.scale * ratio, a.scale * ratio);
  ctx.drawImage(part.sprite.canvas, part.sprite.x - part.anchors[0].x * rig.image.width, part.sprite.y - part.anchors[0].y * rig.image.height); ctx.restore();
}
function drawTorso(ctx, rig, box, rotation, sit) {
  const torso = rig.parts.find((part) => part.name === 'torso'); if (!torso) return;
  const center = { x: (rig.shoulderCenter.x + rig.hipCenter.x) / 2, y: (rig.shoulderCenter.y + rig.hipCenter.y) / 2 + sit * 0.025 };
  const c = fitPoint(center, rig.image, box);
  ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(rotation); ctx.scale(c.scale, c.scale);
  ctx.drawImage(torso.sprite.canvas, torso.sprite.x - center.x * rig.image.width, torso.sprite.y - center.y * rig.image.height); ctx.restore();
}

/** Draws the segmented photo layers. Root travel is measured in the character box, so walk/exit move on screen. */
export function drawBodyRig(ctx, rig, box, action = 'listen', time = 0) {
  if (!rig?.ready || !ctx || !box || !Number.isFinite(time) || !Number.isFinite(box.width) || !Number.isFinite(box.height)) return false;
  const target = calculateRigPose(rig.joints, action, time);
  let pose = target;
  if (rig.action !== action) {
    rig.transition = { from: rig.lastPose || calculateRigPose(rig.joints, rig.action || 'listen', time), start: time };
    rig.action = action;
  }
  if (rig.transition) {
    pose = blendRigPose(rig.transition.from, target, (time - rig.transition.start) / 0.32);
    if (time - rig.transition.start >= 0.32) rig.transition = null;
  }
  rig.lastPose = pose; rig.drawTime = time;
  const movedBox = { ...box, x: box.x + pose.rootX * box.width, y: box.y + pose.rootY * box.height };
  const torsoCenter = { x: (rig.shoulderCenter.x + rig.hipCenter.x) / 2, y: (rig.shoulderCenter.y + rig.hipCenter.y) / 2 };
  const moveTorso = (point) => {
    const rotated = rotateAround(point, torsoCenter, pose.torsoRotation, rig.image);
    const weight = clamp((point.y - rig.shoulderCenter.y) / Math.max(0.01, rig.hipCenter.y - rig.shoulderCenter.y), 0, 1);
    rotated.y += pose.sit * weight * 0.045;
    return rotated;
  };
  const shoulderL = moveTorso(rig.joints.leftShoulder), shoulderR = moveTorso(rig.joints.rightShoulder);
  const hipL = moveTorso(rig.joints.leftHip), hipR = moveTorso(rig.joints.rightHip);
  const elbowL = rotateAround(moveTorso(rig.joints.leftElbow), shoulderL, pose.leftUpperArm, rig.image);
  const elbowR = rotateAround(moveTorso(rig.joints.rightElbow), shoulderR, pose.rightUpperArm, rig.image);
  const wristL = rotateAround(rotateAround(moveTorso(rig.joints.leftWrist), shoulderL, pose.leftUpperArm, rig.image), elbowL, pose.leftForearm, rig.image);
  const wristR = rotateAround(rotateAround(moveTorso(rig.joints.rightWrist), shoulderR, pose.rightUpperArm, rig.image), elbowR, pose.rightForearm, rig.image);
  const kneeL = rotateAround(moveTorso(rig.joints.leftKnee), hipL, pose.leftThigh, rig.image);
  const kneeR = rotateAround(moveTorso(rig.joints.rightKnee), hipR, pose.rightThigh, rig.image);
  const ankleL = rotateAround(rotateAround(moveTorso(rig.joints.leftAnkle), hipL, pose.leftThigh, rig.image), kneeL, pose.leftKnee, rig.image);
  const ankleR = rotateAround(rotateAround(moveTorso(rig.joints.rightAnkle), hipR, pose.rightThigh, rig.image), kneeR, pose.rightKnee, rig.image);
  const headTarget = rotateAround(moveTorso(rig.headCenter), rig.shoulderCenter, pose.headRotation, rig.image);
  const controls = [
    ['leftShoulder', shoulderL, 0.12], ['rightShoulder', shoulderR, 0.12],
    ['leftElbow', elbowL, 0.085], ['rightElbow', elbowR, 0.085],
    ['leftWrist', wristL, 0.065], ['rightWrist', wristR, 0.065],
    ['leftHip', hipL, 0.13], ['rightHip', hipR, 0.13],
    ['leftKnee', kneeL, 0.085], ['rightKnee', kneeR, 0.085],
    ['leftAnkle', ankleL, 0.065], ['rightAnkle', ankleR, 0.065],
  ].map(([name, destination, radius]) => {
    const source = rig.joints[name];
    return { x: source.x * rig.image.width, y: source.y * rig.image.height, dx: (destination.x - source.x) * rig.image.width, dy: (destination.y - source.y) * rig.image.height, radius };
  });
  controls.push({
    x: rig.headCenter.x * rig.image.width, y: rig.headCenter.y * rig.image.height,
    dx: (headTarget.x - rig.headCenter.x) * rig.image.width,
    dy: (headTarget.y - rig.headCenter.y) * rig.image.height, radius: 0.095,
  });
  const torsoTarget = moveTorso(torsoCenter);
  controls.push({
    x: torsoCenter.x * rig.image.width, y: torsoCenter.y * rig.image.height,
    dx: (torsoTarget.x - torsoCenter.x) * rig.image.width,
    dy: (torsoTarget.y - torsoCenter.y) * rig.image.height, radius: 0.18,
  });
  const deformed = deformContinuousMesh(rig.mesh, controls);
  return drawContinuousMesh(ctx, rig.texture, rig.mesh, deformed, movedBox);
}

export const rigMath = Object.freeze({ clamp, smooth, angle, distance });

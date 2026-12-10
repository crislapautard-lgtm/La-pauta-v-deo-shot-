const TAU = Math.PI * 2;
const JOINTS = { leftShoulder: 11, rightShoulder: 12, leftElbow: 13, rightElbow: 14, leftWrist: 15, rightWrist: 16, leftHip: 23, rightHip: 24, leftKnee: 25, rightKnee: 26, leftAnkle: 27, rightAnkle: 28 };
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const smooth = (value) => { const x = clamp(value, 0, 1); return x * x * (3 - 2 * x); };
const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const angle = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
const point = (p) => ({ x: p.x, y: p.y });

function pointFor(pose, index) {
  const p = pose?.[index];
  return p && (p.visibility ?? 1) >= 0.1 ? point(p) : null;
}

/** Pure, deterministic articulated pose. All angles are radians; left/right joints are independent. */
export function calculateRigPose(pose, action = 'listen', time = 0) {
  const p = Object.fromEntries(Object.entries(JOINTS).map(([name, index]) => [name, pointFor(pose, index)]));
  const walk = action === 'walk' || action === 'exit';
  const phase = time * (walk ? 6.4 : 1.8);
  const stride = Math.sin(phase);
  const leftSwing = walk ? stride * 0.48 : 0;
  const rightSwing = walk ? -stride * 0.48 : 0;
  const leftKnee = walk ? Math.max(0, Math.cos(phase)) * 0.68 : 0;
  const rightKnee = walk ? Math.max(0, -Math.cos(phase)) * 0.68 : 0;
  const leftArm = walk ? -leftSwing * 0.72 : action === 'greet' ? -0.75 + Math.sin(time * 8) * 0.2 : action === 'point' ? -0.95 : action === 'surprise' ? -0.5 : action === 'angry' ? 0.42 : 0.04 * Math.sin(phase);
  const rightArm = walk ? -rightSwing * 0.72 : action === 'greet' ? 0.45 : action === 'point' ? -0.9 : action === 'surprise' ? 0.5 : action === 'angry' ? -0.4 : -0.04 * Math.sin(phase);
  const shoulderWidth = p.leftShoulder && p.rightShoulder ? distance(p.leftShoulder, p.rightShoulder) : 0.2;
  const torsoRotation = action === 'turn' ? Math.sin(time * 2) * 0.22 : walk ? Math.sin(phase) * 0.045 : Math.sin(time * 1.2) * 0.018;
  const headRotation = action === 'turn' ? Math.sin(time * 2) * 0.28 : action === 'listen' ? Math.sin(time * 1.5) * 0.035 : Math.sin(time * 2) * 0.025;
  return {
    action, phase, stride, shoulderWidth, torsoRotation, headRotation,
    leftUpperArm: leftArm, rightUpperArm: rightArm,
    leftForearm: action === 'greet' ? Math.sin(time * 8) * 0.42 : action === 'point' ? 0.06 : walk ? 0.12 + Math.max(0, Math.sin(phase)) * 0.16 : action === 'angry' ? -0.28 : 0.08,
    rightForearm: action === 'greet' ? 0.12 : action === 'point' ? -0.05 : walk ? 0.12 + Math.max(0, -Math.sin(phase)) * 0.16 : action === 'angry' ? 0.28 : -0.08,
    leftThigh: leftSwing, rightThigh: rightSwing,
    leftKnee, rightKnee,
    leftShoulder: p.leftShoulder, rightShoulder: p.rightShoulder,
    leftElbow: p.leftElbow, rightElbow: p.rightElbow,
    leftWrist: p.leftWrist, rightWrist: p.rightWrist,
    leftHip: p.leftHip, rightHip: p.rightHip,
    leftKneePoint: p.leftKnee, rightKneePoint: p.rightKnee,
    leftAnkle: p.leftAnkle, rightAnkle: p.rightAnkle,
  };
}

export function blendRigPose(from, to, progress) {
  const t = smooth(progress);
  const blended = { ...to };
  for (const key of ['leftUpperArm', 'rightUpperArm', 'leftForearm', 'rightForearm', 'leftThigh', 'rightThigh', 'leftKnee', 'rightKnee', 'torsoRotation', 'headRotation']) {
    blended[key] = (from?.[key] ?? 0) + ((to?.[key] ?? 0) - (from?.[key] ?? 0)) * t;
  }
  return blended;
}

function makeSprite(image, mask, points, shape) {
  const xs = points.map((p) => p.x * image.width), ys = points.map((p) => p.y * image.height);
  const pad = shape === 'limb' ? Math.max(8, image.width * 0.025) : Math.max(8, image.width * 0.018);
  const x = clamp(Math.floor(Math.min(...xs) - pad), 0, image.width - 1);
  const y = clamp(Math.floor(Math.min(...ys) - pad), 0, image.height - 1);
  const right = clamp(Math.ceil(Math.max(...xs) + pad), x + 1, image.width);
  const bottom = clamp(Math.ceil(Math.max(...ys) + pad), y + 1, image.height);
  const canvas = document.createElement('canvas'); canvas.width = right - x; canvas.height = bottom - y;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, x, y, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.beginPath();
  if (shape === 'limb') {
    const [a, b] = points.map((p) => ({ x: p.x * image.width - x, y: p.y * image.height - y }));
    const radius = Math.max(3, pad * 0.62);
    ctx.lineCap = 'round'; ctx.lineWidth = radius * 2; ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  } else if (shape === 'head') {
    const [a, b] = points;
    const cx = (a.x + b.x) * image.width / 2 - x, cy = (a.y + b.y) * image.height / 2 - y;
    ctx.ellipse(cx, cy, Math.max(8, Math.abs(a.x - b.x) * image.width * 0.68), Math.max(8, Math.abs(a.y - b.y) * image.height * 0.72), 0, 0, TAU); ctx.fill();
  } else {
    const [ls, rs, rh, lh] = points;
    ctx.moveTo(ls.x * image.width - x, ls.y * image.height - y);
    ctx.lineTo(rs.x * image.width - x, rs.y * image.height - y);
    ctx.lineTo(rh.x * image.width - x, rh.y * image.height - y);
    ctx.lineTo(lh.x * image.width - x, lh.y * image.height - y); ctx.closePath(); ctx.fill();
  }
  ctx.globalCompositeOperation = 'destination-in';
  if (mask?.data && mask.width && mask.height) {
    const alphaCanvas = document.createElement('canvas'); alphaCanvas.width = canvas.width; alphaCanvas.height = canvas.height;
    const alphaCtx = alphaCanvas.getContext('2d'); const alpha = alphaCtx.createImageData(canvas.width, canvas.height);
    for (let sy = 0; sy < canvas.height; sy += 1) {
      const my = clamp(Math.floor((y + sy) * mask.height / image.height), 0, mask.height - 1);
      for (let sx = 0; sx < canvas.width; sx += 1) {
        const mx = clamp(Math.floor((x + sx) * mask.width / image.width), 0, mask.width - 1);
        const offset = (sy * canvas.width + sx) * 4;
        alpha.data[offset] = alpha.data[offset + 1] = alpha.data[offset + 2] = 255;
        alpha.data[offset + 3] = clamp(Math.round(mask.data[my * mask.width + mx] * 255), 0, 255);
      }
    }
    alphaCtx.putImageData(alpha, 0, 0); ctx.drawImage(alphaCanvas, 0, 0);
  }
  return { canvas, x, y };
}

function rotateAround(p, center, radians) {
  const c = Math.cos(radians), s = Math.sin(radians), dx = p.x - center.x, dy = p.y - center.y;
  return { x: center.x + dx * c - dy * s, y: center.y + dx * s + dy * c };
}

export function createBodyRig(image, pose, mask = null) {
  if (!image || !pose || pose.length < 29) throw new Error('El rig corporal necesita una foto y los puntos de pose de hombros, codos, muñecas, caderas, rodillas y tobillos.');
  const joints = Object.fromEntries(Object.entries(JOINTS).map(([name, index]) => [name, pointFor(pose, index)]));
  const required = ['leftShoulder', 'rightShoulder', 'leftElbow', 'rightElbow', 'leftWrist', 'rightWrist', 'leftHip', 'rightHip', 'leftKnee', 'rightKnee', 'leftAnkle', 'rightAnkle'];
  if (required.some((name) => !joints[name])) throw new Error('La pose no contiene todas las articulaciones necesarias para preparar el rig.');
  const nose = pointFor(pose, 0) || { x: (joints.leftShoulder.x + joints.rightShoulder.x) / 2, y: joints.leftShoulder.y - 0.12 };
  const headCenter = { x: nose.x, y: nose.y - 0.025 };
  const shoulderCenter = { x: (joints.leftShoulder.x + joints.rightShoulder.x) / 2, y: (joints.leftShoulder.y + joints.rightShoulder.y) / 2 };
  const hipCenter = { x: (joints.leftHip.x + joints.rightHip.x) / 2, y: (joints.leftHip.y + joints.rightHip.y) / 2 };
  const faceRadius = Math.max(0.055, Math.abs(joints.leftShoulder.x - joints.rightShoulder.x) * 0.32);
  const headBox = [{ x: headCenter.x - faceRadius, y: headCenter.y - faceRadius * 1.2 }, { x: headCenter.x + faceRadius, y: headCenter.y + faceRadius * 1.2 }];
  const torsoPoints = [joints.leftShoulder, joints.rightShoulder, joints.rightHip, joints.leftHip];
  const definitions = [
    ['torso', torsoPoints, 'torso'], ['head', headBox, 'head'],
    ['leftUpperArm', [joints.leftShoulder, joints.leftElbow], 'limb'], ['leftForearm', [joints.leftElbow, joints.leftWrist], 'limb'],
    ['rightUpperArm', [joints.rightShoulder, joints.rightElbow], 'limb'], ['rightForearm', [joints.rightElbow, joints.rightWrist], 'limb'],
    ['leftThigh', [joints.leftHip, joints.leftKnee], 'limb'], ['leftShin', [joints.leftKnee, joints.leftAnkle], 'limb'],
    ['rightThigh', [joints.rightHip, joints.rightKnee], 'limb'], ['rightShin', [joints.rightKnee, joints.rightAnkle], 'limb'],
  ];
  const parts = definitions.map(([name, anchors, shape]) => ({ name, anchors, shape, sprite: makeSprite(image, mask, anchors, shape), sourceAngle: shape === 'limb' ? angle(anchors[0], anchors[1]) : 0, sourceLength: shape === 'limb' ? distance(anchors[0], anchors[1]) : 1 }));
  return { image, joints, parts, shoulderCenter, hipCenter, headCenter, ready: true, transition: null, action: null, drawTime: null };
}

function fitPoint(p, image, box) {
  const scale = Math.min(box.width / image.width, box.height / image.height);
  return { x: box.x + (box.width - image.width * scale) / 2 + p.x * image.width * scale, y: box.y + (box.height - image.height * scale) / 2 + p.y * image.height * scale, scale };
}

function drawLimb(ctx, rig, name, start, end, box, image) {
  const part = rig.parts.find((entry) => entry.name === name);
  if (!part || !start || !end) return;
  const a = fitPoint(start, image, box), b = fitPoint(end, image, box);
  const targetLength = Math.hypot(b.x - a.x, b.y - a.y);
  const originalLength = Math.max(0.001, part.sourceLength * a.scale);
  ctx.save(); ctx.translate(a.x, a.y); ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x) - part.sourceAngle); ctx.scale(targetLength / originalLength, targetLength / originalLength);
  ctx.drawImage(part.sprite.canvas, (part.sprite.x - part.anchors[0].x * image.width) * a.scale, (part.sprite.y - part.anchors[0].y * image.height) * a.scale);
  ctx.restore();
}

function drawRigid(ctx, rig, box, action, time) {
  const target = calculateRigPose(rig.jointsToPose || rig.pose || rig.joints, action, time);
  let pose = target;
  if (rig.action !== action) {
    const previous = rig.lastPose || calculateRigPose(rig.jointsToPose || rig.pose || rig.joints, rig.action || 'listen', time);
    rig.transition = { from: previous, start: time }; rig.action = action;
  }
  if (rig.transition) {
    pose = blendRigPose(rig.transition.from, target, (time - rig.transition.start) / 0.32);
    if (time - rig.transition.start >= 0.32) rig.transition = null;
  }
  rig.lastPose = pose; rig.drawTime = time;
  const base = rig.joints;
  const shoulderMid = rig.shoulderCenter, hipMid = rig.hipCenter;
  const torsoMid = { x: (shoulderMid.x + hipMid.x) / 2, y: (shoulderMid.y + hipMid.y) / 2 };
  const rotate = (p, radians) => rotateAround(p, torsoMid, radians);
  const shoulderL = rotate(base.leftShoulder, pose.torsoRotation), shoulderR = rotate(base.rightShoulder, pose.torsoRotation);
  const hipL = rotate(base.leftHip, pose.torsoRotation), hipR = rotate(base.rightHip, pose.torsoRotation);
  const elbowL = rotateAround(base.leftElbow, base.leftShoulder, pose.leftUpperArm);
  const elbowR = rotateAround(base.rightElbow, base.rightShoulder, pose.rightUpperArm);
  const wristL = rotateAround(base.leftWrist, base.leftElbow, pose.leftUpperArm + pose.leftForearm);
  const wristR = rotateAround(base.rightWrist, base.rightElbow, pose.rightUpperArm + pose.rightForearm);
  const kneeL = rotateAround(base.leftKnee, base.leftHip, pose.leftThigh);
  const kneeR = rotateAround(base.rightKnee, base.rightHip, pose.rightThigh);
  const ankleL = rotateAround(base.leftAnkle, base.leftKnee, pose.leftThigh + pose.leftKnee);
  const ankleR = rotateAround(base.rightAnkle, base.rightKnee, pose.rightThigh + pose.rightKnee);
  // Far limbs first, then torso and near limbs. Each sprite is extracted from the photo and rotates at its joint.
  drawLimb(ctx, rig, 'rightThigh', hipR, kneeR, box, rig.image); drawLimb(ctx, rig, 'rightShin', kneeR, ankleR, box, rig.image);
  drawLimb(ctx, rig, 'leftThigh', hipL, kneeL, box, rig.image); drawLimb(ctx, rig, 'leftShin', kneeL, ankleL, box, rig.image);
  const torso = rig.parts.find((part) => part.name === 'torso');
  if (torso) {
    const p0 = fitPoint(torso.anchors[0], rig.image, box), p1 = fitPoint(torso.anchors[1], rig.image, box), mid = fitPoint(torsoMid, rig.image, box);
    const moved = fitPoint(rotate(torsoMid, pose.torsoRotation), rig.image, box);
    ctx.save(); ctx.translate(moved.x, moved.y); ctx.rotate(pose.torsoRotation);
    ctx.drawImage(torso.sprite.canvas, (torso.sprite.x - torsoMid.x * rig.image.width) * p0.scale, (torso.sprite.y - torsoMid.y * rig.image.height) * p0.scale); ctx.restore();
    void p1; void mid;
  }
  drawLimb(ctx, rig, 'rightUpperArm', shoulderR, elbowR, box, rig.image); drawLimb(ctx, rig, 'rightForearm', elbowR, wristR, box, rig.image);
  drawLimb(ctx, rig, 'leftUpperArm', shoulderL, elbowL, box, rig.image); drawLimb(ctx, rig, 'leftForearm', elbowL, wristL, box, rig.image);
  const head = rig.parts.find((part) => part.name === 'head');
  if (head) {
    const center = fitPoint(rig.headCenter, rig.image, box), spriteCenter = { x: (head.sprite.x + head.sprite.canvas.width / 2 - rig.headCenter.x * rig.image.width) * center.scale, y: (head.sprite.y + head.sprite.canvas.height / 2 - rig.headCenter.y * rig.image.height) * center.scale };
    ctx.save(); ctx.translate(center.x, center.y); ctx.rotate(pose.headRotation); ctx.drawImage(head.sprite.canvas, -spriteCenter.x, -spriteCenter.y, head.sprite.canvas.width * center.scale, head.sprite.canvas.height * center.scale); ctx.restore();
  }
  return true;
}

export function drawBodyRig(ctx, rig, box, action = 'listen', time = 0) {
  if (!rig?.ready) return false;
  // Keep the measured source skeleton; it is the per-character bind pose.
  rig.pose = Object.fromEntries(Object.entries(rig.joints).map(([key, p]) => [key, p]));
  rig.jointsToPose = rig.joints;
  return drawRigid(ctx, rig, box, action, time);
}

export const rigMath = Object.freeze({ clamp, smooth, angle, distance });

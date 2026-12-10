import assert from 'node:assert/strict';
import test from 'node:test';
import { blendRigPose, calculateRigPose, createBodyRig, drawBodyRig } from './body-rig.js';

const makePose = () => {
  const pose = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));
  Object.assign(pose[0], { x: 0.5, y: 0.12 });
  Object.assign(pose[11], { x: 0.4, y: 0.25 }); Object.assign(pose[12], { x: 0.6, y: 0.25 });
  Object.assign(pose[13], { x: 0.32, y: 0.38 }); Object.assign(pose[14], { x: 0.68, y: 0.38 });
  Object.assign(pose[15], { x: 0.27, y: 0.52 }); Object.assign(pose[16], { x: 0.73, y: 0.52 });
  Object.assign(pose[23], { x: 0.44, y: 0.57 }); Object.assign(pose[24], { x: 0.56, y: 0.57 });
  Object.assign(pose[25], { x: 0.43, y: 0.75 }); Object.assign(pose[26], { x: 0.57, y: 0.75 });
  Object.assign(pose[27], { x: 0.42, y: 0.93 }); Object.assign(pose[28], { x: 0.58, y: 0.93 });
  return pose;
};

function canvasFactory() {
  const calls = [];
  const context = { calls, globalCompositeOperation: 'source-over', drawImage: (...args) => calls.push(['drawImage', ...args]), beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {}, closePath() {}, ellipse() {}, save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} };
  return { width: 0, height: 0, getContext: () => context, context };
}

test('MediaPipe normalized landmarks produce independent arm and alternating walking leg channels', () => {
  const pose = makePose(), first = calculateRigPose(pose, 'walk', 0.1), second = calculateRigPose(pose, 'walk', 0.5);
  assert.notEqual(first.leftUpperArm, second.leftUpperArm); assert.notEqual(first.rightUpperArm, second.rightUpperArm);
  assert.ok(first.leftKnee >= 0 && first.leftKnee <= 0.72); assert.ok(second.rightKnee >= 0 && second.rightKnee <= 0.72);
  assert.notEqual(first.leftThigh, first.rightThigh);
});

test('walk, greet, point, turn, sit and stand return finite independently controlled joints', () => {
  for (const action of ['walk', 'walk-cry', 'reach', 'greet', 'point', 'turn', 'sit', 'stand', 'phone', 'cry', 'laugh']) {
    const result = calculateRigPose(makePose(), action, 0.3);
    for (const key of ['leftUpperArm', 'rightUpperArm', 'leftKnee', 'rightKnee', 'torsoRotation', 'headRotation']) assert.ok(Number.isFinite(result[key]), `${action}.${key}`);
  }
  assert.notEqual(calculateRigPose(makePose(), 'greet', 0.2).leftUpperArm, calculateRigPose(makePose(), 'greet', 0.2).rightUpperArm);
  assert.equal(calculateRigPose(makePose(), 'sit', 0).leftKnee, 0);
  assert.ok(calculateRigPose(makePose(), 'sit', 0.65).leftKnee > 0);
  assert.notEqual(calculateRigPose(makePose(), 'phone', 0.2).rightUpperArm, calculateRigPose(makePose(), 'listen', 0.2).rightUpperArm);
  assert.notEqual(calculateRigPose(makePose(), 'cry', 0.2).headRotation, calculateRigPose(makePose(), 'listen', 0.2).headRotation);
  assert.notEqual(calculateRigPose(makePose(), 'laugh', 0.2).rootY, 0);
  assert.ok(calculateRigPose(makePose(), 'walk-cry', 1).rootX < 0, 'Luisa should walk away toward the left');
  assert.notEqual(calculateRigPose(makePose(), 'reach', 0.2).leftUpperArm, calculateRigPose(makePose(), 'listen', 0.2).leftUpperArm);
});

test('transitions interpolate angles without changing the bind skeleton or limb lengths', () => {
  const from = calculateRigPose(makePose(), 'listen', 0), to = calculateRigPose(makePose(), 'greet', 0.2);
  const start = blendRigPose(from, to, 0), middle = blendRigPose(from, to, 0.5), end = blendRigPose(from, to, 1);
  assert.equal(start.leftUpperArm, from.leftUpperArm); assert.ok(middle.leftUpperArm > Math.min(start.leftUpperArm, end.leftUpperArm) && middle.leftUpperArm < Math.max(start.leftUpperArm, end.leftUpperArm)); assert.equal(end.leftUpperArm, to.leftUpperArm);
  assert.equal(middle.joints, to.joints); assert.equal(distance(middle.joints.leftShoulder, middle.joints.leftElbow), distance(from.joints.leftShoulder, from.joints.leftElbow));
});

function distance(a, b) { return Math.hypot(b.x - a.x, b.y - a.y); }

test('createBodyRig extracts all required photo parts from the MediaPipe bind pose', () => {
  const previous = globalThis.document; globalThis.document = { createElement: () => canvasFactory() };
  try {
    const rig = createBodyRig({ width: 320, height: 640 }, makePose());
    assert.equal(rig.ready, true); assert.ok(rig.texture); assert.ok(rig.mesh.vertices.length > 100); assert.ok(rig.mesh.triangles.length > 200);
    assert.throws(() => createBodyRig({ width: 1, height: 1 }, makePose().slice(0, 10)), /landmarks/);
  } finally { globalThis.document = previous; }
});

test('drawBodyRig composes the actual articulated sprites and carries action transitions', () => {
  const previous = globalThis.document; globalThis.document = { createElement: () => canvasFactory() };
  try {
    const rig = createBodyRig({ width: 320, height: 640 }, makePose()), calls = [];
    const ctx = { save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, transform() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, clip() {}, fillRect() {}, drawImage: (...args) => calls.push(args) };
    const box = { x: 0, y: 0, width: 320, height: 640 };
    for (const [index, action] of ['walk', 'walk-cry', 'reach', 'greet', 'point', 'turn', 'sit', 'stand', 'phone', 'cry', 'laugh'].entries()) assert.equal(drawBodyRig(ctx, rig, box, action, index * 0.5), true);
    assert.ok(calls.length >= 400, `expected continuous mesh triangles to draw, got ${calls.length}`);
    assert.equal(rig.action, 'laugh'); assert.ok(Number.isFinite(rig.lastPose.leftKnee));
  } finally { globalThis.document = previous; }
});


test('walking advances the character root and exit continues beyond the stage', () => {
  const early = calculateRigPose(makePose(), 'walk', 0.5);
  const late = calculateRigPose(makePose(), 'walk', 5);
  const exit = calculateRigPose(makePose(), 'exit', 4);
  assert.ok(early.rootX > 0, 'walk should move the root');
  assert.ok(late.rootX > early.rootX, 'longer walk should advance farther');
  assert.ok(late.rootX <= 0.42, 'walk travel must remain bounded');
  assert.ok(exit.rootX > late.rootX, 'exit should travel farther than an in-scene walk');
});

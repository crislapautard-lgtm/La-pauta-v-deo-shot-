import assert from 'node:assert/strict';
import test from 'node:test';
import { blendRigPose, calculateRigPose } from './body-rig.js';

const pose = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));
Object.assign(pose[11], { x: 0.4, y: 0.25 }); Object.assign(pose[12], { x: 0.6, y: 0.25 });
Object.assign(pose[13], { x: 0.32, y: 0.38 }); Object.assign(pose[14], { x: 0.68, y: 0.38 });
Object.assign(pose[15], { x: 0.27, y: 0.52 }); Object.assign(pose[16], { x: 0.73, y: 0.52 });
Object.assign(pose[23], { x: 0.44, y: 0.57 }); Object.assign(pose[24], { x: 0.56, y: 0.57 });
Object.assign(pose[25], { x: 0.43, y: 0.75 }); Object.assign(pose[26], { x: 0.57, y: 0.75 });
Object.assign(pose[27], { x: 0.42, y: 0.93 }); Object.assign(pose[28], { x: 0.58, y: 0.93 });

test('walking independently cycles both arms and flexes alternating knees', () => {
  const first = calculateRigPose(pose, 'walk', 0.1);
  const second = calculateRigPose(pose, 'walk', 0.5);
  assert.notEqual(first.leftUpperArm, second.leftUpperArm);
  assert.notEqual(first.rightUpperArm, second.rightUpperArm);
  assert.ok(first.leftKnee >= 0 && first.leftKnee <= 0.68);
  assert.ok(second.rightKnee >= 0 && second.rightKnee <= 0.68);
  assert.notEqual(first.leftThigh, first.rightThigh);
});

test('greeting poses each arm independently and torso/head have rotation channels', () => {
  const poseState = calculateRigPose(pose, 'greet', 0.25);
  assert.notEqual(poseState.leftUpperArm, poseState.rightUpperArm);
  assert.ok(Number.isFinite(poseState.torsoRotation));
  assert.ok(Number.isFinite(poseState.headRotation));
});

test('pose transitions ease from the previous pose to the next', () => {
  const before = calculateRigPose(pose, 'listen', 0);
  const after = calculateRigPose(pose, 'greet', 0.2);
  const start = blendRigPose(before, after, 0);
  const middle = blendRigPose(before, after, 0.5);
  const end = blendRigPose(before, after, 1);
  assert.equal(start.leftUpperArm, before.leftUpperArm);
  assert.ok(middle.leftUpperArm > start.leftUpperArm && middle.leftUpperArm < end.leftUpperArm);
  assert.equal(end.leftUpperArm, after.leftUpperArm);
});

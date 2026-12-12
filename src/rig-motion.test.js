import test from 'node:test';
import assert from 'node:assert/strict';
import { getRigMotion } from './rig-motion.js';

test('idle rig breathes and moves subtly over time', () => {
  const a = getRigMotion({ action: 'listen', time: 0 }, 0, 0);
  const b = getRigMotion({ action: 'listen', time: 1 }, 1, 0);
  assert.notEqual(a.breath, b.breath);
  assert.equal(a.walking, false);
});

test('walking rig produces alternating stride and advances with action time', () => {
  const a = getRigMotion({ action: 'walk', time: 0, actionTime: 0 }, 0, 0);
  const b = getRigMotion({ action: 'walk', time: 1, actionTime: 1 }, 1, 0);
  assert.equal(a.walking, true);
  assert.notEqual(a.stride, b.stride);
  assert.ok(b.travel > a.travel);
});

test('talking rig raises gestures and marks the active speaker', () => {
  const pose = getRigMotion({ action: 'talk', isSpeaking: true, speechLevel: .4, time: .7 }, .7, 1);
  assert.equal(pose.talking, true);
  assert.ok(Number.isFinite(pose.raised));
  assert.ok(Number.isFinite(pose.armSwing));
});

test('emotional acting changes head tilt and expression flags', () => {
  const sad = getRigMotion({ action: 'cry', emotion: 'sad', time: .5 }, .5, 0);
  const angry = getRigMotion({ action: 'angry', emotion: 'angry', time: .5 }, .5, 0);
  assert.equal(sad.sad, true);
  assert.equal(angry.angry, true);
  assert.notEqual(sad.headTilt, angry.headTilt);
});

test('director gestures expose distinct nod and hand-on-chest poses', () => {
  const nod = getRigMotion({ action: 'nod', time: 0.2 }, 0.2, 0);
  const chest = getRigMotion({ action: 'hand-on-chest', time: 0.2 }, 0.2, 0);
  assert.ok(Number.isFinite(nod.headNod));
  assert.equal(chest.handOnChest, true);
  assert.ok(chest.raised > 0);
});

test('director action aliases become real 2D rig actions', () => {
  assert.equal(getRigMotion({ action: 'walk-away', time: 1, actionTime: 1 }, 1, 0).action, 'exit');
  assert.equal(getRigMotion({ action: 'hug' }, 0, 0).action, 'embrace');
  assert.equal(getRigMotion({ action: 'sad-reaction' }, 0, 0).sad, true);
  assert.equal(getRigMotion({ action: 'soft-gesture' }, 0, 0).handOnChest, true);
});

test('2D rig exposes distinct kneel, sit, fall and recoil poses', () => {
  assert.equal(getRigMotion({ action: 'kneel' }, 0, 0).kneeling, true);
  assert.equal(getRigMotion({ action: 'sit' }, 0, 0).sitting, true);
  assert.equal(getRigMotion({ action: 'fall', x: -1 }, 0, 0).fallen, true);
  assert.equal(getRigMotion({ action: 'recoil', x: 1 }, 0, 0).recoiling, true);
});

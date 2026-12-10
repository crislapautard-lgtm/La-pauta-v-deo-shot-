import assert from 'node:assert/strict';
import test from 'node:test';
import { createCharacterRig, animateCharacterRig } from './scene3d.js';

test('creates a hierarchical 3D character with independently articulated arms and legs', () => {
  const rig = createCharacterRig({ name: 'Ruben' });
  assert.equal(rig.root.name, 'Ruben');
  assert.ok(rig.limbs.left.shoulder.isGroup);
  assert.ok(rig.limbs.right.elbow.isGroup);
  assert.ok(rig.limbs.left.hip.isGroup);
  assert.ok(rig.limbs.right.knee.isGroup);
  assert.ok(rig.root.children.length > 0);
});

test('supports walking, greeting, pointing, turning, sitting and speech animation', () => {
  const rig = createCharacterRig();
  for (const action of ['walk', 'greet', 'point', 'turn', 'sit', 'stand', 'listen', 'talk', 'exit']) {
    assert.equal(animateCharacterRig(rig, action, 0.6, 0.5), true);
    assert.ok(Number.isFinite(rig.root.position.x));
    assert.ok(Number.isFinite(rig.limbs.left.shoulder.rotation.z));
    assert.ok(Number.isFinite(rig.limbs.right.knee.rotation.z));
  }
  assert.notEqual(rig.limbs.left.shoulder.rotation.z, rig.limbs.right.shoulder.rotation.z);
});

test('disposed rigs reject further animation', () => {
  const rig = createCharacterRig();
  rig.disposed = true;
  assert.equal(animateCharacterRig(rig, 'walk', 1), false);
});


test('procedural 3D character includes complete face details and updates every acting state safely', async () => {
  const { createProceduralCharacter } = await import('./procedural-character.js');
  const character = createProceduralCharacter('Test Actor', 1);
  assert.equal(character.root.name, 'Test Actor');
  assert.ok(character.root.children.length > 0);
  for (const action of ['idle', 'walk', 'exit', 'greet', 'point', 'sit', 'stand', 'turn', 'listen', 'talk', 'surprise', 'laugh', 'phone']) {
    character.update({ time: 0.7, action, emotion: 'surprise', speechLevel: 0.6, x: 0.4, z: 0, lookAtX: -0.4 });
    assert.ok(Number.isFinite(character.root.position.x), action);
    assert.ok(Number.isFinite(character.root.rotation.y), action);
  }
  character.update({ time: 1, action: 'talk', emotion: 'angry', speechLevel: 1, x: -0.5, lookAtX: 0.5 });
  assert.ok(Number.isFinite(character.root.position.x));
  character.dispose();
});


test('procedural walking approaches the conversation partner and exit moves away from center', async () => {
  const { createProceduralCharacter } = await import('./procedural-character.js');
  const actor = createProceduralCharacter('Walker');
  actor.update({ action: 'walk', time: 0.2, x: -0.8, lookAtX: 0.8 });
  const early = actor.root.position.x;
  actor.update({ action: 'walk', time: 3, x: -0.8, lookAtX: 0.8 });
  const later = actor.root.position.x;
  assert.ok(later > early, 'walking should advance toward the other actor');
  actor.update({ action: 'exit', time: 3, x: -0.8, lookAtX: 0.8 });
  assert.ok(actor.root.position.x < -0.8, 'exit should move the actor away from the center');
  actor.dispose();
});


test('photo pose landmarks adapt body proportions within safe anatomical limits', async () => {
  const { createProceduralCharacter } = await import('./procedural-character.js');
  const pose = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));
  Object.assign(pose[11], { x: 0.35, y: 0.25 });
  Object.assign(pose[12], { x: 0.65, y: 0.25 });
  Object.assign(pose[13], { x: 0.24, y: 0.40 });
  Object.assign(pose[14], { x: 0.76, y: 0.40 });
  Object.assign(pose[15], { x: 0.18, y: 0.54 });
  Object.assign(pose[16], { x: 0.82, y: 0.54 });
  Object.assign(pose[23], { x: 0.40, y: 0.55 });
  Object.assign(pose[24], { x: 0.60, y: 0.55 });
  Object.assign(pose[25], { x: 0.40, y: 0.74 });
  Object.assign(pose[26], { x: 0.60, y: 0.74 });
  Object.assign(pose[27], { x: 0.40, y: 0.94 });
  Object.assign(pose[28], { x: 0.60, y: 0.94 });
  const actor = createProceduralCharacter('Photo reference', 0, { width: 1000, height: 1000 }, pose);
  const proportions = actor.root.userData.referenceProportions;
  for (const value of Object.values(proportions)) assert.ok(value >= 0.8 && value <= 1.2);
  assert.ok(proportions.shoulders > 1, 'wide reference shoulders should affect the generated body');
  actor.dispose();
});

test('Spanish dialogue timing produces distinct mouth visemes and rests outside speech', async () => {
  const { visemeAt } = await import('./acting-engine.js');
  const text = 'Mamá, mira eso';
  const shapes = Array.from({ length: 12 }, (_, index) => visemeAt(text, index * 0.08, 1));
  assert.ok(shapes.includes('A'), 'open A vowel should be represented');
  assert.ok(shapes.includes('I'), 'narrow I vowel should be represented');
  assert.equal(visemeAt(text, 1.1, 1), 'rest');
  assert.equal(visemeAt('', 0.2, 1), 'rest');
});


test('each take receives a distinct camera angle, depth and character layout', async () => {
  const { shotComposition } = await import('./acting-engine.js');
  const layouts = [0, 1, 2, 3].map((index) => shotComposition(index, 2));
  assert.equal(new Set(layouts.map((layout) => layout.cameraAngle)).size, 4);
  assert.equal(new Set(layouts.map((layout) => layout.positions.join(','))).size, 4);
  assert.equal(new Set(layouts.map((layout) => layout.depths.join(','))).size, 4);
  assert.ok(layouts.every((layout) => layout.cameraDistance >= 9));
  assert.ok(layouts.every((layout) => layout.positions.length === 2));
});

test('portrait two-person shots pull back enough to preserve the full bodies', async () => {
  const { shotComposition } = await import('./acting-engine.js');
  const portrait = shotComposition(0, 2, 9 / 16);
  const landscape = shotComposition(0, 2, 16 / 9);
  assert.ok(portrait.cameraDistance >= 10.8);
  assert.equal(landscape.cameraDistance, 9.15);
});

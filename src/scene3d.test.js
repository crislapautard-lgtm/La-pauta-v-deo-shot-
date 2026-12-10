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

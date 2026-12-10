import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectRiggedModel, selectAnimationClip } from './rigged-stage.js';

test('detecta un modelo con malla skinned y esqueleto', () => {
  const mesh = { isSkinnedMesh: true, skeleton: { bones: [{}, {}, {}] } };
  const root = { traverse(callback) { callback(mesh); } };
  assert.deepEqual(inspectRiggedModel(root, [{}]), {
    isRigged: true, skinnedMeshes: 1, bones: 3, animations: 1,
  });
});

test('rechaza un modelo sin esqueleto', () => {
  const root = { traverse(callback) { callback({ isMesh: true }); } };
  assert.equal(inspectRiggedModel(root, [{}]).isRigged, false);
});

test('selecciona clips diferentes según la acción del director', () => {
  const clips = [{ name: 'Idle' }, { name: 'Walking' }, { name: 'Talking' }, { name: 'Running' }];
  assert.equal(selectAnimationClip(clips, 'walk').name, 'Walking');
  assert.equal(selectAnimationClip(clips, 'talk').name, 'Talking');
  assert.equal(selectAnimationClip(clips, 'run').name, 'Running');
  assert.equal(selectAnimationClip(clips, 'listen').name, 'Idle');
});

test('usa un clip seguro cuando no existe una acción exacta', () => {
  const clips = [{ name: 'Idle' }, { name: 'Wave' }];
  assert.equal(selectAnimationClip(clips, 'cry').name, 'Idle');
});

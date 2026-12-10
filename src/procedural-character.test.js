import assert from 'node:assert/strict';
import test from 'node:test';
import { createProceduralCharacter } from './procedural-character.js';

test('procedural body returns to a neutral torso pose after crying', () => {
  const character = createProceduralCharacter('Luisa', 1);
  const body = character.root.children[0];
  character.update({ action: 'cry', emotion: 'sad', time: 1.2, x: 0, lookAtX: 2 });
  assert.notEqual(body.rotation.x, 0);
  character.update({ action: 'listen', emotion: 'neutral', time: 1.5, x: 0, lookAtX: 2 });
  assert.equal(body.rotation.x, 0);
  assert.equal(body.rotation.z, 0);
  character.dispose();
});

test('procedural characters approach without crossing into the partner', () => {
  const character = createProceduralCharacter('Ruben', 0);
  character.update({ action: 'walk', emotion: 'neutral', time: 8, x: -2, lookAtX: 2 });
  assert.ok(character.root.position.x > -2);
  assert.ok(character.root.position.x < 0);
  character.update({ action: 'embrace', emotion: 'happy', time: 8, x: -2, lookAtX: -0.8 });
  assert.ok(character.root.position.x <= -1.35);
  character.dispose();
});

test('procedural exit movement is bounded and moves outward from the scene', () => {
  const character = createProceduralCharacter('Ruben', 0);
  character.update({ action: 'exit', emotion: 'sad', time: 20, x: -2, lookAtX: 2 });
  assert.equal(character.root.position.x, -3.8);
  character.update({ action: 'listen', emotion: 'neutral', time: 0, x: -2, lookAtX: 2 });
  assert.equal(character.root.position.x, -2);
  character.dispose();
});

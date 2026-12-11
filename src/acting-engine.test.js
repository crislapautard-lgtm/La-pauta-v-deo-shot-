import assert from 'node:assert/strict';
import test from 'node:test';
import { makeEnvelope, sampleEnvelope, visemeAt } from './acting-engine.js';

test('viseme timeline distinguishes Spanish vowel mouth shapes', () => {
  assert.equal(visemeAt('aaaa', 0.1, 1), 'A');
  assert.equal(visemeAt('eeee', 0.1, 1), 'E');
  assert.equal(visemeAt('iiii', 0.1, 1), 'I');
  assert.equal(visemeAt('oooo', 0.1, 1), 'O');
  assert.equal(visemeAt('uuuu', 0.1, 1), 'U');
});

test('viseme timeline closes the mouth for bilabial consonants', () => {
  assert.equal(visemeAt('mmmm', 0.1, 1), 'closed');
  assert.equal(visemeAt('ffff', 0.1, 1), 'teeth');
});

test('viseme timeline rests outside the dialogue interval', () => {
  assert.equal(visemeAt('hola', -0.1, 1), 'rest');
  assert.equal(visemeAt('hola', 1, 1), 'rest');
});

test('audio envelope produces finite normalized samples', () => {
  const samples = new Float32Array(4800);
  for (let i = 0; i < samples.length; i += 1) samples[i] = Math.sin(i * 0.08) * 0.5;
  const buffer = { sampleRate: 48000, getChannelData: () => samples };
  const envelope = makeEnvelope(buffer);
  assert.ok(envelope.length > 0);
  assert.ok([...envelope].every((value) => Number.isFinite(value) && value >= 0 && value <= 1));
  assert.ok(sampleEnvelope(envelope, 0.02) > 0);
});

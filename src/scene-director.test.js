import assert from 'node:assert/strict';
import test from 'node:test';
import { directScene } from './scene-director.js';

test('director infers a walk-away action and sad emotional state from dialogue', () => {
  const result = directScene({ text: 'No puedo más, me voy. Adiós.', isSpeaking: true });
  assert.equal(result.action, 'exit');
  assert.equal(result.emotion, 'sad');
});

test('director gives the listener a distinct reaction to a breakup line', () => {
  const result = directScene({
    text: 'Se acabó, no quiero seguir contigo.',
    isSpeaking: false,
    listenerText: 'Se acabó, no quiero seguir contigo.',
  });
  assert.equal(result.action, 'sad');
  assert.equal(result.emotion, 'sad');
});

test('director routes commands to the listener instead of moving the speaker', () => {
  const result = directScene({ text: 'Luisa, vete de aquí ahora mismo.', isSpeaking: false });
  assert.equal(result.action, 'exit');
});

test('explicit action cues take priority over inferred dialogue', () => {
  const result = directScene({
    text: 'Estoy muy triste, no sé qué hacer.',
    explicitAction: 'caminar',
    isSpeaking: true,
  });
  assert.equal(result.action, 'walk');
  assert.equal(result.emotion, 'sad');
});

test('director assigns surprise and laughter reactions to listeners', () => {
  assert.equal(directScene({ text: '¡No puede ser!', isSpeaking: false }).action, 'surprise');
  assert.equal(directScene({ text: 'Jajaja, qué gracioso.', isSpeaking: false }).action, 'laugh');
});

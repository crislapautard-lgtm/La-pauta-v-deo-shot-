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


test('director carries emotional continuity from earlier dialogue in the same take', () => {
  const result = directScene({
    text: 'No quiero hablar más.',
    contextBefore: 'Me traicionaste. Estoy furioso contigo.',
    isSpeaking: true,
  });
  assert.equal(result.emotion, 'angry');
  assert.equal(result.intent, 'conflict');
});

test('director gives a sad listener reaction when the breakup develops over several lines', () => {
  const result = directScene({
    text: 'Entonces, ¿de verdad te vas?',
    contextBefore: 'Se acabó. No quiero seguir contigo. Me voy.',
    isSpeaking: false,
  });
  assert.equal(result.action, 'sad');
  assert.equal(result.emotion, 'sad');
  assert.equal(result.intent, 'breakup');
});

test('director does not anticipate a future line before it is spoken', () => {
  const result = directScene({
    text: 'Hola, ¿cómo estás?',
    contextAfter: 'Me voy para siempre. Adiós.',
    isSpeaking: true,
  });
  assert.equal(result.intent, 'greeting');
  assert.equal(result.action, 'greet');
});

test('director returns a narrative intent and acting intensity', () => {
  const result = directScene({ text: '¡No puede ser!', isSpeaking: true });
  assert.equal(result.intent, 'conversation');
  assert.equal(result.intensity, 1);
});


test('director distinguishes crying from general sadness', () => {
  const result = directScene({ text: 'Estoy llorando, no puedo más.', isSpeaking: true });
  assert.equal(result.action, 'cry');
  assert.equal(result.emotion, 'sad');
});

test('director recognizes comforting and embrace cues', () => {
  assert.equal(directScene({ text: 'Ven, déjame abrazarte.', explicitAction: 'abrazar', isSpeaking: true }).action, 'embrace');
  assert.equal(directScene({ text: 'Tranquila, estoy aquí para ayudarte.', explicitAction: 'consolar', isSpeaking: true }).action, 'reassure');
});

test('director treats goodbye as a farewell action and a sad listener reaction', () => {
  const speaker = directScene({ text: 'Adiós, hasta luego.', isSpeaking: true });
  const listener = directScene({ text: 'Adiós, hasta luego.', isSpeaking: false });
  assert.equal(speaker.action, 'farewell');
  assert.equal(listener.action, 'sad');
});


test('listener comforts a crying speaker instead of copying the same action', () => {
  const speaker = directScene({ text: 'Estoy llorando, no puedo más.', isSpeaking: true });
  const listener = directScene({ text: 'Estoy llorando, no puedo más.', isSpeaking: false });
  assert.equal(speaker.action, 'cry');
  assert.equal(listener.action, 'reassure');
});

test('listener recoils when the speaker is angry', () => {
  const result = directScene({ text: '¡Estoy furioso contigo!', isSpeaking: false });
  assert.equal(result.action, 'recoil');
  assert.equal(result.emotion, 'surprise');
});

test('director recognizes first-person crying as a physical crying action', () => {
  const result = directScene({ text: 'Yo lloro porque me duele mucho.', isSpeaking: true });
  assert.equal(result.action, 'cry');
  assert.equal(result.emotion, 'sad');
});


test('director distinguishes running from walking', () => {
  assert.equal(directScene({ text: '¡Corre, escapa de aquí!', isSpeaking: true }).action, 'run');
  assert.equal(directScene({ text: 'Camina hacia mí.', isSpeaking: true }).action, 'walk');
});

test('director recognizes kneeling as a separate physical action', () => {
  assert.equal(directScene({ text: 'Arrodíllate y mírame.', explicitAction: 'arrodillarse', isSpeaking: true }).action, 'kneel');
});


test('director recognizes falling as a distinct physical action', () => {
  assert.equal(directScene({ text: '¡Me caí al suelo!', isSpeaking: true }).action, 'fall');
  assert.equal(directScene({ text: 'Se cayó de rodillas.', explicitAction: 'caerse', isSpeaking: true }).action, 'fall');
});

test('director recognizes getting up from the floor without confusing it with standing', () => {
  assert.equal(directScene({ text: 'Levántate del suelo.', isSpeaking: true }).action, 'getup');
  assert.equal(directScene({ text: 'Ponte de pie.', isSpeaking: true }).action, 'getup');
});


test('director recognizes slips and collapses as falls', () => {
  assert.equal(directScene({ text: 'Se resbaló y cayó.', isSpeaking: true }).action, 'fall');
  assert.equal(directScene({ text: 'Se desploma en el suelo.', isSpeaking: true }).action, 'fall');
});

test('explicit get-up cues do not fall back to a generic stand action', () => {
  assert.equal(directScene({ text: 'Ya estoy mejor.', explicitAction: 'levantarse', isSpeaking: true }).action, 'getup');
  assert.equal(directScene({ text: 'Incorpórate del suelo.', isSpeaking: true }).action, 'getup');
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { inferSpanishEmotion, toRigEmotion } from './animation/emotion-engine.js';
import { inferSpanishAction } from './animation/action-planner.js';
import { planCharacterPerformance } from './animation/character-brain.js';
import { getMotionProfile } from './animation/motion-library.js';
import { planListenerReaction } from './animation/scene-behavior.js';
import { sampleDialogueSync } from './animation/dialogue-sync.js';

test('Spanish emotion engine distinguishes romance, sadness and anger', () => {
  assert.equal(inferSpanishEmotion('Te quiero, mi amor'), 'enamorado');
  assert.equal(inferSpanishEmotion('Estoy llorando de tristeza'), 'triste');
  assert.equal(inferSpanishEmotion('Eso es una mentira, estoy furioso'), 'enojado');
  assert.equal(toRigEmotion('enamorado'), 'happy');
});

test('action planner understands explicit bracketed Spanish cues', () => {
  assert.equal(inferSpanishAction('Estoy triste', '[ACCIÓN: CAMINAR]'), 'walk');
  assert.equal(inferSpanishAction('¡Corre y escapa!'), 'run');
  assert.equal(inferSpanishAction('Me voy para siempre'), 'exit');
});

test('character brain changes camera, movement and fallback acting between takes', () => {
  const first = planCharacterPerformance({ voice: 'LUISA', text: 'Mañana veremos el camino' }, { shotIndex: 0, lineIndex: 0 });
  const second = planCharacterPerformance({ voice: 'LUISA', text: 'Estoy aquí contigo' }, { shotIndex: 1, lineIndex: 0 });
  assert.notEqual(first.action, second.action);
  assert.notEqual(first.camera, second.camera);
  assert.notEqual(first.movement, second.movement);
});

test('motion profile is stable for the same actor and different for another take', () => {
  const a = getMotionProfile({ characterName: 'LUISA', shotIndex: 0, actorIndex: 0, action: 'talk' });
  const same = getMotionProfile({ characterName: 'LUISA', shotIndex: 0, actorIndex: 0, action: 'talk' });
  const next = getMotionProfile({ characterName: 'LUISA', shotIndex: 1, actorIndex: 0, action: 'talk' });
  assert.deepEqual(a, same);
  assert.notEqual(a.phaseOffset, next.phaseOffset);
});

test('listener receives a different reaction instead of copying a crying speaker', () => {
  assert.deepEqual(
    planListenerReaction({ speakerAction: 'cry', speakerEmotion: 'sad' }),
    { action: 'reassure', emotion: 'sad' },
  );
});

test('dialogue sync closes the mouth when the actor is not speaking', () => {
  assert.deepEqual(sampleDialogueSync({ text: 'hola', seconds: 0.2, duration: 1, isSpeaking: false }), {
    speechLevel: 0, viseme: 'rest', mouthOpen: 0,
  });
});

test('dialogue sync only emits a mouth pose during audible speech', () => {
  const envelope = new Float32Array(60).fill(1);
  const state = sampleDialogueSync({ text: 'aaaa', seconds: 0.1, duration: 1, envelope, isSpeaking: true });
  assert.ok(state.speechLevel > 0);
  assert.equal(state.viseme, 'A');
  assert.ok(state.mouthOpen > 0);
});

import { sampleEnvelope, visemeAt } from '../acting-engine.js';

export function sampleDialogueSync({ text = '', seconds = 0, duration = 1, envelope = null, rate = 1, isSpeaking = false } = {}) {
  if (!isSpeaking || !text || seconds < 0 || seconds >= duration) return { speechLevel: 0, viseme: 'rest', mouthOpen: 0 };
  const speechLevel = sampleEnvelope(envelope, seconds, rate);
  if (speechLevel < 0.018) return { speechLevel, viseme: 'rest', mouthOpen: 0 };
  return {
    speechLevel,
    viseme: visemeAt(text, seconds, duration),
    mouthOpen: Math.min(1, speechLevel),
  };
}

import { inferSpanishEmotion, emotionIntensity } from './emotion-engine.js';
import { inferSpanishAction } from './action-planner.js';

const FALLBACK_ACTIONS = ['gesture', 'look-partner', 'nod', 'hand-on-chest', 'soft-gesture', 'point'];

export function planCharacterPerformance(line = {}, context = {}) {
  const shotIndex = Math.max(0, Number(context.shotIndex) || 0);
  const lineIndex = Math.max(0, Number(context.lineIndex) || 0);
  const previousEmotion = context.previousEmotion || 'neutral';
  const emotion = inferSpanishEmotion(line.text || '', previousEmotion);
  const action = inferSpanishAction(line.text || '', line.action || line.actionCue || line.cue || '');
  const fallbackAction = FALLBACK_ACTIONS[(shotIndex * 3 + lineIndex * 5) % FALLBACK_ACTIONS.length];
  const actionMap = { exit: 'walk-away', embrace: 'hug', cry: 'sad-reaction', reassure: 'soft-gesture', greet: 'wave', farewell: 'walk-away' };
  const finalAction = action === 'talk'
    ? (emotion === 'triste' ? 'sad-reaction' : emotion === 'enamorado' ? 'soft-gesture' : emotion === 'enojado' ? 'gesture' : fallbackAction)
    : (actionMap[action] || action);
  const camera = ['two-shot', 'medium-close', 'over-shoulder', 'wide', 'close-up', 'reaction'][(shotIndex * 2 + lineIndex * 3) % 6];
  const movement = ['slow-push-in', 'gentle-pan', 'subtle-orbit', 'static-reaction', 'slow-pull-back'][(shotIndex + lineIndex * 2) % 5];
  return {
    speaker: line.voice || '',
    emotion,
    action: finalAction,
    intensity: emotionIntensity(emotion),
    camera,
    movement,
    variationSeed: String(line.voice || 'actor') + ':' + shotIndex + ':' + lineIndex,
  };
}

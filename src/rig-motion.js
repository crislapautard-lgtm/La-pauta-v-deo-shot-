import { getMotionProfile } from './animation/motion-library.js';
export function getRigMotion(state = {}, time = 0, index = 0) {
  const rawAction = String(state.action || 'listen').toLowerCase();
  const ACTION_ALIASES = {
    'walk-away': 'exit', farewell: 'exit', hug: 'embrace',
    'sad-reaction': 'sad', 'soft-gesture': 'hand-on-chest',
    gesture: 'talk', 'look-partner': 'listen', wave: 'greet',
    happy: 'happy', surprise: 'surprise', recoil: 'recoil',
    'get-up': 'getup', 'stand-up': 'stand',
  };
  const action = ACTION_ALIASES[rawAction] || rawAction;
  const emotion = String(state.emotion || '').toLowerCase();
  const t = Number(state.time ?? time) || 0;
  const actionTime = Math.max(0, Number(state.actionTime) || 0);
  const talking = state.isSpeaking === true || Number(state.speechLevel) > 0.018;
  const walking = ['walk','run','exit'].includes(action);
  const jumping = action === 'jump';
  const fast = action === 'run';
  const profile = getMotionProfile({ action, emotion, shotIndex: state.shotIndex, actorIndex: index, characterName: state.characterName });
  const phase = t * (walking ? (fast ? 12 : 7.5) : talking ? 3.6 : 2.1) * profile.gaitRate + index * 1.7 + profile.phaseOffset;
  const stride = walking ? Math.sin(phase) : 0;
  const breath = Math.sin(t * 2.1 * profile.breathRate + index + profile.phaseOffset) * 3.5;
  const talkGesture = talking ? (Math.sin(phase * 1.9 + index * 1.7) * 34 * profile.gestureScale + 18 + profile.armBias) : 0;
  const nod = action === 'nod' ? Math.max(0, Math.sin(t * 8 + index) * 10) : 0;
  const handOnChest = action === 'hand-on-chest';
  const listenerGesture = Math.sin(phase + index) * 3 * profile.swayScale;
  const raised = ['greet','wave','reassure','hand-on-chest'].includes(action)
    ? Math.sin(t * 2.2 * profile.gaitRate + index + profile.phaseOffset) * 16 * profile.gestureScale
    : talking ? talkGesture : listenerGesture;
  const armSwing = walking ? stride * 38 : talking
    ? Math.sin(phase * 1.7 + index * 1.3) * 38 * profile.gestureScale
    : Math.sin(phase * .8 + index) * 4 * profile.swayScale;
  const travel = walking ? Math.min(0.42, actionTime * (fast ? .18 : .095)) : 0;
  const jump = jumping ? Math.abs(Math.sin(Math.min(1, actionTime / 0.9) * Math.PI)) : 0;
  const sad = /sad|cry|triste|llor/.test(emotion) || ['cry','sad'].includes(action);
  const angry = /angry|anger|enoj|furia/.test(emotion) || action === 'angry';
  const happy = /happy|joy|alegr|laugh|enamor|confiad/.test(emotion) || ['happy','laugh','greet'].includes(action);
  const surprised = /surprise|sorpresa|afraid|asustad/.test(emotion) || action === 'surprise';
  return {
    action, emotion, t, actionTime, phase, talking, walking, jumping, jump, stride, breath, raised, armSwing, travel, profile,
    sad, angry, happy, surprised, nod, handOnChest,
    kneeling: action === 'kneel',
    sitting: action === 'sit',
    fallen: action === 'fall',
    gettingUp: action === 'getup',
    getUpProgress: action === 'getup' ? Math.max(0, Math.min(1, actionTime / 1.25)) : 0,
    recoiling: action === 'recoil',
    bodyLean: action === 'fall' ? (Number(state.x) < 0 ? -0.52 : 0.52)
      : action === 'recoil' ? (Number(state.x) < 0 ? -0.16 : 0.16)
      : action === 'turn' ? Math.sin(phase * .55) * .12 : 0,
    bodyBob: walking ? Math.abs(stride) * 18 : breath * .22,
    headTilt: (sad ? -.06 : angry ? .035 : surprised ? -.025 : 0) + Math.sin(t * .8 + index) * .045,
    headNod: nod,
  };
}

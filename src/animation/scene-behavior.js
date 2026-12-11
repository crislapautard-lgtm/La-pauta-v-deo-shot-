export function planListenerReaction({ speakerAction = 'talk', speakerEmotion = 'neutral', listenerAction = 'listen', listenerEmotion = 'neutral', intent = 'conversation' } = {}) {
  if (listenerAction !== 'listen') return { action: listenerAction, emotion: listenerEmotion };
  if (speakerAction === 'cry' || speakerEmotion === 'sad') return { action: 'reassure', emotion: 'sad' };
  if (speakerAction === 'angry' || speakerEmotion === 'angry') return { action: 'recoil', emotion: 'surprise' };
  if (speakerAction === 'embrace') return { action: 'embrace', emotion: 'happy' };
  if (speakerAction === 'exit' || speakerAction === 'farewell' || intent === 'breakup') return { action: 'sad', emotion: 'sad' };
  if (intent === 'conflict') return { action: 'recoil', emotion: 'surprise' };
  if (intent === 'reconciliation') return { action: 'reassure', emotion: 'happy' };
  if (speakerEmotion === 'happy' || speakerEmotion === 'enamorado') return { action: 'happy', emotion: 'happy' };
  return { action: listenerAction, emotion: listenerEmotion };
}

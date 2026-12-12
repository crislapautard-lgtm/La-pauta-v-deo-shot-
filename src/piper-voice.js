const piperSessions = new Map();

export async function getPiperSession(
  voiceId,
  onProgress,
  { TtsSessionClass = null, moduleLoader = () => import('@realtimex/piper-tts-web') } = {},
) {
  if (!voiceId) throw new Error('No se indicó una voz Piper.');
  if (!piperSessions.has(voiceId)) {
    const pending = (async () => {
      const library = TtsSessionClass ? { TtsSession: TtsSessionClass } : await moduleLoader();
      if (typeof library.TtsSession !== 'function') throw new Error('El motor Piper no pudo inicializarse.');
      return new library.TtsSession({
        voiceId,
        allowLocalModels: true,
        fallbackStrategy: 'auto',
        progress: (progress) => onProgress?.(progress),
      });
    })();
    piperSessions.set(voiceId, pending);
    try {
      return await pending;
    } catch (error) {
      piperSessions.delete(voiceId);
      throw error;
    }
  }
  return piperSessions.get(voiceId);
}

export async function synthesizePiperVoice(
  audioContext,
  text,
  voiceId,
  onProgress,
  options = {},
) {
  if (!audioContext?.decodeAudioData) throw new Error('El navegador no puede decodificar el audio local.');
  const session = await getPiperSession(voiceId, onProgress, options);
  const wav = await session.predict(text, (progress) => onProgress?.(progress));
  if (!wav || typeof wav.arrayBuffer !== 'function') throw new Error('Piper no devolvió un archivo WAV válido.');
  const bytes = await wav.arrayBuffer();
  if (!bytes.byteLength) throw new Error('Piper devolvió un audio vacío.');
  try {
    return await audioContext.decodeAudioData(bytes);
  } catch (error) {
    throw new Error(`No se pudo decodificar la voz Piper: ${error?.message || 'WAV no válido'}.`);
  }
}

export function clearPiperSessions() {
  piperSessions.clear();
}

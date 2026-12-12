import test from 'node:test';
import assert from 'node:assert/strict';
import { clearPiperSessions, getPiperSession, synthesizePiperVoice } from './piper-voice.js';

test('crea una sesión Piper por voz y reutiliza la sesión', async () => {
  clearPiperSessions();
  let created = 0;
  class FakeTtsSession {
    constructor(options) {
      created += 1;
      assert.equal(options.voiceId, 'es_MX-ald-x_low');
      assert.equal(options.allowLocalModels, true);
      assert.equal(options.fallbackStrategy, 'auto');
    }
    async predict() { return new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/wav' }); }
  }
  const first = await getPiperSession('es_MX-ald-x_low', null, { TtsSessionClass: FakeTtsSession });
  const second = await getPiperSession('es_MX-ald-x_low', null, { TtsSessionClass: FakeTtsSession });
  assert.equal(first, second);
  assert.equal(created, 1);
  clearPiperSessions();
});

test('sintetiza WAV local y lo decodifica como AudioBuffer', async () => {
  clearPiperSessions();
  let predictedText = '';
  let progressCalls = 0;
  class FakeTtsSession {
    constructor() {}
    async predict(text, onProgress) {
      predictedText = text;
      onProgress?.({ loaded: 21, total: 21 });
      return new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/wav' });
    }
  }
  const decoded = { duration: 1.25, sampleRate: 22050 };
  const context = {
    async decodeAudioData(bytes) {
      assert.equal(bytes.byteLength, 4);
      return decoded;
    },
  };
  const audio = await synthesizePiperVoice(
    context,
    'Hola, esta es una prueba.',
    'es_MX-ald-x_low',
    (progress) => { if (progress.loaded === progress.total) progressCalls += 1; },
    { TtsSessionClass: FakeTtsSession },
  );
  assert.equal(predictedText, 'Hola, esta es una prueba.');
  assert.equal(audio, decoded);
  assert.equal(progressCalls, 1);
  clearPiperSessions();
});

test('rechaza un resultado vacío del motor Piper', async () => {
  clearPiperSessions();
  class FakeTtsSession {
    constructor() {}
    async predict() { return new Blob([], { type: 'audio/wav' }); }
  }
  const context = { async decodeAudioData() { throw new Error('no debería decodificar'); } };
  await assert.rejects(
    synthesizePiperVoice(context, 'Hola', 'es_MX-ald-x_low', null, { TtsSessionClass: FakeTtsSession }),
    /audio vacío/,
  );
  clearPiperSessions();
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProductionPayload, checkProductionServer, normalizeApiUrl, submitProductionJob, waitForProductionResult } from './production-api.js';

test('normaliza la dirección del servidor', () => {
  assert.equal(normalizeApiUrl(' https://video.example/// '), 'https://video.example');
});

test('distingue servidor conectado de motor generativo listo', async () => {
  const ready = await checkProductionServer('https://video.example', async () => ({ ok: true, json: async () => ({ status: 'online', generationReady: true, pipeline: 'own-model' }) }));
  assert.equal(ready.online, true);
  assert.equal(ready.generationReady, true);
  const missing = await checkProductionServer('', async () => { throw new Error('no debe llamar'); });
  assert.equal(missing.generationReady, false);
});

test('no acepta un trabajo cuando el servidor informa error', async () => {
  await assert.rejects(
    submitProductionJob('https://video.example', {}, async () => ({ ok: false, json: async () => ({ message: 'Modelos no configurados' }) })),
    /Modelos no configurados/
  );
});

test('consulta progreso y devuelve solo un resultado terminado', async () => {
  let calls = 0;
  const result = await waitForProductionResult('https://video.example', 'job-1', {
    pollMs: 0, sleep: async () => {},
    fetchImpl: async (url) => {
      calls += 1;
      if (url.endsWith('/result')) return { ok: true, json: async () => ({ url: 'https://cdn.example/video.mp4', mimeType: 'video/mp4' }) };
      return { ok: true, json: async () => calls === 1
        ? ({ status: 'processing', phase: 'voice', progress: 30 })
        : ({ status: 'completed', phase: 'completed', progress: 100 }) };
    },
  });
  assert.equal(result.mimeType, 'video/mp4');
  assert.equal(calls, 3);
});


test('reintenta una pérdida temporal de conexión sin reenviar el trabajo', async () => {
  let statusCalls = 0;
  let totalCalls = 0;
  const result = await waitForProductionResult('https://video.example', 'job-retry', {
    pollMs: 0, sleep: async () => {},
    fetchImpl: async (url) => {
      totalCalls += 1;
      if (url.endsWith('/result')) return { ok: true, status: 200, json: async () => ({ url: 'https://cdn.example/recovered.mp4', mimeType: 'video/mp4' }) };
      statusCalls += 1;
      if (statusCalls === 1) throw new TypeError('Failed to fetch');
      return { ok: true, status: 200, json: async () => ({ status: 'completed', phase: 'completed', progress: 100 }) };
    },
  });
  assert.equal(result.url, 'https://cdn.example/recovered.mp4');
  assert.equal(totalCalls, 3);
  assert.equal(statusCalls, 2);
});

test('incluye el fondo elegido para cada toma en el trabajo remoto', async () => {
  const background = new Blob(['fake-png'], { type: 'image/png' });
  background.name = 'huerto.png';
  const payload = await buildProductionPayload({
    characters: [{ name: 'Rubén', normalizedName: 'RUBEN', file: null }],
    shots: [[{ voice: 'RUBEN', text: 'Hola.' }]],
    format: '9:16',
    takeBackgroundFiles: [background],
  });
  assert.equal(payload.takes[0].background.mimeType, 'image/png');
  assert.match(payload.takes[0].background.dataUrl, /^data:image\/png;base64,/);
});

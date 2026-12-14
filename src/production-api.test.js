import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProductionPayload, checkProductionServer, normalizeApiUrl, submitProductionJob, waitForProductionResult, waitForProductionServer } from './production-api.js';

test('normaliza la dirección del servidor', () => {
  assert.equal(normalizeApiUrl(' https://video.example/// '), 'https://video.example');
});

test('distingue servidor conectado de motor generativo listo', async () => {
  const ready = await checkProductionServer('https://video.example', async () => ({ ok: true, text: async () => JSON.stringify({ status: 'online', generationReady: true, pipeline: 'own-model' }) }));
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

test('espera a que Render despierte antes de iniciar la producción', async () => {
  let checks = 0;
  const health = await waitForProductionServer('https://video.example', {
    attempts: 3,
    intervalMs: 0,
    sleep: async () => {},
    fetchImpl: async () => {
      checks += 1;
      return {
        ok: checks === 3,
        status: checks === 3 ? 200 : 503,
        text: async () => JSON.stringify(checks === 3
          ? { status: 'online', generationReady: true, pipeline: 'agnes' }
          : { status: 'starting', generationReady: false, message: 'Render despertando' }),
      };
    },
  });
  assert.equal(health.generationReady, true);
  assert.equal(checks, 3);
});

test('no comienza producción si Render no despierta', async () => {
  await assert.rejects(
    waitForProductionServer('https://video.example', {
      attempts: 2,
      intervalMs: 0,
      sleep: async () => {},
      fetchImpl: async () => { throw new TypeError('Failed to fetch'); },
    }),
    /Comprueba que CORS_ORIGIN permita/
  );
});


test('recupera cortes de red y respuestas 503 sin reenviar la toma', async () => {
  let statusCalls = 0;
  let totalCalls = 0;
  const result = await waitForProductionResult('https://video.example', 'job-recovery', {
    pollMs: 0,
    sleep: async () => {},
    fetchImpl: async (url) => {
      totalCalls += 1;
      if (url.endsWith('/result')) {
        return { ok: true, status: 200, json: async () => ({ url: 'https://cdn.example/recovered.mp4', mimeType: 'video/mp4' }) };
      }
      statusCalls += 1;
      if (statusCalls === 1) throw new TypeError('Failed to fetch');
      if (statusCalls === 2) return { ok: false, status: 503, json: async () => ({ message: 'Render despertando' }) };
      return { ok: true, status: 200, json: async () => ({ status: 'completed', phase: 'completed', progress: 100 }) };
    },
  });
  assert.equal(result.url, 'https://cdn.example/recovered.mp4');
  assert.equal(statusCalls, 3);
  assert.equal(totalCalls, 4);
});

test('crea personajes desde el guion sin foto y conecta el plan del director', async () => {
  const payload = await buildProductionPayload({
    characters: [{ name: 'Rubén', normalizedName: 'RUBEN', file: null, fruitType: 'mango' }],
    shots: [[{ voice: 'RUBEN', text: 'Te quiero.' }]],
    format: '9:16',
    directorPlan: { shots: [{ number: 1, scene: 'noche-romantica', performances: [{ speaker: 'RUBEN', emotion: 'enamorado', action: 'soft-gesture' }] }] },
  });
  assert.equal(payload.characters[0].name, 'Rubén');
  assert.equal(payload.characters[0].fruitType, 'mango');
  assert.equal(payload.characters[0].image, undefined);
  assert.equal(payload.takes[0].director.scene, 'noche-romantica');
  assert.equal(payload.takes[0].dialogues[0].characterId, 'character-1');
});

test('adjunta el escenario personalizado correspondiente a cada toma', async () => {
  const background = new Blob(['png-test'], { type: 'image/png' });
  const payload = await buildProductionPayload({
    characters: [{ name: 'Mango', normalizedName: 'MANGO', file: null }],
    shots: [[{ voice: 'MANGO', text: 'Hola.' }]],
    format: '9:16',
    takeBackgroundFiles: [background],
  });
  assert.equal(payload.takes[0].background.mimeType, 'image/png');
  assert.match(payload.takes[0].background.dataUrl, /^data:image\/png;base64,/);
});

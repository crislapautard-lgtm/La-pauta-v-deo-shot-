import test from 'node:test';
import assert from 'node:assert/strict';
import { createVideoShotServer, validateJobPayload } from './index.js';

function validPayload() {
  const image = { mimeType: 'image/png', dataUrl: 'data:image/png;base64,aGVsbG8=' };
  return {
    format: '9:16',
    characters: [{ id: 'carlos', name: 'Carlos', image }, { id: 'rocio', name: 'Rocío', image }],
    takes: [
      { number: 1, dialogues: [{ characterId: 'carlos', text: 'Tenemos que hablar.' }, { characterId: 'rocio', text: 'Te escucho.' }] },
      { number: 2, dialogues: [{ characterId: 'rocio', text: 'Me voy.' }] },
    ],
  };
}

async function withServer(options, run) {
  const server = createVideoShotServer(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  try { await run(`http://127.0.0.1:${address.port}`); }
  finally { await new Promise((resolve) => server.close(resolve)); }
}

test('valida personajes, fotos, tomas y diálogos', () => {
  assert.equal(validateJobPayload(validPayload()), '');
  const invalid = validPayload();
  invalid.takes[1].dialogues[0].characterId = 'desconocido';
  assert.match(validateJobPayload(invalid), /personaje inexistente/);
});

test('explica que no hay generador configurado y no finge crear un vídeo', async () => {
  await withServer({}, async (base) => {
    const health = await fetch(base + '/api/health').then((r) => r.json());
    assert.equal(health.generationReady, false);
    const response = await fetch(base + '/api/jobs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(validPayload()) });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, 'PIPELINE_NOT_CONFIGURED');
  });
});

test('acepta un trabajo con adaptador y expone estado y resultado', async () => {
  await withServer({ pipeline: { name: 'test-pipeline', async process(payload, context) {
    context.reportProgress({ phase: 'render', progress: 60 });
    return { url: 'https://example.test/video.mp4', durationSeconds: 12 };
  } } }, async (base) => {
    const response = await fetch(base + '/api/jobs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(validPayload()) });
    assert.equal(response.status, 202);
    const { jobId } = await response.json();
    let state;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      state = await fetch(base + '/api/jobs/' + jobId).then((r) => r.json());
      if (state.status === 'completed' || state.status === 'failed') break;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(state.status, 'completed');
    const result = await fetch(base + '/api/jobs/' + jobId + '/result').then((r) => r.json());
    assert.equal(result.mimeType, 'video/mp4');
    assert.equal(result.durationSeconds, 12);
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createVideoShotServer, validateJobPayload } from './index.js';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
  const server = createVideoShotServer({ apiToken: 'test-token', ...options });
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
    const response = await fetch(base + '/api/jobs', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer test-token' }, body: JSON.stringify(validPayload()) });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, 'PIPELINE_NOT_CONFIGURED');
  });
});

test('acepta un trabajo con adaptador y expone estado y resultado', async () => {
  await withServer({ pipeline: { name: 'test-pipeline', async process(payload, context) {
    context.reportProgress({ phase: 'render', progress: 60 });
    return { url: 'https://example.test/video.mp4', durationSeconds: 12 };
  } } }, async (base) => {
    const response = await fetch(base + '/api/jobs', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer test-token' }, body: JSON.stringify(validPayload()) });
    assert.equal(response.status, 202);
    const { jobId } = await response.json();
    let state;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      state = await fetch(base + '/api/jobs/' + jobId, { headers: { authorization: 'Bearer test-token' } }).then((r) => r.json());
      if (state.status === 'completed' || state.status === 'failed') break;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(state.status, 'completed');
    const result = await fetch(base + '/api/jobs/' + jobId + '/result', { headers: { authorization: 'Bearer test-token' } }).then((r) => r.json());
    assert.equal(result.mimeType, 'video/mp4');
    assert.equal(result.durationSeconds, 12);
  });
});


test('transmite el MP4 terminado y permite descargar fragmentos Range', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pauta-video-stream-'));
  const filePath = join(directory, 'final.mp4');
  await writeFile(filePath, '0123456789');
  try {
    await withServer({ pipeline: { name: 'stream-test', async process(_payload, { jobId }) {
      return { url: `https://video.example/api/jobs/${jobId}/video`, filePath, mimeType: 'video/mp4', durationSeconds: 30 };
    } } }, async (base) => {
      const submitted = await fetch(base + '/api/jobs', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer test-token' }, body: JSON.stringify(validPayload()) });
      const { jobId } = await submitted.json();
      let state;
      for (let attempt = 0; attempt < 20; attempt += 1) {
        state = await fetch(base + '/api/jobs/' + jobId, { headers: { authorization: 'Bearer test-token' } }).then((response) => response.json());
        if (state.status === 'completed' || state.status === 'failed') break;
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      assert.equal(state.status, 'completed');
      const result = await fetch(base + '/api/jobs/' + jobId + '/result', { headers: { authorization: 'Bearer test-token' } }).then((response) => response.json());
      assert.equal(result.url, `https://video.example/api/jobs/${jobId}/video`);
      const range = await fetch(base + '/api/jobs/' + jobId + '/video', { headers: { range: 'bytes=2-5' } });
      assert.equal(range.status, 206);
      assert.equal(range.headers.get('content-range'), 'bytes 2-5/10');
      assert.equal(await range.text(), '2345');
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});


test('sirve fotogramas temporales de continuidad sin exponer archivos arbitrarios', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pauta-reference-frame-'));
  const filePath = join(directory, 'frame.jpg');
  const frameId = '123e4567-e89b-12d3-a456-426614174000';
  await writeFile(filePath, Buffer.from('jpeg-frame'));
  const publicFrames = new Map([[frameId, filePath]]);
  try {
    await withServer({ publicFrames }, async (base) => {
      const response = await fetch(base + '/api/reference-frames/' + frameId + '.jpg');
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'image/jpeg');
      assert.equal(await response.text(), 'jpeg-frame');
      publicFrames.delete(frameId);
      const expired = await fetch(base + '/api/reference-frames/' + frameId + '.jpg');
      assert.equal(expired.status, 404);
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('bloquea trabajos sin token de acceso y cuando el servidor no tiene token configurado', async () => {
  await withServer({ pipeline: { name: 'protected', async process() { throw new Error('no debe ejecutarse'); } } }, async (base) => {
    const denied = await fetch(base + '/api/jobs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(validPayload()) });
    assert.equal(denied.status, 401);
    assert.equal((await denied.json()).error, 'UNAUTHORIZED');
  });
  await withServer({ apiToken: '', pipeline: { name: 'unsafe', async process() {} } }, async (base) => {
    const health = await fetch(base + '/api/health').then((response) => response.json());
    assert.equal(health.generationReady, false);
    const denied = await fetch(base + '/api/jobs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(validPayload()) });
    assert.equal(denied.status, 503);
    assert.equal((await denied.json()).error, 'API_TOKEN_NOT_CONFIGURED');
  });
});

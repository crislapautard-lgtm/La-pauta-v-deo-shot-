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


test('acepta personajes creados desde el guion sin fotografías', () => {
  const input = validPayload();
  for (const person of input.characters) delete person.image;
  assert.equal(validateJobPayload(input), '');
});

test('valida personajes, fotos opcionales, tomas y diálogos', () => {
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

test('encola trabajos simultáneos y los procesa de uno en uno', async () => {
  const order = [];
  let active = 0;
  let maxActive = 0;
  await withServer({ pipeline: { name: 'queue-test', async process(_payload, { jobId }) {
    active += 1;
    maxActive = Math.max(maxActive, active);
    order.push('start:' + jobId);
    await new Promise((resolve) => setTimeout(resolve, 25));
    order.push('end:' + jobId);
    active -= 1;
    return { url: 'https://example.test/' + jobId + '.mp4', mimeType: 'video/mp4' };
  } } }, async (base) => {
    const headers = { 'content-type': 'application/json', authorization: 'Bearer test-token' };
    const [firstResponse, secondResponse] = await Promise.all([
      fetch(base + '/api/jobs', { method: 'POST', headers, body: JSON.stringify(validPayload()) }),
      fetch(base + '/api/jobs', { method: 'POST', headers, body: JSON.stringify(validPayload()) }),
    ]);
    assert.equal(firstResponse.status, 202);
    assert.equal(secondResponse.status, 202);
    const first = await firstResponse.json();
    const second = await secondResponse.json();
    assert.ok(first.jobId && second.jobId);
    let states = [];
    for (let attempt = 0; attempt < 100; attempt += 1) {
      states = await Promise.all([first.jobId, second.jobId].map((id) => fetch(base + '/api/jobs/' + id, { headers: { authorization: 'Bearer test-token' } }).then((response) => response.json())));
      if (states.every((state) => state.status === 'completed')) break;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.deepEqual(states.map((state) => state.status), ['completed', 'completed']);
    assert.equal(maxActive, 1);
    assert.equal(order.length, 4);
    assert.equal(order[0].split(':')[0], 'start');
    assert.equal(order[1].split(':')[0], 'end');
    assert.equal(order[2].split(':')[0], 'start');
    assert.equal(order[3].split(':')[0], 'end');
  });
});

test('rechaza fondos personalizados que no sean PNG o JPEG base64', () => {
  const input = validPayload();
  input.takes[0].background = { mimeType: 'image/gif', dataUrl: 'data:image/gif;base64,Zm9v' };
  assert.match(validateJobPayload(input), /fondo personalizado/);
});

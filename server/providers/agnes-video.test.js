import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildAgnesPrompt, buildAgnesRequest, createAgnesVideoPipeline } from './agnes-video.js';

function payload() {
  const image = { mimeType: 'image/png', dataUrl: 'data:image/png;base64,aGVsbG8=' };
  return {
    format: '9:16',
    characters: [
      { id: 'carlos', name: 'Carlos', image },
      { id: 'rocio', name: 'Rocío', image },
      { id: 'extra', name: 'Extra', image },
    ],
    takes: [
      { number: 1, dialogues: [{ characterId: 'carlos', text: 'Te quiero.' }, { characterId: 'rocio', text: 'Tenemos que hablar.' }] },
      { number: 2, dialogues: [{ characterId: 'rocio', text: 'Me voy.' }] },
    ],
  };
}

test('crea prompts cinematográficos en español y solo incluye las fotos de quienes hablan', () => {
  const input = payload();
  const request = buildAgnesRequest(input.takes[0], input.characters, input.format);
  assert.equal(request.model, 'agnes-video-2.5-flash');
  assert.equal(request.mode, 'reference');
  assert.equal(request.seconds, '10');
  assert.equal(request.aspect_ratio, '9:16');
  assert.equal(request.images.length, 2);
  assert.match(request.prompt, /Carlos: «Te quiero/);
  assert.match(request.prompt, /Rocío: «Tenemos que hablar/);
  assert.match(request.prompt, /sincronía labial visual/);
  assert.match(request.prompt, /personajes completos/);
  assert.doesNotMatch(request.prompt, /Extra/);
  assert.match(buildAgnesPrompt(input.takes[0], input.characters, input.format), /fruti-novela/i);
  assert.notEqual(
    buildAgnesPrompt(input.takes[0], input.characters, input.format, 0),
    buildAgnesPrompt(input.takes[0], input.characters, input.format, 1),
    'cada toma debe poder recibir una dirección de cámara distinta'
  );
});

test('pipeline genera un clip por toma, los concatena y devuelve una URL propia', async () => {
  const input = payload();
  const outputDir = await mkdtemp(join(tmpdir(), 'pauta-output-test-'));
  let submitted = 0;
  let downloaded = 0;
  let ffmpegCalls = 0;
  const fetchImpl = async (url) => {
    if (String(url).endsWith('/v1/videos')) {
      submitted += 1;
      return new Response(JSON.stringify({ video_id: 'task-' + submitted }), { status: 200 });
    }
    if (String(url).includes('/agnesapi?')) {
      return new Response(JSON.stringify({ status: 'completed', video_url: 'https://cdn.example/clip-' + submitted + '.mp4' }), { status: 200 });
    }
    if (String(url).startsWith('https://cdn.example/')) {
      downloaded += 1;
      return new Response(Buffer.from('fake-mp4-clip'), { status: 200, headers: { 'content-type': 'video/mp4' } });
    }
    throw new Error('Unexpected URL: ' + url);
  };
  const pipeline = createAgnesVideoPipeline({
    apiKey: 'test-key',
    publicBaseUrl: 'https://videos.example',
    outputDir,
    fetchImpl,
    generateVoiceTracks: async () => [],
    runFfmpeg: async (args) => {
      ffmpegCalls += 1;
      const target = args[args.length - 1];
      const { writeFile } = await import('node:fs/promises');
      await writeFile(target, Buffer.from('final-mp4'));
    },
  });
  try {
    const result = await pipeline.process(input, { jobId: 'job-123', reportProgress() {} });
    assert.equal(submitted, 2);
    assert.equal(downloaded, 2);
    assert.equal(ffmpegCalls, 1);
    assert.equal(result.url, 'https://videos.example/api/jobs/job-123/video');
    assert.equal(result.mimeType, 'video/mp4');
    assert.equal(result.durationSeconds, 20);
    assert.equal((await readFile(result.filePath)).toString(), 'final-mp4');
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test('reintenta cuando Agnes devuelve HTTP 200 con error de cola llena', async () => {
  const input = payload();
  input.takes = [input.takes[0]];
  const outputDir = await mkdtemp(join(tmpdir(), 'pauta-queue-test-'));
  let submits = 0;
  let waits = 0;
  const fetchImpl = async (url) => {
    if (String(url).endsWith('/v1/videos')) {
      submits += 1;
      if (submits === 1) return new Response(JSON.stringify({ error: 'video queue is full, please retry later (request id: test-123)' }), { status: 200 });
      return new Response(JSON.stringify({ video_id: 'task-retry-ok' }), { status: 200 });
    }
    if (String(url).includes('/agnesapi?')) {
      waits += 1;
      return new Response(JSON.stringify({ status: 'completed', video_url: 'https://cdn.example/retried.mp4' }), { status: 200 });
    }
    if (String(url).startsWith('https://cdn.example/')) return new Response(Buffer.from('clip'), { status: 200 });
    throw new Error('Unexpected URL: ' + url);
  };
  const pipeline = createAgnesVideoPipeline({
    apiKey: 'test-key',
    publicBaseUrl: 'https://videos.example',
    outputDir,
    fetchImpl,
    sleepImpl: async () => {},
    generateVoiceTracks: async () => [],
    runFfmpeg: async (args) => {
      const { writeFile } = await import('node:fs/promises');
      await writeFile(args[args.length - 1], Buffer.from('final-mp4'));
    },
  });
  try {
    const result = await pipeline.process(input, { jobId: 'job-queue-retry', reportProgress() {} });
    assert.equal(submits, 2, 'debe volver a enviar solo después de detectar la cola llena');
    assert.equal(waits, 1);
    assert.equal(result.mimeType, 'video/mp4');
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test('falla inmediatamente si Agnes devuelve un estado vacío o desconocido', async () => {
  const input = payload();
  input.takes = [input.takes[0]];
  const outputDir = await mkdtemp(join(tmpdir(), 'pauta-invalid-state-test-'));
  let polls = 0;
  const pipeline = createAgnesVideoPipeline({
    apiKey: 'test-key',
    publicBaseUrl: 'https://videos.example',
    outputDir,
    fetchImpl: async (url) => {
      if (String(url).endsWith('/v1/videos')) return new Response(JSON.stringify({ video_id: 'task-invalid-state' }), { status: 200 });
      if (String(url).includes('/agnesapi?')) {
        polls += 1;
        return new Response(JSON.stringify({ status: 'waiting_for_magic' }), { status: 200 });
      }
      throw new Error('Unexpected URL: ' + url);
    },
    sleepImpl: async () => {},
    generateVoiceTracks: async () => [],
  });
  try {
    await assert.rejects(
      pipeline.process(input, { jobId: 'job-invalid-state', reportProgress() {} }),
      /estado desconocido/
    );
    assert.equal(polls, 1, 'no debe esperar 15 minutos ante un estado no reconocido');
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test('no inicia generación si falta una clave del proveedor', async () => {
  const pipeline = createAgnesVideoPipeline({ apiKey: '', publicBaseUrl: 'https://videos.example' });
  await assert.rejects(
    pipeline.process(payload(), { jobId: 'job-1', reportProgress() {} }),
    /Falta AGNES_API_KEY/
  );
});

test('falla rápido y con mensaje claro si la cola de Agnes sigue llena', async () => {
  const input = payload();
  input.takes = [input.takes[0]];
  const outputDir = await mkdtemp(join(tmpdir(), 'pauta-queue-full-test-'));
  let submits = 0;
  let waits = 0;
  const pipeline = createAgnesVideoPipeline({
    apiKey: 'test-key',
    publicBaseUrl: 'https://videos.example',
    outputDir,
    fetchImpl: async (url) => {
      if (String(url).endsWith('/v1/videos')) {
        submits += 1;
        return new Response(JSON.stringify({ error: 'video queue is full, please retry later' }), { status: 200 });
      }
      if (String(url).includes('/agnesapi?')) waits += 1;
      throw new Error('Unexpected URL: ' + url);
    },
    sleepImpl: async () => {},
    generateVoiceTracks: async () => [],
  });
  try {
    await assert.rejects(
      pipeline.process(input, { jobId: 'job-queue-full', reportProgress() {} }),
      /cola de vídeos llena/
    );
    assert.equal(submits, 5, 'limita los intentos de envío a cinco');
    assert.equal(waits, 0, 'no consulta una tarea que Agnes nunca aceptó');
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

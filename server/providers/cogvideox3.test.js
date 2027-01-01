import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildCogVideoX3Request, createCogVideoX3Pipeline } from './cogvideox3.js';

function payload() {
  const image = { mimeType: 'image/png', dataUrl: 'data:image/png;base64,aGVsbG8=' };
  return {
    format: '9:16',
    characters: [{ id: 'mango', name: 'Rubén', image }, { id: 'fresa', name: 'Luisa', image }],
    takes: [
      { number: 1, dialogues: [{ characterId: 'mango', text: 'Te quiero.' }, { characterId: 'fresa', text: 'Tenemos que hablar.' }] },
      { number: 2, dialogues: [{ characterId: 'fresa', text: 'Me voy.' }] },
    ],
  };
}

test('prepara CogVideoX-3 con referencia de personaje y 10 segundos verticales', () => {
  const input = payload();
  const request = buildCogVideoX3Request(input.takes[0], input.characters, input.format);
  assert.equal(request.model, 'cogvideox-3');
  assert.equal(request.duration, 10);
  assert.equal(request.size, '720x1280');
  assert.equal(request.fps, 30);
  assert.equal(request.image_url, input.characters[0].image.dataUrl);
  assert.equal(request.prompt.length <= 512, true);
  assert.match(request.prompt, /<Picture 1>/);
  assert.match(request.prompt, /Frutinovela 2D premium/);
  assert.doesNotMatch(request.prompt, /CGI 3D/);
  assert.equal(request.quality, 'quality');
  const nextClip = buildCogVideoX3Request(input.takes[0], input.characters, input.format, 1, 'data:image/jpeg;base64,ZmFrZQ==');
  assert.equal(nextClip.image_url, 'data:image/jpeg;base64,ZmFrZQ==');
  assert.match(nextClip.prompt, /Continuar desde el fotograma sin rediseñar/);
});

test('genera tres planos por toma, consulta async-result y ensambla un MP4', async () => {
  const input = payload();
  const outputDir = await mkdtemp(join(tmpdir(), 'pauta-cogvideo-test-'));
  let submitted = 0;
  let downloaded = 0;
  const fetchImpl = async (url) => {
    if (String(url).endsWith('/videos/generations')) {
      submitted += 1;
      return new Response(JSON.stringify({ id: 'task-' + submitted, task_status: 'PROCESSING' }), { status: 200 });
    }
    if (String(url).includes('/async-result/')) {
      return new Response(JSON.stringify({ task_status: 'SUCCESS', video_result: [{ url: 'https://cdn.example/' + submitted + '.mp4' }] }), { status: 200 });
    }
    if (String(url).startsWith('https://cdn.example/')) {
      downloaded += 1;
      return new Response(Buffer.from('clip-data'), { status: 200 });
    }
    throw new Error('Unexpected URL ' + url);
  };
  const pipeline = createCogVideoX3Pipeline({
    apiKey: 'test-key',
    publicBaseUrl: 'https://videos.example',
    outputDir,
    fetchImpl,
    generateVoiceTracks: async () => [],
    runFfmpeg: async (args) => {
      const { writeFile } = await import('node:fs/promises');
      await writeFile(args[args.length - 1], 'final-video');
    },
  });
  try {
    const result = await pipeline.process(input, { jobId: 'job-1', reportProgress() {} });
    assert.equal(submitted, 6);
    assert.equal(downloaded, 6);
    assert.equal(result.durationSeconds, 60);
    assert.equal(result.url, 'https://videos.example/api/jobs/job-1/video');
    assert.equal((await readFile(result.filePath)).toString(), 'final-video');
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test('rechaza la falta de clave y referencias no compatibles', async () => {
  const noKey = createCogVideoX3Pipeline({ apiKey: '', publicBaseUrl: 'https://videos.example' });
  await assert.rejects(noKey.process(payload(), { jobId: 'job', reportProgress() {} }), /Falta ZHIPU_API_KEY/);
  const invalid = payload();
  invalid.characters[0].image.dataUrl = 'data:image/webp;base64,aGVsbG8=';
  assert.throws(() => buildCogVideoX3Request(invalid.takes[0], invalid.characters, '9:16'), /PNG o JPG/);
});

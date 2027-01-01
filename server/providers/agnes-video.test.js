import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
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

test('crea prompts en español y solo incluye las fotos de quienes hablan', () => {
  const input = payload();
  const request = buildAgnesRequest(input.takes[0], input.characters, input.format);
  assert.equal(request.model, 'agnes-video-2.5-flash');
  assert.equal(request.mode, 'reference');
  assert.equal(request.seconds, '10');
  assert.equal(request.aspect_ratio, '9:16');
  assert.equal(request.images.length, 2);
  assert.equal(request.mode, 'reference');
  assert.match(request.prompt, /<Picture 1>/);
  assert.match(request.prompt, /Carlos: «Te quiero/);
  assert.match(request.prompt, /Rocío: «Tenemos que hablar/);
  assert.doesNotMatch(request.prompt, /Extra/);
  assert.match(buildAgnesPrompt(input.takes[0], input.characters, input.format), /fruti-novela 2D premium/);
  assert.match(request.prompt, /sombreado cel 2D/);
  assert.match(request.prompt, /No render 3D/);
  const continuation = buildAgnesRequest(input.takes[0], input.characters, input.format, 1, 'data:image/jpeg;base64,ZmFrZQ==');
  assert.equal(continuation.mode, 'keyframe');
  assert.equal(continuation.first_frame, 'data:image/jpeg;base64,ZmFrZQ==');
  assert.equal('images' in continuation, false);
});

test('pipeline genera tres planos por toma, los concatena y devuelve una URL propia', async () => {
  const input = payload();
  const outputDir = await mkdtemp(join(tmpdir(), 'pauta-output-test-'));
  let submitted = 0;
  let downloaded = 0;
  let ffmpegCalls = 0;
  const fetchImpl = async (url, options = {}) => {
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
    publishFrame: async (framePath) => 'https://videos.example/api/reference-frames/' + framePath.split('/').pop().replace('.jpg', '') + '.jpg',
    runFfmpeg: async (args) => {
      ffmpegCalls += 1;
      const target = args[args.length - 1];
      const { writeFile } = await import('node:fs/promises');
      await writeFile(target, Buffer.from('final-mp4'));
    },
  });
  try {
    const result = await pipeline.process(input, { jobId: 'job-123', reportProgress() {} });
    assert.equal(submitted, 6);
    assert.equal(downloaded, 6);
    assert.equal(ffmpegCalls, 5);
    assert.equal(result.url, 'https://videos.example/api/jobs/job-123/video');
    assert.equal(result.mimeType, 'video/mp4');
    assert.equal(result.durationSeconds, 60);
    assert.equal((await readFile(result.filePath)).toString(), 'final-mp4');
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

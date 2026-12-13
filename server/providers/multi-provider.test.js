import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBalancedVideoPipeline } from './multi-provider.js';

test('reparte tomas completas entre proveedores y une sus MP4 en orden', async () => {
  const outputDir = await mkdtemp(join(tmpdir(), 'pauta-balanced-output-'));
  const tempFiles = [];
  const assignments = [];
  const providers = ['agnes-video-2.5-flash', 'zhipu-cogvideox-3'].map((name) => ({
    name,
    async process(payload, { jobId, reportProgress }) {
      assignments.push({ name, take: payload.takes[0].number });
      reportProgress({ phase: 'clip finalizado', progress: 90 });
      const filePath = join(outputDir, jobId + '.mp4');
      await writeFile(filePath, name + '-take-' + payload.takes[0].number);
      tempFiles.push(filePath);
      return { filePath, durationSeconds: 30, mimeType: 'video/mp4' };
    },
  }));
  let ffmpegCalls = 0;
  const pipeline = createBalancedVideoPipeline({
    providers,
    publicBaseUrl: 'https://videos.example',
    outputDir,
    runFfmpeg: async (args) => {
      ffmpegCalls += 1;
      const target = args[args.length - 1];
      await writeFile(target, 'joined-mp4');
    },
  });
  try {
    const result = await pipeline.process({
      format: '9:16',
      characters: [],
      takes: [{ number: 1, dialogues: [] }, { number: 2, dialogues: [] }, { number: 3, dialogues: [] }],
    }, { jobId: 'balanced-job', reportProgress() {} });
    assert.deepEqual(assignments, [
      { name: 'agnes-video-2.5-flash', take: 1 },
      { name: 'zhipu-cogvideox-3', take: 2 },
      { name: 'agnes-video-2.5-flash', take: 3 },
    ]);
    assert.equal(result.durationSeconds, 90);
    assert.equal(result.url, 'https://videos.example/api/jobs/balanced-job/video');
    assert.equal(ffmpegCalls, 1);
    assert.equal((await readFile(result.filePath)).toString(), 'joined-mp4');
    for (const file of tempFiles) await assert.rejects(readFile(file));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test('no permite balanced con un solo proveedor', () => {
  assert.throws(() => createBalancedVideoPipeline({ providers: [{ name: 'solo' }] }), /al menos dos proveedores/);
});

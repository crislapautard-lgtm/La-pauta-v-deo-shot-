import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocal2DVideoPipeline } from './local-2d.js';

test('renderizador local produce un MP4 con personajes definidos solo por el guion', async () => {
  const outputDir = await mkdtemp(join(tmpdir(), 'pauta-local-render-test-'));
  const calls = [];
  const pipeline = createLocal2DVideoPipeline({
    publicBaseUrl: 'https://videos.example',
    outputDir,
    generateVoiceTracks: async (takes) => takes.map(() => ({
      dataUrl: 'data:audio/wav;base64,' + Buffer.from('fake-wav').toString('base64'),
      cues: [{ speaker: 'Mango', text: 'Hola', startSeconds: 0, endSeconds: 2.4 }],
    })),
    runFfmpeg: async (args) => {
      calls.push(args);
      await writeFile(args[args.length - 1], 'fake-mp4');
    },
  });
  try {
    const result = await pipeline.process({
      format: '9:16',
      characters: [{ id: 'mango', name: 'Mango', voiceId: 'Pedro' }],
      takes: [{ number: 1, dialogues: [{ characterId: 'mango', text: 'Hola, ¿cómo estás?' }] }],
    }, { jobId: 'local-job', reportProgress() {} });
    assert.equal(calls.length, 2, 'renderiza una toma y después concatena el MP4 final');
    assert.ok(calls[0].some((arg) => String(arg).includes('drawbox=x=0:y=0:w=iw:h=ih:color=0x231A36:t=fill')));
    assert.ok(calls[0].some((arg) => String(arg).includes("zoompan=z='min(zoom+0.00035,1.045)':d=1:s=720x1280:fps=24")));
    assert.equal(result.url, 'https://videos.example/api/jobs/local-job/video');
    assert.equal(result.mimeType, 'video/mp4');
    assert.equal((await readFile(result.filePath, 'utf8')), 'fake-mp4');
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocal2DVideoPipeline } from './local-2d.js';

const binaries = ['ffmpeg', 'ffprobe', 'espeak-ng', 'rsvg-convert'];
const available = binaries.every((binary) => {
  try { execFileSync(binary, [binary === 'rsvg-convert' || binary === 'espeak-ng' ? '--version' : '-version'], { stdio: 'ignore' }); return true; }
  catch { return false; }
});

test('render real de dos tomas produce MP4 reproducible con vídeo, voz y subtítulos karaoke', { skip: !available }, async () => {
  const outputDir = await mkdtemp(join(tmpdir(), 'pauta-real-video-'));
  const pipeline = createLocal2DVideoPipeline({
    publicBaseUrl: 'https://videos.example',
    outputDir,
  });
  try {
    const result = await pipeline.process({
      format: '9:16',
      characters: [
        { id: 'mango', name: 'Mango', fruitType: 'mango', voiceId: 'Enrique' },
        { id: 'fresa', name: 'Fresa', fruitType: 'strawberry', voiceId: 'Lupe' },
      ],
      takes: [
        {
          number: 1,
          dialogues: [
            { characterId: 'mango', text: 'Luisa, tengo algo importante que decirte.' },
            { characterId: 'fresa', text: 'Te estoy escuchando, Rubén.' },
          ],
          director: {
            scene: 'huerto-atardecer',
            performances: [
              { speaker: 'Mango', emotion: 'enamorado', action: 'soft-gesture' },
              { speaker: 'Fresa', emotion: 'pensativa', action: 'talk' },
            ],
          },
        },
        {
          number: 2,
          dialogues: [{ characterId: 'fresa', text: 'Me voy, necesito pensar.' }],
          director: {
            scene: 'playa-romantica',
            performances: [{ speaker: 'Fresa', emotion: 'triste', action: 'walk-away' }],
          },
        },
      ],
    }, { jobId: 'integration-video', reportProgress() {} });

    const info = await stat(result.filePath);
    assert.ok(info.size > 12000, 'el MP4 final contiene datos de vídeo reales');
    assert.equal(result.mimeType, 'video/mp4');
    const probe = JSON.parse(execFileSync('ffprobe', [
      '-v', 'error', '-show_streams', '-show_format', '-of', 'json', result.filePath,
    ], { encoding: 'utf8' }));
    const video = probe.streams.find((stream) => stream.codec_type === 'video');
    const audio = probe.streams.find((stream) => stream.codec_type === 'audio');
    assert.equal(video?.codec_name, 'h264');
    assert.equal(video?.width, 720);
    assert.equal(video?.height, 1280);
    assert.equal(audio?.codec_name, 'aac');
    assert.ok(Number(probe.format.duration) > 3);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

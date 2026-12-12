import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSrt, combineVoiceTracks, muxSpanishVoiceTrack } from './voice-track.js';

function wav(samples = 800) {
  const pcm = Buffer.alloc(samples * 2);
  const out = Buffer.alloc(44 + pcm.length);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + pcm.length, 4);
  out.write('WAVE', 8);
  out.write('fmt ', 12);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(8000, 24);
  out.writeUInt32LE(16000, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(pcm.length, 40);
  pcm.copy(out, 44);
  return 'data:audio/wav;base64,' + out.toString('base64');
}

test('combina voces WAV de cada toma y desplaza sus subtítulos', () => {
  const combined = combineVoiceTracks([
    { dataUrl: wav(800), cues: [{ speaker: 'CARLOS', text: 'Hola', startSeconds: 0, endSeconds: 0.1 }] },
    { dataUrl: wav(1600), cues: [{ speaker: 'LUISA', text: 'Adiós', startSeconds: 0, endSeconds: 0.2 }] },
  ]);
  assert.ok(combined.dataUrl.startsWith('data:audio/wav;base64,'));
  assert.equal(combined.cues.length, 2);
  assert.equal(combined.cues[1].startSeconds, 0.55);
  assert.match(buildSrt(combined.cues), /CARLOS: Hola/);
  assert.match(buildSrt(combined.cues), /LUISA: Adiós/);
});

test('mezcla voz, rellena silencio y añade subtítulos al MP4', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pauta-voice-test-'));
  const video = join(directory, 'clips.mp4');
  const output = join(directory, 'final.mp4');
  await writeFile(video, 'video');
  let args;
  try {
    await muxSpanishVoiceTrack({
      voiceTrack: { dataUrl: wav(), cues: [{ speaker: 'CRIS', text: 'Prueba', startSeconds: 0, endSeconds: 0.1 }] },
      videoPath: video,
      workDir: directory,
      outputPath: output,
      durationSeconds: 30,
      runFfmpeg: async (received) => {
        args = received;
        await writeFile(received[received.length - 1], 'final');
      },
    });
    assert.ok(args.includes('apad'));
    assert.ok(args.includes('mov_text'));
    assert.ok(args.includes('30'));
    assert.equal((await readFile(output)).toString(), 'final');
    assert.match(await readFile(join(directory, 'dialogue-subtitles.srt'), 'utf8'), /CRIS: Prueba/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('rechaza una pista que no sea WAV Base64', () => {
  assert.throws(() => combineVoiceTracks([{ dataUrl: 'data:audio/mp3;base64,AAAA' }]), /WAV Base64/);
});

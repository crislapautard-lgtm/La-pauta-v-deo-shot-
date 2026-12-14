import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocal2DVideoPipeline } from './local-2d.js';

test('renderizador local produce un MP4 con personajes 2D completos y director por toma', async () => {
  const outputDir = await mkdtemp(join(tmpdir(), 'pauta-local-render-test-'));
  const calls = [];
  const svgFiles = [];
  const pipeline = createLocal2DVideoPipeline({
    publicBaseUrl: 'https://videos.example',
    outputDir,
    generateVoiceTracks: async (takes) => takes.map(() => ({
      dataUrl: 'data:audio/wav;base64,' + Buffer.from('fake-wav').toString('base64'),
      cues: [{ speaker: 'Mango', text: 'Hola', startSeconds: 0, endSeconds: 2.4 }],
    })),
    renderSvg: async (svgPath, pngPath) => {
      svgFiles.push(await readFile(svgPath, 'utf8'));
      await writeFile(pngPath, 'fake-png');
    },
    runFfmpeg: async (args) => {
      calls.push(args);
      await writeFile(args[args.length - 1], 'fake-mp4');
    },
  });
  try {
    const result = await pipeline.process({
      format: '9:16',
      characters: [{ id: 'mango', name: 'Mango', voiceId: 'Pedro', fruitType: 'mango' }],
      takes: [{
        number: 1,
        dialogues: [{ characterId: 'mango', text: 'Hola, ¿cómo estás?' }],
        director: { scene: 'playa-romantica', performances: [{ speaker: 'Mango', emotion: 'enamorado', action: 'soft-gesture' }] },
      }],
    }, { jobId: 'local-job', reportProgress() {} });
    assert.equal(svgFiles.length, 5, 'genera el fondo y cuatro poses del personaje');
    assert.match(svgFiles[0], /#58bce8/, 'usa el escenario elegido por el director');
    assert.match(svgFiles[1], /#f5a623/, 'usa la fruta elegida para el personaje');
    assert.match(svgFiles[1], /Mango/, 'incluye el nombre del personaje');
    assert.match(svgFiles[2], /M105 157q18 10 36 0/, 'incluye el parpadeo');
    assert.match(svgFiles[3], /rx=\"13\" ry=\"19\"/, 'incluye la boca abierta para sincronizar el diálogo');
    assert.equal(calls.length, 2, 'renderiza la toma y después concatena el MP4 final');
    const filter = calls[0][calls[0].indexOf('-filter_complex') + 1];
    assert.match(filter, /overlay=/, 'compone el personaje sobre el escenario');
    assert.match(filter, /sin\(t\*2/, 'anima el movimiento corporal');
    assert.match(filter, /drawtext=/, 'incluye los diálogos como subtítulos');
    assert.match(filter, /fontcolor=0xFFE45C/, 'resalta en amarillo la palabra que se está pronunciando');
    assert.ok(filter.includes('zoom+0.00062'), 'añade un acercamiento cinematográfico suave');
    assert.ok(calls[0].includes('-af') && calls[0].some((arg) => String(arg).includes('loudnorm=I=-16')), 'ecualiza, comprime y nivela la voz');
    assert.ok(calls[0].includes('160k'), 'exporta el audio con mayor bitrate');
    assert.equal(result.url, 'https://videos.example/api/jobs/local-job/video');
    assert.equal(result.mimeType, 'video/mp4');
    assert.equal((await readFile(result.filePath, 'utf8')), 'fake-mp4');
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test('usa un fondo PNG subido por el usuario y lo adapta al formato vertical', async () => {
  const outputDir = await mkdtemp(join(tmpdir(), 'pauta-custom-scene-test-'));
  const calls = [];
  const svgFiles = [];
  const pipeline = createLocal2DVideoPipeline({
    publicBaseUrl: 'https://videos.example',
    outputDir,
    generateVoiceTracks: async () => [{ dataUrl: 'data:audio/wav;base64,' + Buffer.from('fake-wav').toString('base64'), cues: [{ speaker: 'Mango', text: 'Hola', startSeconds: 0, endSeconds: 2 }] }],
    renderSvg: async (svgPath, pngPath) => { svgFiles.push(svgPath); await writeFile(pngPath, 'fake-png'); },
    runFfmpeg: async (args) => { calls.push(args); await writeFile(args[args.length - 1], 'fake-output'); },
  });
  try {
    const result = await pipeline.process({
      format: '9:16',
      characters: [{ id: 'mango', name: 'Mango', fruitType: 'mango' }],
      takes: [{ number: 1, background: { mimeType: 'image/png', dataUrl: 'data:image/png;base64,' + Buffer.from('image').toString('base64') }, dialogues: [{ characterId: 'mango', text: 'Hola.' }] }],
    }, { jobId: 'custom-scene', reportProgress() {} });
    assert.equal(svgFiles.length, 4, 'no crea un escenario automático cuando se subió uno');
    assert.match(calls[0].join(' '), /uploaded-scene-1\.png/);
    assert.match(calls[0].join(' '), /scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280/);
    assert.equal(result.mimeType, 'video/mp4');
  } finally { await rm(outputDir, { recursive: true, force: true }); }
});

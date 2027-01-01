import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pipeline as streamPipeline } from 'node:stream/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { combineVoiceTracks, generateSpanishVoiceTracks, muxSpanishVoiceTrack } from './voice-track.js';
import { randomUUID } from 'node:crypto';

const execFileAsync = promisify(execFile);
const BASE_URL = 'https://open.bigmodel.cn/api/paas/v4';
const MODEL = 'cogvideox-3';
const CLIP_SECONDS = 10;
const CLIPS_PER_TAKE = 3;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function characterImage(take, characters) {
  const ids = [...new Set(take.dialogues.map((line) => line.characterId))];
  const person = characters.find((item) => ids.includes(item.id) && item.image?.dataUrl);
  if (!person) throw new Error(`La toma ${take.number} no tiene una foto válida para usar como primer fotograma.`);
  if (!/^data:image\/(png|jpeg|jpg);base64,/i.test(person.image.dataUrl)) {
    throw new Error(`La foto de ${person.name} debe ser PNG o JPG para CogVideoX-3.`);
  }
  const encoded = person.image.dataUrl.slice(person.image.dataUrl.indexOf(',') + 1);
  const decodedBytes = Math.floor(encoded.length * 3 / 4) - (encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0);
  if (decodedBytes > 5 * 1024 * 1024) {
    throw new Error(`La foto de ${person.name} supera el límite de 5 MB de CogVideoX-3.`);
  }
  return person;
}

export function buildCogVideoX3Request(take, characters, format, variation = 0, continuityFrame = '') {
  const person = characterImage(take, characters);
  const nameById = new Map(characters.map((item) => [item.id, item.name]));
  const dialogue = take.dialogues.map((line) => `${nameById.get(line.characterId)}: ${line.text}`).join(' | ').slice(0, 115);
  const actions = take.dialogues.map((line) => line.action).filter(Boolean).join(', ').slice(0, 90);
  const cast = [...new Set(take.dialogues.map((line) => { const actor = characters.find((item) => item.id === line.characterId); return actor ? `${actor.name} (${actor.fruitType || 'fruta'})` : ''; }).filter(Boolean))].join(' y ');
  const fruit = person.fruitType || 'fruta';
  const director = take.director?.scene ? String(take.director.scene).replace(/-/g, ' ') : 'escenario tropical cinematográfico';
  const camera = ['plano medio con cámara suave', 'primer plano de expresiones', 'plano abierto de escena'][variation % 3];
  const prompt = [
    'Frutinovela 2D premium dibujada a mano, serie animada cinematográfica, cel shading, líneas limpias y fondos pintados por capas; NO 3D ni CGI.',
    continuityFrame ? `Continuar desde el fotograma sin rediseñar; ${person.name} (${fruit}), elenco ${cast.slice(0, 24)}.` : `<Picture 1> es ${person.name}, ${fruit}; conservar cara, forma y ropa. Elenco ${cast.slice(0, 24)}.`,
    `Escenario ${director.slice(0, 22)}. Diálogo ${dialogue.slice(0, 42)}.`,
    `Actuación ${(actions || 'caminar, gesticular y reaccionar').slice(0, 42)}.`,
    `${camera}; cuerpo articulado, brazos y piernas en movimiento, boca expresiva, pies en el suelo, fondo detallado, sin rigidez, stickers ni deformaciones. ${format}. Sin texto.`,
  ].join(' ').slice(0, 512);
  return {
    model: MODEL,
    prompt,
    quality: 'quality',
    with_audio: false,
    image_url: continuityFrame || person.image.dataUrl,
    size: format === '9:16' ? '720x1280' : '1280x720',
    fps: 30,
    duration: CLIP_SECONDS,
    request_id: randomUUID(),
  };
}

async function requestJson(url, options, fetchImpl) {
  const response = await fetchImpl(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data?.error?.message || data?.message || data?.error || `HTTP ${response.status}`;
    const error = new Error(String(message));
    error.status = response.status;
    throw error;
  }
  return data;
}

async function submit(payload, apiKey, fetchImpl) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const data = await requestJson(`${BASE_URL}/videos/generations`, {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(payload),
      }, fetchImpl);
      if (!data.id) throw new Error('CogVideoX-3 no devolvió el identificador de tarea.');
      return data.id;
    } catch (error) {
      if (![429, 500, 502, 503].includes(error.status) || attempt === 4) throw error;
      await sleep(5000 * (attempt + 1));
    }
  }
  throw new Error('No se pudo enviar el clip a CogVideoX-3.');
}

async function poll(id, apiKey, fetchImpl, reportProgress, label) {
  const deadline = Date.now() + 15 * 60 * 1000;
  let attempts = 0;
  while (Date.now() < deadline) {
    const data = await requestJson(`${BASE_URL}/async-result/${encodeURIComponent(id)}`, {
      headers: { authorization: `Bearer ${apiKey}`, accept: 'application/json' },
    }, fetchImpl);
    const status = String(data.task_status || data.status || '').toUpperCase();
    const progress = Math.max(0, Math.min(99, Number(data.progress) || (status === 'SUCCESS' ? 99 : 0)));
    reportProgress({ phase: label, progress, providerStatus: status });
    if (['SUCCESS', 'SUCCEEDED', 'COMPLETED'].includes(status)) {
      const url = data.video_result?.[0]?.url || data.url || '';
      if (!/^https?:\/\//i.test(url)) throw new Error('CogVideoX-3 terminó sin devolver una URL de vídeo.');
      return url;
    }
    if (['FAIL', 'FAILED', 'ERROR', 'CANCELED', 'CANCELLED'].includes(status)) {
      throw new Error(data.error?.message || data.error || `CogVideoX-3 falló al generar ${label}.`);
    }
    attempts += 1;
    await sleep(attempts < 3 ? 10000 : 15000);
  }
  throw new Error(`CogVideoX-3 superó el límite de espera de 15 minutos para ${label}.`);
}

async function download(url, destination, fetchImpl) {
  const response = await fetchImpl(url, { headers: { accept: 'video/mp4,application/octet-stream' } });
  if (!response.ok || !response.body) throw new Error(`No se pudo descargar el clip CogVideoX-3 (HTTP ${response.status}).`);
  await streamPipeline(response.body, createWriteStream(destination));
}

export function createCogVideoX3Pipeline({
  apiKey = process.env.ZHIPU_API_KEY,
  publicBaseUrl = process.env.PUBLIC_BASE_URL,
  outputDir = process.env.VIDEO_OUTPUT_DIR || resolve('video-output'),
  ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg',
  fetchImpl = fetch,
  generateVoiceTracks = generateSpanishVoiceTracks,
  runFfmpeg = (args) => execFileAsync(ffmpegPath, args, { timeout: 10 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 }),
} = {}) {
  return {
    name: 'zhipu-cogvideox-3',
    async process(payload, { jobId, reportProgress }) {
      if (!apiKey) throw new Error('Falta ZHIPU_API_KEY en el servidor. La clave nunca debe ir en GitHub Pages.');
      if (!publicBaseUrl || !/^https:\/\//i.test(publicBaseUrl)) throw new Error('Configura PUBLIC_BASE_URL con la dirección HTTPS pública del servidor.');
      const workDir = await mkdtemp(join(tmpdir(), 'pauta-cogvideo-'));
      const clips = [];
      try {
        const total = payload.takes.length * CLIPS_PER_TAKE;
        let completed = 0;
        reportProgress({ phase: 'Preparando voces españolas en el servidor', progress: 1 });
        const generatedVoiceTracks = payload.takes.every((take) => take.voiceTrack?.dataUrl)
          ? []
          : await generateVoiceTracks(payload.takes, payload.characters, { workDir });
        for (const take of payload.takes) {
          for (let variation = 0; variation < CLIPS_PER_TAKE; variation += 1) {
            const label = `Toma ${take.number} · plano ${variation + 1}/3`;
            let continuityFrame = '';
            if (variation > 0) {
              const previousClip = clips[clips.length - 1];
              const framePath = join(workDir, `continuity-${take.number}-${variation}.jpg`);
              await runFfmpeg(['-y', '-sseof', '-0.15', '-i', previousClip, '-frames:v', '1', '-q:v', '2', framePath]);
              const frame = await readFile(framePath);
              continuityFrame = `data:image/jpeg;base64,${frame.toString('base64')}`;
            }
            const request = buildCogVideoX3Request(take, payload.characters, payload.format, variation, continuityFrame);
            reportProgress({ phase: `Enviando ${label}`, progress: Math.round(completed / total * 90) });
            const id = await submit(request, apiKey, fetchImpl);
            const url = await poll(id, apiKey, fetchImpl, (state) => {
              reportProgress({ phase: `Generando ${label}`, progress: Math.min(89, Math.round((completed + state.progress / 100) / total * 90)) });
            }, label);
            const clipPath = join(workDir, `clip-${String(clips.length + 1).padStart(3, '0')}.mp4`);
            await download(url, clipPath, fetchImpl);
            clips.push(clipPath);
            completed += 1;
          }
        }
        reportProgress({ phase: 'Uniendo clips de CogVideoX-3', progress: 93 });
        const listPath = join(workDir, 'clips.txt');
        await writeFile(listPath, clips.map((file) => `file '${file.replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
        await mkdir(outputDir, { recursive: true });
        const assembledPath = join(workDir, `${jobId}-assembled.mp4`);
        const outputPath = join(outputDir, `${jobId}.mp4`);
        try {
          await runFfmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', assembledPath]);
        } catch {
          await runFfmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', assembledPath]);
        }
        const voiceTrack = combineVoiceTracks(payload.takes.map((take, index) => take.voiceTrack || generatedVoiceTracks[index]).filter(Boolean), { segmentDurationSeconds: CLIPS_PER_TAKE * CLIP_SECONDS });
        if (voiceTrack) {
          await muxSpanishVoiceTrack({
            voiceTrack,
            videoPath: assembledPath,
            workDir,
            outputPath,
            durationSeconds: total * CLIP_SECONDS,
            runFfmpeg,
          });
        } else {
          await rename(assembledPath, outputPath);
        }
        reportProgress({ phase: 'Vídeo final listo', progress: 99 });
        return {
          url: `${publicBaseUrl.replace(/\/+$/, '')}/api/jobs/${jobId}/video`,
          filePath: outputPath,
          mimeType: 'video/mp4',
          durationSeconds: total * CLIP_SECONDS,
        };
      } finally {
        await rm(workDir, { recursive: true, force: true });
      }
    },
  };
}

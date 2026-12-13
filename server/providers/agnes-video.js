import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pipeline as streamPipeline } from 'node:stream/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { combineVoiceTracks, generateSpanishVoiceTracks, muxSpanishVoiceTrack } from './voice-track.js';

const execFileAsync = promisify(execFile);
const AGNES_BASE = 'https://apihub.agnes-ai.com';
const MODEL = 'agnes-video-2.5-flash';
const CLIP_SECONDS = 10;
const CLIPS_PER_TAKE = 1;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export function buildAgnesPrompt(take, characters, format, variation = 0) {
  const names = new Map(characters.map((person) => [person.id, person.name]));
  const dialogue = take.dialogues.map((line) => `${names.get(line.characterId)}: «${line.text}»`).join('. ');
  const action = take.dialogues.map((line) => line.action).filter(Boolean).join(', ');
  const cameras = [
    'plano medio cinematográfico, cámara estable con acercamiento suave durante la emoción principal',
    'plano cercano de rostros, ojos y gestos, con pequeño desplazamiento lateral de cámara',
    'plano abierto que muestra claramente cuerpos, movimiento y escenario, con cámara acompañando la acción',
  ];
  const camera = cameras[Math.abs(Number(variation) || 0) % cameras.length];
  const framing = format === '9:16' ? 'composición vertical 9:16, personajes completos dentro del encuadre y sin cortar cabezas, manos ni pies' : 'composición horizontal 16:9 con personajes completos y espacio para la acción';
  const cast = [...new Set(take.dialogues.map((line) => names.get(line.characterId)).filter(Boolean))];
  return [
    'Dirige una escena de FRUTI-NOVELA 3D cinematográfica, colorida y expresiva, con acabado de animación de película y estética de telenovela latina.',
    `PERSONAJES EN ESTA TOMA: ${cast.join(', ')}. Usa las imágenes de referencia para conservar la identidad visual, tipo de fruta, colores, rostro y vestuario de cada personaje.`,
    `DIÁLOGO Y ACTUACIÓN: ${dialogue}. Representa la intención emocional de cada frase con sincronía labial visual, miradas, cejas y reacciones naturales. No muestres texto escrito ni subtítulos.`,
    action ? `DIRECCIÓN DE ACCIÓN: ${action}. Convierte esas indicaciones en movimientos corporales visibles y claros.` : 'DIRECCIÓN DE ACCIÓN: asigna a cada personaje una actuación coherente con su diálogo; usa gestos de manos, cambios de mirada, inclinación de cabeza y reacción del cuerpo, sin movimientos exagerados.',
    'ANIMACIÓN CONTINUA: movimiento natural durante todo el clip, parpadeo, respiración sutil, pequeños movimientos de cabeza y manos; los personajes escuchan y reaccionan cuando habla otra persona. Evita poses congeladas, movimientos robóticos, personajes duplicados o extremidades deformes.',
    `CÁMARA: ${camera}. ${framing}.`,
    'CONTINUIDAD: una sola escena coherente de principio a fin; conserva el mismo escenario y diseño de los personajes durante el clip. Iluminación cálida, colores tropicales vivos, profundidad cinematográfica y fondo ligeramente desenfocado.',
    'No agregues personajes nuevos, no cambies la ropa ni la fruta, no hagas collage, no dividas la pantalla, no incluyas marcas de agua.',
  ].join(' ');
}

export function buildAgnesRequest(take, characters, format, variation = 0) {
  const speakerIds = [...new Set(take.dialogues.map((line) => line.characterId))];
  const references = speakerIds
    .map((id) => characters.find((person) => person.id === id)?.image?.dataUrl)
    .filter((value) => typeof value === 'string' && value.startsWith('data:image/'))
    .slice(0, 5);
  if (!references.length) throw new Error(`La toma ${take.number} no tiene imágenes de referencia válidas.`);
  return {
    model: MODEL,
    prompt: buildAgnesPrompt(take, characters, format, variation),
    mode: 'reference',
    seconds: String(CLIP_SECONDS),
    size: '720P',
    aspect_ratio: format,
    images: references,
  };
}

function readVideoUrl(data) {
  return data?.video_url || data?.url || data?.metadata?.url || data?.output?.url || '';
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

async function submitClip(payload, apiKey, fetchImpl, sleepImpl = sleep) {
  // Agnes puede mantener su cola saturada durante varios minutos.
  // Reintentar con pausas crecientes evita abandonar demasiado pronto.
  const maxAttempts = 5;
  let lastError;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const data = await requestJson(`${AGNES_BASE}/v1/videos`, {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(payload),
      }, fetchImpl);
      const providerError = typeof data?.error === 'string' ? data.error : (data?.error?.message || data?.message || data?.msg || data?.detail || '');
      if (providerError && /queue is full|queue full|too many requests|rate.?limit|capacity|overloaded/i.test(String(providerError))) {
        const error = new Error(String(providerError)); error.status = 429; throw error;
      }
      const id = data.video_id || data.id;
      if (!id) throw new Error('Agnes aceptó la solicitud, pero no devolvió un identificador de tarea.');
      return id;
    } catch (error) {
      lastError = error;
      const message = String(error?.message || '');
      const queueFull = /queue is full|queue full|too many requests|rate.?limit|capacity|overloaded/i.test(message);
      const retryable = queueFull || [408, 429, 500, 502, 503, 504, 520, 522, 524].includes(error.status);
      if (!retryable || attempt === maxAttempts - 1) {
        if (queueFull) throw new Error('Agnes mantiene la cola de vídeos llena después de varios intentos. La toma no se ha completado; espera unos minutos y vuelve a intentar esa toma.');
        throw error;
      }
      const delays = [30000, 60000, 90000, 120000];
      await sleepImpl(delays[attempt]);
    }
  }
  throw lastError || new Error('No se pudo enviar la toma al proveedor.');
}
async function waitForClip(id, apiKey, fetchImpl, reportProgress, label, sleepImpl = sleep) {
  const deadline = Date.now() + 15 * 60 * 1000;
  const completedStates = new Set(['completed', 'success', 'succeeded']);
  const failedStates = new Set(['failed', 'error', 'cancelled', 'canceled']);
  const activeStates = new Set(['queued', 'pending', 'processing', 'submitted', 'running', 'started', 'in_progress', 'waiting', 'generating', 'created']);
  let poll = 0;
  let transientFailures = 0;
  while (Date.now() < deadline) {
    const query = new URLSearchParams({ video_id: id, model_name: MODEL });
    let data;
    try {
      data = await requestJson(AGNES_BASE + '/agnesapi?' + query, {
        headers: { authorization: 'Bearer ' + apiKey, accept: 'application/json' },
      }, fetchImpl);
      transientFailures = 0;
    } catch (error) {
      if (![408, 429, 500, 502, 503, 504, 520, 522, 524].includes(error.status) || transientFailures >= 2) {
        throw new Error('No se pudo consultar el estado de ' + label + ' en Agnes: ' + error.message);
      }
      transientFailures += 1;
      reportProgress({ phase: 'Reconectando con Agnes para ' + label + ' (intento ' + transientFailures + '/3)', progress: 0 });
      await sleepImpl(5000 * transientFailures);
      continue;
    }

    const status = String(data.status || data.task_status || '').trim().toLowerCase();
    const providerError = typeof data.error === 'string' ? data.error : data.error?.message;
    if (failedStates.has(status) || (providerError && !completedStates.has(status))) {
      throw new Error(providerError || data.message || 'Agnes falló al generar ' + label + '.');
    }
    if (!status) {
      throw new Error('Agnes no devolvió el estado de ' + label + '; se detuvo la espera para no dejar el trabajo bloqueado.');
    }
    if (completedStates.has(status)) {
      const videoUrl = readVideoUrl(data);
      let parsedVideoUrl;
      try { parsedVideoUrl = new URL(videoUrl); } catch { throw new Error('Agnes terminó la tarea, pero no entregó una URL de vídeo válida.'); }
      if (!['http:', 'https:'].includes(parsedVideoUrl.protocol)) throw new Error('Agnes terminó la tarea, pero no entregó una URL de vídeo válida.');
      return videoUrl;
    }
    if (!activeStates.has(status)) {
      throw new Error('Agnes devolvió un estado desconocido ("' + status + '") para ' + label + '; se detuvo la espera.');
    }

    const progress = Math.max(0, Math.min(99, Number(data.progress) || 0));
    reportProgress({ phase: label, progress, providerStatus: status });
    poll += 1;
    await sleepImpl(poll < 3 ? 12000 : 20000);
  }
  throw new Error('La generación de ' + label + ' superó el límite de espera de 15 minutos. Agnes no terminó el clip; no se entregará un vídeo vacío.');
}

async function downloadClip(url, destination, fetchImpl) {
  const response = await fetchImpl(url, { headers: { accept: 'video/mp4,application/octet-stream' } });
  if (!response.ok || !response.body) throw new Error(`No se pudo descargar el clip generado (HTTP ${response.status}).`);
  await streamPipeline(response.body, createWriteStream(destination));
}

export function createAgnesVideoPipeline({
  apiKey = process.env.AGNES_API_KEY,
  publicBaseUrl = process.env.PUBLIC_BASE_URL,
  outputDir = process.env.VIDEO_OUTPUT_DIR || resolve('video-output'),
  ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg',
  fetchImpl = fetch,
  generateVoiceTracks = generateSpanishVoiceTracks,
  runFfmpeg = (args) => execFileAsync(ffmpegPath, args, { timeout: 10 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 }),
  sleepImpl = sleep,
} = {}) {
  return {
    name: 'agnes-video-2.5-flash',
    async process(payload, { jobId, reportProgress }) {
      if (!apiKey) throw new Error('Falta AGNES_API_KEY en el servidor. La clave no se debe introducir en GitHub Pages.');
      if (!publicBaseUrl || !/^https:\/\//i.test(publicBaseUrl)) {
        throw new Error('Configura PUBLIC_BASE_URL con la dirección HTTPS pública de este servidor.');
      }
      const workDir = await mkdtemp(join(tmpdir(), 'pauta-videoshot-'));
      const clips = [];
      try {
        const totalClips = payload.takes.length;
        let completed = 0;
        reportProgress({ phase: 'Preparando voces españolas gratuitas en el servidor', progress: 1 });
        const generatedVoiceTracks = payload.takes.every((take) => take.voiceTrack?.dataUrl)
          ? []
          : await generateVoiceTracks(payload.takes, payload.characters, { workDir });
        for (const take of payload.takes) {
          const label = `Toma ${take.number}`;
          reportProgress({ phase: `Enviando ${label} a Agnes Flash`, progress: Math.round((completed / totalClips) * 90) });
          const request = buildAgnesRequest(take, payload.characters, payload.format, (Number(take.number) - 1) % 3);
          const taskId = await submitClip(request, apiKey, fetchImpl, sleepImpl);
          const videoUrl = await waitForClip(taskId, apiKey, fetchImpl, (state) => {
            reportProgress({ phase: `Generando ${label} · ${state.providerStatus || 'en cola'}`, progress: Math.min(89, Math.round(((completed + state.progress / 100) / totalClips) * 90)) });
          }, label, sleepImpl);
          const clipPath = join(workDir, `clip-${String(clips.length + 1).padStart(3, '0')}.mp4`);
          await downloadClip(videoUrl, clipPath, fetchImpl);
          clips.push(clipPath);
          completed += 1;
        }

        reportProgress({ phase: 'Uniendo las tomas en un solo vídeo', progress: 93 });
        const listPath = join(workDir, 'clips.txt');
        const list = clips.map((file) => `file '${file.replace(/'/g, "'\\''")}'`).join('\n');
        await writeFile(listPath, list, 'utf8');
        await mkdir(outputDir, { recursive: true });
        const assembledPath = join(workDir, `${jobId}-assembled.mp4`);
        const outputPath = join(outputDir, `${jobId}.mp4`);
        try {
          await runFfmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', assembledPath]);
        } catch {
          await runFfmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', assembledPath]);
        }
        const voiceTrack = combineVoiceTracks(payload.takes.map((take, index) => take.voiceTrack || generatedVoiceTracks[index]).filter(Boolean));
        if (voiceTrack) {
          await muxSpanishVoiceTrack({
            voiceTrack,
            videoPath: assembledPath,
            workDir,
            outputPath,
            durationSeconds: payload.takes.length * CLIP_SECONDS,
            runFfmpeg,
          });
        } else {
          await rename(assembledPath, outputPath);
        }
        const base = publicBaseUrl.replace(/\/+$/, '');
        reportProgress({ phase: 'Vídeo final listo', progress: 99 });
        return {
          url: `${base}/api/jobs/${jobId}/video`,
          filePath: outputPath,
          mimeType: 'video/mp4',
          durationSeconds: payload.takes.length * CLIP_SECONDS,
        };
      } finally {
        await rm(workDir, { recursive: true, force: true });
      }
    },
  };
}

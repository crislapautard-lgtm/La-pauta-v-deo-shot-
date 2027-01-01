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
const CLIPS_PER_TAKE = 3;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export function buildAgnesPrompt(take, characters, format, variation = 0, continuity = false) {
  const names = new Map(characters.map((person) => [person.id, person.name]));
  const dialogue = take.dialogues.map((line) => `${names.get(line.characterId)}: «${line.text}»`).join('. ');
  const action = take.dialogues.map((line) => line.action).filter(Boolean).join(', ');
  const fruitDetails = take.dialogues.map((line) => { const person = characters.find((item) => item.id === line.characterId); return person ? `${person.name} es un personaje ${person.fruitType || 'frutal'} antropomórfico; conservar exactamente su silueta de fruta, textura, color, vestuario y accesorios.` : ''; }).filter(Boolean).join(' ');
  const director = take.director ? `Dirección de escena: ${JSON.stringify(take.director).slice(0, 900)}.` : '';
  const speakerIds = [...new Set(take.dialogues.map((line) => line.characterId))];
  const referenceMap = continuity ? 'El fotograma inicial es la continuación directa del clip anterior.' : speakerIds.map((id, index) => { const person = characters.find((item) => item.id === id); return person ? `<Picture ${index + 1}> es ${person.name}, personaje ${person.fruitType || 'frutal'}.` : ''; }).filter(Boolean).join(' ')
    + (!continuity && take.background?.dataUrl ? ` <Picture ${speakerIds.length + 1}> es el escenario de esta toma; úsalo como fondo y conserva su distribución.` : '');
  const camera = ['plano medio cinematográfico con movimiento suave', 'plano más cercano a los rostros y gestos', 'plano abierto que muestra la acción y el escenario'][variation % 3];
  const framing = format === '9:16' ? 'composición vertical 9:16, personajes completos dentro del encuadre' : 'composición horizontal 16:9';
  return [
    'Escena de una fruti-novela 2D premium, serie animada dibujada a mano con acabado de largometraje, personajes frutales antropomórficos de diseño original, ilustración limpia, contornos expresivos, sombreado cel 2D, color rico y fondos pintados por capas. No es 3D.',
    `Personajes en escena: ${take.dialogues.map((line) => names.get(line.characterId)).filter(Boolean).join(', ')}. Mantener exactamente identidad, fruta, rostro, vestuario, proporciones y accesorios de las referencias.`,
    continuity ? 'Continuar exactamente desde el fotograma recibido, conservando posiciones, escala, vestuario, escenario y dirección de luz; la acción avanza sin reiniciar ni rediseñar.' : 'Cada referencia <Picture N> corresponde al personaje indicado; integrar la cabeza de fruta con cuello y cuerpo completo, nunca una cabeza flotante ni una pegatina.',
    referenceMap,
    fruitDetails,
    director,
    `Diálogo para actuación y sincronía de boca: ${dialogue}. La voz exacta se añade después en español.`,
    action ? `Actuación indicada: ${action}. Gestos claros y diferenciados para quien habla y quien escucha.` : 'Actuación 2D fluida cuadro a cuadro: caminar con pasos visibles, balanceo de torso, hombros y cadera, brazos articulados desde los hombros, codos y muñecas, manos con dedos que gesticulan, cambios de peso, inclinación de cabeza, parpadeo, cejas y boca sincronizada con el diálogo; el personaje que escucha reacciona.',
    'Composición profesional de frutinovela: escenario completo y reconocible con profundidad por capas, objetos y detalles ambientales, personajes separados entre sí y colocados sobre el suelo, pies apoyados y sombras de contacto dibujadas. Mostrar cuerpos completos cuando el plano sea abierto; en plano medio no cortar cabezas ni manos.',
    camera, framing,
    'Animación 2D de alta calidad, acting expresivo, líneas estables, siluetas limpias, anatomía consistente, movimiento continuo y natural. Evitar aspecto de clipart, formas geométricas básicas, personajes estáticos, cabezas pegadas, collage de stickers, cuerpos rígidos, extremidades desconectadas, duplicados, morphing, texto, subtítulos y marcas de agua. No render 3D, no CGI, no materiales PBR.',
  ].join(' ');
}

export function buildAgnesRequest(take, characters, format, variation = 0, continuityFrame = '') {
  const speakerIds = [...new Set(take.dialogues.map((line) => line.characterId))];
  const references = speakerIds
    .map((id) => characters.find((person) => person.id === id)?.image?.dataUrl)
    .filter((value) => typeof value === 'string' && value.startsWith('data:image/'));
  if (take.background?.dataUrl?.startsWith('data:image/')) references.push(take.background.dataUrl);
  references.splice(5);
  if (!references.length) throw new Error(`La toma ${take.number} no tiene imágenes de referencia válidas.`);
  return {
    model: MODEL,
    prompt: buildAgnesPrompt(take, characters, format, variation, Boolean(continuityFrame)),
    mode: continuityFrame ? 'keyframe' : 'reference',
    seconds: String(CLIP_SECONDS),
    size: '720P',
    aspect_ratio: format,
    ...(continuityFrame ? { first_frame: continuityFrame } : { images: references }),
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

async function submitClip(payload, apiKey, fetchImpl) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const data = await requestJson(`${AGNES_BASE}/v1/videos`, {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(payload),
      }, fetchImpl);
      const id = data.video_id || data.id;
      if (!id) throw new Error('Agnes aceptó la solicitud, pero no devolvió un identificador de tarea.');
      return id;
    } catch (error) {
      if (![408, 429, 500, 502, 503, 504, 520, 522, 524].includes(error.status) || attempt === 4) throw error;
      await sleep(15000 * (attempt + 1));
    }
  }
  throw new Error('No se pudo enviar la toma al proveedor.');
}

async function waitForClip(id, apiKey, fetchImpl, reportProgress, label) {
  const deadline = Date.now() + 15 * 60 * 1000;
  let poll = 0;
  while (Date.now() < deadline) {
    const query = new URLSearchParams({ video_id: id, model_name: MODEL });
    const data = await requestJson(`${AGNES_BASE}/agnesapi?${query}`, {
      headers: { authorization: `Bearer ${apiKey}`, accept: 'application/json' },
    }, fetchImpl);
    const status = String(data.status || data.task_status || '').toLowerCase();
    const progress = Math.max(0, Math.min(99, Number(data.progress) || 0));
    reportProgress({ phase: label, progress, providerStatus: status });
    if (['completed', 'success', 'succeeded'].includes(status)) {
      const url = readVideoUrl(data);
      if (!/^https?:\/\//i.test(url)) throw new Error('Agnes terminó la tarea, pero no entregó una URL de vídeo válida.');
      return url;
    }
    if (['failed', 'error', 'cancelled', 'canceled'].includes(status)) {
      throw new Error(data.error?.message || data.error || data.message || `Agnes falló al generar ${label}.`);
    }
    poll += 1;
    await sleep(poll < 3 ? 12000 : 20000);
  }
  throw new Error(`La generación de ${label} superó el límite de espera de 15 minutos.`);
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
  publishFrame = async () => { throw new Error('No se configuró la publicación HTTPS de fotogramas de continuidad.'); },
  removeFrame = async () => {},
  runFfmpeg = (args) => execFileAsync(ffmpegPath, args, { timeout: 10 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 }),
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
      const publishedFrames = [];
      try {
        const totalClips = payload.takes.length * CLIPS_PER_TAKE;
        let completed = 0;
        reportProgress({ phase: 'Preparando voces españolas gratuitas en el servidor', progress: 1 });
        const generatedVoiceTracks = payload.takes.every((take) => take.voiceTrack?.dataUrl)
          ? []
          : await generateVoiceTracks(payload.takes, payload.characters, { workDir });
        for (const take of payload.takes) {
          for (let variation = 0; variation < CLIPS_PER_TAKE; variation += 1) {
            const label = `Toma ${take.number} · plano continuo ${variation + 1}/${CLIPS_PER_TAKE}`;
            reportProgress({ phase: `Enviando ${label}`, progress: Math.round((completed / totalClips) * 90) });
            let continuityFrame = '';
            if (variation > 0) {
              const previousClip = clips[clips.length - 1];
              const framePath = join(workDir, `continuity-${take.number}-${variation}.jpg`);
              await runFfmpeg(['-y', '-sseof', '-0.15', '-i', previousClip, '-frames:v', '1', '-q:v', '2', framePath]);
              continuityFrame = await publishFrame(framePath);
              if (!/^https:\/\//i.test(continuityFrame)) throw new Error('El fotograma de continuidad no se publicó mediante una URL HTTPS válida.');
              publishedFrames.push(continuityFrame);
            }
            const request = buildAgnesRequest(take, payload.characters, payload.format, variation, continuityFrame);
            const taskId = await submitClip(request, apiKey, fetchImpl);
            const videoUrl = await waitForClip(taskId, apiKey, fetchImpl, (state) => {
              reportProgress({ phase: `Generando ${label}`, progress: Math.min(89, Math.round(((completed + state.progress / 100) / totalClips) * 90)) });
            }, label);
            const clipPath = join(workDir, `clip-${String(clips.length + 1).padStart(3, '0')}.mp4`);
            await downloadClip(videoUrl, clipPath, fetchImpl);
            clips.push(clipPath);
            completed += 1;
          }
        }

        reportProgress({ phase: 'Uniendo todos los clips en un solo vídeo', progress: 93 });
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
        const voiceTrack = combineVoiceTracks(payload.takes.map((take, index) => take.voiceTrack || generatedVoiceTracks[index]).filter(Boolean), { segmentDurationSeconds: CLIPS_PER_TAKE * CLIP_SECONDS });
        if (voiceTrack) {
          await muxSpanishVoiceTrack({
            voiceTrack,
            videoPath: assembledPath,
            workDir,
            outputPath,
            durationSeconds: payload.takes.length * CLIPS_PER_TAKE * CLIP_SECONDS,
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
          durationSeconds: payload.takes.length * CLIPS_PER_TAKE * CLIP_SECONDS,
        };
      } finally {
        await Promise.all(publishedFrames.map((url) => Promise.resolve(removeFrame(url)).catch(() => {})));
        await rm(workDir, { recursive: true, force: true });
      }
    },
  };
}

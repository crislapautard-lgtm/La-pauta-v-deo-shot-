import { createServer as createHttpServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createAgnesVideoPipeline } from './providers/agnes-video.js';
import { createCogVideoX3Pipeline } from './providers/cogvideox3.js';
import { createBalancedVideoPipeline } from './providers/multi-provider.js';
import { createLocal2DVideoPipeline } from './providers/local-2d.js';

const MAX_BODY_BYTES = 80 * 1024 * 1024;
const MAX_IMAGE_CHARS = 6 * 1024 * 1024;
const MAX_AUDIO_CHARS = 5 * 1024 * 1024;
const jobs = new Map();
const sessions = new Map();
const execFileAsync = promisify(execFile);

const DEFAULT_ALLOWED_ORIGINS = [
  'https://crislapautard-lgtm.github.io',
  'http://localhost:5173',
];

function corsHeaders(req) {
  const configured = String(process.env.CORS_ORIGIN || '')
    .split(',')
    .map((value) => value.trim().replace(/\/$/, ''))
    .filter(Boolean);
  const allowed = new Set([...DEFAULT_ALLOWED_ORIGINS, ...configured]);
  const requestOrigin = String(req.headers.origin || '').replace(/\/$/, '');
  const allowedOrigin = requestOrigin
    ? (allowed.has(requestOrigin) ? requestOrigin : '')
    : (configured[0] || DEFAULT_ALLOWED_ORIGINS[0]);
  return {
    ...(allowedOrigin ? { 'access-control-allow-origin': allowedOrigin } : {}),
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type, authorization',
    'access-control-max-age': '600',
    vary: 'Origin',
  };
}

function send(req, res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    ...corsHeaders(req),
  });
  res.end(body);
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const error = new Error('La solicitud supera el límite de 80 MB.');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const error = new Error('El cuerpo debe ser JSON válido.');
    error.status = 400;
    throw error;
  }
}

export function validateJobPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return 'El trabajo debe ser un objeto JSON.';
  if (!Array.isArray(payload.characters) || payload.characters.length < 1 || payload.characters.length > 6) {
    return 'Agrega entre 1 y 6 personajes.';
  }
  if (!Array.isArray(payload.takes) || payload.takes.length < 1 || payload.takes.length > 6) {
    return 'El trabajo debe contener entre 1 y 6 tomas.';
  }
  if (!['9:16', '16:9'].includes(payload.format)) return 'El formato debe ser 9:16 o 16:9.';

  const ids = new Set();
  for (const person of payload.characters) {
    if (!person || typeof person.id !== 'string' || !person.id.trim() || typeof person.name !== 'string' || !person.name.trim()) {
      return 'Cada personaje necesita un id y un nombre.';
    }
    if (ids.has(person.id)) return 'Los identificadores de personajes deben ser únicos.';
    ids.add(person.id);
    const image = person.image;
    if (image && (!/^image\/(png|jpeg|webp)$/.test(image.mimeType || '') || typeof image.dataUrl !== 'string'
      || image.dataUrl.length > MAX_IMAGE_CHARS || !image.dataUrl.startsWith(`data:${image.mimeType};base64,`))) {
      return `La imagen opcional de ${person.name} no es válida o supera el límite.`;
    }
  }

  for (let i = 0; i < payload.takes.length; i += 1) {
    const take = payload.takes[i];
    if (!Number.isInteger(take?.number) || take.number < 1 || take.number > 6 || !Array.isArray(take.dialogues) || take.dialogues.length === 0) {
      return `La toma ${i + 1} debe tener su número correcto y al menos un diálogo.`;
    }
    if (take.background && (!/^image\/(png|jpeg)$/.test(take.background.mimeType || '') || typeof take.background.dataUrl !== 'string'
      || take.background.dataUrl.length > MAX_IMAGE_CHARS || !take.background.dataUrl.startsWith('data:' + take.background.mimeType + ';base64,'))) {
      return 'El fondo personalizado de la toma ' + (i + 1) + ' no es válido o supera el límite.';
    }
    if (take.voiceTrack) {
      const track = take.voiceTrack;
      if (track.mimeType !== 'audio/wav' || typeof track.dataUrl !== 'string'
        || !track.dataUrl.startsWith('data:audio/wav;base64,')
        || track.dataUrl.length > MAX_AUDIO_CHARS
        || !Array.isArray(track.cues) || track.cues.length > 100) {
        return `La pista de voz de la toma ${i + 1} no es un WAV válido o supera el límite de tamaño.`;
      }
      for (const cue of track.cues) {
        if (typeof cue?.text !== 'string' || !cue.text.trim()
          || !Number.isFinite(cue.startSeconds) || !Number.isFinite(cue.endSeconds)
          || cue.startSeconds < 0 || cue.endSeconds <= cue.startSeconds) {
          return `Hay un subtítulo inválido en la toma ${i + 1}.`;
        }
      }
    }
    for (const line of take.dialogues) {
      if (!ids.has(line?.characterId) || typeof line?.text !== 'string' || !line.text.trim() || line.text.length > 2000) {
        return `Hay un diálogo vacío, demasiado largo o asignado a un personaje inexistente en la toma ${i + 1}.`;
      }
    }
  }
  return '';
}

function secureTokenMatch(actual, expected) {
  if (!expected || !actual) return false;
  const left = Buffer.from(actual);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function createVideoShotServer({ pipeline = null, apiToken = process.env.VIDEO_API_TOKEN } = {}) {
  const pendingQueue = [];
  let queueRunning = false;
  const maxPendingJobs = Math.max(1, Number(process.env.MAX_PENDING_VIDEO_JOBS) || 8);

  async function drainQueue() {
    if (queueRunning) return;
    queueRunning = true;
    try {
      while (pendingQueue.length) {
        const item = pendingQueue.shift();
        const current = jobs.get(item.id);
        if (!current) continue;
        current.status = 'processing';
        current.phase = 'Preparando render';
        try {
          const result = await pipeline.process(item.payload, {
            jobId: item.id,
            reportProgress(update = {}) {
              const active = jobs.get(item.id);
              if (!active || active.status !== 'processing') return;
              active.phase = String(update.phase || active.phase);
              active.progress = Math.max(0, Math.min(99, Number(update.progress) || 0));
            },
          });
          if (!result || typeof result.url !== 'string' || !/^https?:\/\//.test(result.url)) {
            throw new Error('El motor terminó sin entregar una URL de vídeo válida.');
          }
          current.status = 'completed';
          current.phase = 'completed';
          current.progress = 100;
          current.result = { url: result.url, mimeType: result.mimeType || 'video/mp4', durationSeconds: Number(result.durationSeconds) || null, filePath: result.filePath || null };
        } catch (error) {
          current.status = 'failed';
          current.phase = 'failed';
          current.error = String(error?.message || 'Falló el motor de producción.');
        }
      }
    } finally {
      queueRunning = false;
      if (pendingQueue.length) void drainQueue();
    }
  }

  return createHttpServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders(req));
      res.end();
      return;
    }

    const url = new URL(req.url || '/', 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/api/health') {
      return send(req, res, 200, {
        service: 'la-pauta-videoshot',
        status: 'online',
        generationReady: Boolean(pipeline?.process && apiToken),
        pipeline: pipeline?.name || 'not-configured',
        message: !apiToken ? 'Falta configurar VIDEO_API_TOKEN para proteger la API.' : pipeline?.process ? 'El adaptador de producción está conectado.' : 'La API está activa, pero falta configurar un proveedor de vídeo.',
      });
    }

    const videoPathParts = url.pathname.split('/');
    const isVideoRoute = req.method === 'GET' && videoPathParts.length === 5 && videoPathParts[1] === 'api' && videoPathParts[2] === 'jobs' && /^[0-9a-f-]{36}$/i.test(videoPathParts[3]) && videoPathParts[4] === 'video';
    const isJobRoute = url.pathname.startsWith('/api/jobs/');
    const sessionRoute = url.pathname.match(/^\/api\/sessions\/([0-9a-f-]{36})\/(jobs|assemble)$/i);
    const isSessionCreate = req.method === 'POST' && url.pathname === '/api/sessions';
    const isJobCreate = req.method === 'POST' && (url.pathname === '/api/jobs' || Boolean(sessionRoute && sessionRoute[2] === 'jobs'));
    if ((isSessionCreate || isJobCreate || (sessionRoute && req.method === 'POST') || (isJobRoute && !isVideoRoute)) &&
      !secureTokenMatch(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''), apiToken)) {
      return send(req, res, apiToken ? 401 : 503, {
        error: apiToken ? 'UNAUTHORIZED' : 'API_TOKEN_NOT_CONFIGURED',
        message: apiToken ? 'Token de acceso del servidor incorrecto.' : 'El servidor debe configurar VIDEO_API_TOKEN antes de aceptar trabajos.',
      });
    }

    if (isSessionCreate) {
      try {
        const body = await readJson(req);
        if (!['9:16', '16:9'].includes(body?.format) || !Array.isArray(body.characters) || body.characters.length < 1 || body.characters.length > 6) {
          return send(req, res, 400, { error: 'INVALID_SESSION', message: 'La sesión necesita formato válido y entre 1 y 6 personajes.' });
        }
        const ids = new Set();
        for (const person of body.characters) {
          if (!person || typeof person.id !== 'string' || !person.id.trim() || typeof person.name !== 'string' || !person.name.trim()
            || ids.has(person.id) || (person.image && (!/^image\/(png|jpeg|webp)$/.test(person.image.mimeType || '')
            || typeof person.image.dataUrl !== 'string' || person.image.dataUrl.length > MAX_IMAGE_CHARS
            || !person.image.dataUrl.startsWith('data:' + person.image.mimeType + ';base64,')))) {
            return send(req, res, 400, { error: 'INVALID_SESSION', message: 'Hay un personaje con datos o fotografía inválidos.' });
          }
          ids.add(person.id);
        }
        const id = randomUUID();
        sessions.set(id, { id, format: body.format, characters: body.characters, jobIds: [], createdAt: new Date().toISOString() });
        return send(req, res, 201, { sessionId: id });
      } catch (error) {
        return send(req, res, error.status || 400, { error: 'BAD_REQUEST', message: error.message });
      }
    }

    if (isJobCreate) {
      if (typeof pipeline?.process !== 'function' || !apiToken) {
        return send(req, res, 503, {
          error: 'PIPELINE_NOT_CONFIGURED',
          message: !apiToken ? 'El servidor no tiene VIDEO_API_TOKEN configurado.' : 'El servidor no tiene un proveedor de vídeo configurado. No se ha generado ningún vídeo.',
        });
      }
      try {
        let payload = await readJson(req);
        let session = null;
        if (sessionRoute && sessionRoute[2] === 'jobs') {
          session = sessions.get(sessionRoute[1]);
          if (!session) return send(req, res, 404, { error: 'SESSION_NOT_FOUND', message: 'La sesión no existe o expiró.' });
          payload = { format: session.format, characters: session.characters, takes: payload.takes };
        }
        const invalid = validateJobPayload(payload);
        if (invalid) return send(req, res, 400, { error: 'INVALID_JOB', message: invalid });

        if (pendingQueue.length >= maxPendingJobs) {
          return send(req, res, 429, {
            error: 'GENERATION_QUEUE_LIMIT',
            message: 'La cola está ocupada. Tu solicitud no se envió; espera a que termine una generación y vuelve a intentarlo.',
            queuedJobs: pendingQueue.length,
          });
        }

        const id = randomUUID();
        const job = { id, status: 'queued', phase: 'En cola', progress: 0, createdAt: new Date().toISOString(), error: null, result: null };
        jobs.set(id, job);
        if (session) session.jobIds.push(id);
        pendingQueue.push({ id, payload });
        const queuePosition = pendingQueue.length + (queueRunning ? 1 : 0);
        void drainQueue();
        return send(req, res, 202, { jobId: id, status: job.status, queuePosition, statusUrl: '/api/jobs/' + id });
      } catch (error) {
        return send(req, res, error.status || 400, { error: 'BAD_REQUEST', message: error.message });
      }
    }

    if (req.method === 'POST' && sessionRoute && sessionRoute[2] === 'assemble') {
      const session = sessions.get(sessionRoute[1]);
      if (!session) return send(req, res, 404, { error: 'SESSION_NOT_FOUND', message: 'La sesión no existe o expiró.' });
      let body;
      try { body = await readJson(req); }
      catch (error) { return send(req, res, error.status || 400, { error: 'BAD_REQUEST', message: error.message }); }
      const ids = body?.jobIds;
      if (!Array.isArray(ids) || ids.length < 1 || ids.length > 6 || ids.some((id) => !session.jobIds.includes(id))) {
        return send(req, res, 400, { error: 'INVALID_ASSEMBLY', message: 'La lista de clips de esta sesión no es válida.' });
      }
      const clips = ids.map((id) => jobs.get(id));
      if (clips.some((job) => !job || job.status !== 'completed' || !job.result?.filePath)) {
        return send(req, res, 409, { error: 'CLIPS_NOT_READY', message: 'Todavía hay tomas que no han terminado.' });
      }
      const workDir = await mkdtemp(join(tmpdir(), 'pauta-assembly-'));
      try {
        const listPath = join(workDir, 'clips.txt');
        await writeFile(listPath, clips.map((job) => "file '" + job.result.filePath.replace(/'/g, "'\\''") + "'").join('\n'), 'utf8');
        const outputDir = process.env.VIDEO_OUTPUT_DIR || resolve('video-output');
        await mkdir(outputDir, { recursive: true });
        const id = randomUUID();
        const outputPath = join(outputDir, id + '.mp4');
        const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
        try {
          await execFileAsync(ffmpeg, ['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', outputPath], { timeout: 10 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 });
        } catch {
          await execFileAsync(ffmpeg, ['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', outputPath], { timeout: 10 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 });
        }
        const base = String(process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
        const durationSeconds = clips.reduce((sum, job) => sum + (Number(job.result.durationSeconds) || 10), 0);
        const job = { id, status: 'completed', phase: 'completed', progress: 100, createdAt: new Date().toISOString(), error: null,
          result: { url: base + '/api/jobs/' + id + '/video', mimeType: 'video/mp4', durationSeconds, filePath: outputPath } };
        jobs.set(id, job);
        return send(req, res, 200, { jobId: id, url: job.result.url, downloadUrl: job.result.url + '?download=1', mimeType: 'video/mp4', durationSeconds });
      } catch (error) {
        return send(req, res, 500, { error: 'ASSEMBLY_FAILED', message: 'No se pudieron unir las tomas: ' + String(error?.message || error) });
      } finally {
        await rm(workDir, { recursive: true, force: true });
      }
    }

    const videoMatch = url.pathname.match(/^\/api\/jobs\/([0-9a-f-]{36})\/video$/i);
    if (req.method === 'GET' && videoMatch) {
      const job = jobs.get(videoMatch[1]);
      if (!job || job.status !== 'completed' || !job.result?.filePath) {
        return send(req, res, 404, { error: 'VIDEO_NOT_FOUND', message: 'El vídeo final no está disponible.' });
      }
      try {
        const info = await stat(job.result.filePath);
        const range = req.headers.range;
        const baseHeaders = { 'content-type': job.result.mimeType || 'video/mp4', 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=3600', ...(url.searchParams.get('download') === '1' ? { 'content-disposition': 'attachment; filename="la-pauta-videoshot.mp4"' } : {}) };
        if (range) {
          const parts = range.match(/^bytes=(\d*)-(\d*)$/);
          if (!parts) { res.writeHead(416, { ...baseHeaders, 'content-range': 'bytes */' + info.size }); return res.end(); }
          const start = parts[1] ? Number(parts[1]) : 0;
          const end = parts[2] ? Math.min(Number(parts[2]), info.size - 1) : info.size - 1;
          if (start > end || start >= info.size) { res.writeHead(416, { ...baseHeaders, 'content-range': 'bytes */' + info.size }); return res.end(); }
          res.writeHead(206, { ...baseHeaders, 'content-length': end - start + 1, 'content-range': 'bytes ' + start + '-' + end + '/' + info.size });
          return createReadStream(job.result.filePath, { start, end }).pipe(res);
        }
        res.writeHead(200, { ...baseHeaders, 'content-length': info.size });
        return createReadStream(job.result.filePath).pipe(res);
      } catch {
        return send(req, res, 404, { error: 'VIDEO_NOT_FOUND', message: 'No se encontró el archivo de vídeo.' });
      }
    }
    const match = url.pathname.match(/^\/api\/jobs\/([0-9a-f-]{36})(\/result)?$/i);
    if (req.method === 'GET' && match) {
      const job = jobs.get(match[1]);
      if (!job) return send(req, res, 404, { error: 'JOB_NOT_FOUND', message: 'No existe ese trabajo.' });
      if (match[2]) {
        if (job.status !== 'completed') return send(req, res, 409, { error: 'RESULT_NOT_READY', status: job.status, message: 'El vídeo todavía no está listo.' });
        return send(req, res, 200, { url: job.result.url, downloadUrl: job.result.filePath ? job.result.url + '?download=1' : job.result.url, mimeType: job.result.mimeType, durationSeconds: job.result.durationSeconds });
      }
      return send(req, res, 200, {
        jobId: job.id, status: job.status, phase: job.phase, progress: job.progress,
        error: job.error, createdAt: job.createdAt,
      });
    }

    return send(req, res, 404, { error: 'NOT_FOUND', message: 'Ruta no encontrada.' });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT || 8787);

  // Normalizar variables sin mostrar secretos en los logs.
  const selectedProvider = String(process.env.VIDEO_PROVIDER || 'auto')
    .trim()
    .toLowerCase();

  process.env.AGNES_API_KEY = String(process.env.AGNES_API_KEY || '').trim();
  process.env.ZHIPU_API_KEY = String(process.env.ZHIPU_API_KEY || '').trim();
  process.env.PUBLIC_BASE_URL = String(process.env.PUBLIC_BASE_URL || '').trim();
  process.env.VIDEO_API_TOKEN = String(process.env.VIDEO_API_TOKEN || '').trim();

  const hasAgnes = Boolean(
    process.env.AGNES_API_KEY && process.env.PUBLIC_BASE_URL
  );

  const hasZhipu = Boolean(
    process.env.ZHIPU_API_KEY && process.env.PUBLIC_BASE_URL
  );

  // Diagnóstico seguro: informa presencia, nunca imprime el contenido de las claves.
  console.log('VIDEO_PROVIDER:', selectedProvider);
  console.log('AGNES_API_KEY presente:', Boolean(process.env.AGNES_API_KEY));
  console.log('ZHIPU_API_KEY presente:', Boolean(process.env.ZHIPU_API_KEY));
  console.log('PUBLIC_BASE_URL presente:', Boolean(process.env.PUBLIC_BASE_URL));
  console.log('VIDEO_API_TOKEN presente:', Boolean(process.env.VIDEO_API_TOKEN));

  const providers = [];
  if (hasAgnes) providers.push(createAgnesVideoPipeline());
  if (hasZhipu) providers.push(createCogVideoX3Pipeline());

  const localPipeline = createLocal2DVideoPipeline();
  const pipeline = selectedProvider === 'local' || (!providers.length && !['agnes', 'zhipu', 'balanced'].includes(selectedProvider))
    ? localPipeline
    : selectedProvider === 'agnes'
    ? (hasAgnes ? providers.find((item) => item.name === 'agnes-video-2.5-flash') : null)
    : selectedProvider === 'zhipu'
      ? (hasZhipu ? providers.find((item) => item.name === 'zhipu-cogvideox-3') : null)
      : selectedProvider === 'balanced'
        ? (providers.length === 2 ? createBalancedVideoPipeline({ providers }) : null)
        : providers.find((item) => item.name === 'agnes-video-2.5-flash') || providers[0] || null;

  const server = createVideoShotServer({
    pipeline,
    apiToken: process.env.VIDEO_API_TOKEN
  });

  server.listen(port, '0.0.0.0', () => {
    console.log(
      `La Pauta VideoShot API escuchando en el puerto ${port}. ` +
      `Motor: ${pipeline?.name || 'no configurado'}.`
    );
  });
}

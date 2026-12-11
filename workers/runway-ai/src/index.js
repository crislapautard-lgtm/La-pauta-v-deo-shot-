const RUNWAY_BASE = 'https://api.dev.runwayml.com/v1';
const VERSION = '2024-11-06';
const ALLOWED_ORIGINS = new Set([
  'https://crislapautard-lgtm.github.io',
  'http://localhost:5173',
]);

function json(data, status = 200, origin = '*') {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'GET,POST,OPTIONS',
      'access-control-allow-headers': 'Content-Type',
      'cache-control': 'no-store',
    },
  });
}

function parseImageDataUri(value) {
  if (typeof value !== 'string') return null;
  const match = value.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const bytes = Math.floor(match[2].length * 3 / 4);
  if (bytes < 100 || bytes > 5 * 1024 * 1024) return null;
  return value;
}

async function runwayRequest(path, env, init = {}) {
  const response = await fetch(RUNWAY_BASE + path, {
    ...init,
    headers: {
      authorization: 'Bearer ' + env.RUNWAYML_API_SECRET,
      'X-Runway-Version': VERSION,
      ...(init.headers || {}),
    },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload.error || payload.message || 'Runway rechazó la solicitud (HTTP ' + response.status + ').';
    throw new Error(String(message).slice(0, 500));
  }
  return payload;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowedOrigin = ALLOWED_ORIGINS.has(origin) ? origin : 'null';
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: {
        'access-control-allow-origin': allowedOrigin,
        'access-control-allow-methods': 'GET,POST,OPTIONS',
        'access-control-allow-headers': 'Content-Type',
        'access-control-max-age': '86400',
      }});
    }
    if (!ALLOWED_ORIGINS.has(origin)) return json({ error: 'Origen no autorizado.' }, 403, allowedOrigin);
    if (!env.RUNWAYML_API_SECRET) return json({ error: 'Falta configurar RUNWAYML_API_SECRET en los secretos del Worker.' }, 503, origin);
    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/health') {
      return json({ ok: true, provider: 'Runway Dev', mode: 'image-to-video' }, 200, origin);
    }

    if (request.method === 'POST' && url.pathname === '/generate') {
      try {
        const body = await request.json();
        const image = parseImageDataUri(body.image);
        const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
        const ratio = body.ratio === '720:1280' ? '720:1280' : '1280:720';
        const duration = Number(body.duration);
        if (!image) return json({ error: 'La imagen debe ser PNG, JPG o WebP y pesar como máximo 5 MB.' }, 400, origin);
        if (!prompt || prompt.length > 1000) return json({ error: 'Describe la actuación en un máximo de 1000 caracteres.' }, 400, origin);
        if (![5, 10].includes(duration)) return json({ error: 'La duración admitida por este perfil es de 5 o 10 segundos.' }, 400, origin);
        const task = await runwayRequest('/image_to_video', env, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            model: 'gen4_turbo',
            promptImage: image,
            promptText: prompt,
            ratio,
            duration,
          }),
        });
        return json({ taskId: task.id, estimatedCostCredits: task.estimatedCost?.credits ?? null, model: 'gen4_turbo' }, 202, origin);
      } catch (error) {
        return json({ error: error.message || 'No se pudo iniciar la generación.' }, 502, origin);
      }
    }

    const taskMatch = url.pathname.match(/^\/tasks\/([A-Za-z0-9_-]+)$/);
    if (request.method === 'GET' && taskMatch) {
      try {
        const task = await runwayRequest('/tasks/' + encodeURIComponent(taskMatch[1]), env);
        return json(task, 200, origin);
      } catch (error) {
        return json({ error: error.message || 'No se pudo consultar la tarea.' }, 502, origin);
      }
    }
    return json({ error: 'Ruta no encontrada.' }, 404, origin);
  },
};

export { parseImageDataUri };

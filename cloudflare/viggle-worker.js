const VIGGLE_API = "https://api.viggle.ai/api";
const ALLOWED_ORIGIN = "https://lapautard-lgtm.github.io";
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;

function cors(origin) {
  return {
    "Access-Control-Allow-Origin": origin || ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Worker-Token",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}
function json(data, status = 200, origin = "") {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...cors(origin) },
  });
}
async function viggle(path, env, init = {}) {
  const headers = new Headers(init.headers || {});
  headers.set("Authorization", "Bearer " + env.VIGGLE_API_KEY);
  return fetch(VIGGLE_API + path, { ...init, headers });
}
async function readJson(response) {
  return response.json().catch(() => ({}));
}
function apiError(body, status) {
  const value = body?.error;
  return typeof value === "string" ? value : value?.message || body?.message || ("Viggle respondió HTTP " + status);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
    if (origin && origin !== ALLOWED_ORIGIN) return json({ error: "Origen no permitido." }, 403, origin);
    if (!env.VIGGLE_API_KEY || !env.WORKER_ACCESS_TOKEN) return json({ error: "Faltan los secretos VIGGLE_API_KEY o WORKER_ACCESS_TOKEN en Cloudflare." }, 503, origin);
    if (request.headers.get("X-Worker-Token") !== env.WORKER_ACCESS_TOKEN) return json({ error: "Token de acceso incorrecto." }, 401, origin);

    try {
      if (request.method === "POST" && url.pathname === "/api/characters") {
        const incoming = await request.formData();
        const image = incoming.get("image");
        const name = String(incoming.get("name") || "La Pauta character").slice(0, 80);
        if (!(image instanceof File) || !image.type.startsWith("image/")) return json({ error: "Envía una imagen PNG, JPG o WEBP del personaje." }, 400, origin);
        if (image.size > MAX_IMAGE_BYTES) return json({ error: "La foto supera el límite de 20 MB." }, 413, origin);
        const payload = new FormData();
        payload.append("name", name);
        payload.append("image", image, image.name || "character.png");
        const response = await viggle("/characters/preprocess", env, { method: "POST", body: payload });
        const body = await readJson(response);
        if (!response.ok) return json({ error: apiError(body, response.status), upstream_status: response.status }, response.status, origin);
        if (!body.id) return json({ error: "Viggle no devolvió el ID del personaje.", details: body }, 502, origin);
        return json({ id: body.id, status: body.status || "pending" }, 200, origin);
      }

      if (request.method === "POST" && url.pathname === "/api/scenes") {
        const incoming = await request.formData();
        const video = incoming.get("video");
        const name = String(incoming.get("name") || "La Pauta motion").slice(0, 80);
        if (!(video instanceof File) || !video.type.startsWith("video/")) return json({ error: "Envía un video MP4, MOV o WebM con el movimiento." }, 400, origin);
        if (video.size > MAX_VIDEO_BYTES) return json({ error: "El video supera el límite de 100 MB." }, 413, origin);
        const payload = new FormData();
        payload.append("name", name);
        payload.append("video", video, video.name || "motion.mp4");
        const response = await viggle("/scenes/preprocess", env, { method: "POST", body: payload });
        const body = await readJson(response);
        if (!response.ok) return json({ error: apiError(body, response.status), upstream_status: response.status }, response.status, origin);
        if (!body.id) return json({ error: "Viggle no devolvió el ID de la escena de movimiento.", details: body }, 502, origin);
        return json({ id: body.id, status: body.status || "pending", credits_reserved: body.credits_reserved ?? null }, 200, origin);
      }

      let match = url.pathname.match(/^\/api\/(characters|scenes)\/([A-Za-z0-9_-]+)$/);
      if (request.method === "GET" && match) {
        const resource = match[1];
        const id = match[2];
        const prefix = resource === "characters" ? "char_" : "scene_";
        if (!id.startsWith(prefix)) return json({ error: "ID de recurso no válido." }, 400, origin);
        const response = await viggle("/" + resource + "/" + encodeURIComponent(id), env);
        const body = await readJson(response);
        if (!response.ok) return json({ error: apiError(body, response.status) }, response.status, origin);
        return json({ id: body.id, status: body.status, error: body.error || null, duration_seconds: body.duration_seconds ?? null }, 200, origin);
      }

      if (request.method === "POST" && url.pathname === "/api/render") {
        const input = await request.json().catch(() => ({}));
        if (!/^char_[A-Za-z0-9_-]+$/.test(input.character_id || "") || !/^scene_[A-Za-z0-9_-]+$/.test(input.scene_id || "")) {
          return json({ error: "Faltan un character_id y un scene_id válidos." }, 400, origin);
        }
        const response = await viggle("/render", env, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            character_id: input.character_id,
            scene_id: input.scene_id,
            options: { model: "V4", background: "inpaint", fast: false },
          }),
        });
        const body = await readJson(response);
        if (!response.ok) return json({ error: apiError(body, response.status) }, response.status, origin);
        if (!body.job_id) return json({ error: "Viggle no devolvió el ID del trabajo.", details: body }, 502, origin);
        return json({ job_id: body.job_id, status: body.status || "queued" }, 200, origin);
      }

      match = url.pathname.match(/^\/api\/render\/(job_[A-Za-z0-9_-]+)$/);
      if (request.method === "GET" && match) {
        const response = await viggle("/render/" + encodeURIComponent(match[1]), env);
        const body = await readJson(response);
        if (!response.ok) return json({ error: apiError(body, response.status) }, response.status, origin);
        return json({
          job_id: body.job_id || match[1],
          status: body.status,
          progress: body.progress || null,
          video_url: body.video_url || null,
          error: body.error || null,
        }, 200, origin);
      }

      return json({ error: "Ruta no encontrada." }, 404, origin);
    } catch (error) {
      return json({ error: error?.message || "Error interno del Worker." }, 500, origin);
    }
  },
};

const VIGGLE_API = "https://apis.viggle.ai/v1";

function cors(origin) {
  return {
    "Access-Control-Allow-Origin": origin || "https://lapautard-lgtm.github.io",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Worker-Token",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}
function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: { "Content-Type": "application/json; charset=utf-8", ...cors(origin) },
  });
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
    if (origin && origin !== "https://lapautard-lgtm.github.io") return json({ error: "Origen no permitido." }, 403, origin);
    if (!env.VIGGLE_API_KEY || !env.WORKER_ACCESS_TOKEN) return json({ error: "Faltan secretos VIGGLE_API_KEY o WORKER_ACCESS_TOKEN en Cloudflare." }, 503, origin);
    if (request.headers.get("X-Worker-Token") !== env.WORKER_ACCESS_TOKEN) return json({ error: "Token de acceso incorrecto." }, 401, origin);
    try {
      if (request.method === "POST" && url.pathname === "/api/renders") {
        const incoming = await request.formData();
        const image = incoming.get("image");
        const motion = incoming.get("motion_video");
        if (!(image instanceof File) || !(motion instanceof File)) return json({ error: "Debes enviar una foto y un video de movimiento." }, 400, origin);
        if (!image.type.startsWith("image/")) return json({ error: "El archivo del personaje debe ser una imagen." }, 400, origin);
        if (!["video/mp4", "video/quicktime", "video/webm", "video/x-m4v"].includes(motion.type)) return json({ error: "El video debe ser MP4, MOV o WebM." }, 400, origin);
        if (image.size > 20 * 1024 * 1024) return json({ error: "La foto supera el límite de 20 MB." }, 413, origin);
        if (motion.size > 100 * 1024 * 1024) return json({ error: "El video supera el límite de 100 MB." }, 413, origin);
        const payload = new FormData();
        payload.append("image", image, image.name || "personaje.png");
        payload.append("motion_video", motion, motion.name || "movimiento.mp4");
        const response = await fetch(VIGGLE_API + "/renders", {
          method: "POST",
          headers: { Authorization: "Bearer " + env.VIGGLE_API_KEY },
          body: payload,
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) return json({ error: body.error?.message || body.error || body.message || ("Viggle respondió HTTP " + response.status), status: response.status }, response.status, origin);
        return json({ id: body.id, status: body.status || "queued" }, 200, origin);
      }
      const match = url.pathname.match(/^\/api\/videos\/(render_[A-Za-z0-9_-]+)$/);
      if (request.method === "GET" && match) {
        const response = await fetch(VIGGLE_API + "/videos/" + encodeURIComponent(match[1]), {
          headers: { Authorization: "Bearer " + env.VIGGLE_API_KEY },
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) return json({ error: body.error?.message || body.error || body.message || ("Viggle respondió HTTP " + response.status) }, response.status, origin);
        return json({ id: body.id, status: body.status, progress: body.progress || null, video_url: body.video_url || null, error: body.error || null }, 200, origin);
      }
      return json({ error: "Ruta no encontrada." }, 404, origin);
    } catch (error) {
      return json({ error: error?.message || "Error interno del servicio." }, 500, origin);
    }
  },
};

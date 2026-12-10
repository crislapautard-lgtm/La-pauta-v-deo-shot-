// Cara animada: labios con el sonido, parpadeo, mirada y cejas.
// Todo se dibuja SOBRE la cabeza recortada de la foto, en sus mismas coordenadas, moviendo
// los propios píxeles de la foto (párpados, cejas, iris y mandíbula), no una cara dibujada aparte.

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Anillos de los ojos y cejas de la malla facial de MediaPipe (478 puntos).
const EYE_RINGS = [
  [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7],
  [263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249],
];
const IRIS = [[468, 469, 470, 471, 472], [473, 474, 475, 476, 477]];
const BROWS = [[70, 63, 105, 66, 107, 55, 65, 52, 53, 46], [300, 293, 334, 296, 336, 285, 295, 282, 283, 276]];

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a += 0x6d2b79f5; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const hashString = (text) => { let h = 2166136261; for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

// Parpadeos naturales: separados 2-5 s, a veces dobles, con cierre y apertura suaves.
export function makeBlinks(seed, duration) {
  const rnd = mulberry(seed); const times = []; let t = 0.8 + rnd() * 2;
  while (t < duration + 5) { times.push(t); if (rnd() < 0.18) times.push(t + 0.3); t += 2.2 + rnd() * 3.2; }
  return times;
}
export function blinkAmount(times, t) {
  for (const start of times) { const p = (t - start) / 0.17; if (p >= 0 && p <= 1) return Math.sin(p * Math.PI); }
  return 0;
}

function averagePatch(rgba, w, h, cx, cy, r) {
  let R = 0, G = 0, B = 0, n = 0;
  for (let y = Math.max(0, Math.round(cy - r)); y <= Math.min(h - 1, Math.round(cy + r)); y += 1) for (let x = Math.max(0, Math.round(cx - r)); x <= Math.min(w - 1, Math.round(cx + r)); x += 1) {
    const i = (y * w + x) * 4; if (rgba[i + 3] < 128) continue; R += rgba[i]; G += rgba[i + 1]; B += rgba[i + 2]; n += 1;
  }
  return n ? [R / n, G / n, B / n] : null;
}
const rgb = (c, k = 1) => `rgb(${Math.round(c[0] * k)},${Math.round(c[1] * k)},${Math.round(c[2] * k)})`;

// Recorta de la cabeza un parche con bordes suaves (elíptico) o con solo los lados suaves.
function cutPatch(rig, x, y, w, h, shape) {
  const head = rig.parts.head;
  w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h));
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const c = canvas.getContext('2d');
  c.drawImage(head.canvas, x - head.ox, y - head.oy, w, h, 0, 0, w, h);
  c.globalCompositeOperation = 'destination-in';
  if (shape === 'ellipse') {
    c.save(); c.translate(w / 2, h / 2); c.scale(w / 2, h / 2);
    const g = c.createRadialGradient(0, 0, 0.45, 0, 0, 1); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(-1, -1, 2, 2); c.restore();
  } else if (shape === 'circle') {
    c.beginPath(); c.arc(w / 2, h / 2, Math.min(w, h) / 2, 0, TAU); c.fill();
  } else {
    const g = c.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.22, 'rgba(0,0,0,1)'); g.addColorStop(0.78, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
  }
  return { canvas, x, y, w, h };
}

export function makeFaceKit(rig) {
  const { px, w, h } = rig.work; const face = rig.fullFace;
  if (!rig.hasFace) {
    const p = rig.facePts; const hw = rig.headW;
    return { mode: 'pose', skin: rig.skin, eyes: [p.eyeA, p.eyeB], eyeR: hw * 0.07, mouth: { a: p.mouthA, b: p.mouthB }, headW: hw };
  }
  const F = (i) => ({ x: face[i].x * w, y: face[i].y * h });
  const kit = { mode: 'mesh', headW: rig.headW, eyes: [], brows: [] };
  EYE_RINGS.forEach((ring, k) => {
    const pts = ring.map(F);
    const minX = Math.min(...pts.map((p) => p.x)), maxX = Math.max(...pts.map((p) => p.x));
    const minY = Math.min(...pts.map((p) => p.y)), maxY = Math.max(...pts.map((p) => p.y));
    const brow = BROWS[k].map(F); const browY = brow.reduce((s, p) => s + p.y, 0) / brow.length;
    const skin = averagePatch(px, w, h, (minX + maxX) / 2, (minY + browY) / 2, Math.max(1.5, (maxX - minX) * 0.07)) || rig.skin;
    const eye = { pts, minX, maxX, minY, maxY, skin };
    if (face.length >= 478) {
      const c = F(IRIS[k][0]); const r = IRIS[k].slice(1).reduce((s, i) => s + dist(F(i), c), 0) / 4;
      if (r > 1.5) {
        const around = averagePatch(px, w, h, (c.x + (k === 0 ? minX : maxX)) / 2, c.y, Math.max(1.5, r * 0.35));
        eye.iris = { c, r, patch: cutPatch(rig, c.x - r * 1.25, c.y - r * 1.25, r * 2.5, r * 2.5, 'circle'), sclera: around ? [Math.min(255, around[0] * 1.08), Math.min(255, around[1] * 1.08), Math.min(255, around[2] * 1.08)] : [235, 232, 228] };
      }
    }
    kit.eyes.push(eye);
  });
  BROWS.forEach((ring, k) => {
    const pts = ring.map(F);
    const minX = Math.min(...pts.map((p) => p.x)), maxX = Math.max(...pts.map((p) => p.x));
    const minY = Math.min(...pts.map((p) => p.y)), maxY = Math.max(...pts.map((p) => p.y));
    const bh = Math.max(3, maxY - minY), padX = (maxX - minX) * 0.18, padY = bh * 0.9;
    const patch = cutPatch(rig, minX - padX, minY - padY, maxX - minX + 2 * padX, bh + 2 * padY, 'ellipse');
    kit.brows.push({ patch, cx: patch.x + patch.w / 2, cy: patch.y + patch.h / 2, bh, skin: kit.eyes[k].skin });
  });
  const A = F(61), B = F(291), chin = F(152);
  const mw = Math.max(4, dist(A, B)); const C = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
  const ang = Math.atan2(B.y - A.y, B.x - A.x);
  const top = C.y + mw * 0.02, bottom = Math.max(top + mw * 0.3, chin.y + mw * 0.05);
  kit.mouth = { C, mw, ang, down: { x: -Math.sin(ang), y: Math.cos(ang) }, jaw: cutPatch(rig, C.x - mw * 0.64, top, mw * 1.28, bottom - top, 'sides') };
  return kit;
}

const ringPath = (ctx, pts) => { ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); };

// f = { open, round, wide, blink, squint, browRaise, browAngle, smile, gazeX, gazeY }
export function drawFace(ctx, kit, f) {
  if (!kit) return;
  if (kit.mode === 'pose') return drawSimple(ctx, kit, f);
  // Cejas: se mueven los píxeles de la ceja de la foto; el hueco se rellena con el tono de la piel.
  kit.brows.forEach((b, k) => {
    const dy = -f.browRaise * b.bh * 1.15; const rot = f.browAngle * 0.3 * (k === 0 ? 1 : -1);
    if (Math.abs(dy) < 0.4 && Math.abs(rot) < 0.01) return;
    ctx.save();
    const g = ctx.createRadialGradient(b.cx, b.cy, 1, b.cx, b.cy, b.patch.w * 0.52); g.addColorStop(0, rgb(b.skin)); g.addColorStop(0.7, rgb(b.skin)); g.addColorStop(1, rgb(b.skin).replace('rgb', 'rgba').replace(')', ',0)'));
    ctx.fillStyle = g; ctx.save(); ctx.translate(b.cx, b.cy); ctx.scale(1, b.patch.h / b.patch.w * 1.2); ctx.translate(-b.cx, -b.cy);
    ctx.beginPath(); ctx.arc(b.cx, b.cy, b.patch.w * 0.5, 0, TAU); ctx.fill(); ctx.restore();
    ctx.translate(b.cx, b.cy + dy); ctx.rotate(rot); ctx.drawImage(b.patch.canvas, -b.patch.w / 2, -b.patch.h / 2);
    ctx.restore();
  });
  // Ojos: mirada (se desplaza el iris de la foto dentro del ojo) y párpados.
  kit.eyes.forEach((e) => {
    const eh = e.maxY - e.minY, ew = e.maxX - e.minX;
    if (e.iris && (Math.abs(f.gazeX) > 0.03 || Math.abs(f.gazeY) > 0.03)) {
      ctx.save(); ringPath(ctx, e.pts); ctx.clip();
      ctx.fillStyle = rgb(e.iris.sclera); ctx.beginPath(); ctx.arc(e.iris.c.x, e.iris.c.y, e.iris.r * 1.25, 0, TAU); ctx.fill();
      const dx = clamp(f.gazeX, -1, 1) * ew * 0.17, dy = clamp(f.gazeY, -1, 1) * eh * 0.12;
      const p = e.iris.patch; ctx.drawImage(p.canvas, p.x + dx, p.y + dy, p.w, p.h);
      ctx.restore();
    }
    const close = clamp(f.blink + f.squint * 0.5, 0, 1);
    if (close > 0.03) {
      const lid = e.minY + close * (eh + 1);
      ctx.save(); ringPath(ctx, e.pts); ctx.clip();
      ctx.fillStyle = rgb(e.skin); ctx.fillRect(e.minX - 2, e.minY - 3, ew + 4, lid - e.minY + 3);
      ctx.restore();
      const a = e.pts[0].x < e.pts[8].x ? e.pts[0] : e.pts[8], b = a === e.pts[0] ? e.pts[8] : e.pts[0];
      ctx.strokeStyle = rgb(e.skin, 0.42); ctx.lineWidth = Math.max(1.1, eh * 0.14); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo((a.x + b.x) / 2, 2 * lid - (a.y + b.y) / 2, b.x, b.y); ctx.stroke();
    }
  });
  // Boca: la mandíbula de la foto baja y entre los labios aparece el interior de la boca.
  const m = kit.mouth; const wide = 1 + 0.14 * f.wide - 0.24 * f.round + 0.1 * Math.max(0, f.smile);
  const H = clamp(f.open, 0, 1) * m.mw * 0.52;
  if (H > m.mw * 0.025) {
    ctx.save(); ctx.translate(m.C.x, m.C.y); ctx.rotate(m.ang);
    const rx = m.mw * 0.5 * wide * 0.94;
    ctx.fillStyle = '#2b0f15'; ctx.beginPath(); ctx.ellipse(0, H / 2, rx, H / 2 + 0.6, 0, 0, TAU); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.ellipse(0, H / 2, rx, H / 2 + 0.6, 0, 0, TAU); ctx.clip();
    if (H > m.mw * 0.12) { ctx.fillStyle = '#f3eee6'; ctx.fillRect(-rx * 0.8, 0, rx * 1.6, Math.min(H * 0.34, m.mw * 0.09)); }
    ctx.fillStyle = '#b9505f'; ctx.beginPath(); ctx.ellipse(0, H * 0.82, rx * 0.55, Math.max(0.5, H * 0.26), 0, 0, TAU); ctx.fill();
    ctx.restore(); ctx.restore();
  }
  const j = m.jaw;
  ctx.drawImage(j.canvas, j.x + m.down.x * H, j.y + m.down.y * H, j.w, j.h);
}

function drawSimple(ctx, kit, f) {
  const close = clamp(f.blink + f.squint * 0.5, 0, 1);
  if (close > 0.05) for (const e of kit.eyes) {
    ctx.fillStyle = rgb(kit.skin); ctx.beginPath(); ctx.ellipse(e.x, e.y, kit.eyeR * 1.4, kit.eyeR * (0.25 + 0.9 * close), 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = rgb(kit.skin, 0.4); ctx.lineWidth = Math.max(1, kit.eyeR * 0.35); ctx.beginPath(); ctx.moveTo(e.x - kit.eyeR * 1.4, e.y + kit.eyeR * close * 0.5); ctx.lineTo(e.x + kit.eyeR * 1.4, e.y + kit.eyeR * close * 0.5); ctx.stroke();
  }
  const a = kit.mouth.a, b = kit.mouth.b; const mw = Math.max(4, dist(a, b));
  const H = clamp(f.open, 0, 1) * mw * 0.5;
  if (H > mw * 0.03) {
    ctx.save(); ctx.translate((a.x + b.x) / 2, (a.y + b.y) / 2); ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x));
    ctx.fillStyle = '#2b0f15'; ctx.beginPath(); ctx.ellipse(0, H / 2, mw * 0.5 * (1 + 0.1 * f.wide - 0.2 * f.round), H / 2 + 0.6, 0, 0, TAU); ctx.fill(); ctx.restore();
  }
}

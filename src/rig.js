// Rig de esqueleto 2D construido a partir de UNA fotografía.
//
// 1. Con la pose (33 puntos), la silueta y la cara que detecta MediaPipe, la foto se corta en
//    piezas: cabeza, torso, brazo, antebrazo+mano (x2), muslo y pierna+pie (x2) o falda.
// 2. Lo que queda "detrás" de brazos y piernas se rellena para que no aparezcan huecos.
// 3. Cada fotograma se calcula un esqueleto (cinemática directa): cada pieza rota alrededor de
//    su articulación y arrastra a sus hijas. La imagen NO se estira ni se hace zoom: se mueven
//    piezas rígidas, como en una marioneta.
//
// Convención: lado "A" = el que queda a la izquierda de la pantalla, lado "B" = derecha.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const lerp = (a, b, t) => a + (b - a) * t;

// ── Matrices afines [a,b,c,d,e,f] (mismo orden que canvas.setTransform) ─────────────────
export const mul = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
export const translate = (x, y) => [1, 0, 0, 1, x, y];
export const rotate = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, s, -s, c, 0, 0]; };
export const scaling = (x, y) => [x, 0, 0, y, 0, 0];
export const applyM = (m, p) => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });
// Escala solo a lo largo de un hueso (acortamiento por perspectiva: sentarse, levantar una pierna).
const axisScale = (u, s) => [1 + (s - 1) * u.x * u.x, (s - 1) * u.x * u.y, (s - 1) * u.x * u.y, 1 + (s - 1) * u.y * u.y, 0, 0];
export function invertPoint(m, p) {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-9;
  const x = p.x - m[4], y = p.y - m[5];
  return { x: (m[3] * x - m[2] * y) / det, y: (-m[1] * x + m[0] * y) / det };
}
const unit = (a, b) => { const d = dist(a, b) || 1; return { x: (b.x - a.x) / d, y: (b.y - a.y) / d }; };

const PART_ORDER = ['thighA', 'shinA', 'thighB', 'shinB', 'skirt', 'upA', 'foA', 'upB', 'foB', 'head'];
const LIMBS = new Set(['thighA', 'shinA', 'thighB', 'shinB', 'upA', 'foA', 'upB', 'foB']);

// ── Silueta: de la máscara de MediaPipe (o del canal alfa de un PNG) a un alfa suave ─────
function sampleMask(mask, x, y, w, h) {
  const u = clamp((x + 0.5) / w * mask.width - 0.5, 0, mask.width - 1);
  const v = clamp((y + 0.5) / h * mask.height - 0.5, 0, mask.height - 1);
  const x0 = Math.floor(u), y0 = Math.floor(v), x1 = Math.min(mask.width - 1, x0 + 1), y1 = Math.min(mask.height - 1, y0 + 1);
  const fx = u - x0, fy = v - y0, d = mask.data;
  const top = d[y0 * mask.width + x0] * (1 - fx) + d[y0 * mask.width + x1] * fx;
  const bottom = d[y1 * mask.width + x0] * (1 - fx) + d[y1 * mask.width + x1] * fx;
  return top * (1 - fy) + bottom * fy;
}

function buildAlpha(px, w, h, mask) {
  const alpha = new Float32Array(w * h);
  let transparent = 0;
  for (let i = 0; i < w * h; i += 1) if (px[i * 4 + 3] < 200) transparent += 1;
  if (transparent / (w * h) > 0.03) { // PNG recortado: se respeta su transparencia
    for (let i = 0; i < w * h; i += 1) alpha[i] = px[i * 4 + 3] / 255;
    return alpha;
  }
  if (!mask?.data) return null;
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    alpha[y * w + x] = smoothstep(0.32, 0.68, sampleMask(mask, x, y, w, h));
  }
  return alpha;
}

function averagePatch(px, w, h, cx, cy, r) {
  let R = 0, G = 0, B = 0, n = 0;
  for (let y = Math.max(0, Math.round(cy - r)); y <= Math.min(h - 1, Math.round(cy + r)); y += 1) {
    for (let x = Math.max(0, Math.round(cx - r)); x <= Math.min(w - 1, Math.round(cx + r)); x += 1) {
      const i = (y * w + x) * 4; if (px[i + 3] < 128) continue;
      R += px[i]; G += px[i + 1]; B += px[i + 2]; n += 1;
    }
  }
  return n ? [R / n, G / n, B / n] : [200, 160, 140];
}

function capScore(x, y, cap) {
  const abx = cap.b.x - cap.a.x, aby = cap.b.y - cap.a.y;
  const len2 = abx * abx + aby * aby || 1;
  const t = clamp(((x - cap.a.x) * abx + (y - cap.a.y) * aby) / len2, 0, 1);
  const r = cap.ra + (cap.rb - cap.ra) * t;
  return Math.hypot(x - (cap.a.x + abx * t), y - (cap.a.y + aby * t)) / Math.max(1, r);
}

function textureFrom(rgba, w, h, alphaAt, extra = null) {
  // alphaAt(i,x,y) → 0..1. Recorta la caja mínima que contiene la pieza.
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  const keep = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const i = y * w + x; const a = alphaAt(i, x, y);
    if (a > 0.02) { keep[i] = a; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return null;
  const tw = x1 - x0 + 1, th = y1 - y0 + 1;
  const canvas = document.createElement('canvas'); canvas.width = tw; canvas.height = th;
  const cx = canvas.getContext('2d'); const out = cx.createImageData(tw, th);
  for (let y = 0; y < th; y += 1) for (let x = 0; x < tw; x += 1) {
    const i = (y + y0) * w + (x + x0); const o = (y * tw + x) * 4;
    out.data[o] = rgba[i * 4]; out.data[o + 1] = rgba[i * 4 + 1]; out.data[o + 2] = rgba[i * 4 + 2];
    out.data[o + 3] = Math.round(keep[i] * 255);
  }
  cx.putImageData(out, 0, 0);
  return { canvas, ox: x0, oy: y0, w: tw, h: th, ...extra };
}

// Rellena por filas lo que tapaban los brazos/piernas, para que al moverlos no quede un agujero.
function fillHidden(px, w, h, alpha, label, torsoRange, knownLabels) {
  const body = new Uint8ClampedArray(px); // copia: aquí se pintan los rellenos
  const bodyAlpha = new Float32Array(alpha);
  const isKnown = (i) => alpha[i] > 0.05 && knownLabels.has(label[i]);
  const isHole = (i) => alpha[i] > 0.05 && LIMBS.has(PART_ORDER[label[i] - 1]);
  const filled = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    const range = torsoRange(y);
    let x = 0;
    while (x < w) {
      if (!isHole(y * w + x)) { x += 1; continue; }
      let x1 = x; while (x1 + 1 < w && isHole(y * w + x1 + 1)) x1 += 1;
      const left = x - 1 >= 0 && isKnown(y * w + x - 1) ? x - 1 : -1;
      const right = x1 + 1 < w && isKnown(y * w + x1 + 1) ? x1 + 1 : -1;
      for (let k = x; k <= x1; k += 1) {
        const i = y * w + k; const inside = range && k >= range[0] && k <= range[1];
        let src = null;
        if (left >= 0 && right >= 0) { const t = (k - left) / Math.max(1, right - left); src = [0, 1, 2].map((c) => lerp(px[(y * w + left) * 4 + c], px[(y * w + right) * 4 + c], t)); }
        else if (inside && (left >= 0 || right >= 0)) { const j = (left >= 0 ? left : right); src = [0, 1, 2].map((c) => px[(y * w + j) * 4 + c]); }
        if (!src) continue;
        body[i * 4] = src[0]; body[i * 4 + 1] = src[1]; body[i * 4 + 2] = src[2]; body[i * 4 + 3] = 255;
        bodyAlpha[i] = 1; filled[i] = 1;
      }
      x = x1 + 1;
    }
  }
  // Suaviza verticalmente solo lo rellenado para quitar rayas.
  const copy = new Uint8ClampedArray(body);
  for (let y = 2; y < h - 2; y += 1) for (let x = 0; x < w; x += 1) {
    const i = y * w + x; if (!filled[i]) continue;
    for (let c = 0; c < 3; c += 1) {
      let sum = 0, n = 0;
      for (let d = -2; d <= 2; d += 1) { const j = (y + d) * w + x; if (filled[j] || (alpha[j] > 0.05 && knownLabels.has(label[j]))) { sum += copy[j * 4 + c]; n += 1; } }
      if (n) body[i * 4 + c] = sum / n;
    }
  }
  return { body, bodyAlpha, filled };
}

export function buildRig(image, detection, options = {}) {
  const { pose, face, mask } = detection;
  if (!pose || pose.length < 29) throw new Error('No se detectó el cuerpo completo del personaje.');
  const iw = image.naturalWidth || image.width, ih = image.naturalHeight || image.height;
  const scale = Math.min(1, (options.maxSide || 768) / Math.max(iw, ih));
  const w = Math.max(2, Math.round(iw * scale)), h = Math.max(2, Math.round(ih * scale));
  const work = document.createElement('canvas'); work.width = w; work.height = h;
  const wc = work.getContext('2d', { willReadFrequently: true });
  wc.drawImage(image, 0, 0, w, h);
  const px = wc.getImageData(0, 0, w, h).data;
  const alpha = buildAlpha(px, w, h, mask);
  if (!alpha) throw new Error('No se pudo separar al personaje del fondo.');
  let coverage = 0; for (let i = 0; i < alpha.length; i += 1) if (alpha[i] > 0.5) coverage += 1;
  if (coverage < w * h * 0.02) throw new Error('La silueta del personaje es demasiado pequeña. Usa una foto de cuerpo entero con contraste claro.');

  const P = (i) => ({ x: pose[i].x * w, y: pose[i].y * h });
  const sa = pose[11].x <= pose[12].x ? 11 : 12, sb = sa === 11 ? 12 : 11;
  const J = { sh: { A: P(sa), B: P(sb) }, el: { A: P(sa + 2), B: P(sb + 2) }, wr: { A: P(sa + 4), B: P(sb + 4) }, tip: { A: P(sa + 8), B: P(sb + 8) }, hip: { A: P(sa + 12), B: P(sb + 12) }, knee: { A: P(sa + 14), B: P(sb + 14) }, ankle: { A: P(sa + 16), B: P(sb + 16) }, toe: { A: P(sa + 20), B: P(sb + 20) } };
  const pelvis = { x: (J.hip.A.x + J.hip.B.x) / 2, y: (J.hip.A.y + J.hip.B.y) / 2 };
  const shMid = { x: (J.sh.A.x + J.sh.B.x) / 2, y: (J.sh.A.y + J.sh.B.y) / 2 };
  const sw = Math.max(1, dist(J.sh.A, J.sh.B)), torsoLen = Math.max(1, dist(shMid, pelvis));
  const len = { upper: (dist(J.sh.A, J.el.A) + dist(J.sh.B, J.el.B)) / 2, fore: (dist(J.el.A, J.wr.A) + dist(J.el.B, J.wr.B)) / 2, thigh: (dist(J.hip.A, J.knee.A) + dist(J.hip.B, J.knee.B)) / 2, shin: (dist(J.knee.A, J.ankle.A) + dist(J.knee.B, J.ankle.B)) / 2, torso: torsoLen, sw };
  len.leg = len.thigh + len.shin;

  // Cabeza: con la malla facial si existe; si no, con los puntos de pose (cara, orejas, boca).
  const F = face && face.length >= 400 ? (i) => ({ x: face[i].x * w, y: face[i].y * h }) : null;
  let chin, headW;
  if (F) { chin = F(152); headW = Math.max(1, dist(F(234), F(454))); }
  else {
    const mouth = { x: (P(9).x + P(10).x) / 2, y: (P(9).y + P(10).y) / 2 };
    headW = Math.max(dist(P(7), P(8)) * 1.15, dist(P(2), P(5)) * 2.4, sw * 0.38);
    chin = { x: mouth.x, y: mouth.y + headW * 0.42 };
  }
  const neckBase = { x: shMid.x, y: shMid.y - sw * 0.08 };
  const cutY = clamp(chin.y + 0.45 * (neckBase.y - chin.y), chin.y, Math.max(chin.y, neckBase.y));
  const neck = { x: (chin.x + shMid.x) / 2, y: cutY };

  // ¿Vestido largo? Opción manual o detección: sin hueco entre las piernas y falda ancha.
  const kneeY = Math.round((J.knee.A.y + J.ankle.A.y) / 2);
  let dress = options.longDress;
  if (dress == null) {
    const row = clamp(kneeY, 0, h - 1);
    const hipW = Math.max(len.sw * 0.7, dist(J.hip.A, J.hip.B));
    let l = w, r = -1, filled = 0, total = 0;
    const gx0 = Math.round(Math.min(J.ankle.A.x, J.ankle.B.x)), gx1 = Math.round(Math.max(J.ankle.A.x, J.ankle.B.x));
    for (let x = 0; x < w; x += 1) if (alpha[row * w + x] > 0.5 && Math.abs(x - pelvis.x) < hipW * 1.8) { l = Math.min(l, x); r = Math.max(r, x); }
    for (let x = gx0; x <= gx1; x += 1) { total += 1; if (alpha[row * w + x] > 0.5) filled += 1; }
    dress = r > l && (r - l) / hipW > 1.35 && total > 2 && filled / total > 0.85;
  }

  // ── Reparto de píxeles entre piezas ────────────────────────────────────────────────
  const cap = (a, b, ra, rb) => ({ a, b, ra, rb });
  const ext = (a, b, k) => ({ x: b.x + (b.x - a.x) * k, y: b.y + (b.y - a.y) * k });
  const handTip = (s) => ext(J.wr[s], J.tip[s], 0.35);
  const footTip = (s) => ext(J.ankle[s], J.toe[s], 0.15);
  const specs = {
    upA: { bias: 0.85, caps: [cap(J.sh.A, J.el.A, len.upper * 0.23, len.upper * 0.19)] },
    upB: { bias: 0.85, caps: [cap(J.sh.B, J.el.B, len.upper * 0.23, len.upper * 0.19)] },
    foA: { bias: 0.85, caps: [cap(J.el.A, J.wr.A, len.fore * 0.21, len.fore * 0.17), cap(J.wr.A, handTip('A'), len.fore * 0.22, len.fore * 0.19)] },
    foB: { bias: 0.85, caps: [cap(J.el.B, J.wr.B, len.fore * 0.21, len.fore * 0.17), cap(J.wr.B, handTip('B'), len.fore * 0.22, len.fore * 0.19)] },
  };
  if (!dress) {
    specs.thighA = { bias: 1, caps: [cap(J.hip.A, J.knee.A, len.thigh * 0.29, len.thigh * 0.21)] };
    specs.thighB = { bias: 1, caps: [cap(J.hip.B, J.knee.B, len.thigh * 0.29, len.thigh * 0.21)] };
    specs.shinA = { bias: 1, caps: [cap(J.knee.A, J.ankle.A, len.shin * 0.21, len.shin * 0.15), cap(J.ankle.A, footTip('A'), len.shin * 0.17, len.shin * 0.14)] };
    specs.shinB = { bias: 1, caps: [cap(J.knee.B, J.ankle.B, len.shin * 0.21, len.shin * 0.15), cap(J.ankle.B, footTip('B'), len.shin * 0.17, len.shin * 0.14)] };
  }
  const label = new Uint8Array(w * h), best = new Float32Array(w * h).fill(9);
  const paint = (id) => {
    const spec = specs[id]; const index = PART_ORDER.indexOf(id) + 1;
    for (const c of spec.caps) {
      const pad = Math.max(c.ra, c.rb) * 1.25;
      const x0 = Math.max(0, Math.floor(Math.min(c.a.x, c.b.x) - pad)), x1 = Math.min(w - 1, Math.ceil(Math.max(c.a.x, c.b.x) + pad));
      const y0 = Math.max(0, Math.floor(Math.min(c.a.y, c.b.y) - pad)), y1 = Math.min(h - 1, Math.ceil(Math.max(c.a.y, c.b.y) + pad));
      for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) {
        const i = y * w + x; if (alpha[i] < 0.05) continue;
        const s = capScore(x, y, c) * spec.bias;
        if (s < 1 && s < best[i]) { best[i] = s; label[i] = index; }
      }
    }
  };
  if (dress) {
    const si = PART_ORDER.indexOf('skirt') + 1;
    for (let y = Math.max(0, Math.round(pelvis.y)); y < h; y += 1) for (let x = 0; x < w; x += 1) { const i = y * w + x; if (alpha[i] >= 0.05) { label[i] = si; best[i] = 1; } }
  }
  for (const id of ['thighA', 'thighB', 'shinA', 'shinB', 'upA', 'upB', 'foA', 'foB']) if (specs[id]) paint(id);
  const headIndex = PART_ORDER.indexOf('head') + 1;
  for (let y = 0; y < Math.min(h, Math.ceil(cutY)); y += 1) for (let x = 0; x < w; x += 1) { const i = y * w + x; if (alpha[i] >= 0.05) { label[i] = headIndex; best[i] = 0; } }

  // Rango horizontal del torso (para rellenar lo que tapan los brazos pegados al cuerpo).
  const inset = sw * 0.04;
  const torsoRange = (y) => {
    const top = shMid.y - sw * 0.1, bottom = pelvis.y + len.leg * 0.12;
    if (y < top || y > bottom) return null;
    const t = clamp((y - shMid.y) / Math.max(1, pelvis.y - shMid.y), 0, 1);
    return [lerp(J.sh.A.x, J.hip.A.x, t) + inset, lerp(J.sh.B.x, J.hip.B.x, t) - inset];
  };
  const known = new Set([0, PART_ORDER.indexOf('skirt') + 1]);
  const { body, bodyAlpha, filled } = fillHidden(px, w, h, alpha, label, torsoRange, known);

  // ── Texturas de cada pieza ─────────────────────────────────────────────────────────
  const parts = {};
  for (const id of Object.keys(specs)) {
    const spec = specs[id];
    parts[id] = textureFrom(px, w, h, (i, x, y) => {
      if (alpha[i] < 0.05) return 0;
      let s = 9; for (const c of spec.caps) s = Math.min(s, capScore(x, y, c) * spec.bias);
      return s < 1.08 ? alpha[i] : 0;
    });
  }
  if (dress) {
    const si = PART_ORDER.indexOf('skirt') + 1, top = pelvis.y - torsoLen * 0.06;
    parts.skirt = textureFrom(body, w, h, (i, x, y) => (y >= top && bodyAlpha[i] > 0.02 && (label[i] === si || label[i] === 0 || filled[i])) ? bodyAlpha[i] : 0);
  }
  const headMargin = headW * 0.06;
  parts.head = textureFrom(px, w, h, (i, x, y) => (y < cutY + headMargin && alpha[i] >= 0.05) ? alpha[i] : 0);
  const skirtTop = pelvis.y + torsoLen * 0.02;
  parts.torso = textureFrom(body, w, h, (i, x, y) => {
    if (bodyAlpha[i] < 0.02) return 0;
    if (dress && y > skirtTop) return 0;
    return (label[i] === 0 || filled[i]) && label[i] !== headIndex ? bodyAlpha[i] : 0;
  });
  if (!parts.torso || !parts.head) throw new Error('No se pudo recortar la cabeza y el torso del personaje.');

  // Dimensiones de pie para colocar al personaje sobre el suelo del escenario.
  let top = h, bottom = 0, left = w, right = 0;
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) if (alpha[y * w + x] > 0.5) { if (y < top) top = y; if (y > bottom) bottom = y; if (x < left) left = x; if (x > right) right = x; }

  const facePts = { eyeA: P(2), eyeB: P(5), mouthA: P(9), mouthB: P(10), nose: P(0) };
  const rig = { w, h, parts, joints: J, facePts, pelvis, neck, shMid, len, dress, headW, chin, cutY, skin: averagePatch(px, w, h, chin.x, chin.y - headW * 0.25, headW * 0.06), groundY: bottom, topY: top, footCx: pelvis.x, restHeight: bottom - top, width: right - left, hasFace: !!F, fullFace: face, work: { px, w, h } };
  rig.dirs = { upA: unit(J.sh.A, J.el.A), upB: unit(J.sh.B, J.el.B), foA: unit(J.el.A, J.wr.A), foB: unit(J.el.B, J.wr.B), thA: unit(J.hip.A, J.knee.A), thB: unit(J.hip.B, J.knee.B), shA: unit(J.knee.A, J.ankle.A), shB: unit(J.knee.B, J.ankle.B) };
  return rig;
}

// ── Cinemática directa ────────────────────────────────────────────────────────────────
export function placementMatrix(rig, place) {
  return mul(translate(place.x, place.y), mul(scaling(place.scale * (place.flip ?? 1), place.scale), translate(-rig.footCx, -rig.groundY)));
}

export function torsoMatrix(rig, pose) {
  const p = { x: rig.pelvis.x + (pose.sway || 0), y: rig.pelvis.y + (pose.drop || 0) + (pose.bob || 0) };
  return mul(translate(p.x, p.y), mul(rotate(pose.tor || 0), translate(-rig.pelvis.x, -rig.pelvis.y)));
}

export function solveSkeleton(rig, pose) {
  const J = rig.joints, Mt = torsoMatrix(rig, pose);
  const pel = applyM(Mt, rig.pelvis);
  const out = { torso: Mt, parts: {}, pos: { pelvis: pel } };
  // brazos
  for (const s of ['A', 'B']) {
    const arm = pose[s] || { s: 0, e: 0 };
    const S = applyM(Mt, J.sh[s]); const a1 = (pose.tor || 0) + arm.s;
    out.parts['up' + s] = mul(translate(S.x, S.y), mul(rotate(a1), translate(-J.sh[s].x, -J.sh[s].y)));
    const E = { x: S.x + Math.cos(a1) * (J.el[s].x - J.sh[s].x) - Math.sin(a1) * (J.el[s].y - J.sh[s].y), y: S.y + Math.sin(a1) * (J.el[s].x - J.sh[s].x) + Math.cos(a1) * (J.el[s].y - J.sh[s].y) };
    const a2 = a1 + arm.e;
    out.parts['fo' + s] = mul(translate(E.x, E.y), mul(rotate(a2), translate(-J.el[s].x, -J.el[s].y)));
    const Wp = { x: E.x + Math.cos(a2) * (J.wr[s].x - J.el[s].x) - Math.sin(a2) * (J.wr[s].y - J.el[s].y), y: E.y + Math.sin(a2) * (J.wr[s].x - J.el[s].x) + Math.cos(a2) * (J.wr[s].y - J.el[s].y) };
    out.pos['sh' + s] = S; out.pos['el' + s] = E; out.pos['wr' + s] = Wp;
  }
  // cabeza
  const N = applyM(Mt, rig.neck); const ah = (pose.tor || 0) + (pose.head || 0);
  const Nh = { x: N.x + (pose.headDx || 0), y: N.y + (pose.headDy || 0) };
  out.parts.head = mul(translate(Nh.x, Nh.y), mul(rotate(ah), translate(-rig.neck.x, -rig.neck.y)));
  out.pos.neck = Nh;
  // piernas / falda (siguen a la pelvis, no al torso completo)
  const pa = (pose.tor || 0) * 0.35 + (pose.pelvis || 0);
  const Mp = mul(translate(pel.x, pel.y), mul(rotate(pa), translate(-rig.pelvis.x, -rig.pelvis.y)));
  if (rig.dress) {
    out.parts.skirt = mul(translate(pel.x, pel.y), mul(rotate(pa + (pose.skirt || 0)), mul(scaling(1, pose.skirtScale || 1), translate(-rig.pelvis.x, -rig.pelvis.y))));
  } else {
    for (const s of ['A', 'B']) {
      const Hh = applyM(Mp, J.hip[s]); const a1 = pa + (pose['hip' + s] || 0);
      const S1 = axisScale(rig.dirs['th' + s], pose['thigh' + s] ?? 1);
      const M1 = mul(translate(Hh.x, Hh.y), mul(rotate(a1), mul(S1, translate(-J.hip[s].x, -J.hip[s].y))));
      out.parts['thigh' + s] = M1;
      const Kp = applyM(M1, J.knee[s]); const a2 = a1 + (pose['knee' + s] || 0);
      const S2 = axisScale(rig.dirs['sh' + s], pose['shin' + s] ?? 1);
      out.parts['shin' + s] = mul(translate(Kp.x, Kp.y), mul(rotate(a2), mul(S2, translate(-J.knee[s].x, -J.knee[s].y))));
    }
  }
  return out;
}

export function drawRig(ctx, rig, pose, place, faceDrawer) {
  const G = placementMatrix(rig, place);
  const sk = solveSkeleton(rig, pose);
  if (place.shadow !== false) {
    const r = rig.width * place.scale * 0.42;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    const g = ctx.createRadialGradient(place.x, place.y, 1, place.x, place.y, Math.max(2, r));
    g.addColorStop(0, 'rgba(0,0,0,.38)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.translate(place.x, place.y); ctx.scale(1, 0.22); ctx.translate(-place.x, -place.y);
    ctx.beginPath(); ctx.arc(place.x, place.y, Math.max(2, r), 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  const draw = (id, M) => {
    const part = rig.parts[id]; if (!part) return;
    const m = mul(G, mul(M, translate(part.ox, part.oy)));
    ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]); ctx.drawImage(part.canvas, 0, 0);
  };
  ctx.save(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'medium';
  if (rig.dress) draw('skirt', sk.parts.skirt);
  else for (const id of ['thighA', 'thighB', 'shinA', 'shinB']) draw(id, sk.parts[id]);
  draw('torso', sk.torso);
  for (const id of ['upA', 'foA', 'upB', 'foB']) draw(id, sk.parts[id]);
  draw('head', sk.parts.head);
  if (faceDrawer) {
    const m = mul(G, sk.parts.head);
    ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
    faceDrawer(ctx);
  }
  ctx.restore();
  return { G, sk };
}

// Muñeco sintético para probar el motor sin MediaPipe: silueta con alfa + landmarks conocidos.
export const DW = 480, DH = 900;
const cap = (c, a, b, r0, r1, color) => {
  const steps = 24; c.fillStyle = color;
  for (let i = 0; i <= steps; i++) { const t = i / steps; const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, r = r0 + (r1 - r0) * t; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); }
};
export function drawDoll(opts = {}) {
  const { shirt = '#3b6fd8', pants = '#2b2f45', skin = '#e8b894', hair = '#3a2416', dress = null, dressTop = null } = opts;
  const cv = document.createElement('canvas'); cv.width = DW; cv.height = DH; const c = cv.getContext('2d');
  // piernas
  if (!dress) {
    cap(c, [205, 430], [200, 590], 30, 22, pants); cap(c, [200, 590], [198, 745], 22, 15, pants);
    cap(c, [275, 430], [280, 590], 30, 22, pants); cap(c, [280, 590], [282, 745], 22, 15, pants);
    c.fillStyle = '#151515'; c.beginPath(); c.ellipse(188, 760, 28, 13, 0, 0, 7); c.fill(); c.beginPath(); c.ellipse(292, 760, 28, 13, 0, 0, 7); c.fill();
  } else {
    c.fillStyle = dress; c.beginPath(); c.moveTo(168, 400); c.lineTo(312, 400); c.lineTo(375, 770); c.lineTo(105, 770); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = 3; for (let i = 0; i < 6; i++) { c.beginPath(); c.moveTo(240 + (i - 2.5) * 12, 420); c.lineTo(240 + (i - 2.5) * 55, 765); c.stroke(); }
  }
  // torso
  c.fillStyle = dress ? (dressTop || dress) : shirt; c.beginPath(); c.roundRect(168, 200, 144, 240, 28); c.fill();
  c.fillStyle = 'rgba(255,255,255,.18)'; c.fillRect(224, 215, 32, 190);
  // cuello
  c.fillStyle = skin; c.fillRect(222, 160, 36, 52);
  // brazos
  cap(c, [170, 218], [142, 335], 26, 22, shirt); cap(c, [310, 218], [338, 335], 26, 22, shirt);
  cap(c, [142, 335], [136, 432], 21, 15, skin); cap(c, [338, 335], [344, 432], 21, 15, skin);
  c.fillStyle = skin; c.beginPath(); c.ellipse(134, 452, 16, 24, 0, 0, 7); c.fill(); c.beginPath(); c.ellipse(346, 452, 16, 24, 0, 0, 7); c.fill();
  // cabeza
  c.fillStyle = skin; c.beginPath(); c.ellipse(240, 118, 54, 64, 0, 0, 7); c.fill();
  c.fillStyle = hair; c.beginPath(); c.ellipse(240, 84, 58, 44, 0, Math.PI, 0); c.fill(); c.fillRect(182, 82, 12, 60); c.fillRect(286, 82, 12, 60);
  // ojos
  for (const ex of [222, 258]) { c.fillStyle = '#fbfbf8'; c.beginPath(); c.ellipse(ex, 112, 15, 8, 0, 0, 7); c.fill(); c.fillStyle = '#5a3a22'; c.beginPath(); c.arc(ex, 112, 6.5, 0, 7); c.fill(); c.fillStyle = '#000'; c.beginPath(); c.arc(ex, 112, 3, 0, 7); c.fill(); }
  c.strokeStyle = hair; c.lineWidth = 6; c.lineCap = 'round';
  c.beginPath(); c.moveTo(203, 94); c.quadraticCurveTo(220, 86, 238, 93); c.stroke(); c.beginPath(); c.moveTo(277, 94); c.quadraticCurveTo(260, 86, 242, 93); c.stroke();
  // nariz y boca
  c.strokeStyle = 'rgba(120,70,50,.6)'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(240, 118); c.lineTo(236, 138); c.lineTo(244, 138); c.stroke();
  c.strokeStyle = '#a3404a'; c.lineWidth = 4; c.beginPath(); c.moveTo(224, 156); c.quadraticCurveTo(240, 162, 256, 156); c.stroke();
  c.fillStyle = '#c4636c'; c.beginPath(); c.ellipse(240, 162, 12, 4, 0, 0, 7); c.fill();
  return cv;
}
const lm = (x, y) => ({ x: x / DW, y: y / DH, z: 0, visibility: 1 });
export function dollPose() {
  const p = Array.from({ length: 33 }, () => lm(240, 400));
  const set = (i, x, y) => { p[i] = lm(x, y); };
  set(0, 240, 125); set(2, 222, 110); set(5, 258, 110); set(7, 186, 118); set(8, 294, 118); set(9, 225, 158); set(10, 255, 158);
  set(11, 310, 218); set(12, 170, 218); set(13, 338, 335); set(14, 142, 335); set(15, 344, 432); set(16, 136, 432);
  set(19, 347, 462); set(20, 133, 462); set(23, 275, 430); set(24, 205, 430); set(25, 280, 590); set(26, 200, 590);
  set(27, 282, 745); set(28, 198, 745); set(31, 300, 768); set(32, 180, 768);
  return p;
}
export function dollFace() {
  const f = Array.from({ length: 478 }, () => lm(240, 120));
  const set = (i, x, y) => { f[i] = lm(x, y); };
  set(61, 224, 157); set(291, 256, 157); set(152, 240, 178); set(234, 187, 120); set(454, 293, 120); set(10, 240, 58);
  const ringPts = (ring, outerX, innerX, cy, hh) => {
    for (let i = 0; i < 9; i++) { const s = i / 8; set(ring[i], outerX + (innerX - outerX) * s, cy - hh * Math.sin(Math.PI * s)); }
    for (let j = 0; j < 7; j++) { const s = 1 - (j + 1) / 8; set(ring[9 + j], outerX + (innerX - outerX) * s, cy + hh * Math.sin(Math.PI * s)); }
  };
  ringPts([33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7], 207, 237, 112, 8);
  ringPts([263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249], 273, 243, 112, 8);
  const brow = (ring, x0, x1) => { for (let i = 0; i < 5; i++) { const s = i / 4; set(ring[i], x0 + (x1 - x0) * s, 94 - 7 * Math.sin(Math.PI * s * 0.9)); set(ring[9 - i], x0 + (x1 - x0) * s, 100 - 7 * Math.sin(Math.PI * s * 0.9)); } };
  brow([70, 63, 105, 66, 107, 46, 53, 52, 65, 55], 203, 238); brow([300, 293, 334, 296, 336, 276, 283, 282, 295, 285], 277, 242);
  set(468, 222, 112); [[469, 6, 0], [470, 0, -6], [471, -6, 0], [472, 0, 6]].forEach(([i, dx, dy]) => set(i, 222 + dx, 112 + dy));
  set(473, 258, 112); [[474, 6, 0], [475, 0, -6], [476, -6, 0], [477, 0, 6]].forEach(([i, dx, dy]) => set(i, 258 + dx, 112 + dy));
  return f;
}
// Audio sintético tipo habla: sílabas a ~4 Hz con distinta frecuencia (vocales graves/agudas)
export function fakeSpeech(ctx, seconds, seed = 1) {
  const sr = 24000, n = Math.floor(sr * seconds), buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
  let ph = 0; for (let i = 0; i < n; i++) {
    const t = i / sr, syl = Math.floor(t * 4.2 + seed), f = [420, 780, 1500, 2600, 600][syl % 5] * 0.5 + 120;
    const env = Math.max(0, Math.sin(Math.PI * ((t * 4.2) % 1))) ** 0.7 * (t > 0.1 && t < seconds - 0.1 ? 1 : 0);
    ph += 2 * Math.PI * f / sr; d[i] = Math.sin(ph) * env * 0.5 + (Math.random() - 0.5) * 0.05 * env;
  }
  return buf;
}

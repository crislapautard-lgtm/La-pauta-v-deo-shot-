const PALETTE = ['#f39a54', '#df668b', '#6d9ed8', '#72aa83', '#aa83cf', '#d6a64d'];

function rounded(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

function colorFromPhoto(photo, fallback) {
  if (!photo || typeof document === 'undefined') return fallback;
  try {
    const c = document.createElement('canvas');
    c.width = 24; c.height = 24;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(photo, 0, 0, 24, 24);
    const d = g.getImageData(0, 0, 24, 24).data;
    let r = 0, gg = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 16) {
      if (d[i + 3] > 180 && Math.max(d[i], d[i + 1], d[i + 2]) < 235) {
        r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++;
      }
    }
    return n ? `rgb(${Math.round(r / n)},${Math.round(gg / n)},${Math.round(b / n)})` : fallback;
  } catch { return fallback; }
}

function removeEdgeWhiteBackground(image) {
  const canvas = document.createElement('canvas');
  const ratio = Math.min(1, 640 / Math.max(image.width, image.height));
  canvas.width = Math.max(1, Math.round(image.width * ratio));
  canvas.height = Math.max(1, Math.round(image.height * ratio));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = frame.data;
  const w = canvas.width, h = canvas.height;
  const seen = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let read = 0, write = 0;
  const isBackground = (p) => {
    const i = p * 4;
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    return pixels[i + 3] > 0 && Math.min(r, g, b) > 218 && Math.max(r, g, b) - Math.min(r, g, b) < 38;
  };
  const add = (p) => {
    if (p < 0 || p >= w * h || seen[p] || !isBackground(p)) return;
    seen[p] = 1;
    queue[write++] = p;
  };
  for (let x = 0; x < w; x += 1) { add(x); add((h - 1) * w + x); }
  for (let y = 1; y < h - 1; y += 1) { add(y * w); add(y * w + w - 1); }
  while (read < write) {
    const p = queue[read++];
    pixels[p * 4 + 3] = 0;
    const x = p % w;
    if (x > 0) add(p - 1);
    if (x + 1 < w) add(p + 1);
    if (p >= w) add(p - w);
    if (p + w < w * h) add(p + w);
  }
  ctx.putImageData(frame, 0, 0);
  return canvas;
}

function loadPhoto(file) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      URL.revokeObjectURL(url);
      try { resolve(removeEdgeWhiteBackground(image)); }
      catch { resolve(image); }
    };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo abrir la fotografía.')); };
    image.src = url;
  });
}

function drawLimb(ctx, x1, y1, x2, y2, width, color, hand = false) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(31,24,35,.18)';
  ctx.lineWidth = width + 5;
  ctx.beginPath(); ctx.moveTo(x1, y1 + 3); ctx.lineTo(x2, y2 + 3); ctx.stroke();
  ctx.strokeStyle = color; ctx.lineWidth = width;
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  if (hand) {
    ctx.fillStyle = '#d89b78';
    ctx.beginPath(); ctx.arc(x2, y2, width * .31, 0, Math.PI * 2); ctx.fill();
  }
}

function drawActor(ctx, actor, state, time, index) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const scale = Math.min(W / 720, H / 1280) * 1.45;
  const action = String(state.action || '').toLowerCase();
  const actionTime = Math.max(0, Number(state.actionTime) || 0);
  const side = Math.sign(Number(state.x) || (index ? 1 : -1));
  const traveling = /walk|run|exit|farewell|alejar|acercar|salir|entrar/.test(action);
  const travel = traveling ? Math.min(.42, actionTime * (action === 'run' ? .18 : .095)) : 0;
  const towardCenter = /walk|run/.test(action) ? -side * travel * .55 : 0;
  const leaving = /exit|farewell|alejar|salir/.test(action) ? side * travel : 0;
  const centerX = W * (.5 + (Number(state.x) || 0) * .19 + towardCenter + leaving);
  const floorY = H * .88 + (Number(state.z) || 0) * 14 * scale;
  const walk = /walk|run|exit|farewell|alejar|acercar|salir|entrar/i.test(action);
  const talking = /talk|speak|dialog|hablar/i.test(action) || Number(state.speechLevel) > .035;
  const wave = /wave|greet|point|phone|reassure|embrace|salud|saludar|señal|tel[eé]fono|abraz/i.test(action);
  const sad = /sad|cry|llor|triste/i.test(state.emotion || '') || /sad|cry/.test(action);
  const angry = /angry|anger|enoj|furia/i.test(state.emotion || '') || action === 'angry';
  const happy = /happy|joy|alegr|laugh|r[ií]e/i.test(state.emotion || '') || /happy|laugh|greet/.test(action);
  const surprised = /surprise|sorpresa/i.test(state.emotion || '') || action === 'surprise';
  const t = Number(state.time) || time;
  const phase = t * (walk ? 7.5 : 2.1) + index * 1.7;
  const stride = walk ? Math.sin(phase) : Math.sin(phase) * .035;
  const breathe = Math.sin(t * 2.1 + index) * 3.5 * scale;
  const unit = Math.min(W, H) * .001;
  const bodyW = 118 * scale, bodyH = 206 * scale;
  const headR = 64 * scale;
  const headX = centerX;
  const headY = floorY - 350 * scale + breathe;
  const shirt = actor.shirt;
  const pants = actor.pants;
  const skin = actor.skin;
  const hair = actor.hair;
  ctx.save();
  ctx.translate(centerX, floorY + breathe * .22);
  ctx.scale(1 + (walk ? Math.abs(stride) * .025 : 0), 1);
  // Ground shadow
  ctx.fillStyle = 'rgba(36,28,37,.17)';
  ctx.beginPath(); ctx.ellipse(0, 0, 82 * scale, 15 * scale, 0, 0, Math.PI * 2); ctx.fill();
  // Legs and shoes
  const hipY = -150 * scale;
  const kneeSpread = 23 * scale;
  const leftKnee = stride * 22 * scale;
  const rightKnee = -stride * 22 * scale;
  drawLimb(ctx, -24 * scale, hipY, -kneeSpread + leftKnee, -75 * scale, 24 * scale, pants);
  drawLimb(ctx, -kneeSpread + leftKnee, -75 * scale, -30 * scale + stride * 25 * scale, -9 * scale, 19 * scale, pants);
  drawLimb(ctx, 24 * scale, hipY, kneeSpread + rightKnee, -75 * scale, 24 * scale, pants);
  drawLimb(ctx, kneeSpread + rightKnee, -75 * scale, 30 * scale - stride * 25 * scale, -9 * scale, 19 * scale, pants);
  ctx.fillStyle = '#282a35';
  rounded(ctx, -56 * scale + stride * 20 * scale, -17 * scale, 52 * scale, 19 * scale, 9 * scale);
  rounded(ctx, 7 * scale - stride * 20 * scale, -17 * scale, 52 * scale, 19 * scale, 9 * scale);
  // Arms behind torso
  // El diálogo necesita gestos legibles incluso en el perfil móvil de 480 px.
  // Alternamos el balanceo y la elevación de brazos para que cada frase tenga
  // movimiento visible, sin convertir al personaje en una pose exagerada.
  const armSwing = walk
    ? stride * 34 * scale
    : talking ? Math.sin(phase * 1.15 + index) * 36 * scale : 0;
  const raised = wave
    ? Math.sin(t * 2.2 + index) * 14 * scale
    : talking ? (Math.sin(phase * 1.35 + index * 1.7) * 31 + 13) * scale : 0;
  const leftHand = action === 'embrace' ? [-118, -245] : [-77 - armSwing, -125];
  const rightHand = action === 'point' ? [132, -205] : action === 'phone' ? [58, -285] : action === 'embrace' ? [118, -245] : [wave ? 96 : 78, -128 - raised];
  drawLimb(ctx, -48 * scale, -265 * scale, -83 * scale - armSwing, -190 * scale, 25 * scale, shirt, true);
  drawLimb(ctx, -83 * scale - armSwing, -190 * scale, leftHand[0] * scale, leftHand[1] * scale, 19 * scale, skin, true);
  drawLimb(ctx, 48 * scale, -265 * scale, 83 * scale + armSwing, -190 * scale - raised, 25 * scale, shirt, true);
  drawLimb(ctx, 83 * scale + armSwing, -190 * scale - raised, rightHand[0] * scale, rightHand[1] * scale, 19 * scale, skin, true);
  // Torso with soft highlight
  const grad = ctx.createLinearGradient(-bodyW / 2, -290 * scale, bodyW / 2, -80 * scale);
  grad.addColorStop(0, shirt); grad.addColorStop(.52, shirt); grad.addColorStop(1, 'rgba(20,20,35,.28)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(-bodyW * .43, -278 * scale);
  ctx.quadraticCurveTo(-bodyW * .55, -288 * scale, -bodyW * .56, -245 * scale);
  ctx.lineTo(-bodyW * .48, -150 * scale);
  ctx.quadraticCurveTo(0, -130 * scale, bodyW * .48, -150 * scale);
  ctx.lineTo(bodyW * .56, -245 * scale);
  ctx.quadraticCurveTo(bodyW * .55, -288 * scale, bodyW * .43, -278 * scale);
  ctx.quadraticCurveTo(0, -300 * scale, -bodyW * .43, -278 * scale);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = 3 * scale; ctx.stroke();
  // Collar and decorative seam
  ctx.fillStyle = 'rgba(255,255,255,.88)';
  ctx.beginPath(); ctx.moveTo(-23 * scale, -282 * scale); ctx.lineTo(0, -252 * scale); ctx.lineTo(23 * scale, -282 * scale); ctx.lineTo(0, -267 * scale); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(35,30,45,.28)';
  ctx.beginPath(); ctx.moveTo(-5 * scale, -263 * scale); ctx.lineTo(5 * scale, -263 * scale); ctx.lineTo(8 * scale, -211 * scale); ctx.lineTo(0, -202 * scale); ctx.lineTo(-8 * scale, -211 * scale); ctx.closePath(); ctx.fill();
  // Neck
  ctx.fillStyle = skin; rounded(ctx, -17 * scale, -315 * scale, 34 * scale, 48 * scale, 12 * scale);
  ctx.restore();

  // Head and face
  ctx.save();
  ctx.translate(headX, headY);
  const tilt = (sad ? -.06 : angry ? .035 : 0) + Math.sin(t * .8 + index) * .045;
  ctx.rotate(tilt);
  if (actor.photo) {
    ctx.save();
    ctx.beginPath(); ctx.ellipse(0, 0, headR * .88, headR * 1.08, 0, 0, Math.PI * 2); ctx.clip();
    const image = actor.photo;
    const cropSize = Math.min(image.width, image.height);
    const cropX = Math.max(0, (image.width - cropSize) / 2);
    const cropY = Math.max(0, Math.min(image.height - cropSize, image.height * .04));
    ctx.filter = 'saturate(1.12) contrast(1.06)';
    ctx.drawImage(image, cropX, cropY, cropSize, cropSize, -headR * .9, -headR * 1.1, headR * 1.8, headR * 2.2);
    ctx.filter = 'none';
    ctx.restore();
  } else {
    const face = ctx.createLinearGradient(-headR, -headR, headR, headR);
    face.addColorStop(0, skin); face.addColorStop(1, '#a96e55');
    ctx.fillStyle = face;
    ctx.beginPath(); ctx.ellipse(0, 0, headR * .86, headR * 1.04, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = hair;
    ctx.beginPath(); ctx.ellipse(0, -headR * .58, headR * .9, headR * .48, 0, Math.PI, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#302532';
    ctx.beginPath(); ctx.ellipse(-headR * .32, -headR * .05, 5 * scale, 8 * scale, 0, 0, Math.PI * 2); ctx.ellipse(headR * .32, -headR * .05, 5 * scale, 8 * scale, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#75483d'; ctx.lineWidth = 3 * scale;
    ctx.beginPath();
    if (sad) ctx.arc(0, headR * .55, 16 * scale, Math.PI * 1.1, Math.PI * 1.9);
    else if (angry) ctx.arc(0, headR * .55, 17 * scale, Math.PI * .15, Math.PI * .85);
    else ctx.arc(0, headR * .35, 17 * scale, .15, Math.PI - .15);
    ctx.stroke();
  }
  // Los rasgos se dibujan solo cuando no hay foto. Dibujarlos encima
  // de una cara ilustrada duplicaba ojos, cejas y nariz.
  const blink = Math.sin(t * 2.25 + index * 2.4) > .985;
  if (!actor.photo) {
    ctx.strokeStyle = '#382c35'; ctx.lineWidth = 3.2 * scale; ctx.lineCap = 'round';
    ctx.beginPath();
    if (sad) { ctx.moveTo(-headR * .46, -headR * .27); ctx.lineTo(-headR * .18, -headR * .2); ctx.moveTo(headR * .18, -headR * .2); ctx.lineTo(headR * .46, -headR * .27); }
    else if (angry) { ctx.moveTo(-headR * .46, -headR * .24); ctx.lineTo(-headR * .18, -headR * .3); ctx.moveTo(headR * .18, -headR * .3); ctx.lineTo(headR * .46, -headR * .24); }
    else { ctx.moveTo(-headR * .43, -headR * .22); ctx.lineTo(-headR * .2, -headR * .24); ctx.moveTo(headR * .2, -headR * .24); ctx.lineTo(headR * .43, -headR * .22); }
    ctx.stroke();
    if (blink) {
      ctx.beginPath(); ctx.moveTo(-headR * .43, -headR * .1); ctx.lineTo(-headR * .2, -headR * .1); ctx.moveTo(headR * .2, -headR * .1); ctx.lineTo(headR * .43, -headR * .1); ctx.stroke();
    } else {
      for (const eyeX of [-headR * .31, headR * .31]) {
        ctx.fillStyle = '#fff8ed'; ctx.beginPath(); ctx.ellipse(eyeX, -headR * .1, 6 * scale, 7 * scale, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#302532'; ctx.beginPath(); ctx.arc(eyeX, -headR * .09, 3.2 * scale, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(eyeX - 1 * scale, -headR * .12, 1.2 * scale, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.fillStyle = 'rgba(125,75,62,.35)';
    ctx.beginPath(); ctx.ellipse(0, headR * .2, 3.5 * scale, 5 * scale, 0, 0, Math.PI * 2); ctx.fill();
  }
  const speech = Number(state.speechLevel) > .035;
  if (speech) {
    const mouth = Math.max(3, 5 + Number(state.speechLevel) * 15) * scale;
    ctx.fillStyle = '#572b36'; ctx.beginPath(); ctx.ellipse(0, headR * .47, 8 * scale, mouth, 0, 0, Math.PI * 2); ctx.fill();
  } else if (!actor.photo) {
    ctx.strokeStyle = '#75483d'; ctx.lineWidth = 3 * scale; ctx.beginPath();
    if (sad) ctx.arc(0, headR * .58, 12 * scale, Math.PI * 1.12, Math.PI * 1.88);
    else if (angry) ctx.arc(0, headR * .58, 12 * scale, Math.PI * .12, Math.PI * .88);
    else ctx.arc(0, headR * .38, 14 * scale, .18, Math.PI - .18);
    ctx.stroke();
  }
  if (sad || action === 'cry') {
    ctx.fillStyle = 'rgba(94,190,235,.9)';
    ctx.beginPath(); ctx.ellipse(-headR * .34, headR * .08, 2.5 * scale, 7 * scale, -.18, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(headR * .34, headR * .08, 2.5 * scale, 7 * scale, .18, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

export function createPuppetStage({ width, height }) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const actors = new Map();
  let disposed = false;
  return {
    canvas,
    async addPhotoCharacter(name, file, onProgress) {
      if (disposed) throw new Error('El escenario 2D ya fue cerrado.');
      if (onProgress) onProgress('Preparando ilustración 2D y fotografía de referencia…');
      const photo = file ? await loadPhoto(file) : null;
      const index = actors.size;
      const actor = {
        name, photo,
        shirt: colorFromPhoto(photo, PALETTE[index % PALETTE.length]),
        pants: ['#34415f', '#58445f', '#315a4c', '#57483d'][index % 4],
        skin: '#d39a78',
        hair: '#302532'
      };
      actors.set(name, actor);
      if (onProgress) onProgress('Personaje 2D articulado preparado.');
      return { name, generated: true, rigged: true, hasAnimations: true, animations: ['Idle', 'Walk', 'Talk', 'Wave', 'Point', 'Turn', 'Cry', 'Laugh', 'Phone', 'Embrace'] };
    },
    render(states = {}) {
      if (disposed) return;
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, width, height);
      const entries = Object.entries(states);
      entries.forEach(([name, state], index) => {
        const actor = actors.get(name);
        if (actor) drawActor(ctx, actor, state || {}, Number(state?.time) || 0, index);
      });
    },
    dispose() { disposed = true; actors.clear(); }
  };
}

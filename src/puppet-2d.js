import { getRigMotion } from './rig-motion.js';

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
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    if (pixels[(y * w + x) * 4 + 3] > 12) {
      minX = Math.min(minX, x); minY = Math.min(minY, y);
      maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    }
  }
  if (maxX < minX || maxY < minY) return canvas;
  const pad = Math.max(2, Math.round(Math.min(w, h) * 0.012));
  minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
  maxX = Math.min(w - 1, maxX + pad); maxY = Math.min(h - 1, maxY + pad);
  const cropped = document.createElement('canvas');
  cropped.width = maxX - minX + 1; cropped.height = maxY - minY + 1;
  cropped.getContext('2d').drawImage(canvas, minX, minY, cropped.width, cropped.height, 0, 0, cropped.width, cropped.height);
  return cropped;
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

function drawReferenceCharacter(ctx, actor, state, time, index) {
  const photo = actor.photo;
  if (!photo) return false;
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const action = String(state.action || 'listen').toLowerCase();
  const emotion = String(state.emotion || '').toLowerCase();
  const side = Math.sign(Number(state.x) || (index ? 1 : -1));
  const t = Number(state.time) || time;
  const phase = t * 3.1 + index * 1.7;
  const walk = ['walk','run','exit','farewell','recoil','turn','sit','stand','kneel','fall','getup'].includes(action);
  const talking = state.isSpeaking === true || Number(state.speechLevel) > 0.018;
  const sad = /sad|cry|triste|llor/.test(emotion) || action === 'cry';
  const angry = /angry|furia|enoj/.test(emotion) || action === 'angry';
  const happy = /happy|laugh|alegr/.test(emotion) || ['happy','laugh','greet'].includes(action);
  const surprise = /surprise|sorpresa/.test(emotion) || action === 'surprise';
  const waving = ['greet','wave'].includes(action);
  const pointing = action === 'point';
  const phone = action === 'phone';
  const embrace = action === 'embrace';
  const listen = !talking && ['listen','reassure','sad','angry','surprise','happy','laugh','recoil'].includes(action);
  const stride = Math.sin(phase * (walk ? 2.4 : 1));
  const breath = Math.sin(phase * 0.8) * H * 0.009;
  const maxWidth = W * 0.40, maxHeight = H * 0.69;
  const fit = Math.min(maxWidth / photo.width, maxHeight / photo.height);
  const drawW = photo.width * fit, drawH = photo.height * fit;
  const actionTime = Math.max(0, Number(state.actionTime) || 0);
  const travel = walk ? Math.min(W * 0.22, actionTime * W * (action === 'run' ? 0.10 : 0.055)) : 0;
  const leaving = ['exit','farewell'].includes(action) ? side * travel : 0;
  const moving = ['walk','run'].includes(action) ? -side * travel * 0.45 : 0;
  const centerX = W * (0.5 + (Number(state.x) || 0) * 0.19) + leaving + moving;
  const floorY = H * 0.865;
  const bob = walk ? Math.abs(stride) * H * 0.025 : breath + (talking ? Math.abs(Math.sin(phase * 2.2)) * H * 0.012 : 0);
  const tilt = (walk ? stride * 0.075 : Math.sin(phase * 0.7) * 0.022)
    + (sad ? -0.045 : angry ? 0.04 : surprise ? -0.025 : 0);
  const squash = walk ? 1 + Math.abs(stride) * 0.035 : 1 + Math.sin(phase) * 0.012;
  ctx.save();
  ctx.translate(centerX, floorY - drawH / 2 + bob);
  ctx.rotate(tilt);
  ctx.scale(squash, 1 / squash);
  ctx.drawImage(photo, -drawW / 2, -drawH / 2, drawW, drawH);

  // Gestos grandes y legibles en móvil: se dibujan por encima del sprite,
  // manteniendo intactos la cara, el pelo y la ropa de la imagen original.
  const armPhase = phase * 2.0;
  const shirt = actor.shirt || '#704b63';
  const skin = '#e5ad8c';
  const sleeve = Math.max(8, drawW * 0.052);
  const shoulderY = -drawH * 0.085;
  const talkingLift = talking ? (0.07 + Math.max(0, Math.sin(armPhase)) * 0.12) * drawH : 0;
  const listenerLift = listen ? (0.035 + Math.max(0, Math.sin(armPhase * 0.65)) * 0.055) * drawH : 0;
  const arms = [
    { sign: -1, lift: waving ? drawH * 0.23 : sad ? drawH * 0.035 : talkingLift || listenerLift },
    { sign: 1, lift: pointing || phone ? drawH * 0.22 : embrace ? drawH * 0.12 : angry ? drawH * 0.15 : talkingLift || listenerLift },
  ];
  ctx.save();
  ctx.globalAlpha = 0.97;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const arm of arms) {
    const sx = arm.sign * drawW * 0.18;
    const sy = shoulderY;
    const elbowX = arm.sign * drawW * (0.27 + Math.sin(armPhase + arm.sign) * 0.025);
    const elbowY = drawH * 0.015 - arm.lift * 0.45;
    let handX = arm.sign * drawW * (pointing && arm.sign > 0 ? 0.40 : 0.31);
    let handY = drawH * 0.10 - arm.lift;
    if (phone && arm.sign > 0) { handX = drawW * 0.17; handY = -drawH * 0.18; }
    if (embrace) { handX = arm.sign * drawW * 0.40; handY = -drawH * 0.015; }
    if (sad) { handX = arm.sign * drawW * 0.22; handY = drawH * 0.13; }
    ctx.strokeStyle = 'rgba(24,18,28,.78)'; ctx.lineWidth = sleeve + 4;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(elbowX, elbowY, handX, handY); ctx.stroke();
    ctx.strokeStyle = shirt; ctx.lineWidth = sleeve;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(elbowX, elbowY, handX, handY); ctx.stroke();
    ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(handX, handY, sleeve * 0.52, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();

  // Señales visuales de actuación cuando el personaje escucha/reacciona.
  if (surprise) {
    ctx.strokeStyle = '#fff1b8'; ctx.lineWidth = Math.max(2, drawW * 0.009);
    ctx.beginPath(); ctx.arc(0, -drawH * 0.32, drawW * 0.075, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();
  }
  if (sad) {
    ctx.fillStyle = 'rgba(91,190,235,.88)';
    ctx.beginPath(); ctx.ellipse(-drawW * 0.045, -drawH * 0.31, Math.max(2, drawW * .007), Math.max(5, drawH * .022), 0, 0, Math.PI * 2); ctx.fill();
  }
  // Estima la zona facial según la proporción del retrato. En fotos de cuerpo
  // entero la cara queda mucho más arriba que en un retrato de hombros; usar
  // una coordenada fija colocaba la boca sobre el pecho y parecía que no hablaba.
  const portraitRatio = photo.height / Math.max(1, photo.width);
  const faceCenterY = -drawH * (portraitRatio > 1.55 ? 0.405 : portraitRatio > 1.15 ? 0.285 : 0.20);
  const faceUnit = drawH * (portraitRatio > 1.55 ? 0.046 : portraitRatio > 1.15 ? 0.070 : 0.095);
  // Parpadeo breve y periódico también en fotos subidas (no solo en el avatar vectorial).
  const blinkPhase = ((t + index * 0.73) % 2.85 + 2.85) % 2.85;
  if (blinkPhase > 2.70) {
    ctx.strokeStyle = 'rgba(48,35,43,.95)';
    ctx.lineWidth = Math.max(2, faceUnit * 0.10);
    ctx.lineCap = 'round';
    for (const eyeSide of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(eyeSide * faceUnit * 0.43, faceCenterY - faceUnit * 0.10);
      ctx.lineTo(eyeSide * faceUnit * 0.13, faceCenterY - faceUnit * 0.10);
      ctx.stroke();
    }
  }
  if (talking) {
    // Visemas aproximados sincronizados con el turno de voz; la ubicación se
    // adapta al formato del retrato para no dibujar la boca sobre el torso.
    const viseme = String(state.viseme || 'neutral').toUpperCase();
    const level = Math.max(0, Math.min(1, Number(state.speechLevel) || 0));
    const mouthX = 0;
    const mouthY = faceCenterY + faceUnit * 0.48;
    const baseW = Math.max(4, faceUnit * 0.23);
    const baseH = Math.max(2, faceUnit * 0.075);
    let mouthW = baseW;
    let mouthH = baseH + level * faceUnit * 0.24;
    if (viseme === 'A') { mouthW *= 0.82; mouthH = Math.max(mouthH, faceUnit * (0.42 + level * 0.18)); }
    else if (viseme === 'O') { mouthW *= 0.78; mouthH = Math.max(mouthH, faceUnit * (0.38 + level * 0.16)); }
    else if (viseme === 'U') { mouthW *= 0.62; mouthH = Math.max(mouthH, faceUnit * (0.27 + level * 0.13)); }
    else if (viseme === 'E') { mouthW *= 1.28; mouthH = Math.max(mouthH, faceUnit * (0.20 + level * 0.10)); }
    else if (viseme === 'I') { mouthW *= 1.12; mouthH = Math.max(mouthH, faceUnit * (0.14 + level * 0.08)); }
    else if (viseme === 'TEETH') { mouthW *= 1.18; mouthH = Math.max(mouthH, faceUnit * 0.18); }
    else if (viseme === 'CLOSED') { mouthW *= 0.86; mouthH = Math.max(1.5, drawH * 0.003); }
    ctx.fillStyle = 'rgba(45,20,28,.96)';
    ctx.beginPath(); ctx.ellipse(mouthX, mouthY, mouthW, mouthH, 0, 0, Math.PI * 2); ctx.fill();
    if (viseme === 'TEETH' || viseme === 'E' || viseme === 'I') {
      ctx.fillStyle = 'rgba(255,238,222,.96)';
      ctx.beginPath(); ctx.ellipse(mouthX, mouthY - mouthH * 0.22, mouthW * 0.78, Math.max(1, mouthH * 0.24), 0, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
  return true;
}
function drawActor(ctx, actor, state, time, index) {
  // Todos los personajes subidos se renderizan como caricaturas vectoriales
  // articuladas; la foto sirve de referencia cromática, no como sprite plano.
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const scale = Math.min(W / 720, H / 1280) * 1.45;
  const pose = getRigMotion(state, time, index);
  const action = pose.action;
  const actionTime = Math.max(0, Number(state.actionTime) || 0);
  const side = Math.sign(Number(state.x) || (index ? 1 : -1));
  const traveling = /walk|run|exit|farewell|alejar|acercar|salir|entrar/.test(action);
  const travel = traveling ? pose.travel : 0;
  const towardCenter = /walk|run/.test(action) ? -side * travel * .55 : 0;
  const leaving = /exit|farewell|alejar|salir/.test(action) ? side * travel : 0;
  const centerX = W * (.5 + (Number(state.x) || 0) * .19 + towardCenter + leaving);
  const floorY = H * .88 + (Number(state.z) || 0) * 14 * scale;
  const walk = /walk|run|exit|farewell|alejar|acercar|salir|entrar/i.test(action);
  const talking = state.isSpeaking === true || /talk|speak|dialog|hablar/i.test(action) || Number(state.speechLevel) > .015;
  const wave = /wave|greet|point|phone|reassure|embrace|salud|saludar|señal|tel[eé]fono|abraz/i.test(action);
  const sad = pose.sad;
  const angry = pose.angry;
  const happy = pose.happy;
  const surprised = pose.surprised;
  const t = pose.t;
  const phase = pose.phase;
  const stride = pose.walking ? pose.stride : Math.sin(phase) * .035;
  const breathe = pose.breath * scale;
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
  ctx.translate(centerX, floorY + breathe * .22 + pose.bodyBob * scale);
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
  const armSwing = pose.armSwing * scale;
  const raised = pose.raised * scale;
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
  const tilt = pose.headTilt;
  ctx.rotate(tilt);
  // Estilo caricatura 2D: el retrato subido se usa como referencia de color,
  // nunca se pega como una fotografía circular sobre el cuerpo ilustrado.
  const face = ctx.createLinearGradient(-headR, -headR, headR, headR);
  face.addColorStop(0, skin); face.addColorStop(1, '#a96e55');
  ctx.fillStyle = face;
  ctx.beginPath();
  ctx.ellipse(0, 0, headR * .86, headR * 1.04, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = hair;
  ctx.beginPath();
  ctx.ellipse(0, -headR * .58, headR * .9, headR * .48, 0, Math.PI, Math.PI * 2);
  ctx.fill();
  // Flequillo y mechones para que la cabeza tenga silueta de personaje dibujado.
  ctx.beginPath();
  ctx.moveTo(-headR * .82, -headR * .48);
  ctx.quadraticCurveTo(-headR * .32, -headR * 1.18, headR * .18, -headR * .94);
  ctx.quadraticCurveTo(headR * .86, -headR * .94, headR * .82, -headR * .38);
  ctx.quadraticCurveTo(headR * .38, -headR * .58, headR * .05, -headR * .43);
  ctx.quadraticCurveTo(-headR * .4, -headR * .27, -headR * .82, -headR * .48);
  ctx.fill();
  // Rasgos vectoriales animados integrados en la cara dibujada.
  const blink = Math.sin(t * 2.25 + index * 2.4) > .985;
  {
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
  const speech = Number(state.speechLevel) > .025;
  const viseme = String(state.viseme || 'neutral').toUpperCase();
  if (speech) {
    const energy = Math.max(0, Math.min(1, Number(state.speechLevel) || 0));
    let mouthW = 8 * scale;
    let mouthH = Math.max(3, 5 + energy * 13) * scale;
    if (viseme === 'A') { mouthW *= .95; mouthH = Math.max(mouthH, 15 * scale); }
    else if (viseme === 'O') { mouthW *= .72; mouthH = Math.max(mouthH, 13 * scale); }
    else if (viseme === 'U') { mouthW *= .62; mouthH = Math.max(mouthH, 9 * scale); }
    else if (viseme === 'E') { mouthW *= 1.35; mouthH = Math.max(mouthH, 8 * scale); }
    else if (viseme === 'I') { mouthW *= 1.22; mouthH = Math.max(mouthH, 6 * scale); }
    else if (viseme === 'TEETH') { mouthW *= 1.2; mouthH = Math.max(mouthH, 7 * scale); }
    else if (viseme === 'CLOSED') mouthH = Math.max(1.5, 2 * scale);
    ctx.fillStyle = '#572b36';
    ctx.beginPath(); ctx.ellipse(0, headR * .47, mouthW, mouthH, 0, 0, Math.PI * 2); ctx.fill();
    if (['TEETH','E','I'].includes(viseme)) {
      ctx.fillStyle = '#fff1df';
      ctx.beginPath(); ctx.ellipse(0, headR * .47 - mouthH * .22, mouthW * .72, Math.max(1, mouthH * .22), 0, 0, Math.PI * 2); ctx.fill();
    }
  } else {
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
      if (onProgress) onProgress('Analizando colores de la foto y construyendo caricatura 2D articulada…');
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
      if (onProgress) onProgress('Caricatura 2D articulada lista: cuerpo, brazos, piernas, cabeza y cara animables.');
      return { name, generated: true, rigged: true, hasAnimations: true, style: '2D vector caricature from photo color reference', animations: ['Idle', 'Walk', 'Talk', 'Wave', 'Point', 'Turn', 'Cry', 'Laugh', 'Phone', 'Embrace'] };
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

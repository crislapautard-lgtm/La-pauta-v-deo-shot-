import { getRigMotion } from './rig-motion.js';

function blendColor(base, tint, alpha=1) {
  const parse=value=>{const h=String(value||'#777777').replace('#','');return /^[0-9a-f]{6}$/i.test(h)?[0,2,4].map(i=>parseInt(h.slice(i,i+2),16)):[119,119,119];};
  const a=parse(base),b=parse(tint),t=Math.max(0,Math.min(1,Number(alpha)||0));
  return 'rgb('+a.map((v,i)=>Math.round(v*(1-t)+b[i]*t)).join(',')+')';
}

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
  const cornerIds = [0, w - 1, (h - 1) * w, h * w - 1];
  const cornerColors = cornerIds.map((p) => {
    const i = p * 4;
    return [pixels[i], pixels[i + 1], pixels[i + 2]];
  });
  const cornerAverage = [0, 1, 2].map((channel) =>
    cornerColors.reduce((sum, color) => sum + color[channel], 0) / cornerColors.length
  );
  const cornerSpread = Math.max(...cornerColors.map((color) =>
    Math.max(...color.map((value, channel) => Math.abs(value - cornerAverage[channel])))
  ));
  const darkBackdrop = cornerAverage.every((value) => value < 72) && cornerSpread < 58;
  const isBackground = (p) => {
    const i = p * 4;
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    if (pixels[i + 3] === 0) return true;
    const nearWhite = Math.min(r, g, b) > 218 && Math.max(r, g, b) - Math.min(r, g, b) < 38;
    const nearDarkBackdrop = darkBackdrop
      && Math.abs(r - cornerAverage[0]) < 48
      && Math.abs(g - cornerAverage[1]) < 48
      && Math.abs(b - cornerAverage[2]) < 48;
    return nearWhite || nearDarkBackdrop;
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


function photoTone(photo, fallback, kind) {
  if (!photo || typeof document === 'undefined') return fallback;
  try {
    const c = document.createElement('canvas');
    c.width = 40; c.height = 40;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(photo, 0, 0, 40, 40);
    const data = g.getImageData(0, 0, 40, 40).data;
    let r = 0, green = 0, b = 0, count = 0;
    for (let y = 0; y < 40; y += 1) for (let x = 0; x < 40; x += 1) {
      const i = (y * 40 + x) * 4;
      const red = data[i], gr = data[i + 1], blue = data[i + 2];
      const light = (red + gr + blue) / 3;
      const warmSkin = red > gr + 7 && gr > blue + 3 && red > 65 && light < 238;
      const darkHair = light < 105 && y < 22 && Math.max(red, gr, blue) - Math.min(red, gr, blue) > 8;
      if ((kind === 'skin' && warmSkin) || (kind === 'hair' && darkHair)) {
        r += red; green += gr; b += blue; count += 1;
      }
    }
    if (!count) return fallback;
    const factor = kind === 'hair' ? .78 : 1.08;
    return `rgb(${Math.min(255, Math.round(r / count * factor))},${Math.min(255, Math.round(green / count * factor))},${Math.min(255, Math.round(b / count * factor))})`;
  } catch { return fallback; }
}


function cartoonizeHead(photo) {
  if (!photo || typeof document === 'undefined') return null;
  try {
    const w = photo.width, h = photo.height;
    // En los PNG de cuerpo completo, la cabeza suele ocupar la franja superior.
    // El recorte conserva cabello, forma del rostro y accesorios visibles.
    const cropW = w * 0.68;
    const cropH = Math.min(h, Math.max(w * 0.58, h * 0.34));
    const sx = Math.max(0, (w - cropW) / 2);
    const sy = 0;
    const canvas = document.createElement('canvas');
    canvas.width = 224; canvas.height = 256;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(photo, sx, sy, Math.min(cropW, w - sx), Math.min(cropH, h), 0, 0, canvas.width, canvas.height);
    const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const px = frame.data;
    const luminance = new Uint8Array(canvas.width * canvas.height);
    for (let i = 0, p = 0; i < px.length; i += 4, p++) {
      luminance[p] = Math.round(px[i] * .299 + px[i + 1] * .587 + px[i + 2] * .114);
    }
    for (let y = 1; y < canvas.height - 1; y++) {
      for (let x = 1; x < canvas.width - 1; x++) {
        const p = y * canvas.width + x, i = p * 4;
        if (px[i + 3] < 12) continue;
        const edge = Math.abs(luminance[p] - luminance[p - 1])
          + Math.abs(luminance[p] - luminance[p + 1])
          + Math.abs(luminance[p] - luminance[p - canvas.width])
          + Math.abs(luminance[p] - luminance[p + canvas.width]);
        const levels = 6;
        px[i] = Math.round(px[i] / 42) * 42;
        px[i + 1] = Math.round(px[i + 1] / 42) * 42;
        px[i + 2] = Math.round(px[i + 2] / 42) * 42;
        if (edge > 115) {
          px[i] = Math.round(px[i] * .48);
          px[i + 1] = Math.round(px[i + 1] * .48);
          px[i + 2] = Math.round(px[i + 2] * .48);
        }
      }
    }
    ctx.putImageData(frame, 0, 0);
    return canvas;
  } catch { return null; }
}

function clothingTone(photo, fallback) {
  if (!photo || typeof document === 'undefined') return fallback;
  try {
    const c = document.createElement('canvas');
    c.width = 32; c.height = 48;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(photo, 0, 0, 32, 48);
    const d = g.getImageData(0, 0, 32, 48).data;
    let r = 0, green = 0, b = 0, count = 0;
    for (let y = 19; y < 42; y++) for (let x = 5; x < 27; x++) {
      const i = (y * 32 + x) * 4;
      if (d[i + 3] < 80) continue;
      const light = (d[i] + d[i + 1] + d[i + 2]) / 3;
      if (light < 28 || light > 245) continue;
      r += d[i]; green += d[i + 1]; b += d[i + 2]; count++;
    }
    return count ? `rgb(${Math.round(r / count)},${Math.round(green / count)},${Math.round(b / count)})` : fallback;
  } catch { return fallback; }
}

function loadPhoto(file) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      URL.revokeObjectURL(url);
      try {
        const sourceHasAlpha = hasTransparentPixels(image);
        const processed = removeEdgeWhiteBackground(image);
        processed.__sourceHasAlpha = sourceHasAlpha;
        resolve(processed);
      } catch { resolve(image); }
    };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`No se pudo abrir ${file.name || 'la fotografía'}.`)); };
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
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(x2, y2, width * .31, 0, Math.PI * 2); ctx.fill();
  }
}

function hasTransparentPixels(image) {
  try {
    const probe = document.createElement('canvas');
    probe.width = 24; probe.height = 24;
    const p = probe.getContext('2d', { willReadFrequently: true });
    p.drawImage(image, 0, 0, 24, 24);
    const data = p.getImageData(0, 0, 24, 24).data;
    for (let i = 3; i < data.length; i += 4) if (data[i] < 245) return true;
  } catch {}
  return false;
}

// Ilustración completa PNG: conserva el diseño original y anima la figura entera.
// Evita reconstruir una cabeza fotográfica sobre un cuerpo genérico.
function drawIllustratedCharacter(ctx, actor, state, time, index, pose) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const action = String(pose.action || '').toLowerCase();
  const moving = /walk|run|exit|farewell|alejar|acercar|salir|entrar/.test(action);
  const travel = moving ? Number(pose.travel) || 0 : 0;
  const side = Math.sign(Number(state.x) || (index ? 1 : -1));
  const centerX = W * (.5 + (Number(state.x) || 0) * .19)
    + ( /walk|run/.test(action) ? -side * travel * W * .08 : 0)
    + (/exit|farewell|alejar|salir/.test(action) ? side * travel * W * .18 : 0);
  const image = actor.fullBodyArt;
  const maxHeight = H * .67;
  const ratio = Math.min(maxHeight / image.height, W * .38 / image.width);
  const dw = image.width * ratio, dh = image.height * ratio;
  const phase = Number(pose.phase) || time * 5;
  const stride = pose.walking ? Math.sin(phase) : 0;
  const actionTime = Math.max(0, Number(state.actionTime) || 0);
  const jump = pose.jumping ? (Number(pose.jump) || 0) * H * .12 : 0;
  const falling = action === 'fall';
  const kneeling = action === 'kneel' || action === 'sit';
  const gettingUp = action === 'getup' ? Math.min(1, actionTime / 1.25) : 0;
  const crouch = kneeling ? .72 : action === 'getup' ? .72 + gettingUp * .28 : 1;
  const bob = (Number(pose.bodyBob) || 0) * Math.min(W, H) * .001 + Math.abs(stride) * (moving ? H * .012 : H * .002);
  const lean = falling
    ? (side < 0 ? -1 : 1) * Math.min(1.15, .3 + actionTime * 1.1)
    : action === 'recoil' ? (side < 0 ? -.18 : .18)
      : (Number(pose.bodyLean) || 0) + (moving ? stride * .055 : Math.sin(phase * .7 + index) * .012);
  const floorY = H * .9 + (Number(state.z) || 0) * H * .012 + (falling ? H * .08 : kneeling ? H * .035 : 0);
  ctx.save();
  ctx.fillStyle = 'rgba(20,24,32,.22)';
  ctx.beginPath();
  ctx.ellipse(centerX, floorY + 2, dw * .24, Math.max(4, H * .012), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.translate(centerX, floorY - jump - bob - dh * .5 * crouch);
  ctx.rotate(lean);
  const squash = moving ? Math.sin(phase * 2) * .018 : Math.sin(phase * .8 + index) * .006;
  ctx.scale(1 + squash, (1 - squash) * crouch);
  ctx.drawImage(image, -dw * .5, -dh * .5, dw, dh);
  if(actor.customColor){ctx.globalCompositeOperation='source-atop';ctx.globalAlpha=actor.customColorAlpha??.42;ctx.fillStyle=actor.customColor;ctx.fillRect(-dw*.5,-dh*.5,dw,dh);ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';}
  ctx.restore();
}

function traceFruitSilhouette(ctx, radius, type = 'mango') {
  const r = radius;
  ctx.beginPath();
  switch (type) {
    case 'strawberry':
      ctx.moveTo(0, -r * .92);
      ctx.bezierCurveTo(r * .48, -r * 1.02, r * .9, -r * .62, r * .82, -r * .12);
      ctx.bezierCurveTo(r * .74, r * .35, r * .34, r * .9, 0, r * 1.08);
      ctx.bezierCurveTo(-r * .34, r * .9, -r * .74, r * .35, -r * .82, -r * .12);
      ctx.bezierCurveTo(-r * .9, -r * .62, -r * .48, -r * 1.02, 0, -r * .92);
      break;
    case 'orange':
    case 'coconut':
      ctx.ellipse(0, 0, r * .91, r * .9, 0, 0, Math.PI * 2);
      break;
    case 'apple':
      ctx.moveTo(0, -r * .78);
      ctx.bezierCurveTo(-r * .18, -r * 1.02, -r * .7, -r * .98, -r * .86, -r * .54);
      ctx.bezierCurveTo(-r * 1.04, -r * .05, -r * .72, r * .68, -r * .18, r * .96);
      ctx.quadraticCurveTo(0, r * 1.04, r * .18, r * .96);
      ctx.bezierCurveTo(r * .72, r * .68, r * 1.04, -r * .05, r * .86, -r * .54);
      ctx.bezierCurveTo(r * .7, -r * .98, r * .18, -r * 1.02, 0, -r * .78);
      break;
    case 'pear':
      ctx.moveTo(0, -r * .94);
      ctx.bezierCurveTo(r * .18, -r * .72, r * .28, -r * .38, r * .5, -r * .12);
      ctx.bezierCurveTo(r * .98, r * .36, r * .72, r * .94, 0, r * 1.02);
      ctx.bezierCurveTo(-r * .72, r * .94, -r * .98, r * .36, -r * .5, -r * .12);
      ctx.bezierCurveTo(-r * .28, -r * .38, -r * .18, -r * .72, 0, -r * .94);
      break;
    case 'banana':
      ctx.moveTo(-r * .86, -r * .52);
      ctx.quadraticCurveTo(-r * .2, -r * 1.08, r * .88, -r * .42);
      ctx.quadraticCurveTo(r * .52, r * .76, -r * .28, r * .88);
      ctx.quadraticCurveTo(-r * .92, r * .5, -r * .86, -r * .52);
      break;
    case 'pineapple':
      ctx.moveTo(0, -r * .9);
      ctx.bezierCurveTo(r * .55, -r * .92, r * .82, -r * .54, r * .78, 0);
      ctx.bezierCurveTo(r * .74, r * .66, r * .38, r * .98, 0, r * 1.02);
      ctx.bezierCurveTo(-r * .38, r * .98, -r * .74, r * .66, -r * .78, 0);
      ctx.bezierCurveTo(-r * .82, -r * .54, -r * .55, -r * .92, 0, -r * .9);
      break;
    case 'mango':
    default:
      ctx.moveTo(-r * .56, -r * .78);
      ctx.bezierCurveTo(-r * .12, -r * 1.08, r * .7, -r * .82, r * .82, -r * .22);
      ctx.bezierCurveTo(r * .98, r * .38, r * .46, r * .94, -r * .08, r * 1.02);
      ctx.bezierCurveTo(-r * .62, r * .96, -r * .98, r * .36, -r * .82, -r * .16);
      ctx.bezierCurveTo(-r * .78, -r * .42, -r * .7, -r * .66, -r * .56, -r * .78);
      break;
  }
  ctx.closePath();
}

function drawFruitCrown(ctx, radius, type = 'mango', scale = 1) {
  const r = radius;
  if (type === 'coconut') return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (type === 'strawberry') {
    ctx.fillStyle = '#4d9b4c';
    for (let i = -2; i <= 2; i += 1) {
      ctx.beginPath();
      ctx.moveTo(i * r * .2, -r * .72);
      ctx.quadraticCurveTo(i * r * .36, -r * 1.2, (i + .4) * r * .38, -r * .92);
      ctx.quadraticCurveTo(i * r * .24, -r * .78, i * r * .2, -r * .72);
      ctx.fill();
    }
  } else if (type === 'pineapple') {
    ctx.fillStyle = '#56a64b';
    for (let i = -2; i <= 2; i += 1) {
      ctx.beginPath();
      ctx.moveTo(i * r * .14, -r * .72);
      ctx.quadraticCurveTo((i - .55) * r * .3, -r * 1.45, (i + .4) * r * .25, -r * 1.05);
      ctx.quadraticCurveTo(i * r * .22, -r * .82, i * r * .14, -r * .72);
      ctx.fill();
    }
  } else {
    ctx.strokeStyle = '#5c8e3e';
    ctx.lineWidth = Math.max(3, r * .1);
    ctx.beginPath();
    ctx.moveTo(0, -r * .76);
    ctx.quadraticCurveTo(r * .08, -r * 1.02, r * .18, -r * 1.12);
    ctx.stroke();
    ctx.fillStyle = '#4f9c4a';
    ctx.beginPath();
    ctx.ellipse(r * .28, -r * .98, r * .3, r * .12, -.55, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function traceFaceSilhouette(ctx, radius) {
  // Silueta de rostro ilustrado: frente, sienes, mejillas y mentón.
  // Evita el recorte circular que hacía parecer una foto pegada al muñeco.
  ctx.beginPath();
  ctx.moveTo(-radius * .72, -radius * .48);
  ctx.quadraticCurveTo(-radius * .82, -radius * 1.02, 0, -radius * 1.04);
  ctx.quadraticCurveTo(radius * .82, -radius * 1.02, radius * .72, -radius * .48);
  ctx.lineTo(radius * .68, radius * .28);
  ctx.quadraticCurveTo(radius * .58, radius * .78, radius * .16, radius * .98);
  ctx.quadraticCurveTo(0, radius * 1.08, -radius * .16, radius * .98);
  ctx.quadraticCurveTo(-radius * .58, radius * .78, -radius * .68, radius * .28);
  ctx.closePath();
}

function drawActor(ctx, actor, state, time, index) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  // La foto PNG sirve como referencia de color para crear un personaje cartoon 2D.
  // El cuerpo dibujado se anima por piezas: piernas, brazos, torso, cabeza y cara.
  const scale = Math.min(W / 720, H / 1280) * 1.45;
  const pose = getRigMotion(state, time, index);
  const action = pose.action;
  if (actor.fullBodyArt) { drawIllustratedCharacter(ctx, actor, state, time, index, pose); return; }
  const actionTime = Math.max(0, Number(state.actionTime) || 0);
  const side = Math.sign(Number(state.x) || (index ? 1 : -1));
  const traveling = /walk|run|exit|farewell|alejar|acercar|salir|entrar/.test(action);
  const travel = traveling ? pose.travel : 0;
  const towardCenter = /walk|run/.test(action) ? -side * travel * .55 : 0;
  const leaving = /exit|farewell|alejar|salir/.test(action) ? side * travel : 0;
  const centerX = W * (.5 + (Number(state.x) || 0) * .19 + towardCenter + leaving);
  const getUpDrop = pose.gettingUp ? 54 * (1 - (pose.getUpProgress || 0)) : 0;
  const postureDrop = pose.kneeling ? 54 : pose.sitting ? 82 : pose.fallen ? 42 : getUpDrop;
  const floorY = H * .88 + (Number(state.z) || 0) * 14 * scale + postureDrop * scale;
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
  ctx.rotate(pose.bodyLean || 0);
  ctx.scale(1 + (walk ? Math.abs(stride) * .025 : 0), 1);
  // Ground shadow
  ctx.fillStyle = 'rgba(36,28,37,.17)';
  ctx.beginPath(); ctx.ellipse(0, 0, 82 * scale, 15 * scale, 0, 0, Math.PI * 2); ctx.fill();
  // Legs and shoes
  const hipY = -150 * scale;
  const kneeSpread = (pose.sitting ? 46 : pose.kneeling ? 36 : 23) * scale;
  const kneeY = (pose.sitting ? -66 : pose.kneeling ? -48 : pose.gettingUp ? -48 - 27 * (pose.getUpProgress || 0) : -75) * scale;
  const footY = (pose.sitting ? -5 : pose.kneeling ? -8 : -9) * scale;
  const leftKnee = stride * 22 * scale;
  const rightKnee = -stride * 22 * scale;
  const leftFoot = pose.sitting ? -64 : -30 + stride * 25;
  const rightFoot = pose.sitting ? 64 : 30 - stride * 25;
  drawLimb(ctx, -24 * scale, hipY, -kneeSpread + leftKnee, kneeY, 24 * scale, pants);
  drawLimb(ctx, -kneeSpread + leftKnee, kneeY, leftFoot * scale, footY, 19 * scale, pants);
  drawLimb(ctx, 24 * scale, hipY, kneeSpread + rightKnee, kneeY, 24 * scale, pants);
  drawLimb(ctx, kneeSpread + rightKnee, kneeY, rightFoot * scale, footY, 19 * scale, pants);
  ctx.fillStyle = '#282a35';
  rounded(ctx, -56 * scale + stride * 20 * scale, -17 * scale, 52 * scale, 19 * scale, 9 * scale);
  rounded(ctx, 7 * scale - stride * 20 * scale, -17 * scale, 52 * scale, 19 * scale, 9 * scale);
  // Arms behind torso
  // El diálogo necesita gestos legibles incluso en el perfil móvil de 480 px.
  // Alternamos el balanceo y la elevación de brazos para que cada frase tenga
  // movimiento visible, sin convertir al personaje en una pose exagerada.
  const armSwing = pose.armSwing * scale;
  const raised = pose.raised * scale;
  const leftHand = action === 'embrace' ? [-118, -245] : action === 'hand-on-chest' ? [-30, -215] : pose.recoiling ? [-92, -238] : [-77 - armSwing, -125];
  const rightHand = action === 'point' ? [132, -205] : action === 'phone' ? [58, -285] : action === 'embrace' ? [118, -245] : pose.recoiling ? [92, -238] : [wave ? 96 : 78, -128 - raised];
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
  ctx.translate(headX, headY + (pose.headNod || 0) * scale + (pose.fallen ? 18 * scale : 0));
  const tilt = pose.headTilt + (pose.fallen ? (Number(state.x) < 0 ? -.28 : .28) : 0);
  ctx.rotate(tilt);
  // Estilo caricatura 2D: el retrato subido se usa como referencia de color,
  // nunca se pega como una fotografía circular sobre el cuerpo ilustrado.
  const face = ctx.createLinearGradient(-headR, -headR, headR, headR);
  face.addColorStop(0, skin); face.addColorStop(1, '#a96e55');
  ctx.fillStyle = face;
  traceFruitSilhouette(ctx, headR, actor.fruitType);
  ctx.fill();
  if (actor.faceArt) {
    ctx.save();
    traceFruitSilhouette(ctx, headR, actor.fruitType);
    ctx.clip();
    ctx.drawImage(actor.faceArt, -headR * .94, -headR * 1.08, headR * 1.88, headR * 2.16);
    ctx.restore();
    ctx.save();
    traceFruitSilhouette(ctx, headR, actor.fruitType);
    ctx.strokeStyle = 'rgba(55,38,45,.58)';
    ctx.lineWidth = 2.4 * scale;
    ctx.stroke();
    ctx.restore();
    drawFruitCrown(ctx, headR, actor.fruitType, scale);
  } else {
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.ellipse(0, -headR * .58, headR * .9, headR * .48, 0, Math.PI, Math.PI * 2);
    ctx.fill();
  }
  if (!actor.faceArt) {
    // Flequillo y mechones para que la cabeza tenga silueta de personaje dibujado.
    ctx.beginPath();
    ctx.moveTo(-headR * .82, -headR * .48);
    ctx.quadraticCurveTo(-headR * .32, -headR * 1.18, headR * .18, -headR * .94);
    ctx.quadraticCurveTo(headR * .86, -headR * .94, headR * .82, -headR * .38);
    ctx.quadraticCurveTo(headR * .38, -headR * .58, headR * .05, -headR * .43);
    ctx.quadraticCurveTo(-headR * .4, -headR * .27, -headR * .82, -headR * .48);
    ctx.fill();
  }
  // Rasgos vectoriales animados integrados en la cara dibujada.
  const blink = Math.sin(t * 2.25 + index * 2.4 + pose.profile.blinkOffset) > .985;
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
    async addPhotoCharacter(name, file, onProgress, fruitType = 'mango') {
      if (disposed) throw new Error('El escenario 2D ya fue cerrado.');
      if (onProgress) onProgress('Analizando tu PNG y creando el personaje frutal cartoon 2D…');
      const photo = file ? await loadPhoto(file) : null;
      const index = actors.size;
      const shirt = clothingTone(photo, colorFromPhoto(photo, PALETTE[index % PALETTE.length]));
      const actor = {
        name, photo, fruitType,
        fullBodyArt: photo && photo.__sourceHasAlpha === true ? photo : null,
        shirt, baseShirt: shirt,
        faceArt: cartoonizeHead(photo),
        pants: ['#34415f', '#58445f', '#315a4c', '#57483d'][index % 4],
        skin: photoTone(photo, '#d39a78', 'skin'),
        hair: photoTone(photo, '#302532', 'hair')
      };
      actors.set(name, actor);
      if (onProgress) onProgress('Personaje frutal 2D creado: tu imagen se integra en la silueta de fruta y el cuerpo se anima por piezas.');
      return { name, generated: true, rigged: true, hasAnimations: true, style: '2D fruit-headed cartoon with uploaded image clipped into a selected fruit silhouette', animations: ['Idle', 'Walk', 'Talk', 'Wave', 'Point', 'Turn', 'Cry', 'Laugh', 'Phone', 'Embrace'] };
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
    setCharacterColor(name, color, alpha=1) { const actor=actors.get(name); if(actor){actor.customColor=color;actor.customColorAlpha=Math.max(0,Math.min(1,Number(alpha)));actor.shirt=blendColor(actor.baseShirt,color,alpha);} },
    dispose() { disposed = true; actors.clear(); }
  };
}

export function drawFrutiBackdrop(ctx, width, height, shotIndex, image = null) {
  if (image) {
    const scale = Math.max(width / image.width, height / image.height);
    const drawWidth = image.width * scale;
    const drawHeight = image.height * scale;
    const cropShift = ((shotIndex % 4) - 1.5) * width * 0.035;
    ctx.drawImage(image, (width - drawWidth) / 2 + cropShift, (height - drawHeight) / 2, drawWidth, drawHeight);
    return;
  }

  const palettes = [
    ['#48b9f5', '#ffe1a1', '#8bd34e', '#27843f'],
    ['#57c9f0', '#ffd28b', '#a2dc55', '#318b43'],
    ['#63c4ff', '#ffe7ad', '#83cf49', '#277d3b'],
    ['#4eb8e8', '#ffd79a', '#9bd64d', '#287b3e'],
    ['#56c8ed', '#ffe0a0', '#8fd24c', '#2c8742'],
    ['#69c8f7', '#ffdc98', '#a1d957', '#347f3d'],
  ];
  const colors = palettes[Math.abs(shotIndex) % palettes.length];
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, colors[0]);
  sky.addColorStop(0.62, colors[1]);
  sky.addColorStop(0.63, colors[2]);
  sky.addColorStop(1, colors[3]);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  const horizon = height * (0.57 + (shotIndex % 3) * 0.018);
  ctx.fillStyle = '#b8c995';
  ctx.beginPath();
  ctx.moveTo(0, horizon);
  ctx.quadraticCurveTo(width * 0.28, horizon - height * 0.07, width * 0.52, horizon + height * 0.005);
  ctx.quadraticCurveTo(width * 0.78, horizon + height * 0.045, width, horizon - height * 0.045);
  ctx.lineTo(width, height);
  ctx.lineTo(0, height);
  ctx.closePath();
  ctx.fill();

  const rowShift = ((shotIndex % 4) - 1.5) * width * 0.025;
  for (let row = 0; row < 2; row += 1) {
    const y = horizon - height * (0.04 + row * 0.12);
    const count = row === 0 ? 7 : 6;
    for (let i = 0; i < count; i += 1) {
      const x = ((i + 0.5) / count) * width + (row ? rowShift : -rowShift);
      const scale = row === 0 ? 0.72 : 1.08;
      const trunkW = width * 0.012 * scale;
      const trunkH = height * 0.10 * scale;
      ctx.fillStyle = '#654a35';
      ctx.fillRect(x - trunkW / 2, y, trunkW, trunkH);
      ctx.fillStyle = row ? '#416c42' : '#5c8147';
      ctx.beginPath();
      ctx.arc(x, y - height * 0.025 * scale, width * 0.045 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#86a95b';
      ctx.beginPath();
      ctx.arc(x - width * 0.018 * scale, y - height * 0.042 * scale, width * 0.018 * scale, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Sol brillante, nubes suaves y frutas visibles para recuperar la identidad
  // alegre del huerto de fruti-novela.
  const sunX = width * (0.18 + (shotIndex % 3) * 0.25);
  const sunY = height * 0.145;
  const glow = ctx.createRadialGradient(sunX, sunY, width * 0.018, sunX, sunY, width * 0.15);
  glow.addColorStop(0, 'rgba(255,250,190,.92)');
  glow.addColorStop(1, 'rgba(255,220,110,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sunX - width * 0.16, sunY - width * 0.16, width * 0.32, width * 0.32);
  ctx.fillStyle = '#fff3a6';
  ctx.beginPath(); ctx.arc(sunX, sunY, width * 0.043, 0, Math.PI * 2); ctx.fill();

  for (let cloud = 0; cloud < 3; cloud += 1) {
    const cx = width * (0.12 + cloud * 0.36 + ((shotIndex + cloud) % 2) * 0.035);
    const cy = height * (0.105 + (cloud % 2) * 0.09);
    ctx.fillStyle = 'rgba(255,255,255,.72)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, width * 0.052, height * 0.018, 0, 0, Math.PI * 2);
    ctx.ellipse(cx - width * 0.025, cy + height * 0.002, width * 0.027, height * 0.019, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + width * 0.026, cy + height * 0.001, width * 0.03, height * 0.021, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Frutas de colores en los árboles: manzanas, naranjas y frutos tropicales.
  const fruitColors = ['#ff4f68', '#ffb52e', '#e9438a', '#ffd83f'];
  for (let row = 0; row < 2; row += 1) {
    const y = horizon - height * (0.065 + row * 0.12);
    const count = row === 0 ? 7 : 6;
    for (let i = 0; i < count; i += 1) {
      const x = ((i + 0.5) / count) * width + (row ? rowShift : -rowShift);
      const r = width * (row ? 0.012 : 0.009);
      ctx.fillStyle = fruitColors[(i + row + shotIndex) % fruitColors.length];
      ctx.beginPath(); ctx.arc(x - r * 1.2, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff0a8';
      ctx.beginPath(); ctx.arc(x - r * 1.45, y - r * 0.32, r * 0.24, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Flores grandes en primer plano para dar profundidad al huerto.
  for (let i = 0; i < 9; i += 1) {
    const x = width * (0.045 + i * 0.115);
    const y = height * (0.91 + (i % 2) * 0.025);
    const r = width * 0.012;
    for (let petal = 0; petal < 5; petal += 1) {
      const a = (petal / 5) * Math.PI * 2;
      ctx.fillStyle = ['#ff79a7', '#fff0a0', '#a78bfa'][i % 3];
      ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * 0.78, y + Math.sin(a) * r * 0.78, r * 0.55, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#ffcf38';
    ctx.beginPath(); ctx.arc(x, y, r * 0.38, 0, Math.PI * 2); ctx.fill();
  }
}


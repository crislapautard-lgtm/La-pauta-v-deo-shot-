
function drawOfficeBackdrop(ctx, width, height, shotIndex) {
  const wall = ctx.createLinearGradient(0, 0, 0, height);
  wall.addColorStop(0, '#9edbd2'); wall.addColorStop(1, '#78c6be');
  ctx.fillStyle = wall; ctx.fillRect(0, 0, width, height);
  // Suelo y zócalo
  ctx.fillStyle = '#d9b18a'; ctx.fillRect(0, height * .79, width, height * .21);
  ctx.fillStyle = '#b98258'; ctx.fillRect(0, height * .79, width, height * .018);
  // Cuadros en la pared
  for (let i = 0; i < 2; i++) {
    const x = width * (.055 + i * .14), y = height * (.16 + (i % 2) * .07);
    ctx.fillStyle = '#795347'; ctx.fillRect(x, y, width * .105, height * .19);
    ctx.fillStyle = '#f7ecd8'; ctx.fillRect(x + width * .008, y + height * .009, width * .089, height * .172);
    ctx.strokeStyle = '#d2c2a7'; ctx.lineWidth = Math.max(2, width * .002);
    ctx.strokeRect(x + width * .02, y + height * .035, width * .065, height * .12);
    ctx.beginPath(); ctx.moveTo(x + width * .025, y + height * .07); ctx.lineTo(x + width * .08, y + height * .07); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + width * .025, y + height * .095); ctx.lineTo(x + width * .075, y + height * .095); ctx.stroke();
  }
  // Estantería, archivadores y libros
  ctx.fillStyle = '#9a6138'; ctx.fillRect(width * .66, height * .30, width * .27, height * .012);
  ctx.fillStyle = '#55b94e'; ctx.fillRect(width * .70, height * .22, width * .075, height * .075);
  ctx.fillStyle = '#4386b4'; ctx.fillRect(width * .70, height * .305, width * .075, height * .075);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = ['#327eae', '#c84f63', '#d85a66'][i];
    ctx.fillRect(width * (.80 + i * .035), height * .12, width * .028, height * .18);
    ctx.fillStyle = 'rgba(255,255,255,.7)';
    ctx.fillRect(width * (.80 + i * .035), height * .265, width * .028, height * .018);
  }
  // Silla de oficina detrás del personaje
  ctx.fillStyle = '#34434a';
  ctx.beginPath(); ctx.roundRect(width * .34, height * .31, width * .20, height * .43, width * .025); ctx.fill();
  ctx.fillStyle = '#52636a';
  ctx.beginPath(); ctx.roundRect(width * .36, height * .34, width * .16, height * .37, width * .02); ctx.fill();
  // Escritorio en primer plano, con borde y panel frontal
  ctx.fillStyle = '#a96738'; ctx.fillRect(0, height * .755, width, height * .035);
  ctx.fillStyle = '#bd7b49'; ctx.fillRect(width * .04, height * .79, width * .92, height * .21);
  ctx.fillStyle = '#9d6037'; ctx.fillRect(width * .12, height * .82, width * .76, height * .18);
  // Portapapeles y libros sobre la mesa
  ctx.fillStyle = '#f7f6f0'; ctx.fillRect(width * .30, height * .70, width * .16, height * .055);
  ctx.fillStyle = '#e2ddd2'; ctx.fillRect(width * .31, height * .705, width * .14, height * .007);
  ctx.fillStyle = '#f5f0e8'; ctx.fillRect(width * .83, height * .68, width * .045, height * .075);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = ['#f0e6d2', '#314d59', '#9b455c'][i];
    ctx.fillRect(width * .87, height * (.70 + i * .025), width * .12, height * .018);
  }
  // Portalápices
  ctx.fillStyle = '#eee9db'; ctx.fillRect(width * .80, height * .68, width * .028, height * .075);
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = ['#e2bd43', '#4c9eb4', '#d56c6c'][i];
    ctx.lineWidth = Math.max(2, width * .004);
    ctx.beginPath(); ctx.moveTo(width * (.808 + i * .008), height * .69); ctx.lineTo(width * (.805 + i * .008), height * .62); ctx.stroke();
  }
  // Variación sutil para que las tomas no sean copias idénticas
  ctx.fillStyle = 'rgba(255,255,255,.035)';
  ctx.fillRect(width * ((shotIndex % 3) * .02), 0, width * .3, height * .7);
}


export function drawFrutiBackdrop(ctx, width, height, shotIndex, image = null, sceneText = '') {
  function drawScriptBackdrop(ctx, width, height, shotIndex, sceneText) {
    const text = String(sceneText || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const fill = (color, x, y, w, h) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
    const sky = (a, b) => { const g = ctx.createLinearGradient(0, 0, 0, height); g.addColorStop(0, a); g.addColorStop(1, b); ctx.fillStyle = g; ctx.fillRect(0, 0, width, height); };
  
    if (/\b(lluvia|lloviendo|tormenta|mojado|relampago)\b/.test(text)) {
      sky('#263c60', '#8b9aa5');
      for (let i=0;i<9;i++) { const x=i*width/8, bh=height*(.22+((i*17+shotIndex*11)%28)/100); fill(i%2?'#34465b':'#40556a',x,height*.55-bh,width*.105,bh); }
      fill('#394957',0,height*.76,width,height*.24);
      const refl=ctx.createLinearGradient(0,height*.72,0,height); refl.addColorStop(0,'rgba(90,160,190,.05)'); refl.addColorStop(1,'rgba(190,210,220,.42)'); ctx.fillStyle=refl; ctx.fillRect(0,height*.72,width,height*.28);
      ctx.strokeStyle='rgba(210,230,255,.62)'; ctx.lineWidth=Math.max(1,width*.0015);
      for(let i=0;i<100;i++){const x=((i*73+shotIndex*29)%101)/101*width,y=((i*47+shotIndex*13)%100)/100*height;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x-width*.009,y+height*.025);ctx.stroke();}
      return true;
    }
    if (/\b(playa|mar|arena|olas|oceano|orilla)\b/.test(text)) {
      sky('#65c9f1','#ffe2a1'); fill('#39a9d0',0,height*.43,width,height*.31); fill('#f2cf8d',0,height*.74,width,height*.26);
      ctx.fillStyle='#fff0a5';ctx.beginPath();ctx.arc(width*.78,height*.17,width*.055,0,Math.PI*2);ctx.fill();
      for(let i=0;i<5;i++){ctx.strokeStyle='rgba(255,255,255,.65)';ctx.lineWidth=Math.max(2,width*.004);ctx.beginPath();ctx.moveTo(0,height*(.47+i*.052));ctx.quadraticCurveTo(width*.5,height*(.44+i*.052),width,height*(.47+i*.052));ctx.stroke();}
      for(const x of [width*.12,width*.88]){fill('#765239',x,height*.24,width*.018,height*.38);ctx.strokeStyle='#28794b';ctx.lineWidth=width*.025;ctx.lineCap='round';for(let j=0;j<4;j++){ctx.beginPath();ctx.moveTo(x,height*.25);ctx.quadraticCurveTo(x+(j-1.5)*width*.08,height*.08,x+(j-1.5)*width*.13,height*.2);ctx.stroke();}}
      return true;
    }
    if (/\b(casa|hogar|habitacion|cuarto|dormitorio|cocina|sala|comedor)\b/.test(text)) {
      sky('#f4d9b2','#d79c72');fill('#b97b55',0,height*.78,width,height*.22);fill('#f7e7cb',width*.08,height*.12,width*.27,height*.34);fill('#78b8d0',width*.095,height*.135,width*.24,height*.30);
      fill('#9d6448',width*.46,height*.32,width*.29,height*.025);fill('#a86d48',width*.12,height*.65,width*.76,height*.08);fill('#754a3c',width*.15,height*.73,width*.035,height*.17);fill('#754a3c',width*.82,height*.73,width*.035,height*.17);
      if(/\b(cama|dormitorio|habitacion|cuarto)\b/.test(text)){fill('#8b5948',width*.56,height*.48,width*.32,height*.22);fill('#fff0d9',width*.58,height*.49,width*.13,height*.07);fill('#df8c91',width*.56,height*.56,width*.32,height*.14);} return true;
    }
    if (/\b(hospital|clinica|doctor|consulta|enfermera|medico)\b/.test(text)) {
      sky('#d7f0e8','#91c8bd');fill('#eaf5ef',0,height*.79,width,height*.21);fill('#fffdf5',width*.12,height*.16,width*.24,height*.25);fill('#79b6d2',width*.135,height*.175,width*.21,height*.22);fill('#fff',width*.72,height*.2,width*.16,height*.38);fill('#d84f55',width*.785,height*.27,width*.03,height*.24);fill('#d84f55',width*.69,height*.36,width*.22,height*.035);fill('#fff',width*.18,height*.66,width*.58,height*.045);return true;
    }
    if (/\b(escuela|colegio|universidad|aula)\b/.test(text)) {
      sky('#a9d9e8','#e9d7a8');fill('#c58c5a',0,height*.78,width,height*.22);fill('#34785d',width*.18,height*.16,width*.64,height*.28);fill('#e9dfbd',width*.2,height*.18,width*.6,height*.24);fill('#8a6548',width*.08,height*.58,width*.84,height*.045);
      for(let i=0;i<3;i++)fill('#a66c48',width*(.16+i*.28),height*.64,width*.18,height*.09);return true;
    }
    if (/\b(restaurante|cafeteria|bar|discoteca|fiesta|baile)\b/.test(text)) {
      sky('#5c3d56','#d18a5e');fill('#493344',0,height*.72,width,height*.28);
      for(let i=0;i<5;i++){const x=width*(.12+i*.19);ctx.fillStyle=['#ffcf70','#f48c79','#8ed5c0'][i%3];ctx.beginPath();ctx.arc(x,height*.2+(i%2)*height*.08,width*.025,0,Math.PI*2);ctx.fill();fill('#8d5a48',x-width*.004,height*.24,width*.008,height*.28);}fill('#a76b45',width*.08,height*.63,width*.84,height*.06);return true;
    }
    if (/\b(calle|ciudad|barrio|avenida|carro|taxi)\b/.test(text)) {
      sky('#75bce8','#f6c58e');for(let i=0;i<7;i++){const x=i*width/7,bh=height*(.25+((i*13+shotIndex*7)%24)/100);fill(['#d58d69','#8a9eaa','#d9b17a'][i%3],x,height*.72-bh,width*.14,bh);}fill('#55545b',0,height*.72,width,height*.28);fill('#e9d49a',width*.45,height*.84,width*.1,height*.012);return true;
    }
    if (/\b(noche|luna|oscuro|madrugada|estrellas)\b/.test(text)) {
      sky('#17264f','#5e5471');ctx.fillStyle='#fff0b2';ctx.beginPath();ctx.arc(width*.78,height*.17,width*.045,0,Math.PI*2);ctx.fill();
      for(let i=0;i<65;i++){const x=((i*67+shotIndex*19)%101)/101*width,y=((i*43+9)%48)/100*height;ctx.fillStyle='rgba(255,255,225,.85)';ctx.beginPath();ctx.arc(x,y,Math.max(1,width*.002),0,Math.PI*2);ctx.fill();}
      fill('#334a43',0,height*.68,width,height*.32);return true;
    }
    return false;
  }

  if (image) {
    const scale = Math.max(width / image.width, height / image.height);
    const drawWidth = image.width * scale;
    const drawHeight = image.height * scale;
    const cropShift = ((shotIndex % 4) - 1.5) * width * 0.035;
    ctx.drawImage(image, (width - drawWidth) / 2 + cropShift, (height - drawHeight) / 2, drawWidth, drawHeight);
    return;
  }

  if (/\b(oficina|despacho|trabajo|jefe|secretaria|abogado|empresa|escritorio)\b/i.test(sceneText)) {
    drawOfficeBackdrop(ctx, width, height, shotIndex);
    return;
  }

  if (drawScriptBackdrop(ctx, width, height, shotIndex, sceneText)) return;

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
  ctx.fillStyle = '#83bd55';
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
  // Capas de profundidad y acabado visual, dibujadas en 2D para ahorrar GPU.
  const groundTop = height * 0.66;
  ctx.save();
  ctx.fillStyle = 'rgba(103,72,43,.20)';
  ctx.beginPath();
  ctx.moveTo(width * 0.40, groundTop);
  ctx.lineTo(width * 0.60, groundTop);
  ctx.lineTo(width * 1.08, height);
  ctx.lineTo(-width * 0.08, height);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,220,151,.22)';
  ctx.lineWidth = Math.max(2, width * 0.003);
  for (let line = 0; line < 7; line += 1) {
    const x = width * (0.42 + line * 0.026);
    ctx.beginPath();
    ctx.moveTo(x, groundTop + height * 0.015);
    ctx.lineTo(width * (0.08 + line * 0.14), height);
    ctx.stroke();
  }
  for (let i = 0; i < 18; i += 1) {
    const x = width * (((i * 37 + shotIndex * 19) % 97) / 100);
    const y = height * (0.12 + ((i * 23 + shotIndex * 11) % 53) / 100);
    const radius = width * (0.003 + (i % 3) * 0.002);
    ctx.fillStyle = i % 3 ? 'rgba(255,245,196,.30)' : 'rgba(255,190,100,.24)';
    ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill();
  }
  // Follaje cercano desenfocado en los bordes; el centro queda libre para actuar.
  ctx.filter = 'blur(' + Math.max(5, width * 0.012) + 'px)';
  for (const side of [-1, 1]) {
    const edgeX = side < 0 ? -width * 0.035 : width * 1.035;
    for (let leaf = 0; leaf < 5; leaf += 1) {
      const y = height * (0.24 + leaf * 0.12);
      ctx.fillStyle = leaf % 2 ? 'rgba(35,104,55,.52)' : 'rgba(88,139,57,.50)';
      ctx.beginPath();
      ctx.ellipse(edgeX + side * leaf * width * 0.008, y, width * 0.065, height * 0.026, side * -0.42, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.filter = 'none';
  const warmLight = ctx.createLinearGradient(0, 0, 0, height);
  warmLight.addColorStop(0, 'rgba(255,238,190,.08)');
  warmLight.addColorStop(0.58, 'rgba(255,181,93,.02)');
  warmLight.addColorStop(1, 'rgba(44,28,22,.18)');
  ctx.fillStyle = warmLight; ctx.fillRect(0, 0, width, height);
  const vignette = ctx.createRadialGradient(width * 0.5, height * 0.48, width * 0.18, width * 0.5, height * 0.48, width * 0.78);
  vignette.addColorStop(0, 'rgba(20,20,30,0)');
  vignette.addColorStop(1, 'rgba(20,20,30,.24)');
  ctx.fillStyle = vignette; ctx.fillRect(0, 0, width, height);
  ctx.restore();
}


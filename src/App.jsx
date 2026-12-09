import { useEffect, useRef, useState } from 'react';

const FORMATS = {
  '9:16': { label: '9:16 vertical', width: 720, height: 1280 },
  '16:9': { label: '16:9 horizontal', width: 1280, height: 720 },
};
const ALLOWED_COUNTS = [2, 3, 6];
const MIN_SHOT_SECONDS = 5;
const LINE_GAP = 0.35;
const CHUNK_GAP = 0.12;
const SHOT_PAD = 0.5;
const FADE = 0.45;
const FPS = 30;

// Voces de Puter.js (Amazon Polly). Si la voz "neural" falla, prueba la siguiente de la lista.
// "rate" cambia velocidad y tono para diferenciar personajes.
const CHARACTERS = {
  RUBEN: {
    color: '#ff9a42',
    rate: 1,
    voices: [
      { voice: 'Pedro', engine: 'neural', language: 'es-US' },
      { voice: 'Miguel', engine: 'standard', language: 'es-US' },
    ],
  },
  LUISA: {
    color: '#ff6f9c',
    rate: 1,
    voices: [
      { voice: 'Lupe', engine: 'neural', language: 'es-US' },
      { voice: 'Penelope', engine: 'standard', language: 'es-US' },
    ],
  },
  ALVARO: {
    color: '#83d67a',
    rate: 0.96,
    voices: [
      { voice: 'Sergio', engine: 'neural', language: 'es-ES' },
      { voice: 'Enrique', engine: 'standard', language: 'es-ES' },
    ],
  },
  PLATANO: {
    color: '#ffd45c',
    rate: 1.1,
    voices: [
      { voice: 'Andres', engine: 'neural', language: 'es-MX' },
      { voice: 'Miguel', engine: 'standard', language: 'es-US' },
    ],
  },
};

const DIALOGUE = /^\s*\[?\s*(RUB[EÉ]N|LU[IÍ]SA|[ÁA]LVARO|PL[AÁ]TANO)\s*\]?\s*:\s*(.+)$/i;
const HEADER = /^\s*TOMA\s*(\d+)\s*:?\s*$/i;

const normalizeName = (name) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const errText = (caught) => caught?.message || caught?.error?.message || (typeof caught === 'string' ? caught : '') || 'error desconocido';
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2);

const emptyShots = (count) => Array.from({ length: count }, (_, i) => ({ id: i + 1, image: null, preview: '' }));

// Devuelve { shots: [[{voice,text}]], total, error }.
// Con encabezados "TOMA 1", "TOMA 2"... cada línea va a su toma. Sin encabezados, se reparten en partes iguales.
function parseScript(script, count) {
  const result = { shots: Array.from({ length: count }, () => []), total: 0, error: '' };
  const rows = script
    .split(/\r?\n/)
    .map((raw, index) => ({ raw: raw.trim(), n: index + 1 }))
    .filter((row) => row.raw);
  if (!rows.length) return result;

  const invalid = (row) => `La línea ${row.n} debe empezar con un personaje: RUBEN, LUISA, ALVARO o PLATANO (ejemplo: RUBEN: Hola).`;

  if (rows.some((row) => HEADER.test(row.raw))) {
    let current = -1;
    for (const row of rows) {
      const header = row.raw.match(HEADER);
      if (header) {
        const index = Number(header[1]) - 1;
        if (index < 0 || index >= count) {
          result.error = `"${row.raw}" no existe: elegiste ${count} tomas.`;
          return result;
        }
        current = index;
        continue;
      }
      const dialogue = row.raw.match(DIALOGUE);
      if (!dialogue) { result.error = invalid(row); return result; }
      if (current < 0) { result.error = 'Escribe un encabezado "TOMA 1" antes de la primera línea.'; return result; }
      result.shots[current].push({ voice: normalizeName(dialogue[1]), text: dialogue[2].trim() });
      result.total += 1;
    }
    return result;
  }

  const entries = [];
  for (const row of rows) {
    const dialogue = row.raw.match(DIALOGUE);
    if (!dialogue) { result.error = invalid(row); return result; }
    entries.push({ voice: normalizeName(dialogue[1]), text: dialogue[2].trim() });
  }
  if (entries.length < count) {
    result.error = `Necesitas al menos ${count} líneas (una por toma). Tienes ${entries.length}.`;
    return result;
  }
  const base = Math.floor(entries.length / count);
  const extra = entries.length % count;
  let cursor = 0;
  for (let i = 0; i < count; i += 1) {
    const size = base + (i < extra ? 1 : 0);
    result.shots[i] = entries.slice(cursor, cursor + size);
    cursor += size;
  }
  result.total = entries.length;
  return result;
}

// Parte textos largos en trozos cortos (mejor voz y subtítulos más legibles).
function splitText(text, max = 110) {
  const sentences = text.match(/[^.!?…]+[.!?…]*/g) || [text];
  const out = [];
  let current = '';
  const flush = () => { if (current.trim()) out.push(current.trim()); current = ''; };
  for (const sentence of sentences) {
    if ((current + sentence).length <= max) { current += sentence; continue; }
    flush();
    if (sentence.length <= max) { current = sentence; continue; }
    for (const word of sentence.split(/\s+/)) {
      if ((`${current} ${word}`).length > max) flush();
      current += (current ? ' ' : '') + word;
    }
  }
  flush();
  return out.length ? out : [text];
}

let puterPromise = null;
function loadPuter() {
  if (window.puter) return Promise.resolve(window.puter);
  if (!puterPromise) {
    puterPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://js.puter.com/v2/';
      script.onload = () => (window.puter ? resolve(window.puter) : reject(new Error('Puter.js cargó pero no está disponible.')));
      script.onerror = () => { puterPromise = null; reject(new Error('No se pudo cargar Puter.js. Revisa tu conexión.')); };
      document.head.appendChild(script);
    });
  }
  return puterPromise;
}

async function synthesize(puter, audioContext, character, text) {
  let lastError;
  for (const option of character.voices) {
    try {
      const audio = await puter.ai.txt2speech(text, { voice: option.voice, engine: option.engine, language: option.language });
      const response = await fetch(audio.src);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await audioContext.decodeAudioData(await response.arrayBuffer());
    } catch (caught) {
      lastError = caught;
    }
  }
  throw lastError || new Error('sin respuesta del servicio de voz');
}

function peakOf(buffer) {
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c += 1) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i += 16) {
      const value = Math.abs(data[i]);
      if (value > peak) peak = value;
    }
  }
  return peak || 1;
}

function drawCover(ctx, image, w, h, zoom, dx, dy, rotation) {
  ctx.save();
  ctx.translate(w / 2 + dx, h / 2 + dy);
  if (rotation) ctx.rotate(rotation);
  const scale = Math.max(w / image.width, h / image.height) * zoom;
  const iw = image.width * scale;
  const ih = image.height * scale;
  ctx.drawImage(image, -iw / 2, -ih / 2, iw, ih);
  ctx.restore();
}

function wrapText(ctx, text, maxWidth) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = word; } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

function roundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

function drawCaption(ctx, w, h, item) {
  const fontSize = Math.round(Math.min(w, h) * 0.048);
  const pad = fontSize * 0.8;
  ctx.font = `500 ${fontSize}px system-ui, sans-serif`;
  const boxWidth = w * 0.88;
  let lines = wrapText(ctx, item.text, boxWidth - pad * 2);
  if (lines.length > 4) { lines = lines.slice(0, 4); lines[3] = `${lines[3]}…`; }
  const lineHeight = fontSize * 1.3;
  const boxHeight = pad * 2 + fontSize * 1.2 + lines.length * lineHeight;
  const x = (w - boxWidth) / 2;
  const y = h - boxHeight - (h > w ? h * 0.12 : h * 0.07);
  ctx.fillStyle = 'rgba(12, 11, 16, 0.74)';
  roundedRect(ctx, x, y, boxWidth, boxHeight, fontSize * 0.6);
  ctx.fill();
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = CHARACTERS[item.voice].color;
  ctx.font = `800 ${fontSize}px system-ui, sans-serif`;
  ctx.fillText(item.voice, x + pad, y + pad + fontSize);
  ctx.fillStyle = '#fff';
  ctx.font = `500 ${fontSize}px system-ui, sans-serif`;
  lines.forEach((line, index) => {
    ctx.fillText(line, x + pad, y + pad + fontSize * 1.2 + (index + 1) * lineHeight - fontSize * 0.25);
  });
}

function App() {
  const [count, setCount] = useState(3);
  const [format, setFormat] = useState('9:16');
  const [shots, setShots] = useState(() => emptyShots(3));
  const [script, setScript] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const canvasRef = useRef(null);

  const { width: canvasWidth, height: canvasHeight } = FORMATS[format];
  const vertical = canvasHeight > canvasWidth;

  useEffect(() => () => {
    shots.forEach((shot) => shot.preview && URL.revokeObjectURL(shot.preview));
    if (videoUrl) URL.revokeObjectURL(videoUrl);
  // Keep the URLs owned by this component and release them on unmount.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function clearVideo() {
    setVideoUrl((old) => { if (old) URL.revokeObjectURL(old); return ''; });
    setError('');
    setStatus('');
  }

  function updateCount(value) {
    const next = Number(value);
    shots.slice(next).forEach((shot) => shot.preview && URL.revokeObjectURL(shot.preview));
    setShots((old) => Array.from({ length: next }, (_, i) => old[i] || { id: i + 1, image: null, preview: '' }));
    setCount(next);
    clearVideo();
  }

  function updateFormat(value) {
    setFormat(value);
    clearVideo();
  }

  function updateScript(value) {
    setScript(value);
    clearVideo();
  }

  function setImage(index, file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) { setError('Elige un archivo de imagen.'); return; }
    const preview = URL.createObjectURL(file);
    if (shots[index]?.preview) URL.revokeObjectURL(shots[index].preview);
    setShots((old) => old.map((shot, i) => (i === index ? { ...shot, image: file, preview } : shot)));
    clearVideo();
  }

  async function createVideo() {
    clearVideo();
    if (!script.trim()) { setError('Escribe el guion antes de generar el video.'); return; }
    const parsed = parseScript(script, count);
    if (parsed.error) { setError(parsed.error); return; }
    const emptyShot = parsed.shots.findIndex((shotLines) => !shotLines.length);
    if (emptyShot >= 0) { setError(`La toma ${emptyShot + 1} no tiene diálogo.`); return; }
    const missingImage = shots.findIndex((shot) => !shot.image);
    if (missingImage >= 0) { setError(`Falta la foto de la toma ${missingImage + 1}.`); return; }
    if (!window.MediaRecorder || !canvasRef.current?.captureStream) {
      setError('Este navegador no permite exportar video. Prueba Chrome, Edge o Safari actualizado.');
      return;
    }

    setBusy(true);
    let recorder;
    let stream;
    let frameId;
    let audioContext;
    const stopAudio = [];
    try {
      audioContext = new (window.AudioContext || window.webkitAudioContext)();
      await audioContext.resume();

      // 1) Voces: una por línea, cada personaje con su voz.
      setStatus('Cargando el servicio de voz…');
      const puter = await loadPuter();
      const totalChunks = parsed.shots.reduce((sum, shotLines) => sum + shotLines.reduce((s, line) => s + splitText(line.text).length, 0), 0);
      let done = 0;
      const plan = [];
      for (let i = 0; i < count; i += 1) {
        const items = [];
        let cursor = 0.3;
        for (const line of parsed.shots[i]) {
          const character = CHARACTERS[line.voice];
          const parts = splitText(line.text);
          for (let p = 0; p < parts.length; p += 1) {
            setStatus(`Generando voces ${done + 1} de ${totalChunks}…`);
            let buffer;
            try {
              buffer = await synthesize(puter, audioContext, character, parts[p]);
            } catch (caught) {
              throw new Error(`Falló la voz de la toma ${i + 1} (${line.voice}) con Puter.js: ${errText(caught)}`);
            }
            done += 1;
            const length = buffer.duration / character.rate;
            items.push({
              voice: line.voice,
              text: parts[p],
              buffer,
              gain: Math.min(4, 0.85 / peakOf(buffer)),
              rate: character.rate,
              start: cursor,
              end: cursor + length,
            });
            cursor += length + (p === parts.length - 1 ? LINE_GAP : CHUNK_GAP);
          }
        }
        plan.push({ items, duration: Math.max(MIN_SHOT_SECONDS, cursor + SHOT_PAD), start: 0 });
      }
      let accumulated = 0;
      plan.forEach((shot) => { shot.start = accumulated; accumulated += shot.duration; });
      const total = accumulated;

      // 2) Fotos y capas de dibujo.
      setStatus('Preparando fotos…');
      const images = await Promise.all(shots.map((shot) => new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error(`No se pudo abrir la foto de la toma ${shot.id}.`));
        image.src = shot.preview;
      })));

      const canvas = canvasRef.current;
      const w = canvas.width;
      const h = canvas.height;
      const ctx = canvas.getContext('2d');
      const makeLayer = () => { const layer = document.createElement('canvas'); layer.width = w; layer.height = h; return layer; };
      const shotCanvas = makeLayer();
      const fgCanvas = makeLayer();
      const maskCanvas = makeLayer();
      const shotCtx = shotCanvas.getContext('2d');
      const fgCtx = fgCanvas.getContext('2d');

      // Máscara de primer plano: centro opaco, bordes transparentes (da la sensación de profundidad).
      const maskCtx = maskCanvas.getContext('2d');
      const mask = maskCtx.createRadialGradient(w / 2, h * 0.48, Math.min(w, h) * 0.12, w / 2, h * 0.48, Math.max(w, h) * 0.5);
      mask.addColorStop(0, 'rgba(0,0,0,1)');
      mask.addColorStop(0.6, 'rgba(0,0,0,0.85)');
      mask.addColorStop(1, 'rgba(0,0,0,0)');
      maskCtx.fillStyle = mask;
      maskCtx.fillRect(0, 0, w, h);

      // Grano de película, viñeta y corrección de color.
      const grain = document.createElement('canvas');
      grain.width = 192;
      grain.height = 192;
      const grainCtx = grain.getContext('2d');
      const grainData = grainCtx.createImageData(192, 192);
      for (let k = 0; k < grainData.data.length; k += 4) {
        const value = Math.random() * 255;
        grainData.data[k] = value;
        grainData.data[k + 1] = value;
        grainData.data[k + 2] = value;
        grainData.data[k + 3] = 255;
      }
      grainCtx.putImageData(grainData, 0, 0);
      const grainPattern = ctx.createPattern(grain, 'repeat');
      const vignette = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
      vignette.addColorStop(0, 'rgba(0,0,0,0)');
      vignette.addColorStop(1, 'rgba(0,0,0,0.55)');
      const grade = ctx.createLinearGradient(0, 0, 0, h);
      grade.addColorStop(0, 'rgb(70,120,160)');
      grade.addColorStop(1, 'rgb(255,160,90)');

      // 3) Una toma con movimiento 2.5D: fondo lento + primer plano más rápido (parallax).
      const renderShot = (index, local, t) => {
        const shot = plan[index];
        const image = images[index];
        const progress = Math.min(1, Math.max(0, local / shot.duration));
        const e = easeInOutCubic(progress);
        const k = e - 0.5;
        const s = Math.sin(e * Math.PI);
        let zoomBase = 1.1;
        let zoomFront = 1.2;
        let baseX = 0;
        let baseY = 0;
        let frontX = 0;
        let frontY = 0;
        let rotation = 0;
        switch (index % 4) {
          case 0: // empuje hacia adentro
            zoomBase = 1.08 + 0.08 * e;
            zoomFront = 1.14 + 0.2 * e;
            frontX = 0.012 * w * k;
            frontY = -0.01 * h * k;
            break;
          case 1: // alejamiento
            zoomBase = 1.18 - 0.09 * e;
            zoomFront = 1.34 - 0.2 * e;
            frontX = -0.012 * w * k;
            frontY = 0.01 * h * k;
            break;
          case 2: // paneo lateral con ligera rotación
            zoomBase = 1.12;
            zoomFront = 1.2;
            baseX = 0.06 * w * k;
            frontX = 0.12 * w * k;
            rotation = 0.012 * k;
            break;
          default: // orbital sutil
            zoomBase = 1.1 + 0.04 * s;
            zoomFront = 1.18 + 0.06 * s;
            baseX = 0.025 * w * Math.cos(e * Math.PI);
            baseY = 0.015 * h * s;
            frontX = baseX * 2.2;
            frontY = baseY * 2.2;
            break;
        }
        const unit = w / 720;
        const shakeX = (Math.sin(t * 2.3) * 1.2 + Math.sin(t * 5.1) * 0.6) * unit;
        const shakeY = (Math.cos(t * 1.9) * 1.0 + Math.sin(t * 4.3) * 0.5) * unit;

        shotCtx.globalAlpha = 1;
        shotCtx.fillStyle = '#000';
        shotCtx.fillRect(0, 0, w, h);
        drawCover(shotCtx, image, w, h, zoomBase, baseX + shakeX, baseY + shakeY, rotation);

        fgCtx.globalCompositeOperation = 'source-over';
        fgCtx.clearRect(0, 0, w, h);
        drawCover(fgCtx, image, w, h, zoomFront, frontX + shakeX, frontY + shakeY, rotation * 1.3);
        fgCtx.globalCompositeOperation = 'destination-in';
        fgCtx.drawImage(maskCanvas, 0, 0);
        fgCtx.globalCompositeOperation = 'source-over';
        shotCtx.drawImage(fgCanvas, 0, 0);
      };

      const renderFrame = (t) => {
        let index = plan.findIndex((shot) => t < shot.start + shot.duration);
        if (index < 0) index = plan.length - 1;
        const shot = plan[index];
        const local = Math.min(shot.duration, Math.max(0, t - shot.start));

        ctx.globalAlpha = 1;
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, w, h);
        if (index > 0 && local < FADE) {
          // Fundido cruzado desde el último cuadro de la toma anterior.
          renderShot(index - 1, plan[index - 1].duration, t);
          ctx.drawImage(shotCanvas, 0, 0);
          renderShot(index, local, t);
          ctx.globalAlpha = local / FADE;
          ctx.drawImage(shotCanvas, 0, 0);
          ctx.globalAlpha = 1;
        } else {
          renderShot(index, local, t);
          ctx.drawImage(shotCanvas, 0, 0);
        }

        ctx.save();
        ctx.globalCompositeOperation = 'soft-light';
        ctx.globalAlpha = 0.3;
        ctx.fillStyle = grade;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
        ctx.fillStyle = vignette;
        ctx.fillRect(0, 0, w, h);
        if (grainPattern) {
          ctx.save();
          ctx.globalAlpha = 0.05;
          ctx.translate(Math.random() * 192, Math.random() * 192);
          ctx.fillStyle = grainPattern;
          ctx.fillRect(-192, -192, w + 192, h + 192);
          ctx.restore();
        }

        let current = null;
        for (const item of shot.items) { if (local >= item.start - 0.05) current = item; }
        if (current && local <= current.end + 0.6) drawCaption(ctx, w, h, current);
      };

      // 4) Grabación: audio y video salen del mismo reloj para que queden sincronizados.
      const canvasStream = canvas.captureStream(FPS);
      const destination = audioContext.createMediaStreamDestination();
      stream = new MediaStream([...canvasStream.getVideoTracks(), ...destination.stream.getAudioTracks()]);
      const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error('Este navegador no permite exportar video. Prueba Chrome o Edge actualizado.');

      const chunks = [];
      recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6000000 });
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      const finished = new Promise((resolve, reject) => {
        recorder.onstop = resolve;
        recorder.onerror = () => reject(new Error('Falló la grabación del video.'));
      });
      recorder.start(250);

      const startTime = audioContext.currentTime + 0.2;
      plan.forEach((shot) => shot.items.forEach((item) => {
        const source = audioContext.createBufferSource();
        source.buffer = item.buffer;
        source.playbackRate.value = item.rate;
        const gain = audioContext.createGain();
        gain.gain.value = item.gain;
        source.connect(gain);
        gain.connect(destination);
        source.start(startTime + shot.start + item.start);
        stopAudio.push(() => { try { source.stop(); } catch { /* ya terminó */ } });
      }));

      let lastSecond = -1;
      await new Promise((resolve, reject) => {
        const tick = () => {
          try {
            const t = audioContext.currentTime - startTime;
            if (t >= total) { renderFrame(total - 0.001); resolve(); return; }
            renderFrame(Math.max(0, t));
            const second = Math.floor(Math.max(0, t));
            if (second !== lastSecond) {
              lastSecond = second;
              setStatus(`Grabando video… ${second} de ${Math.round(total)} s. Deja esta pestaña abierta y la pantalla encendida.`);
            }
            frameId = requestAnimationFrame(tick);
          } catch (caught) {
            reject(caught);
          }
        };
        tick();
      });

      if (recorder.state === 'recording') recorder.stop();
      await finished;
      stream.getTracks().forEach((track) => track.stop());
      canvasStream.getTracks().forEach((track) => track.stop());
      await audioContext.close();
      const blob = new Blob(chunks, { type: mimeType });
      if (!blob.size || !chunks.length) throw new Error('No se pudo crear el archivo de video.');
      setVideoUrl(URL.createObjectURL(blob));
      setStatus(`Video listo: ${count} tomas, ${Math.round(total)} segundos, formato ${format}.`);
    } catch (caught) {
      console.error(caught);
      stopAudio.forEach((stop) => stop());
      if (frameId) cancelAnimationFrame(frameId);
      if (recorder?.state === 'recording') recorder.stop();
      if (stream) stream.getTracks().forEach((track) => track.stop());
      if (audioContext && audioContext.state !== 'closed') audioContext.close();
      setError(errText(caught) || 'No se pudo generar el video.');
      setStatus('');
    } finally {
      if (frameId) cancelAnimationFrame(frameId);
      setBusy(false);
    }
  }

  const parsed = parseScript(script, count);
  const perShot = parsed.shots.map((shotLines, index) => `Toma ${index + 1}: ${shotLines.length}`).join(' · ');

  const box = { background: '#1b1a21', border: '1px solid #33313d', borderRadius: 12, padding: 16, marginBottom: 16 };
  const btn = { background: '#ffd45c', color: '#111014', border: 'none', borderRadius: 8, padding: '10px 18px', fontWeight: 700, cursor: 'pointer' };
  const mediaStyle = {
    width: '100%',
    maxWidth: vertical ? 380 : '100%',
    aspectRatio: `${canvasWidth} / ${canvasHeight}`,
    margin: '16px auto 0',
    borderRadius: 12,
    background: '#000',
  };

  return (
    <main style={{ maxWidth: 760, margin: '0 auto', padding: 20, color: '#fff', background: '#111014', minHeight: '100vh', fontFamily: 'system-ui, sans-serif' }}>
      <h1 style={{ marginTop: 0 }}>La Pauta VideoShot</h1>
      <p style={{ color: '#b9b6c4' }}>
        Sube una foto por toma, escribe el guion y genera el video con la voz de cada personaje.
      </p>

      <section style={box}>
        <strong>Formato del video</strong>
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          {Object.entries(FORMATS).map(([key, item]) => (
            <button
              key={key}
              type="button"
              disabled={busy}
              onClick={() => updateFormat(key)}
              style={{ ...btn, background: key === format ? '#ffd45c' : '#33313d', color: key === format ? '#111014' : '#fff' }}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div style={{ height: 14 }} />
        <strong>Número de tomas</strong>
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          {ALLOWED_COUNTS.map((n) => (
            <button
              key={n}
              type="button"
              disabled={busy}
              onClick={() => updateCount(n)}
              style={{ ...btn, background: n === count ? '#ffd45c' : '#33313d', color: n === count ? '#111014' : '#fff' }}
            >
              {n} tomas
            </button>
          ))}
        </div>
      </section>

      <section style={box}>
        <strong>Fotos</strong>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12, marginTop: 10 }}>
          {shots.map((shot, index) => (
            <label key={shot.id} style={{ display: 'block', background: '#25232d', borderRadius: 10, padding: 10, cursor: 'pointer' }}>
              <div style={{ marginBottom: 6, fontWeight: 700 }}>Toma {shot.id}</div>
              {shot.preview ? (
                <img src={shot.preview} alt={`Toma ${shot.id}`} style={{ width: '100%', height: 120, objectFit: 'cover', borderRadius: 8 }} />
              ) : (
                <div style={{ height: 120, display: 'grid', placeItems: 'center', border: '2px dashed #4a4757', borderRadius: 8, color: '#8b879a' }}>
                  Elegir foto
                </div>
              )}
              <input
                type="file"
                accept="image/*"
                disabled={busy}
                style={{ display: 'none' }}
                onChange={(event) => { setImage(index, event.target.files?.[0]); event.target.value = ''; }}
              />
            </label>
          ))}
        </div>
      </section>

      <section style={box}>
        <strong>Guion</strong>
        <p style={{ color: '#b9b6c4', margin: '6px 0' }}>
          Escribe varias líneas por toma. Usa encabezados TOMA 1, TOMA 2, etc.; sin encabezados, las líneas se reparten entre las tomas. Personajes: RUBEN, LUISA, ALVARO, PLATANO.
        </p>
        <textarea
          value={script}
          disabled={busy}
          onChange={(event) => updateScript(event.target.value)}
          rows={Math.max(8, count * 3)}
          placeholder={'TOMA 1\nRUBEN: Hola, bienvenidos.\nLUISA: Hoy vamos a probar algo nuevo.\n\nTOMA 2\nALVARO: Empecemos.'}
          style={{ width: '100%', boxSizing: 'border-box', background: '#111014', color: '#fff', border: '1px solid #33313d', borderRadius: 8, padding: 10, fontFamily: 'inherit', fontSize: 15 }}
        />
        <div style={{ color: parsed.error ? '#ff6f9c' : '#83d67a', marginTop: 6 }}>
          {parsed.error || `${parsed.total} líneas válidas · ${perShot}`}
        </div>
      </section>

      <button type="button" onClick={createVideo} disabled={busy} style={{ ...btn, opacity: busy ? 0.6 : 1, width: '100%', fontSize: 16 }}>
        {busy ? 'Generando…' : 'Generar video'}
      </button>

      {status && <p style={{ color: '#83d67a' }}>{status}</p>}
      {error && <p style={{ color: '#ff6f9c' }}>{error}</p>}

      <canvas
        ref={canvasRef}
        width={canvasWidth}
        height={canvasHeight}
        style={{ ...mediaStyle, display: busy ? 'block' : 'none' }}
      />

      {videoUrl && (
        <section style={{ ...box, marginTop: 16 }}>
          <video src={videoUrl} controls playsInline style={{ ...mediaStyle, marginTop: 0, display: 'block' }} />
          <a
            href={videoUrl}
            download={`la-pauta-videoshot-${format.replace(':', 'x')}.webm`}
            style={{ ...btn, display: 'inline-block', marginTop: 12, textDecoration: 'none' }}
          >
            Descargar video
          </a>
        </section>
      )}
    </main>
  );
}

export default App;

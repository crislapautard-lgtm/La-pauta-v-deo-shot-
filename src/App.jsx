import { useEffect, useRef, useState } from 'react';

const MIN_SHOT_SECONDS = 5;
const ALLOWED_COUNTS = [2, 3, 6];
const FORMATS = {
  landscape: { label: '16:9 horizontal', width: 1280, height: 720 },
  portrait: { label: '9:16 vertical', width: 720, height: 1280 },
};
// Puter currently exposes a single speech API; vary playback speed/pitch by character.
const VOICES = {
  RUBEN: { color: '#ff9a42', playbackRate: 0.94 },
  LUISA: { color: '#ff6f9c', playbackRate: 1.1 },
  ALVARO: { color: '#83d67a', playbackRate: 0.86 },
  PLATANO: { color: '#ffd45c', playbackRate: 1.2 },
};
const TTS_PROVIDER = 'Puter.js';
const MAX_TTS_CHARS = 240;
const emptyShots = (count) => Array.from({ length: count }, (_, i) => ({ id: i + 1, image: null, preview: '' }));

function normalizeSpeaker(value) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
}

function parseDialogueLine(raw, lineNumber, shotIndex) {
  const match = raw.match(/^\s*\[?\s*(RUB[EÉ]N|LU[IÍ]SA|[ÁA]LVARO|PL[AÁ]TANO)\s*\]?\s*:\s*(.*?)\s*$/i);
  if (!match || !match[2]) return { error: `Línea ${lineNumber}: usa PERSONAJE: texto (RUBEN, LUISA, ALVARO o PLATANO).` };
  return { line: { shotIndex, speaker: normalizeSpeaker(match[1]), text: match[2].trim(), sourceLine: lineNumber } };
}

function parseScript(script, shotCount) {
  const rows = script.split(/\r?\n/).map((text, index) => ({ text: text.trim(), lineNumber: index + 1 })).filter((row) => row.text);
  const hasHeaders = rows.some((row) => /^TOMA\s+\d+\s*$/i.test(row.text));
  const linesByShot = Array.from({ length: shotCount }, () => []);
  const errors = [];
  if (hasHeaders) {
    let currentShot = -1;
    rows.forEach(({ text, lineNumber }) => {
      const header = text.match(/^TOMA\s+(\d+)\s*$/i);
      if (header) {
        currentShot = Number(header[1]) - 1;
        if (currentShot < 0 || currentShot >= shotCount) {
          errors.push(`Línea ${lineNumber}: el encabezado TOMA ${Number(header[1])} no corresponde a las ${shotCount} tomas elegidas.`);
          currentShot = -1;
        }
        return;
      }
      if (currentShot < 0) {
        errors.push(`Línea ${lineNumber}: coloca esta línea debajo de un encabezado TOMA 1, TOMA 2, etc.`);
        return;
      }
      const result = parseDialogueLine(text, lineNumber, currentShot);
      if (result.error) errors.push(result.error);
      else linesByShot[currentShot].push(result.line);
    });
  } else {
    const perShot = Math.floor(rows.length / shotCount);
    const remainder = rows.length % shotCount;
    let rowIndex = 0;
    for (let shotIndex = 0; shotIndex < shotCount; shotIndex += 1) {
      const groupSize = perShot + (shotIndex < remainder ? 1 : 0);
      for (let offset = 0; offset < groupSize; offset += 1) {
        const result = parseDialogueLine(rows[rowIndex].text, rows[rowIndex].lineNumber, shotIndex);
        if (result.error) errors.push(result.error);
        else linesByShot[shotIndex].push(result.line);
        rowIndex += 1;
      }
    }
  }
  linesByShot.forEach((lines, index) => {
    if (!lines.length) errors.push(`La toma ${index + 1} necesita al menos una línea válida de diálogo.`);
  });
  return { linesByShot, errors, lineCount: linesByShot.reduce((sum, lines) => sum + lines.length, 0) };
}

function splitForSpeech(text, maxLength = MAX_TTS_CHARS) {
  const parts = [];
  let current = '';
  text.trim().split(/\s+/).forEach((word) => {
    if (word.length > maxLength) {
      if (current) parts.push(current);
      current = '';
      for (let offset = 0; offset < word.length; offset += maxLength) parts.push(word.slice(offset, offset + maxLength));
      return;
    }
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > maxLength && current) { parts.push(current); current = word; }
    else current = candidate;
  });
  if (current) parts.push(current);
  return parts;
}

function loadPuter() {
  if (window.puter?.ai?.txt2speech) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let script = document.querySelector('script[data-puter-sdk]');
    const onLoad = () => window.puter?.ai?.txt2speech
      ? resolve()
      : reject(new Error('código SDK_NO_DISPONIBLE: no se encontró txt2speech.'));
    const onError = () => reject(new Error('código SDK_NO_DISPONIBLE: no se pudo cargar el SDK.'));
    if (script?.dataset.loaded === 'true') { onLoad(); return; }
    if (!script) {
      script = document.createElement('script');
      script.src = 'https://js.puter.com/v2/';
      script.async = true;
      script.dataset.puterSdk = 'true';
    }
    script.addEventListener('load', () => { script.dataset.loaded = 'true'; onLoad(); }, { once: true });
    script.addEventListener('error', onError, { once: true });
    if (!script.isConnected) document.head.appendChild(script);
  });
}

function providerCode(error) {
  return error?.status ?? error?.statusCode ?? error?.code ?? 'no-disponible';
}

async function createSpeechAudio(text) {
  await loadPuter();
  let audio;
  try { audio = await window.puter.ai.txt2speech(text); }
  catch (error) { throw new Error(`código ${providerCode(error)}: ${error?.message || 'el proveedor rechazó la solicitud.'}`); }
  if (!(audio instanceof HTMLAudioElement)) throw new Error('código RESPUESTA_INVALIDA: Puter.js no devolvió un elemento de audio.');
  audio.preload = 'auto';
  const sourceUrl = audio.currentSrc || audio.src;
  if (sourceUrl && !sourceUrl.startsWith('blob:') && !sourceUrl.startsWith('data:')) {
    // Required for routing remote media through Web Audio without a tainted/silent graph.
    audio.crossOrigin = 'anonymous';
    audio.load();
  }
  await new Promise((resolve, reject) => {
    if (audio.readyState >= HTMLMediaElement.HAVE_METADATA && Number.isFinite(audio.duration)) { resolve(); return; }
    const timeout = window.setTimeout(() => reject(new Error('código TIMEOUT: el audio no terminó de cargarse.')), 30000);
    const cleanup = () => {
      window.clearTimeout(timeout);
      audio.removeEventListener('loadedmetadata', onReady);
      audio.removeEventListener('error', onError);
    };
    const onReady = () => { cleanup(); resolve(); };
    const onError = () => { cleanup(); reject(new Error('código AUDIO_NO_DISPONIBLE: no se pudo cargar el audio de Puter.js.')); };
    audio.addEventListener('loadedmetadata', onReady, { once: true });
    audio.addEventListener('error', onError, { once: true });
  });
  if (!Number.isFinite(audio.duration) || audio.duration <= 0) throw new Error('código DURACION_INVALIDA: Puter.js devolvió un audio sin duración válida.');
  return audio;
}

function App() {
  const [count, setCount] = useState(3);
  const [format, setFormat] = useState('portrait');
  const [shots, setShots] = useState(() => emptyShots(3));
  const [script, setScript] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const canvasRef = useRef(null);

  useEffect(() => () => {
    shots.forEach((shot) => shot.preview && URL.revokeObjectURL(shot.preview));
    if (videoUrl) URL.revokeObjectURL(videoUrl);
  // URLs are released when the component unmounts.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function clearVideo() {
    setVideoUrl((old) => { if (old) URL.revokeObjectURL(old); return ''; });
    setError('');
    setStatus('');
  }
  function updateCount(value) {
    const next = Number(value);
    setShots((old) => { old.forEach((shot) => shot.preview && URL.revokeObjectURL(shot.preview)); return emptyShots(next); });
    setScript('');
    setCount(next);
    clearVideo();
  }
  function updateFormat(value) {
    if (busy || value === format) return;
    setFormat(value);
    clearVideo();
  }
  function updateScript(value) { setScript(value); clearVideo(); }
  function setImage(index, file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) { setError('Elige un archivo de imagen.'); return; }
    setShots((old) => old.map((shot, i) => {
      if (i !== index) return shot;
      if (shot.preview) URL.revokeObjectURL(shot.preview);
      return { ...shot, image: file, preview: URL.createObjectURL(file) };
    }));
    clearVideo();
  }

  async function createVideo() {
    clearVideo();
    if (!script.trim()) { setError('Escribe el guion antes de generar el video.'); return; }
    const parsedScript = parseScript(script, count);
    if (parsedScript.errors.length) { setError(parsedScript.errors.join(' ')); return; }
    const { linesByShot } = parsedScript;
    const missingImage = shots.findIndex((shot) => !shot.image);
    if (missingImage >= 0) { setError(`Falta la foto de la toma ${missingImage + 1}.`); return; }
    if (!window.MediaRecorder || !canvasRef.current?.captureStream) {
      setError('Este navegador no permite exportar video. Prueba Chrome, Edge o Safari actualizado.');
      return;
    }

    setBusy(true);
    let recorder;
    let stream;
    let canvasStream;
    let frameId;
    let audioContext;
    const activeSources = new Set();
    const preparedAudio = [];
    try {
      const loaded = await Promise.all(shots.map((shot) => new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error(`No se pudo abrir la foto de la toma ${shot.id}.`));
        image.src = shot.preview;
      })));
      audioContext = new (window.AudioContext || window.webkitAudioContext)();
      await audioContext.resume();
      const preparedShots = [];
      for (let shotIndex = 0; shotIndex < linesByShot.length; shotIndex += 1) {
        const preparedLines = [];
        for (let lineIndex = 0; lineIndex < linesByShot[shotIndex].length; lineIndex += 1) {
          const line = linesByShot[shotIndex][lineIndex];
          const voice = VOICES[line.speaker];
          const audios = [];
          try {
            for (const part of splitForSpeech(line.text)) {
              const audio = await createSpeechAudio(part);
              audios.push(audio);
              preparedAudio.push(audio);
            }
          } catch (caught) {
            throw new Error(`Falló la voz de la toma ${shotIndex + 1}, línea ${lineIndex + 1} (${line.speaker}) — proveedor ${TTS_PROVIDER}, ${caught.message || 'código no-disponible: no se pudo generar el audio.'}`);
          }
          preparedLines.push({ ...line, voice, audios });
        }
        const audioSeconds = preparedLines.reduce((sum, line) => sum + line.audios.reduce((lineSum, audio) => lineSum + audio.duration / line.voice.playbackRate, 0), 0);
        preparedShots.push({ lines: preparedLines, duration: Math.max(MIN_SHOT_SECONDS, audioSeconds) });
      }

      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      canvasStream = canvas.captureStream(30);
      const destination = audioContext.createMediaStreamDestination();
      stream = new MediaStream([...canvasStream.getVideoTracks(), ...destination.stream.getAudioTracks()]);
      const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error('Este navegador no permite exportar video. Prueba Chrome o Edge actualizado.');

      let currentShot = 0;
      let shotStart = performance.now();
      let activeLine = null;
      const draw = (now = performance.now()) => {
        const image = loaded[currentShot];
        const shotDuration = preparedShots[currentShot].duration;
        const elapsed = Math.min((now - shotStart) / (shotDuration * 1000), 1);
        const mode = currentShot % 3;
        const breath = Math.sin(elapsed * Math.PI * 3.2);
        let zoom;
        let panX;
        let panY;
        if (mode === 0) {
          zoom = 1.04 + Math.sin(elapsed * Math.PI * 2) * 0.055;
          panX = Math.sin(elapsed * Math.PI * 2) * canvas.width * 0.019;
          panY = breath * canvas.height * 0.01;
        } else if (mode === 1) {
          zoom = 1.06 + Math.sin(elapsed * Math.PI) * 0.08;
          panX = Math.sin(elapsed * Math.PI * 1.5) * canvas.width * 0.033;
          panY = Math.cos(elapsed * Math.PI * 2) * canvas.height * 0.014;
        } else {
          zoom = 1.03 + elapsed * 0.11;
          panX = Math.cos(elapsed * Math.PI * 2) * canvas.width * 0.027;
          panY = breath * canvas.height * 0.017;
        }

        // Simulated 2.5D: a gently drifting, blurred depth plane underneath a separately moving sharp photo.
        ctx.fillStyle = '#111014';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const cover = Math.max(canvas.width / image.width, canvas.height / image.height);
        const baseWidth = image.width * cover;
        const baseHeight = image.height * cover;
        const depthDriftX = Math.sin(elapsed * Math.PI * 2 + currentShot) * canvas.width * 0.018;
        const depthDriftY = Math.cos(elapsed * Math.PI * 2 + currentShot) * canvas.height * 0.012;
        ctx.save();
        ctx.filter = 'blur(18px) brightness(0.72)';
        const backScale = 1.14 + zoom * 0.025;
        ctx.drawImage(image, (canvas.width - baseWidth * backScale) / 2 - depthDriftX, (canvas.height - baseHeight * backScale) / 2 - depthDriftY, baseWidth * backScale, baseHeight * backScale);
        ctx.restore();
        ctx.save();
        ctx.filter = 'none';
        ctx.drawImage(image, (canvas.width - baseWidth * zoom) / 2 + panX, (canvas.height - baseHeight * zoom) / 2 + panY, baseWidth * zoom, baseHeight * zoom);
        ctx.restore();
        const shade = ctx.createLinearGradient(0, canvas.height * 0.5, 0, canvas.height);
        shade.addColorStop(0, 'rgba(16, 15, 20, 0)');
        shade.addColorStop(1, 'rgba(16, 15, 20, .35)');
        ctx.fillStyle = shade;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const scale = Math.min(canvas.width / 1280, canvas.height / 720);
        const margin = Math.max(24, 48 * scale);
        const nameSize = Math.max(18, 30 * scale);
        const captionSize = Math.max(16, 24 * scale);
        const lineHeight = captionSize * 1.32;
        const barHeight = canvas.height * 0.32;
        const barTop = canvas.height - barHeight;
        ctx.fillStyle = 'rgba(16, 15, 20, .82)';
        ctx.fillRect(0, barTop, canvas.width, barHeight);
        if (activeLine) {
          const maxWidth = canvas.width - margin * 2;
          const nameY = barTop + barHeight * 0.3;
          const captionStartY = nameY + nameSize * 1.45;
          ctx.fillStyle = activeLine.voice.color;
          ctx.font = `700 ${nameSize}px system-ui, sans-serif`;
          ctx.fillText(activeLine.speaker, margin, nameY, maxWidth);
          ctx.fillStyle = '#fff';
          ctx.font = `${captionSize}px system-ui, sans-serif`;
          const captionRows = [];
          let captionRow = '';
          activeLine.text.split(/\s+/).forEach((word) => {
            const candidate = captionRow ? `${captionRow} ${word}` : word;
            if (captionRow && ctx.measureText(candidate).width > maxWidth) { captionRows.push(captionRow); captionRow = word; }
            else captionRow = candidate;
          });
          if (captionRow) captionRows.push(captionRow);
          const maxRows = Math.max(1, Math.floor((canvas.height - margin - captionStartY) / lineHeight));
          const visibleRows = captionRows.slice(0, maxRows);
          if (captionRows.length > maxRows && visibleRows.length) {
            let last = visibleRows[visibleRows.length - 1];
            while (last && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
            visibleRows[visibleRows.length - 1] = `${last}…`;
          }
          visibleRows.forEach((row, index) => ctx.fillText(row, margin, captionStartY + index * lineHeight, maxWidth));
        }
        if (recorder?.state === 'recording') frameId = requestAnimationFrame(draw);
      };

      const chunks = [];
      recorder = new MediaRecorder(stream, { mimeType });
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      const finished = new Promise((resolve, reject) => {
        recorder.onstop = resolve;
        recorder.onerror = () => reject(new Error('Falló la grabación del video.'));
      });
      recorder.start(250);
      draw();
      const totalSeconds = preparedShots.reduce((total, shot) => total + shot.duration, 0);
      setStatus(`Generando ${count} tomas (${totalSeconds.toFixed(1)} s) con voces integradas.`);

      for (let shotIndex = 0; shotIndex < count; shotIndex += 1) {
        currentShot = shotIndex;
        shotStart = performance.now();
        const preparedShot = preparedShots[shotIndex];
        for (let lineIndex = 0; lineIndex < preparedShot.lines.length; lineIndex += 1) {
          const line = preparedShot.lines[lineIndex];
          activeLine = line;
          for (const audio of line.audios) {
            let source;
            try {
              source = audioContext.createMediaElementSource(audio);
              activeSources.add(source);
              source.connect(destination);
              source.connect(audioContext.destination);
              audio.playbackRate = line.voice.playbackRate;
              // Ensure playbackRate changes pitch as well, where supported.
              if ('preservesPitch' in audio) audio.preservesPitch = false;
              if ('mozPreservesPitch' in audio) audio.mozPreservesPitch = false;
              if ('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = false;
              await new Promise((resolve, reject) => {
                let settled = false;
                const cleanup = () => {
                  window.clearTimeout(timeout);
                  audio.removeEventListener('ended', onEnded);
                  audio.removeEventListener('error', onError);
                };
                const finish = (failure) => {
                  if (settled) return;
                  settled = true;
                  cleanup();
                  activeSources.delete(source);
                  source.disconnect();
                  audio.pause();
                  if (failure) reject(failure);
                  else resolve();
                };
                const onEnded = () => finish();
                const onError = () => finish(new Error('código AUDIO_NO_DISPONIBLE: falló la reproducción.'));
                const timeout = window.setTimeout(() => finish(new Error('código TIMEOUT_REPRODUCCION: la reproducción quedó detenida.')), (audio.duration / line.voice.playbackRate + 10) * 1000);
                audio.addEventListener('ended', onEnded, { once: true });
                audio.addEventListener('error', onError, { once: true });
                audio.play().catch((playError) => finish(new Error(`código ${providerCode(playError)}: ${playError?.message || 'el navegador bloqueó la reproducción.'}`)));
              });
            } catch (caught) {
              if (source) { activeSources.delete(source); try { source.disconnect(); } catch { /* Already disconnected. */ } }
              throw new Error(`Falló la voz de la toma ${shotIndex + 1}, línea ${lineIndex + 1} (${line.speaker}) — proveedor ${TTS_PROVIDER}, ${caught.message || 'código no-disponible: no se pudo reproducir el audio.'}`);
            }
          }
        }
        const remaining = preparedShot.duration * 1000 - (performance.now() - shotStart);
        if (remaining > 0) await new Promise((resolve) => window.setTimeout(resolve, remaining));
      }

      if (recorder.state === 'recording') recorder.stop();
      await finished;
      if (frameId) cancelAnimationFrame(frameId);
      stream.getTracks().forEach((track) => track.stop());
      canvasStream.getTracks().forEach((track) => track.stop());
      await audioContext.close();
      const blob = new Blob(chunks, { type: mimeType });
      if (!blob.size || !chunks.length) throw new Error('No se pudo crear el archivo de video.');
      setVideoUrl(URL.createObjectURL(blob));
      setStatus(`Video listo: ${count} tomas, ${totalSeconds.toFixed(1)} segundos. Voces integradas dentro del archivo.`);
    } catch (caught) {
      console.error(caught);
      activeSources.forEach((source) => { try { source.stop(); } catch { /* The source may have ended already. */ } });
      preparedAudio.forEach((audio) => { audio.pause(); audio.src = ''; });
      if (recorder?.state === 'recording') recorder.stop();
      if (stream) stream.getTracks().forEach((track) => track.stop());
      if (canvasStream) canvasStream.getTracks().forEach((track) => track.stop());
      if (audioContext?.state !== 'closed') {
        try { await audioContext?.close(); } catch { /* Ignore cleanup errors. */ }
      }
      setError(caught.message || 'No se pudo generar el video.');
      setStatus('');
    } finally {
      if (frameId) cancelAnimationFrame(frameId);
      setBusy(false);
    }
  }

  const { linesByShot, errors: scriptErrors } = parseScript(script, count);
  const lineCount = linesByShot.reduce((total, lines) => total + lines.length, 0);
  const scriptIsValid = Boolean(script.trim()) && scriptErrors.length === 0;
  const shotCounts = linesByShot.map((lines, index) => `Toma ${index + 1}: ${lines.length}`).join(' · ');
  const box = { background: '#1b1a21', border: '1px solid #33313d', borderRadius: 12, padding: 16, marginBottom: 16 };
  const btn = { background: '#ffd45c', color: '#111014', border: 'none', borderRadius: 8, padding: '10px 18px', fontWeight: 700, cursor: 'pointer' };
  const dimensions = FORMATS[format];

  return (
    <main style={{ maxWidth: 760, margin: '0 auto', padding: 20, color: '#fff', background: '#111014', minHeight: '100vh', fontFamily: 'system-ui, sans-serif' }}>
      <h1 style={{ marginTop: 0 }}>La Pauta VideoShot</h1>
      <p style={{ color: '#b9b6c4' }}>Sube una foto por toma, escribe el guion y genera un video de al menos {MIN_SHOT_SECONDS} segundos por toma con voces integradas.</p>

      <section style={box}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24 }}>
          <div>
            <strong>Número de tomas</strong>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
              {ALLOWED_COUNTS.map((n) => <button key={n} type="button" disabled={busy} onClick={() => updateCount(n)} style={{ ...btn, opacity: busy ? 0.55 : 1, background: n === count ? '#ffd45c' : '#33313d', color: n === count ? '#111014' : '#fff' }}>{n} tomas (mín. {n * MIN_SHOT_SECONDS}s)</button>)}
            </div>
          </div>
          <div>
            <strong>Formato del video</strong>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
              {Object.entries(FORMATS).map(([key, item]) => <button key={key} type="button" disabled={busy} onClick={() => updateFormat(key)} style={{ ...btn, opacity: busy ? 0.55 : 1, background: format === key ? '#ffd45c' : '#33313d', color: format === key ? '#111014' : '#fff' }}>{item.label} ({item.width}x{item.height})</button>)}
            </div>
          </div>
        </div>
      </section>

      <section style={box}>
        <strong>Fotos</strong>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12, marginTop: 10 }}>
          {shots.map((shot, index) => <label key={shot.id} style={{ display: 'block', background: '#25232d', borderRadius: 10, padding: 10, cursor: 'pointer' }}>
            <div style={{ marginBottom: 6, fontWeight: 700 }}>Toma {shot.id}</div>
            {shot.preview ? <img src={shot.preview} alt={`Toma ${shot.id}`} style={{ width: '100%', height: 120, objectFit: 'cover', borderRadius: 8 }} /> : <div style={{ height: 120, display: 'grid', placeItems: 'center', border: '2px dashed #4a4757', borderRadius: 8, color: '#8b879a' }}>Elegir foto</div>}
            <input type="file" accept="image/*" disabled={busy} style={{ display: 'none' }} onChange={(event) => { setImage(index, event.target.files?.[0]); event.target.value = ''; }} />
          </label>)}
        </div>
      </section>

      <section style={box}>
        <strong>Guion</strong>
        <p style={{ color: '#b9b6c4', margin: '6px 0' }}>Escribe varias líneas por toma. Usa encabezados TOMA 1, TOMA 2, etc.; sin encabezados, las líneas se reparten entre las tomas. Personajes: RUBEN, LUISA, ALVARO, PLATANO.</p>
        <textarea value={script} disabled={busy} onChange={(event) => updateScript(event.target.value)} rows={Math.max(7, count + 2)} placeholder={'TOMA 1\nRUBEN: Hola, bienvenidos.\nLUISA: Hoy vamos a probar algo nuevo.\nTOMA 2\nALVARO: Empecemos.'} style={{ width: '100%', boxSizing: 'border-box', background: '#111014', color: '#fff', border: '1px solid #33313d', borderRadius: 8, padding: 10, fontFamily: 'inherit', fontSize: 15 }} />
        <div style={{ color: scriptIsValid ? '#83d67a' : '#b9b6c4', marginTop: 6 }}>{lineCount} líneas válidas · {shotCounts}</div>
        {scriptErrors.length > 0 && script.trim() && <div style={{ color: '#ff9a42', marginTop: 6 }}>{scriptErrors.slice(0, 3).join(' ')}{scriptErrors.length > 3 ? ` Y ${scriptErrors.length - 3} error(es) más.` : ''}</div>}
      </section>

      <button type="button" onClick={createVideo} disabled={busy} style={{ ...btn, opacity: busy ? 0.6 : 1, width: '100%', fontSize: 16 }}>{busy ? 'Generando…' : 'Generar video'}</button>
      {status && <p style={{ color: '#83d67a' }}>{status}</p>}
      {error && <p style={{ color: '#ff6f9c', overflowWrap: 'anywhere' }}>{error}</p>}
      <canvas ref={canvasRef} width={dimensions.width} height={dimensions.height} style={{ width: '100%', aspectRatio: `${dimensions.width} / ${dimensions.height}`, height: 'auto', maxHeight: '75vh', objectFit: 'contain', borderRadius: 12, marginTop: 16, background: '#000', display: busy ? 'block' : 'none' }} />
      {videoUrl && <section style={{ ...box, marginTop: 16 }}>
        <video src={videoUrl} controls style={{ display: 'block', width: '100%', aspectRatio: `${dimensions.width} / ${dimensions.height}`, maxHeight: '75vh', objectFit: 'contain', borderRadius: 8, background: '#000' }} />
        <a href={videoUrl} download="la-pauta-videoshot.webm" style={{ ...btn, display: 'inline-block', marginTop: 12, textDecoration: 'none' }}>Descargar video</a>
      </section>}
    </main>
  );
}

export default App;

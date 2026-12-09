import { useEffect, useRef, useState } from 'react';

const SECONDS = 5;
const ALLOWED_COUNTS = [2, 3, 6];
const VOICES = ['RUBEN', 'LUISA', 'ALVARO', 'PLATANO'];
const VOICE_NAMES = { RUBEN: 'voz grave', LUISA: 'voz aguda', ALVARO: 'voz suave', PLATANO: 'voz media' };
const emptyShots = (count) => Array.from({ length: count }, (_, i) => ({ id: i + 1, image: null, audio: null, preview: '' }));

function scriptLines(script) {
  const regex = /^\s*(?:TOMA\s*\d+\s*)?\[?\s*(RUB[EÉ]N|LU[IÍ]SA|[ÁA]LVARO|PL[AÁ]TANO)\s*\]?\s*:\s*(.+)$/gim;
  return [...script.matchAll(regex)].map((match) => ({ voice: match[1].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase(), text: match[2].trim() }));
}

function App() {
  const [count, setCount] = useState(3);
  const [shots, setShots] = useState(() => emptyShots(3));
  const [script, setScript] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const canvasRef = useRef(null);
  const imagesRef = useRef([]);

  useEffect(() => () => {
    shots.forEach((shot) => shot.preview && URL.revokeObjectURL(shot.preview));
    if (videoUrl) URL.revokeObjectURL(videoUrl);
  // Clean up object URLs when replacing the project or leaving the page.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function updateCount(value) {
    const next = Number(value);
    setCount(next);
    setShots((old) => {
      old.forEach((shot) => shot.preview && URL.revokeObjectURL(shot.preview));
      return emptyShots(next);
    });
    imagesRef.current = [];
    clearVideo();
  }

  function clearVideo() {
    setVideoUrl((old) => { if (old) URL.revokeObjectURL(old); return ''; });
    setError(''); setStatus('');
  }

  function setFile(index, kind, file) {
    if (!file) return;
    if (kind === 'image' && !file.type.startsWith('image/')) { setError('Elige un archivo de imagen.'); return; }
    if (kind === 'audio' && !file.type.startsWith('audio/')) { setError('Elige un archivo de audio con la voz de esta toma.'); return; }
    setShots((old) => old.map((shot, i) => {
      if (i !== index) return shot;
      if (kind === 'image' && shot.preview) URL.revokeObjectURL(shot.preview);
      return { ...shot, [kind]: file, ...(kind === 'image' ? { preview: URL.createObjectURL(file) } : {}) };
    }));
    clearVideo();
  }

  async function createVideo() {
    setError(''); setStatus(''); clearVideo();
    if (!script.trim()) { setError('Escribe el guion antes de generar el video.'); return; }
    const missingImage = shots.findIndex((shot) => !shot.image);
    if (missingImage >= 0) { setError(`Falta la foto de la toma ${missingImage + 1}.`); return; }
    const missingAudio = shots.findIndex((shot) => !shot.audio);
    if (missingAudio >= 0) { setError(`Error de audio: falta la voz de la toma ${missingAudio + 1}. No se generó ningún video.`); return; }

    setBusy(true);
    let context;
    let recorder;
    try {
      const parsed = scriptLines(script);
      if (parsed.length && parsed.length < count) throw new Error(`Error de audio: el guion solo tiene ${parsed.length} línea(s) con personaje y hacen falta ${count}, una por toma.`);
      const decoded = await Promise.all(shots.map(async (shot, index) => {
        const bytes = await shot.audio.arrayBuffer();
        const audioContext = new AudioContext();
        try {
          const buffer = await audioContext.decodeAudioData(bytes.slice(0));
          let peak = 0;
          for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
            const data = buffer.getChannelData(channel);
            const stride = Math.max(1, Math.floor(data.length / 50000));
            for (let i = 0; i < data.length; i += stride) peak = Math.max(peak, Math.abs(data[i]));
          }
          if (!buffer.duration || peak < 0.0001) throw new Error(`Error de audio: el archivo de la toma ${index + 1} está vacío o en silencio.`);
          return buffer;
        } finally { await audioContext.close(); }
      }));
      const loaded = await Promise.all(shots.map((shot) => new Promise((resolve, reject) => {
        const image = new Image(); image.onload = () => resolve(image); image.onerror = () => reject(new Error('No se pudo abrir una de las fotos.')); image.src = shot.preview;
      })));
      imagesRef.current = loaded;
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      const stream = canvas.captureStream(30);
      context = new AudioContext();
      const audioOut = context.createMediaStreamDestination();
      audioOut.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
      const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error('Este navegador no permite exportar video con audio. Prueba la última versión de Chrome, Edge o Firefox.');
      const chunks = [];
      recorder = new MediaRecorder(stream, { mimeType });
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      const finished = new Promise((resolve, reject) => { recorder.onstop = resolve; recorder.onerror = () => reject(new Error('Falló la grabación del video con audio.')); });
      const startAt = context.currentTime + 0.15;
      decoded.forEach((buffer, index) => {
        const source = context.createBufferSource(); source.buffer = buffer;
        const gain = context.createGain(); source.connect(gain); gain.connect(audioOut);
        source.start(startAt + index * SECONDS, 0, Math.min(buffer.duration, SECONDS));
      });
      const draw = (timestamp) => {
        const elapsed = Math.max(0, (timestamp - startedAt) / 1000);
        const index = Math.min(count - 1, Math.floor(elapsed / SECONDS));
        const image = loaded[index];
        ctx.fillStyle = '#101114'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        const scale = Math.min(canvas.width / image.width, canvas.height / image.height);
        const w = image.width * scale, h = image.height * scale;
        ctx.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
        if (elapsed < count * SECONDS && recorder.state === 'recording') requestAnimationFrame(draw);
      };
      await context.resume();
      const startedAt = performance.now();
      recorder.start(250);
      requestAnimationFrame(draw);
      setStatus(`Grabando ${count} tomas; cada voz empieza junto a su foto…`);
      await new Promise((resolve) => setTimeout(resolve, count * SECONDS * 1000));
      if (recorder.state === 'recording') recorder.stop();
      await finished;
      stream.getTracks().forEach((track) => track.stop());
      const blob = new Blob(chunks, { type: mimeType });
      if (!blob.size || !chunks.length || decoded.length !== count) throw new Error('Error de audio: el video generado no contiene audio válido. No se puede descargar.');
      setVideoUrl(URL.createObjectURL(blob));
      setStatus(`Video con ${count} tomas y audio sincronizado (${count * SECONDS} segundos).`);
    } catch (caught) {
      console.error(caught);
      setError(caught.message?.startsWith('Error de audio') ? caught.message : `Error de audio: ${caught.message || 'no se pudieron validar las voces'}. No se generó un video descargable.`);
      setStatus('');
    } finally {
      if (recorder?.state === 'recording') recorder.stop();
      if (context && context.state !== 'closed') await context.close();
      setBusy(false);
    }
  }

  const lines = scriptLines(script);
  return <main className="video-app">
    <style>{` .video-app{max-width:1000px;margin:auto;padding:36px 22px 70px;color:#f5f5f6;font-family:system-ui,sans-serif}.video-app h1{font-size:clamp(30px,5vw,52px);margin:12px 0}.video-app h2{margin:0 0 14px}.video-app p{color:#b8b8c2;line-height:1.55}.video-app .panel{background:#191a20;border:1px solid #30313b;border-radius:18px;padding:24px;margin:20px 0}.video-app .row{display:flex;gap:14px;align-items:center;flex-wrap:wrap}.video-app button,.video-app select,.video-app input,.video-app textarea{font:inherit}.video-app button,.video-app select{color:#fff;background:#282932;border:1px solid #444653;border-radius:10px;padding:10px 14px}.video-app button{cursor:pointer}.video-app button:disabled{opacity:.55;cursor:wait}.video-app textarea{width:100%;min-height:145px;background:#111217;color:#fff;border:1px solid #41424b;border-radius:10px;padding:14px}.video-app .shots{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:14px}.video-app .shot{padding:14px;border:1px solid #383943;border-radius:13px;background:#131419}.video-app .shot img{width:100%;height:145px;object-fit:contain;background:#090a0d;border-radius:8px}.video-app label{display:block;margin:10px 0 6px;font-weight:600}.video-app input[type=file]{width:100%;font-size:13px}.video-app .error{color:#ff8585}.video-app .status{color:#a7e8ba}.video-app a{color:#c6a9ff}.video-app video{width:min(100%,700px);display:block;margin:18px 0}.video-app small{color:#aaa}`}</style>
    <header><small>PAUTA VIDEO SHOT · 5 SEGUNDOS POR TOMA</small><h1>Tu guion y tus fotos, en un solo video.</h1><p>Elige 2, 3 o 6 fotos. Añade el audio hablado correspondiente a cada toma; el audio se inicia al mismo tiempo que aparece su imagen.</p></header>
    <section className="panel"><h2>1 · Guion</h2><textarea value={script} onChange={(e) => { setScript(e.target.value); clearVideo(); }} maxLength={3000} placeholder={'RUBEN: ...\nLUISA: ...\nALVARO: ...\nPLATANO: ...'} /><p>Personajes: {VOICES.map((voice) => `${voice} (${VOICE_NAMES[voice]})`).join(' · ')}</p>{lines.length > 0 && <small>{lines.length} línea(s) identificadas con personaje.</small>}</section>
    <section className="panel"><div className="row"><h2>2 · Tomas</h2><label htmlFor="shot-count">Cantidad:</label><select id="shot-count" value={count} disabled={busy} onChange={(e) => updateCount(e.target.value)}>{ALLOWED_COUNTS.map((n) => <option key={n} value={n}>{n} tomas · {n * SECONDS} s</option>)}</select></div><p>Sube una foto y un archivo de voz hablado para cada toma. Los archivos de voz pueden durar hasta 5 segundos; se reproducen desde el comienzo de su foto.</p><div className="shots">{shots.map((shot, index) => <article className="shot" key={shot.id}><h3>Toma {index + 1} · 5 segundos</h3>{shot.preview ? <img src={shot.preview} alt={`Foto de la toma ${index + 1}`} /> : <p>Foto pendiente</p>}<label htmlFor={`image-${index}`}>Foto</label><input id={`image-${index}`} type="file" accept="image/*" disabled={busy} onChange={(e) => setFile(index, 'image', e.target.files?.[0])} /><label htmlFor={`audio-${index}`}>Voz · {lines[index] ? `${lines[index].voice} (${VOICE_NAMES[lines[index].voice] || 'personaje'})` : 'asigna el audio del personaje'}</label><input id={`audio-${index}`} type="file" accept="audio/*" disabled={busy} onChange={(e) => setFile(index, 'audio', e.target.files?.[0])} />{shot.audio && <small>Audio seleccionado: {shot.audio.name}</small>}</article>)}</div></section>
    <section className="panel"><h2>3 · Exportar</h2><p>El video solo se habilita para descargar cuando cada toma tiene una foto y una pista de audio no vacía.</p><button type="button" disabled={busy} onClick={createVideo}>{busy ? 'Generando video con audio…' : 'Generar video'}</button>{status && <p className="status" role="status">{status}</p>}{error && <p className="error" role="alert">{error}</p>}{videoUrl && <><video src={videoUrl} controls playsInline /><a href={videoUrl} download={`pauta-${count}-tomas-con-audio.webm`}>Descargar video con audio</a></>}</section>
    <canvas ref={canvasRef} width="1280" height="720" style={{ display: 'none' }} />
  </main>;
}

export default App;

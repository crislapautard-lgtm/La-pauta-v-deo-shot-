import { useEffect, useRef, useState } from 'react';

const SECONDS = 5;
const ALLOWED_COUNTS = [2, 3, 6];
const VOICES = {
  RUBEN: { label: 'Voz grave', pitch: 0.6, rate: 0.95, color: '#ff9a42' },
  LUISA: { label: 'Voz aguda', pitch: 1.6, rate: 1.05, color: '#ff6f9c' },
  ALVARO: { label: 'Voz suave', pitch: 0.9, rate: 0.95, color: '#83d67a' },
  PLATANO: { label: 'Voz media-baja', pitch: 0.8, rate: 1, color: '#ffd45c' },
};

const emptyShots = (count) => Array.from({ length: count }, (_, i) => ({ id: i + 1, image: null, preview: '' }));

function scriptLines(script) {
  const regex = /^\s*(?:TOMA\s*\d+\s*)?\[?\s*(RUB[EÉ]N|LU[IÍ]SA|[ÁA]LVARO|PL[AÁ]TANO)\s*\]?\s*:\s*(.+)$/gim;
  return [...script.matchAll(regex)].map((match) => ({
    voice: match[1].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase(),
    text: match[2].trim(),
  }));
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
  const fileRefs = useRef([]);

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
    setShots((old) => {
      old.forEach((shot) => shot.preview && URL.revokeObjectURL(shot.preview));
      return emptyShots(next);
    });
    setCount(next);
    clearVideo();
  }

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
    const lines = scriptLines(script);
    if (lines.length !== count) {
      setError(`Escribe exactamente ${count} líneas de diálogo, una por toma, con el personaje al inicio (por ejemplo: RUBEN: Hola).`);
      return;
    }
    const missingImage = shots.findIndex((shot) => !shot.image);
    if (missingImage >= 0) { setError(`Falta la foto de la toma ${missingImage + 1}.`); return; }
    if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
      setError('Este navegador no tiene síntesis de voz. Prueba Chrome, Edge o Safari actualizado.');
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setError('Este navegador no permite capturar el audio de la pestaña. Prueba Chrome o Edge en un ordenador.');
      return;
    }

    setBusy(true);
    let capture;
    let recorder;
    let frameId;
    try {
      // A browser does not expose SpeechSynthesis as a Web Audio source. Ask the
      // user to share this browser tab with its tab-audio option enabled so the
      // synthesized speech can be included in the exported recording.
      capture = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      if (!capture.getAudioTracks().some((track) => track.readyState === 'live' && track.enabled)) {
        throw new Error('No se compartió audio. Vuelve a generar y elige esta pestaña con “Compartir audio de la pestaña” activado.');
      }

      const loaded = await Promise.all(shots.map((shot) => new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error(`No se pudo abrir la foto de la toma ${shot.id}.`));
        image.src = shot.preview;
      })));
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      const videoStream = canvas.captureStream(30);
      const stream = new MediaStream([...videoStream.getVideoTracks(), ...capture.getAudioTracks()]);
      const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error('Este navegador no permite exportar video con audio. Prueba Chrome o Edge actualizado.');

      let currentShot = 0;
      const draw = () => {
        const image = loaded[currentShot];
        ctx.fillStyle = '#111014';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const scale = Math.max(canvas.width / image.width, canvas.height / image.height);
        const width = image.width * scale;
        const height = image.height * scale;
        ctx.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
        ctx.fillStyle = 'rgba(16, 15, 20, .72)';
        ctx.fillRect(0, canvas.height - 132, canvas.width, 132);
        ctx.fillStyle = VOICES[lines[currentShot].voice].color;
        ctx.font = '700 30px system-ui, sans-serif';
        ctx.fillText(lines[currentShot].voice, 48, canvas.height - 80);
        ctx.fillStyle = '#fff';
        ctx.font = '24px system-ui, sans-serif';
        const caption = lines[currentShot].text;
        ctx.fillText(caption.length > 78 ? `${caption.slice(0, 75)}…` : caption, 48, canvas.height - 38);
        if (recorder?.state === 'recording') frameId = requestAnimationFrame(draw);
      };

      const chunks = [];
      recorder = new MediaRecorder(stream, { mimeType });
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      const finished = new Promise((resolve, reject) => {
        recorder.onstop = resolve;
        recorder.onerror = () => reject(new Error('Falló la grabación del video con audio.'));
      });
      window.speechSynthesis.cancel();
      recorder.start(250);
      draw();
      setStatus(`Grabando ${count} tomas con voces sintéticas. Mantén seleccionada esta pestaña y comparte su audio.`);

      for (let index = 0; index < count; index += 1) {
        currentShot = index;
        const utterance = new SpeechSynthesisUtterance(lines[index].text);
        utterance.lang = 'es-ES';
        utterance.pitch = VOICES[lines[index].voice].pitch;
        utterance.rate = VOICES[lines[index].voice].rate;
        window.speechSynthesis.speak(utterance);
        await new Promise((resolve) => window.setTimeout(resolve, SECONDS * 1000));
        // Bound each take to its own five-second slot and prevent overlap.
        window.speechSynthesis.cancel();
      }

      if (recorder.state === 'recording') recorder.stop();
      await finished;
      cancelAnimationFrame(frameId);
      stream.getTracks().forEach((track) => track.stop());
      capture.getTracks().forEach((track) => track.stop());
      const blob = new Blob(chunks, { type: mimeType });
      if (!blob.size || !chunks.length) throw new Error('No se pudo crear el archivo de video con audio.');
      setVideoUrl(URL.createObjectURL(blob));
      setStatus(`Video listo: ${count} tomas, ${count * SECONDS} segundos, con audio capturado.`);
    } catch (caught) {
      console.error(caught);
      window.speechSynthesis?.cancel();
      if (recorder?.state === 'recording') recorder.stop();
      if (capture) capture.getTracks().forEach((track) => track.stop());
      setError(caught.message || 'No se pudo generar el video.');
      setStatus('');
    } finally {
      if (frameId) cancelAnimationFrame(frameId);
      setBusy(false);
    }
  }

  const lines = scriptLines(script);
  return <main className="video-app">
    <style>{`
      @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800&family=Space+Grotesk:wght@500;600;700&display=swap');
      *{box-sizing:border-box}.video-app{--ink:#f7f4f2;--muted:#a9a2a3;min-height:100vh;padding:28px 20px 72px;color:var(--ink);font-family:'DM Sans',system-ui,sans-serif;background:radial-gradient(ellipse at 12% 0%,rgba(255,136,54,.18),transparent 33%),radial-gradient(ellipse at 90% 18%,rgba(238,76,133,.14),transparent 30%),#111014}.shell{width:min(920px,100%);margin:0 auto}.brand{display:flex;align-items:center;gap:12px;margin:8px 0 42px}.brand-mark{display:grid;place-items:center;width:48px;height:48px;border-radius:16px;background:linear-gradient(140deg,#ff982e,#f34883);font-size:23px;box-shadow:0 10px 30px #f3488340}.brand-name{font-family:'Space Grotesk',sans-serif;font-size:19px;font-weight:700;letter-spacing:-.7px}.brand-name span{display:block;color:#a9a2a3;font-family:'DM Sans',sans-serif;font-size:11px;font-weight:600;letter-spacing:2px;text-transform:uppercase}.hero{max-width:720px;margin-bottom:32px}.eyebrow{color:#ffb36b;font-size:11px;font-weight:800;letter-spacing:2px;text-transform:uppercase}.hero h1{margin:12px 0;font-family:'Space Grotesk',sans-serif;font-size:clamp(34px,7vw,62px);line-height:1.04;letter-spacing:-2.7px}.hero h1 em{font-style:normal;background:linear-gradient(95deg,#ffae49,#ff6390);-webkit-background-clip:text;background-clip:text;color:transparent}.hero p,.hint{color:var(--muted);font-size:14px;line-height:1.65}.panel{margin:18px 0;padding:24px;border:1px solid #ffffff12;border-radius:23px;background:linear-gradient(145deg,#211f24ed,#19171b);box-shadow:0 16px 45px #00000020}.panel-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:17px}.panel h2{margin:0;font-size:17px;font-weight:800;letter-spacing:-.3px}.step{display:flex;align-items:center;gap:10px}.step-number{display:grid;place-items:center;width:30px;height:30px;border-radius:10px;background:#ffffff0b;color:#ffae64;font-size:13px;font-weight:800}textarea{width:100%;min-height:150px;resize:vertical;border:1px solid #ffffff16;border-radius:15px;padding:16px;background:#111014;color:#fff;font:500 14px/1.7 'DM Sans',sans-serif;outline:none}textarea:focus{border-color:#ff8b61}textarea::placeholder{color:#777176}label{color:#bab4b7;font-size:13px;font-weight:600}select{border:1px solid #ffffff20;border-radius:12px;padding:10px 34px 10px 13px;background:#171519;color:#fff;font:700 13px 'DM Sans',sans-serif}.shots{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:15px}.shot-card{overflow:hidden;border:1px solid #ffffff13;border-radius:18px;background:#151317}.shot-image{position:relative;display:grid;place-items:center;aspect-ratio:4/4.5;background:linear-gradient(145deg,#29252a,#171519);cursor:pointer}.shot-image img{width:100%;height:100%;position:absolute;inset:0;object-fit:cover}.image-placeholder{text-align:center;color:#aaa2a5;padding:16px}.image-placeholder span{display:block;margin-bottom:8px;font-size:28px}.image-placeholder b{display:block;color:#e8e2e2;font-size:12px}.shot-number{position:absolute;top:10px;left:10px;z-index:1;border:1px solid #ffffff30;border-radius:30px;padding:5px 9px;background:#171519ce;font-size:10px;font-weight:800;letter-spacing:.7px}.shot-content{padding:13px}.voice-badge{display:inline-flex;align-items:center;gap:6px;border-radius:20px;padding:5px 8px;background:#ffffff0c;font-size:10px;font-weight:800;letter-spacing:.4px}.voice-dot{width:7px;height:7px;border-radius:50%}.shot-content p{display:-webkit-box;overflow:hidden;margin:10px 0 1px;color:#c5bec1;font-size:12px;line-height:1.5;-webkit-line-clamp:3;-webkit-box-orient:vertical}.empty-line{color:#756e72!important;font-style:italic}.voice-guide{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}.voice-guide span{border:1px solid #ffffff12;border-radius:30px;padding:7px 10px;color:#c5bec1;font-size:11px}.voice-guide b{color:#fff}.export-note{margin:0 0 18px;color:var(--muted);font-size:13px;line-height:1.65}.generate{width:100%;min-height:62px;border:0;border-radius:17px;background:linear-gradient(100deg,#ff9d37,#ed4b88);color:white;font:800 16px 'DM Sans',sans-serif;letter-spacing:.5px;cursor:pointer;box-shadow:0 12px 36px #f064673d;transition:transform .18s,filter .18s}.generate:hover:not(:disabled){transform:translateY(-2px);filter:saturate(1.15)}.generate:disabled{opacity:.55;cursor:wait}.error,.status{margin:15px 0 0;padding:13px 15px;border-radius:12px;font-size:13px;line-height:1.5}.error{border:1px solid #ff69754d;background:#ff697512;color:#ffadb4}.status{border:1px solid #81d69440;background:#81d6940d;color:#b9efc3}.share-tip{margin-top:13px;color:#a9a2a3;font-size:11px;line-height:1.6}.download{display:inline-flex;justify-content:center;align-items:center;width:100%;margin-top:14px;border:1px solid #ffffff24;border-radius:14px;padding:14px;color:#fff;text-decoration:none;font-size:14px;font-weight:700}.video-preview{width:100%;margin-top:14px;border-radius:14px;background:#000}.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}canvas{display:none}@media(max-width:640px){.video-app{padding:20px 14px 48px}.brand{margin:3px 0 34px}.hero{margin-bottom:24px}.hero h1{letter-spacing:-1.7px}.panel{padding:18px 14px;border-radius:19px}.shots{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.shot-image{aspect-ratio:1/1.12}.shot-content{padding:10px}.shot-content p{font-size:11px}.panel-head{align-items:flex-start}.voice-guide{gap:6px}.voice-guide span{font-size:10px;padding:6px 8px}}
    `}</style>
    <div className="shell">
      <header className="brand"><div className="brand-mark" aria-hidden="true">🍊</div><div className="brand-name">LA PAUTA<span>Produciendo</span></div></header>
      <section className="hero"><div className="eyebrow">Tu idea, toma por toma</div><h1>Guion, fotos y voces.<br/><em>Todo en un video.</em></h1><p>Crea piezas verticales con voces sintéticas en español, sincronizadas en tomas de cinco segundos.</p></section>

      <section className="panel">
        <div className="panel-head"><div className="step"><span className="step-number">01</span><h2>Tu guion</h2></div></div>
        <textarea aria-label="Guion" value={script} onChange={(event) => { setScript(event.target.value); clearVideo(); }} maxLength={3000} placeholder={'RUBEN: Hoy tenemos una idea increíble.\nLUISA: ¡Y la vamos a producir!\nALVARO: Paso a paso, con mucho cuidado.'}/>
        <p className="hint">Una línea por toma. Escribe el personaje al comienzo de cada línea; su voz se asigna automáticamente.</p>
        <div className="voice-guide"><span><b>RUBEN</b> · grave</span><span><b>LUISA</b> · aguda</span><span><b>ALVARO</b> · suave</span><span><b>PLATANO</b> · media-baja</span></div>
      </section>

      <section className="panel">
        <div className="panel-head"><div className="step"><span className="step-number">02</span><h2>Tus tomas</h2></div><label htmlFor="shot-count">Tomas&nbsp; <select id="shot-count" value={count} disabled={busy} onChange={(event) => updateCount(event.target.value)}>{ALLOWED_COUNTS.map((number) => <option key={number} value={number}>{number}</option>)}</select></label></div>
        <div className="shots">{shots.map((shot, index) => {
          const line = lines[index];
          const voice = line ? VOICES[line.voice] : null;
          return <article className="shot-card" key={shot.id}>
            <label className="shot-image" htmlFor={`image-${index}`}><span className="shot-number">TOMA {String(index + 1).padStart(2, '0')}</span>{shot.preview ? <img src={shot.preview} alt={`Foto para la toma ${index + 1}`}/> : <span className="image-placeholder"><span aria-hidden="true">＋</span><b>Añadir foto</b></span>}</label>
            <input ref={(element) => { fileRefs.current[index] = element; }} className="sr-only" id={`image-${index}`} type="file" accept="image/*" disabled={busy} onChange={(event) => setImage(index, event.target.files?.[0])}/>
            <div className="shot-content">{line && voice ? <span className="voice-badge"><i className="voice-dot" style={{ background: voice.color }}/> {line.voice}</span> : <span className="voice-badge">VOZ POR ASIGNAR</span>}<p className={line ? '' : 'empty-line'}>{line?.text || 'El diálogo de esta toma aparecerá aquí.'}</p></div>
          </article>;
        })}</div>
      </section>

      <section className="panel">
        <div className="panel-head"><div className="step"><span className="step-number">03</span><h2>Genera tu video</h2></div></div>
        <p className="export-note">Formato vertical 9:16 · 5 segundos por toma · voz sintética en cada escena. No se suben audios.</p>
        <button className="generate" type="button" disabled={busy} onClick={createVideo}>{busy ? 'GENERANDO TUS TOMAS…' : '✦  GENERAR VIDEO'}</button>
        <p className="share-tip">Para incluir las voces en el archivo, cuando el navegador lo pida selecciona esta pestaña y activa «Compartir audio de la pestaña». Sin ese permiso no se descarga un video silencioso.</p>
        {error && <p className="error" role="alert">{error}</p>}
        {status && <p className="status" role="status">{status}</p>}
        {videoUrl && <><video className="video-preview" controls src={videoUrl}/><a className="download" href={videoUrl} download="la-pauta-video.webm">Descargar video con audio</a></>}
      </section>
      <canvas ref={canvasRef} width="720" height="1280" />
    </div>
  </main>;
}

export default App;

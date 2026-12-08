import { useEffect, useMemo, useRef, useState } from 'react';
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { toBlobURL } from '@ffmpeg/util';
import {
  Check, Clapperboard, Copy, Download, FileText, ImagePlus, LoaderCircle,
  Play, RotateCcw, Sparkles, Upload, X,
} from 'lucide-react';

const SHOT_COUNT = 6;
const SHOT_SECONDS = 5;
const CORE_VERSION = '0.12.10';
const MAX_IMAGE_SIZE = 20 * 1024 * 1024;
const shotsInfo = [
  'Apertura', 'Presentación', 'Detalle', 'Desarrollo', 'Momento clave', 'Cierre',
];

function formatSize(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function safeExtension(name) {
  const extension = name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '');
  return extension || 'jpg';
}

export default function App() {
  const [script, setScript] = useState('');
  const [shots, setShots] = useState(() => Array.from({ length: SHOT_COUNT }, (_, index) => ({
    id: index + 1,
    image: null,
    preview: '',
  })));
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const ffmpegRef = useRef(null);
  const fileInputs = useRef([]);
  const uploadedCount = useMemo(() => shots.filter((shot) => shot.image).length, [shots]);
  const canCreate = script.trim().length > 0 && uploadedCount === SHOT_COUNT;

  useEffect(() => () => {
    shots.forEach((shot) => shot.preview && URL.revokeObjectURL(shot.preview));
    if (videoUrl) URL.revokeObjectURL(videoUrl);
  // Object URLs are released when the page unmounts.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function selectImage(id, file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Elige un archivo de imagen (JPG, PNG o WebP).');
      return;
    }
    if (file.size > MAX_IMAGE_SIZE) {
      setError('La imagen debe pesar menos de 20 MB.');
      return;
    }
    setError('');
    setStatus('');
    setVideoUrl((old) => { if (old) URL.revokeObjectURL(old); return ''; });
    setShots((current) => current.map((shot) => {
      if (shot.id !== id) return shot;
      if (shot.preview) URL.revokeObjectURL(shot.preview);
      return { ...shot, image: file, preview: URL.createObjectURL(file) };
    }));
  }

  function removeImage(id) {
    setShots((current) => current.map((shot) => {
      if (shot.id !== id) return shot;
      if (shot.preview) URL.revokeObjectURL(shot.preview);
      return { ...shot, image: null, preview: '' };
    }));
    setVideoUrl((old) => { if (old) URL.revokeObjectURL(old); return ''; });
  }

  function resetProject() {
    shots.forEach((shot) => shot.preview && URL.revokeObjectURL(shot.preview));
    setShots(Array.from({ length: SHOT_COUNT }, (_, index) => ({ id: index + 1, image: null, preview: '' })));
    setScript('');
    setError('');
    setStatus('');
    setProgress(0);
    setVideoUrl((old) => { if (old) URL.revokeObjectURL(old); return ''; });
  }

  async function copyScript() {
    try {
      await navigator.clipboard.writeText(script);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setError('No se pudo copiar el guion. Selecciónalo y cópialo manualmente.');
    }
  }

  async function getFFmpeg() {
    if (ffmpegRef.current) return ffmpegRef.current;
    const ffmpeg = new FFmpeg();
    ffmpeg.on('progress', ({ progress: value }) => setProgress(Math.min(98, Math.round(value * 100))));
    setStatus('Preparando el editor de video en tu navegador…');
    const base = `https://unpkg.com/@ffmpeg/core@${CORE_VERSION}/dist/umd`;
    await ffmpeg.load({
      coreURL: await toBlobURL(`${base}/ffmpeg-core.js`, 'text/javascript'),
      wasmURL: await toBlobURL(`${base}/ffmpeg-core.wasm`, 'application/wasm'),
    });
    ffmpegRef.current = ffmpeg;
    return ffmpeg;
  }

  async function createVideo() {
    if (!canCreate) {
      setError('Escribe el guion y carga una imagen para cada una de las seis tomas.');
      return;
    }
    setBusy(true);
    setError('');
    setProgress(0);
    setVideoUrl((old) => { if (old) URL.revokeObjectURL(old); return ''; });
    try {
      const ffmpeg = await getFFmpeg();
      const concatList = [];
      for (let index = 0; index < shots.length; index += 1) {
        const shot = shots[index];
        const input = `still-${index + 1}.${safeExtension(shot.image.name)}`;
        const output = `scene-${index + 1}.mp4`;
        setStatus(`Creando movimiento para la toma ${index + 1} de ${SHOT_COUNT}…`);
        await ffmpeg.writeFile(input, new Uint8Array(await shot.image.arrayBuffer()));
        await ffmpeg.exec([
          '-loop', '1', '-framerate', '30', '-i', input,
          '-vf', "scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,setsar=1,zoompan=z='min(zoom+0.0007,1.1)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=150:s=1280x720:fps=30,format=yuv420p",
          '-t', String(SHOT_SECONDS), '-r', '30', '-an', '-c:v', 'libx264',
          '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', output,
        ]);
        concatList.push(`file '${output}'`);
        setProgress(Math.round(((index + 1) / SHOT_COUNT) * 80));
      }
      await ffmpeg.writeFile('scenes.txt', new TextEncoder().encode(concatList.join('\n')));
      setStatus('Uniendo las seis tomas en un solo video de 30 segundos…');
      await ffmpeg.exec([
        '-f', 'concat', '-safe', '0', '-i', 'scenes.txt', '-c', 'copy',
        '-movflags', '+faststart', 'historia-30-segundos.mp4',
      ]);
      const result = await ffmpeg.readFile('historia-30-segundos.mp4');
      const blob = new Blob([result.buffer], { type: 'video/mp4' });
      setVideoUrl(URL.createObjectURL(blob));
      setProgress(100);
      setStatus('¡Tu video de 30 segundos está listo para descargar!');
    } catch (caught) {
      console.error(caught);
      setError('No se pudo generar el video. Prueba con imágenes JPG o PNG más pequeñas y vuelve a intentarlo.');
      setStatus('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="app-shell" id="inicio">
      <header className="topbar">
        <a className="brand" href="#inicio" aria-label="Pauta Video Shot, inicio">
          <span className="brand-icon"><Clapperboard size={19} /></span>
          <span>pauta<span className="brand-light">video</span><b>shot</b></span>
        </a>
        <a className="top-link" href="#flujo">Cómo funciona</a>
      </header>

      <section className="hero">
        <div className="eyebrow"><span className="live-dot" /> TU ESTUDIO DE VIDEO</div>
        <h1>Tu guion y tus imágenes.<br /><span>Una historia de 30 segundos.</span></h1>
        <p className="hero-copy">Escribe el guion, sube seis imágenes y crea un video con movimiento automático. Cada imagen se convierte en una toma de 5 segundos.</p>
        <div className="timeline" aria-label="Seis tomas de cinco segundos, treinta segundos en total">
          {shots.map((shot, index) => <div className={`timeline-shot ${shot.image ? 'is-ready' : ''}`} key={shot.id}><span>{String(index + 1).padStart(2, '0')}</span><i /></div>)}
          <span className="timeline-total">00:30</span>
        </div>
        <div className="timeline-labels"><span>6 tomas · 5 segundos cada una</span><span>{uploadedCount}/6 imágenes</span></div>
      </section>

      <section className="editor-grid">
        <section className="script-card">
          <div className="card-heading">
            <div className="heading-icon"><FileText size={18} /></div>
            <div><div className="eyebrow muted">PASO 1</div><h2>Escribe tu guion</h2></div>
          </div>
          <label className="field-label" htmlFor="script">¿Qué quieres contar?</label>
          <textarea id="script" className="script-input" value={script} onChange={(event) => setScript(event.target.value)} placeholder="Escribe aquí tu historia, idea o guion. Por ejemplo: Una pequeña cafetería abre al amanecer; el aroma del café recibe a sus primeros clientes…" maxLength={3000} />
          <div className="script-footer"><span>Tu guion orienta la secuencia de imágenes.</span><span>{script.length}/3000</span></div>
          <button type="button" className="text-button" onClick={copyScript} disabled={!script.trim()}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'Guion copiado' : 'Copiar guion'}</button>
        </section>

        <section className="shots-section">
          <div className="section-heading">
            <div><div className="eyebrow muted">PASO 2</div><h2>Añade tus imágenes</h2></div>
            <span className="duration-pill">30 s en total</span>
          </div>
          <p className="section-intro">Una imagen por toma. Añadiremos un movimiento cinematográfico suave automáticamente.</p>
          <div className="shot-grid">
            {shots.map((shot, index) => (
              <article className={`image-card ${shot.image ? 'has-image' : ''}`} key={shot.id}>
                <div className="image-preview">
                  {shot.preview ? <img src={shot.preview} alt={`Vista previa de la imagen para ${shotsInfo[index]}`} /> : <div className="image-placeholder"><ImagePlus size={25} /><span>Sube una imagen</span></div>}
                  <span className="shot-badge">0{index + 1} · 5 s</span>
                  {shot.image && <button className="remove-image" type="button" aria-label={`Quitar imagen de la toma ${index + 1}`} onClick={() => removeImage(shot.id)}><X size={15} /></button>}
                </div>
                <div className="image-meta"><div><b>{shotsInfo[index]}</b><span>{shot.image ? `${shot.image.name} · ${formatSize(shot.image.size)}` : 'Toma de 5 segundos'}</span></div>
                  <input ref={(element) => { fileInputs.current[index] = element; }} className="visually-hidden" type="file" accept="image/*" onChange={(event) => { selectImage(shot.id, event.target.files?.[0]); event.target.value = ''; }} />
                  <button type="button" className={`upload-button ${shot.image ? 'uploaded' : ''}`} onClick={() => fileInputs.current[index]?.click()}>{shot.image ? <><Check size={14} /> Cambiar</> : <><Upload size={14} /> Subir</>}</button>
                </div>
              </article>
            ))}
          </div>
        </section>
      </section>

      <section className="export-card">
        <div className="export-copy"><div className="export-icon"><Sparkles size={21} /></div><div><h2>Genera tu video completo</h2><p>Movimiento automático · 6 tomas · un MP4 de 30 segundos</p></div></div>
        <button type="button" className="create-button" onClick={createVideo} disabled={busy || !canCreate}>
          {busy ? <><LoaderCircle className="spin" size={18} /> Generando…</> : <><Play size={17} /> Generar video</>}
        </button>
        <button type="button" className="reset-button" onClick={resetProject} disabled={busy}><RotateCcw size={15} /> Empezar de nuevo</button>
        {busy && <div className="progress-wrap"><div className="progress-label"><span>{status}</span><b>{progress}%</b></div><div className="progress-track"><i style={{ width: `${progress}%` }} /></div></div>}
        {!busy && status && <p className="success-message" role="status">{status}</p>}
        {error && <p className="error-message" role="alert">{error}</p>}
        {videoUrl && <div className="result"><video src={videoUrl} controls playsInline /><a className="download-button" href={videoUrl} download="mi-video-30-segundos.mp4"><Download size={17} /> Descargar video MP4 (30 s)</a></div>}
        <p className="privacy-note">Las imágenes y el video se procesan en tu navegador; no se envían a un servidor. El guion se usa como referencia para ordenar la historia, pero el video generado es una secuencia animada de tus imágenes, sin voz ni texto superpuesto.</p>
      </section>

      <section className="how-section" id="flujo">
        <div className="eyebrow muted">SENCILLO DE PRINCIPIO A FIN</div><h2>De tu guion a un solo video</h2>
        <div className="steps"><div><b>01</b><h3>Escribe el guion</h3><p>Define la historia que quieres contar.</p></div><div><b>02</b><h3>Sube seis imágenes</h3><p>Una para cada toma de cinco segundos.</p></div><div><b>03</b><h3>Genera y descarga</h3><p>Unimos las tomas con movimiento en un MP4 de 30 segundos.</p></div></div>
      </section>
      <footer><span className="brand"><span className="brand-icon"><Clapperboard size={15} /></span> pauta<span className="brand-light">video</span><b>shot</b></span><span>Tu idea merece pantalla.</span></footer>
    </main>
  );
}

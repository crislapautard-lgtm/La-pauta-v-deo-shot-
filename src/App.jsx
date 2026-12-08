import { useEffect, useMemo, useRef, useState } from 'react';
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { toBlobURL } from '@ffmpeg/util';
import { Film, Clapperboard, Download, Upload, Copy, Check, LoaderCircle, Sparkles, Play, Trash2, CircleHelp } from 'lucide-react';

const SHOT_COUNT = 6;
const SHOT_SECONDS = 5;
const CORE_VERSION = '0.12.10';

const starterShots = [
  'Plano de apertura: presenta el lugar y el ambiente de la historia.',
  'Acércate al protagonista; muestra qué está haciendo.',
  'Un detalle importante revela algo nuevo de la historia.',
  'La acción avanza y cambia el ritmo o la emoción.',
  'El momento más memorable: una reacción, sorpresa o gesto.',
  'Cierre visual que deja una sensación y completa la historia.',
];

function makeShots(idea) {
  const subject = idea.trim() || 'la idea principal del video';
  return starterShots.map((direction, index) => ({
    id: index + 1,
    prompt: `Video cinematográfico, toma ${index + 1} de 6 (5 segundos). Tema: ${subject}. ${direction} Mantén continuidad visual entre tomas, mismo protagonista, vestuario, iluminación y estilo. Movimiento de cámara fluido, composición cuidada, sin texto ni subtítulos.`,
    file: null,
    preview: '',
  }));
}

function formatSize(bytes) {
  if (!bytes) return '';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function App() {
  const [idea, setIdea] = useState('');
  const [shots, setShots] = useState(() => makeShots(''));
  const [copied, setCopied] = useState(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const ffmpegRef = useRef(null);
  const fileInputs = useRef([]);

  useEffect(() => () => {
    shots.forEach((shot) => shot.preview && URL.revokeObjectURL(shot.preview));
    if (videoUrl) URL.revokeObjectURL(videoUrl);
  // URLs are released when the component unmounts.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const uploadedCount = useMemo(() => shots.filter((shot) => shot.file).length, [shots]);

  function updateIdea(value) {
    setIdea(value);
    setShots((current) => current.map((shot, index) => ({
      ...shot,
      prompt: makeShots(value)[index].prompt,
    })));
  }

  function updatePrompt(id, prompt) {
    setShots((current) => current.map((shot) => shot.id === id ? { ...shot, prompt } : shot));
  }

  function selectFile(id, file) {
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      setError('Selecciona un archivo de video válido.');
      return;
    }
    setError('');
    setVideoUrl((old) => { if (old) URL.revokeObjectURL(old); return ''; });
    setShots((current) => current.map((shot) => {
      if (shot.id !== id) return shot;
      if (shot.preview) URL.revokeObjectURL(shot.preview);
      return { ...shot, file, preview: URL.createObjectURL(file) };
    }));
  }

  function removeFile(id) {
    setShots((current) => current.map((shot) => {
      if (shot.id !== id) return shot;
      if (shot.preview) URL.revokeObjectURL(shot.preview);
      return { ...shot, file: null, preview: '' };
    }));
    setVideoUrl((old) => { if (old) URL.revokeObjectURL(old); return ''; });
  }

  async function copyPrompt(shot) {
    try {
      await navigator.clipboard.writeText(shot.prompt);
      setCopied(shot.id);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      setError('No se pudo copiar. Selecciona y copia el texto manualmente.');
    }
  }

  async function getFFmpeg() {
    if (ffmpegRef.current) return ffmpegRef.current;
    const ffmpeg = new FFmpeg();
    ffmpeg.on('progress', ({ progress: value }) => setProgress(Math.min(99, Math.round(value * 100))));
    ffmpeg.on('log', ({ message }) => {
      if (message.includes('frame=')) setStatus('Procesando y uniendo los clips…');
    });
    setStatus('Preparando el editor de video (solo la primera vez)…');
    const base = `https://unpkg.com/@ffmpeg/core@${CORE_VERSION}/dist/umd`;
    await ffmpeg.load({
      coreURL: await toBlobURL(`${base}/ffmpeg-core.js`, 'text/javascript'),
      wasmURL: await toBlobURL(`${base}/ffmpeg-core.wasm`, 'application/wasm'),
    });
    ffmpegRef.current = ffmpeg;
    return ffmpeg;
  }

  async function createVideo() {
    if (uploadedCount !== SHOT_COUNT) {
      setError('Carga un clip de video para cada una de las seis tomas antes de exportar.');
      return;
    }
    setBusy(true);
    setError('');
    setProgress(0);
    setStatus('Iniciando…');
    try {
      const ffmpeg = await getFFmpeg();
      const concatList = [];
      for (let index = 0; index < shots.length; index += 1) {
        const shot = shots[index];
        const input = `input-${index + 1}.${shot.file.name.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '') || 'mp4'}`;
        const output = `shot-${index + 1}.mp4`;
        setStatus(`Preparando toma ${index + 1} de ${SHOT_COUNT}…`);
        await ffmpeg.writeFile(input, new Uint8Array(await shot.file.arrayBuffer()));
        await ffmpeg.exec([
          '-i', input,
          '-t', String(SHOT_SECONDS),
          '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30',
          '-an', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
          '-movflags', '+faststart', output,
        ]);
        concatList.push(`file '${output}'`);
        setProgress(Math.round(((index + 1) / SHOT_COUNT) * 80));
      }
      await ffmpeg.writeFile('clips.txt', new TextEncoder().encode(concatList.join('\n')));
      setStatus('Uniendo las seis tomas…');
      await ffmpeg.exec(['-f', 'concat', '-safe', '0', '-i', 'clips.txt', '-c', 'copy', '-movflags', '+faststart', 'pauta-video-shot.mp4']);
      const result = await ffmpeg.readFile('pauta-video-shot.mp4');
      const blob = new Blob([result.buffer], { type: 'video/mp4' });
      setVideoUrl((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(blob); });
      setProgress(100);
      setStatus('¡Tu video está listo!');
    } catch (caught) {
      console.error(caught);
      setError('No se pudo procesar el video. Prueba con clips MP4 más pequeños y vuelve a intentarlo.');
      setStatus('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#inicio" aria-label="Pauta Video Shot, inicio">
          <span className="brand-icon"><Clapperboard size={20} /></span>
          <span>pauta<span className="brand-light">video</span><b>shot</b></span>
        </a>
        <a className="top-link" href="#como-funciona"><CircleHelp size={16} /> Cómo funciona</a>
      </header>

      <section className="hero" id="inicio">
        <div className="eyebrow"><span className="live-dot" /> TU ESTUDIO DE VIDEO CON IA</div>
        <h1>Una gran historia.<br /><span>Seis tomas. 30 segundos.</span></h1>
        <p className="hero-copy">Convierte tu idea en una pauta lista para generar. Crea cada clip de 5 segundos con tu herramienta de video IA favorita y aquí los unes en un MP4.</p>
        <div className="timeline" aria-label="Seis tomas de cinco segundos, treinta segundos en total">
          {shots.map((shot, index) => <div className={`timeline-shot ${shot.file ? 'is-ready' : ''}`} key={shot.id}><span>{String(index + 1).padStart(2, '0')}</span><i /></div>)}
          <span className="timeline-total">00:30</span>
        </div>
        <div className="timeline-labels"><span>6 tomas · 5 segundos cada una</span><span>{uploadedCount}/6 clips cargados</span></div>
      </section>

      <section className="idea-card">
        <label htmlFor="idea">¿De qué trata tu video?</label>
        <div className="idea-row">
          <input id="idea" value={idea} onChange={(event) => updateIdea(event.target.value)} placeholder="Ej. Una cafetería despierta en una mañana lluviosa…" maxLength={240} />
          <span className="idea-icon"><Sparkles size={18} /></span>
        </div>
        <p>Escribe tu idea y prepararemos seis prompts con continuidad visual para tu generador de video IA.</p>
      </section>

      <section className="shots-section">
        <div className="section-heading">
          <div><div className="eyebrow muted">TU PAUTA</div><h2>Arma tus tomas</h2></div>
          <span className="duration-pill"><Film size={15} /> 00:30 total</span>
        </div>
        <div className="shot-list">
          {shots.map((shot, index) => (
            <article className={`shot-card ${shot.file ? 'has-file' : ''}`} key={shot.id}>
              <div className="shot-number"><span>TOMA</span><b>{String(index + 1).padStart(2, '0')}</b></div>
              <div className="shot-content">
                <div className="shot-heading"><h3>{starterShots[index].split(':')[0]}</h3><span>00:{String((index + 1) * 5).padStart(2, '0')} <small>· 5 s</small></span></div>
                <textarea aria-label={`Prompt para la toma ${index + 1}`} value={shot.prompt} onChange={(event) => updatePrompt(shot.id, event.target.value)} rows={3} />
                <div className="shot-actions">
                  <button className="text-button" onClick={() => copyPrompt(shot)}>{copied === shot.id ? <Check size={15} /> : <Copy size={15} />}{copied === shot.id ? 'Copiado' : 'Copiar prompt'}</button>
                  <input ref={(element) => { fileInputs.current[index] = element; }} className="visually-hidden" type="file" accept="video/*" onChange={(event) => { selectFile(shot.id, event.target.files?.[0]); event.target.value = ''; }} />
                  <button className={`upload-button ${shot.file ? 'uploaded' : ''}`} onClick={() => fileInputs.current[index]?.click()}>
                    {shot.file ? <Check size={15} /> : <Upload size={15} />}{shot.file ? 'Cambiar clip' : 'Subir clip'}
                  </button>
                </div>
                {shot.file && <div className="file-row"><Play size={13} /><span title={shot.file.name}>{shot.file.name}</span><small>{formatSize(shot.file.size)}</small><button aria-label={`Quitar clip de la toma ${index + 1}`} onClick={() => removeFile(shot.id)}><Trash2 size={14} /></button></div>}
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="export-card">
        <div className="export-copy"><div className="export-icon"><Film size={22} /></div><div><h2>¿Listo para unirlo?</h2><p>Procesamos tus seis clips en tu navegador y preparamos el MP4 de 30 segundos.</p></div></div>
        <button className="create-button" onClick={createVideo} disabled={busy || uploadedCount !== SHOT_COUNT}>
          {busy ? <><LoaderCircle className="spin" size={18} /> Procesando…</> : <><Clapperboard size={18} /> Crear video de 30 s</>}
        </button>
        {busy && <div className="progress-wrap"><div className="progress-label"><span>{status}</span><b>{progress}%</b></div><div className="progress-track"><i style={{ width: `${progress}%` }} /></div></div>}
        {!busy && status && <p className="success-message">{status}</p>}
        {error && <p className="error-message" role="alert">{error}</p>}
        {videoUrl && <div className="result"><video src={videoUrl} controls playsInline /><a className="download-button" href={videoUrl} download="pauta-video-shot-30s.mp4"><Download size={17} /> Descargar MP4</a></div>}
        <p className="privacy-note">Tus clips se procesan localmente en este navegador; no se suben a nuestros servidores. El procesamiento puede tardar según tu equipo.</p>
      </section>

      <section className="how-section" id="como-funciona">
        <div className="eyebrow muted">SENCILLO DE PRINCIPIO A FIN</div><h2>De la idea al video</h2>
        <div className="steps"><div><b>01</b><h3>Escribe tu idea</h3><p>Obtén seis prompts de tomas que cuentan una historia.</p></div><div><b>02</b><h3>Genera tus clips</h3><p>Copia cada prompt en tu generador de video IA y descarga los clips.</p></div><div><b>03</b><h3>Une y descarga</h3><p>Sube los seis clips, crea el MP4 y descárgalo.</p></div></div>
      </section>
      <footer><span className="brand"><span className="brand-icon"><Clapperboard size={16} /></span> pauta<span className="brand-light">video</span><b>shot</b></span><span>Tu idea merece pantalla.</span></footer>
    </main>
  );
}

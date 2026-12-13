import { useEffect, useMemo, useRef, useState } from 'react';
import { getMobileRuntimeProfile } from './mobile-runtime.js';
import { buildDirectorPlan, directorStatus } from './director-ai.js';
import { buildProductionPayload, checkProductionServer, submitProductionJob, waitForProductionResult } from './production-api.js';

const FORMATS = { '9:16': [720, 1280], '16:9': [1280, 720] };
const VOICE_PRESETS = [
  { id: 'Pedro', label: 'Pedro · Masculina' },
  { id: 'Lupe', label: 'Lupe · Femenina' },
  { id: 'Sergio', label: 'Sergio · Masculina grave' },
  { id: 'Andres', label: 'Andrés · Masculina' },
  { id: 'Penelope', label: 'Penélope · Femenina' },
  { id: 'Miguel', label: 'Miguel · Masculina grave' },
  { id: 'Enrique', label: 'Enrique · Masculina' },
];
const DEFAULT_VOICES = ['Pedro', 'Lupe', 'Sergio', 'Penelope', 'Andres', 'Miguel'];
function assignedVoice(name, characters, assignments) {
  const selected = assignments[name];
  if (selected) return VOICE_PRESETS.find((voice) => voice.id === selected) || VOICE_PRESETS[0];
  const index = Math.max(0, characters.findIndex((person) => normalize(person.name.trim()) === name));
  return VOICE_PRESETS.find((voice) => voice.id === (DEFAULT_VOICES[index % DEFAULT_VOICES.length])) || VOICE_PRESETS[0];
}

const COLOR_PALETTES = {
  romantico:['#FF2D55','#FF6B9D','#FFC0CB','#FF1493','#FFD700'],
  tropical:['#00D1A9','#FFD700','#FF6B35','#00BFFF','#7CFC00'],
  neon:['#FF00FF','#00FFFF','#FFFF00','#00FF00','#FF073A'],
  pastel:['#FFB6C1','#ADD8E6','#FFFACD','#98FB98','#DDA0DD'],
  atardecer:['#FF7E5F','#FEB47B','#FF6A00','#FFD700','#FF1493'],
  noche:['#101A3A','#263B70','#6756A5','#B9C7FF','#F6D77A'],
  dominicano:['#CE1126','#002D62','#FFFFFF','#FFD700','#00A651']
};
const SHAPE_PATHS = {
  corazon:'M50 88 C42 78 8 56 8 31 C8 10 35 4 50 25 C65 4 92 10 92 31 C92 56 58 78 50 88Z',
  estrella:'M50 5 L61 36 L95 36 L68 56 L78 90 L50 70 L22 90 L32 56 L5 36 L39 36Z',
  circulo:'M50 5 A45 45 0 1 1 49.9 5Z',
  cuadrado:'M12 12 H88 V88 H12Z',
  triangulo:'M50 8 L94 90 H6Z',
  nube:'M22 70 C5 68 4 43 22 37 C24 14 55 8 68 29 C91 24 100 58 81 69Z',
  gota:'M50 5 C42 25 15 52 18 69 A32 32 0 0 0 82 69 C85 52 58 25 50 5Z',
  rayo:'M56 4 L18 55 H44 L36 96 L83 38 H55Z',
  luna:'M70 8 A43 43 0 1 0 91 69 A34 34 0 0 1 70 8Z',
  flor:'M50 29 C20 5 8 35 34 48 C5 62 25 91 50 66 C75 91 95 62 66 48 C92 35 80 5 50 29Z',
  hoja:'M10 82 C12 22 58 4 91 9 C91 55 62 91 10 82Z M16 78 L78 20',
  diamante:'M50 5 L94 39 L50 95 L6 39Z',
  flecha:'M5 38 H62 V12 L96 50 L62 88 V62 H5Z',
  burbuja:'M10 12 H90 V70 H48 L25 91 V70 H10Z',
  brillo:'M50 3 L61 38 L97 50 L61 62 L50 97 L39 62 L3 50 L39 38Z',
  marco:'M8 28 V8 H28 M72 8 H92 V28 M92 72 V92 H72 M28 92 H8 V72',
  globo:'M50 5 A39 39 0 1 1 49.9 5 M35 78 L28 96 L53 80'
};
function hslToHex(h,s,l){
  const hue=((Number(h)%360)+360)%360/360, sat=Number(s)/100, light=Number(l)/100;
  const a=sat*Math.min(light,1-light);
  const f=n=>{const k=(n+hue*12)%12;const c=light-a*Math.max(-1,Math.min(k-3,9-k,1));return Math.round(255*c).toString(16).padStart(2,'0');};
  return '#'+f(0)+f(8)+f(4);
}
function hexToHsl(hex){
  const raw=String(hex).replace('#',''); if(!/^[0-9a-f]{6}$/i.test(raw)) return null;
  const r=parseInt(raw.slice(0,2),16)/255,g=parseInt(raw.slice(2,4),16)/255,b=parseInt(raw.slice(4,6),16)/255;
  const max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;let h=0,s=0,l=(max+min)/2;
  if(d){s=d/(1-Math.abs(2*l-1));switch(max){case r:h=((g-b)/d+(g<b?6:0))/6;break;case g:h=((b-r)/d+2)/6;break;default:h=((r-g)/d+4)/6;}}
  return {h:Math.round(h*360),s:Math.round(s*100),l:Math.round(l*100)};
}

const COLORS = ['#ff9a42', '#ff6f9c', '#83d67a', '#ffd45c', '#78c8ff', '#c69bff'];
const normalize = (value) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const detectSpeakerNames = (script) => [...new Set([...script.matchAll(/^\s*([\p{L}][\p{L}0-9 _-]{0,29})\s*:/gimu)].map((match) => normalize(match[1].trim())))].filter((name) => !/^(NARRADOR|NARRACION|VOZ EN OFF)$/.test(name));
const splitText = (text) => {
  const bits = text.match(/[^.!?…]+[.!?…]*/g) || [text];
  const out = [];
  let current = '';
  for (const bit of bits) {
    if ((current + bit).length <= 110) current += bit;
    else { if (current.trim()) out.push(current.trim()); current = bit.trim(); }
  }
  if (current.trim()) out.push(current.trim());
  return out.length ? out : [text];
};

function parseScript(text) {
  const headers = [...text.matchAll(/^TOMA\s*(\d+)\s*:??$/gim)].map((match) => Number(match[1]));
  const count = headers.length ? Math.max(...headers) : (text.trim() ? 1 : 0);
  const shots = Array.from({ length: count }, () => []);
  let current = 0;
  for (const raw of text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)) {
    const header = raw.match(/^TOMA\s*(\d+)\s*:??$/i);
    if (header) { current = Number(header[1]) - 1; if (current < 0 || current >= count) return { shots, error: `El encabezado ${raw} no existe.` }; continue; }
    const line = raw.match(/^\[?\s*([\p{L}][\p{L}0-9 _-]{0,29})\s*\]?\s*:\s*(.+)$/iu);
    if (!line) return { shots, error: `Formato incorrecto: “${raw}”. Usa PERSONAJE: diálogo.` };
    if (/^(NARRADOR|NARRACION|VOZ EN OFF)$/i.test(normalize(line[1].trim()))) return { shots, error: 'No uses NARRADOR ni VOZ EN OFF. Escribe cada frase con el nombre del personaje que la dice.' };
    const rawText = line[2].trim();
    const cue = rawText.match(/\[\s*(?:ACCI[ÓO]N\s*:\s*)?([^\]]+)\s*\]\s*$/i);
    const dialogue = cue ? rawText.slice(0, cue.index).trim() : rawText;
    if (!dialogue) return { shots, error: `Falta el diálogo de ${line[1]}.` };
    shots[current].push({ voice: normalize(line[1].trim()), text: dialogue, action: cue?.[1]?.trim() || '' });
  }
  return { shots, error: '' };
}

function replaceScriptTake(source, targetIndex, value, count) {
  const sections = new Map();
  let current = 0;
  for (const raw of source.split(/\r?\n/)) {
    const header = raw.trim().match(/^TOMA\s*(\d+)\s*:?$/i);
    if (header) {
      current = Number(header[1]);
      if (!sections.has(current)) sections.set(current, []);
    } else if (current > 0) {
      sections.get(current).push(raw);
    }
  }
  sections.set(targetIndex + 1, value.split(/\r?\n/));
  return Array.from({ length: count }, (_, index) => {
    const number = index + 1;
    return `TOMA ${number}\n${(sections.get(number) || []).join('\n').trim()}`;
  }).join('\n\n');
}

function resizeScriptTakes(source, count) {
  const sections = new Map();
  let current = 0;
  for (const raw of source.split(/\r?\n/)) {
    const header = raw.trim().match(/^TOMA\s*(\d+)\s*:??$/i);
    if (header) {
      current = Number(header[1]);
      if (!sections.has(current)) sections.set(current, []);
      continue;
    }
    if (current > 0) sections.get(current).push(raw);
    else if (raw.trim()) {
      if (!sections.has(1)) sections.set(1, []);
      sections.get(1).push(raw);
    }
  }
  return Array.from({ length: count }, (_, index) => {
    const number = index + 1;
    const lines = (sections.get(number) || []).join('\n').trim();
    return `TOMA ${number}\n${lines}`;
  }).join('\n\n');
}

function imageFromFile(file) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`No se pudo abrir ${file.name}.`));
    image.src = URL.createObjectURL(file);
  });
}

function isPngImage(file) {
  return Boolean(file && (file.type === 'image/png' || /\.png$/i.test(file.name || '')));
}

async function convertCharacterToPng(file) {
  if (!file || !file.type.startsWith('image/')) throw new Error('Selecciona una imagen válida.');
  const image = await imageFromFile(file);
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth || image.width;
  canvas.height = image.naturalHeight || image.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No se pudo preparar la imagen del personaje.');
  context.drawImage(image, 0, 0);
  URL.revokeObjectURL(image.src);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('No se pudo convertir la imagen a PNG.');
  const baseName = (file.name || 'personaje').replace(/\.[^.]+$/, '');
  return new File([blob], baseName + '.png', { type: 'image/png', lastModified: Date.now() });
}

function isJpgOrPng(file) {
  return Boolean(file && (
    ['image/jpeg', 'image/png'].includes(file.type)
    || /\.(jpe?g|png)$/i.test(file.name || '')
  ));
}


const RANDOM_CHARACTER_NAMES = ['Valentina','Mateo','Camila','Thiago','Isabella','Gael','Sofía','Dylan','Lucía','Adrián','Mía','Elian','Daniela','Samuel','Aitana','Bruno','Mariana','Ian','Antonella','Leo','Nicolás','Alma','Emilio','Renata','Liam','Abril','Sebastián','Noa','Victoria','Alex'];
function randomCharacterName(exclude = []) {
  const blocked = new Set(exclude.map((name) => normalize(String(name || '').trim())));
  const available = RANDOM_CHARACTER_NAMES.filter((name) => !blocked.has(normalize(name)));
  const choices = available.length ? available : RANDOM_CHARACTER_NAMES;
  return choices[Math.floor(Math.random() * choices.length)];
}

export default function App() {
  const [format, setFormat] = useState('9:16');
  const [colorTarget,setColorTarget]=useState('background');
  const [selectedCharacterColor,setSelectedCharacterColor]=useState('');
  const [selectedSceneColor,setSelectedSceneColor]=useState('all');
  const [color,setColor]=useState({h:340,s:90,l:60,a:1,hex:'#ff2d55'});
  const [colorApplied,setColorApplied]=useState(false);
  const [shapes,setShapes]=useState([]);
  const [shapeType,setShapeType]=useState('corazon');
  const [shapeSize,setShapeSize]=useState(100);
  const [shapeRotation,setShapeRotation]=useState(0);
  const [shapeStroke,setShapeStroke]=useState(4);
  const [shapeStrokeColor,setShapeStrokeColor]=useState('#ffffff');
  const [shapeFill,setShapeFill]=useState(true);
  const [activeShape,setActiveShape]=useState(null);
  const editorRef=useRef(null);
  const [selectedTakes, setSelectedTakes] = useState(2);
  const [characters, setCharacters] = useState(() => { const first = randomCharacterName(); return [{ name: first, file: null, fruitType: 'mango' }, { name: randomCharacterName([first]), file: null, fruitType: 'strawberry' }]; });
  const [takeBackgroundFiles, setTakeBackgroundFiles] = useState(() => Array.from({ length: 2 }, () => null));
  const [voiceAssignments, setVoiceAssignments] = useState({});
  const [script, setScript] = useState(() => `TOMA 1\n${characters[0].name}: Hola, tenemos que hablar.\n${characters[1].name}: Claro, dime qué sucede.\n\nTOMA 2\n${characters[0].name}: Quiero que empecemos de nuevo.\n${characters[1].name}: Me parece bien. Hablemos con sinceridad.`);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [video, setVideo] = useState('');
  const [videoDownload, setVideoDownload] = useState('');
  const [extension, setExtension] = useState('webm');
  const [serverUrl, setServerUrl] = useState(() => {
    try { return localStorage.getItem('pauta-videoshot-server') || ''; } catch { return ''; }
  });
  const [serverToken, setServerToken] = useState(() => { try { return localStorage.getItem('pauta-videoshot-server-token') || ''; } catch { return ''; } });
  const [serverStatus, setServerStatus] = useState({ online: false, generationReady: false, message: 'Conecta tu servidor propio para habilitar la generación remota.' });
  const [serverChecking, setServerChecking] = useState(false);
  const [pendingJob, setPendingJob] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('pauta-videoshot-pending-job') || 'null');
      return saved && typeof saved.jobId === 'string' && typeof saved.serverUrl === 'string' ? saved : null;
    } catch { return null; }
  });
  const canvasRef = useRef(null);
  const runtimeProfile = useMemo(() => getMobileRuntimeProfile(), []);
  const dimensions = runtimeProfile.isConstrainedMobile
    ? (format === '9:16' ? runtimeProfile.verticalSize : runtimeProfile.horizontalSize)
    : FORMATS[format];
  const parsed = useMemo(() => parseScript(script), [script]);
  const shotCount = parsed.shots.length;
  const speakers = useMemo(() => [...new Set(parsed.shots.flat().map((line) => line.voice))], [parsed.shots]);
  const directorPlan = useMemo(() => buildDirectorPlan(parsed.shots), [parsed.shots]);
  const directorSummary = useMemo(() => directorStatus(directorPlan), [directorPlan]);

  useEffect(() => () => { if (video.startsWith('blob:')) URL.revokeObjectURL(video); }, [video]);

  useEffect(() => {
    let active = true;
    if (!serverUrl.trim()) {
      setServerStatus({ online: false, generationReady: false, message: 'Aún no hay un servidor propio conectado.' });
      return () => { active = false; };
    }
    checkProductionServer(serverUrl, fetch, serverToken).then((status) => { if (active) setServerStatus(status); });
    return () => { active = false; };
  }, [serverUrl, serverToken]);

  async function verifyProductionServer() {
    setServerChecking(true);
    const status = await checkProductionServer(serverUrl, fetch, serverToken);
    setServerStatus(status);
    setServerChecking(false);
    try {
      if (serverUrl.trim()) localStorage.setItem('pauta-videoshot-server', serverUrl.trim());
      else localStorage.removeItem('pauta-videoshot-server');
      if (serverToken.trim()) localStorage.setItem('pauta-videoshot-server-token', serverToken.trim());
      else localStorage.removeItem('pauta-videoshot-server-token');
    } catch { /* El almacenamiento del navegador puede estar deshabilitado. */ }
  }

  async function resumePendingJob() {
    if (!pendingJob?.jobId) return;
    setBusy(true); setError('');
    setStatus('Recuperando el trabajo anterior sin volver a enviarlo…');
    try {
      const result = await waitForProductionResult(pendingJob.serverUrl || serverUrl, pendingJob.jobId, {
        token: serverToken,
        onProgress: (job) => setStatus(`Trabajo recuperado: ${job.phase || job.status} · ${Math.round(job.progress || 0)}%`),
      });
      setVideo(result.url);
      setVideoDownload(result.downloadUrl || result.url);
      setExtension((result.mimeType || '').includes('mp4') ? 'mp4' : 'webm');
      localStorage.removeItem('pauta-videoshot-pending-job');
      setPendingJob(null);
      setStatus('Vídeo terminado. Se recuperó el trabajo anterior.');
    } catch (caught) {
      const message = caught?.message || 'No se pudo recuperar el trabajo.';
      if (/no existe ese trabajo|job_not_found|trabajo no existe/i.test(message)) {
        localStorage.removeItem('pauta-videoshot-pending-job');
        setPendingJob(null);
        setError('Render ya no conserva ese trabajo; el servidor pudo reiniciarse. No se ha enviado otra generación.');
      } else {
        setError(message);
      }
      setStatus('');
    } finally { setBusy(false); }
  }

  async function generateOnOwnServer() {
    setError(''); setStatus(''); setVideo(''); setVideoDownload('');
    if (parsed.error) { setError(parsed.error); return; }
    if (!parsed.shots[0]?.length) { setError('Completa la TOMA 1 con al menos un diálogo de personaje.'); return; }
    if (shotCount < 2 || shotCount > 6 || shotCount !== selectedTakes) { setError('Completa las 2 a 6 tomas seleccionadas antes de enviar el guion.'); return; }
    const missingCharacter = characters.find((person) => speakers.some((speaker) => normalize(speaker) === normalize(person.name.trim())) && !person.file);
    if (missingCharacter) { setError(`Falta la fotografía de ${missingCharacter.name.trim().toUpperCase()}.`); return; }
    if (!serverStatus.generationReady) { setError('Conecta un servidor propio con un motor generativo disponible antes de producir el vídeo.'); return; }
    setBusy(true);
    try {
      setStatus('Preparando fotos, diálogos y voces gratuitas en el servidor…');
      const remoteCharacters = [];
      for (const person of characters) {
        const file = person.file && person.file.type !== 'image/png' ? await convertCharacterToPng(person.file) : person.file;
        remoteCharacters.push({ ...person, file, normalizedName: normalize(person.name.trim()) });
      }
      const payload = await buildProductionPayload({
        characters: remoteCharacters,
        shots: parsed.shots,
        format,
        voiceAssignments,
      });
      const jobId = await submitProductionJob(serverUrl, payload, fetch, serverToken);
      const savedJob = { jobId, serverUrl: serverUrl.trim(), createdAt: new Date().toISOString() };
      localStorage.setItem('pauta-videoshot-pending-job', JSON.stringify(savedJob));
      setPendingJob(savedJob);
      setStatus('Trabajo enviado al servidor. Esperando la producción…');
      const result = await waitForProductionResult(serverUrl, jobId, {
        token: serverToken,
        onProgress: (job) => setStatus(`Producción propia: ${job.phase || job.status} · ${Math.round(job.progress || 0)}%`),
      });
      setVideo(result.url);
      setVideoDownload(result.downloadUrl || result.url);
      setExtension((result.mimeType || '').includes('mp4') ? 'mp4' : 'webm');
      localStorage.removeItem('pauta-videoshot-pending-job');
      setPendingJob(null);
      setStatus('Vídeo terminado por el servidor propio.');
    } catch (caught) {
      const message = caught?.message || 'No se pudo completar la generación en el servidor.';
      if (/no existe ese trabajo|job_not_found|trabajo no existe/i.test(message)) {
        localStorage.removeItem('pauta-videoshot-pending-job');
        setPendingJob(null);
      }
      setError(message);
      setStatus('');
    } finally {
      setBusy(false);
    }
  }

  function updateColor(next){
    const merged={...color,...next};
    if(next.hex){const parsedHex=hexToHsl(next.hex);if(parsedHex)Object.assign(merged,parsedHex);}
    else merged.hex=hslToHex(merged.h,merged.s,merged.l);
    setColor(merged);setColorApplied(true);setVideo('');
  }
  function applyPalette(name){const hex=COLOR_PALETTES[name]?.[0];if(hex)updateColor({hex});}
  function addShape(){
    const id='shape-'+Date.now()+'-'+Math.floor(Math.random()*10000);
    setShapes(old=>[...old,{id,type:shapeType,x:50,y:48,size:Number(shapeSize),rotation:Number(shapeRotation),fill:shapeFill?color.hex:'none',alpha:color.a,stroke:shapeStrokeColor,strokeWidth:Number(shapeStroke)}]);
    setActiveShape(id);setVideo('');
  }
  function updateActiveShape(changes){setShapes(old=>old.map(shape=>shape.id===activeShape?{...shape,...changes}:shape));setVideo('');}
  function moveShape(id,event){
    if(!editorRef.current)return;
    const rect=editorRef.current.getBoundingClientRect();
    const x=Math.max(3,Math.min(97,((event.clientX-rect.left)/rect.width)*100));
    const y=Math.max(3,Math.min(97,((event.clientY-rect.top)/rect.height)*100));
    setShapes(old=>old.map(shape=>shape.id===id?{...shape,x,y}:shape));
  }
  function updateCharacter(index, changes) {
    setCharacters((old) => old.map((person, i) => i === index ? { ...person, ...changes } : person));
    setVideo('');
  }

  const panel = { background: 'linear-gradient(145deg,rgba(30,27,43,.96),rgba(18,17,27,.98))', border: '1px solid rgba(255,255,255,.1)', borderRadius: 22, padding: 20, marginBottom: 18 };
  const button = { background: 'linear-gradient(135deg,#ffdf75,#ff9b69)', color: '#21131a', border: 0, borderRadius: 999, padding: '12px 18px', fontWeight: 800, cursor: 'pointer' };
  return <main style={{ maxWidth: 820, margin: '0 auto', padding: 22, color: '#fff', minHeight: '100vh', background: 'radial-gradient(ellipse at 12% 0%,rgba(130,62,125,.28),transparent 38%),#111018', fontFamily: 'system-ui,sans-serif' }}>
    <h1>La Pauta VideoShot</h1>
    <section style={{ ...panel, border: '2px solid #ffcf62', background: 'linear-gradient(135deg,rgba(255,207,98,.16),rgba(255,111,156,.10))' }}>
      <b style={{ display: 'block', fontSize: 18, color: '#ffdf75' }}>🔐 CONECTAR SERVIDOR Y TOKEN</b>
      <p style={{ color: '#fff', lineHeight: 1.5 }}>Primero pega aquí la misma clave secreta que guardaste en Render en VIDEO_API_TOKEN. No es la clave AGNES_API_KEY.</p>
      <label style={{ display: 'block', color: '#ffdf75', fontWeight: 700, marginBottom: 6 }}>Dirección del servidor</label>
      <input aria-label="Dirección del servidor propio" value={serverUrl} disabled={busy} onChange={(event) => setServerUrl(event.target.value)} placeholder="https://la-pauta-videoshot-api.onrender.com" style={{ width: '100%', boxSizing: 'border-box', padding: 12, borderRadius: 9, background: '#111014', color: '#fff', border: '1px solid #494555' }} />
      <label style={{ display: 'block', color: '#ffdf75', fontWeight: 700, margin: '12px 0 6px' }}>VIDEO_API_TOKEN · Token de acceso</label>
      <input aria-label="Token de acceso del servidor" type="password" autoComplete="off" value={serverToken} disabled={busy} onChange={(event) => setServerToken(event.target.value)} placeholder="Pega aquí la misma clave configurada en Render" style={{ width: '100%', boxSizing: 'border-box', padding: 12, borderRadius: 9, background: '#111014', color: '#fff', border: '1px solid #ffcf62' }} />
      <button type="button" disabled={busy || serverChecking} onClick={verifyProductionServer} style={{ ...button, marginTop: 12, background: '#393247', color: '#fff', width: '100%' }}>{serverChecking ? 'Comprobando…' : 'Guardar token y comprobar servidor'}</button>
      <p role="status" style={{ color: serverStatus.generationReady ? '#83d67a' : '#ffcf82', fontSize: 12, lineHeight: 1.5, marginBottom: 0 }}>
        {serverStatus.online ? 'Servidor conectado. ' : ''}{serverStatus.message}
      </p>
      <button type="button" disabled={busy} onClick={generateOnOwnServer} style={{ ...button, width: '100%', marginTop: 12, opacity: busy ? .55 : 1 }}>
        Generar en mi servidor propio
      </button>
    </section>
    <section style={{ ...panel, border: '2px solid #ffd45c', background: 'linear-gradient(135deg,rgba(255,212,92,.16),rgba(255,111,156,.10))' }}><b style={{ color: '#ffd45c', fontSize: 17 }}>IMPORTANTE: PERSONAJES 2D TIPO CARICATURA</b><p style={{ marginBottom: 0, lineHeight: 1.6 }}>Todos los personajes deben ser caricaturas 2D. Cada uno habla solo cuando le corresponde según el guion. La aplicación no utiliza narrador ni voz en off. Elige de 2 a 6 tomas. En cada toma aparecen únicamente los personajes que participan en sus diálogos; puedes cambiar de escenario en cada toma.</p></section>
    <p style={{ color: '#b9b6c4' }}>Sube las fotos, elige o inventa los nombres de tus personajes y escribe sus diálogos. No hay nombres obligatorios ni personajes fijos.</p>
    <section style={panel}><b>Formato y tomas</b><p style={{ color: '#ffcf82', fontSize: 12, lineHeight: 1.5 }}>Perfil del dispositivo: {runtimeProfile.label}. {runtimeProfile.description} Resolución de salida: {dimensions[0]} × {dimensions[1]} · {runtimeProfile.frameRate} FPS.</p><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>{Object.keys(FORMATS).map((key) => <button key={key} style={{ ...button, background: format === key ? '#ffd45c' : '#33313d', color: format === key ? '#111' : '#fff' }} onClick={() => { setFormat(key); setVideo(''); }}>{key} {key === '9:16' ? 'vertical' : 'horizontal'}</button>)}<label style={{ color: '#fff', display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>Número de tomas <select value={selectedTakes} disabled={busy} onChange={(event) => { const count = Number(event.target.value); setSelectedTakes(count); setScript((old) => resizeScriptTakes(old, count)); setVideo(''); setError(''); }} style={{ padding: '8px 10px', borderRadius: 8, color: '#fff', background: '#211f2c', border: '1px solid #71677f' }}>{[2,3,4,5,6].map((count) => <option key={count} value={count}>{count} tomas</option>)}</select></label><span style={{ color: '#d2d0da', fontSize: 13 }}>Tomas del guion: {shotCount}/{selectedTakes}</span></div></section>

    <section style={panel}>
      <b>🎨 Millones de colores y formas</b>
      <p style={{color:'#b9b6c4',fontSize:12}}>Selecciona qué elemento quieres colorear. Los cambios de fondo, personajes y subtítulos se incorporan al vídeo exportado.</p>
      <label style={{display:'block',marginBottom:7}}>Aplicar color a
        <select value={colorTarget} onChange={e=>setColorTarget(e.target.value)} style={{display:'block',width:'100%',marginTop:5,padding:10,borderRadius:8,background:'#111014',color:'#fff'}}>
          <option value="background">Escenario</option><option value="character">Personaje</option><option value="text">Texto / subtítulos</option>
        </select>
      </label>
      {colorTarget==='character' && <select value={selectedCharacterColor} onChange={e=>setSelectedCharacterColor(e.target.value)} style={{width:'100%',padding:9,marginBottom:9,background:'#111014',color:'#fff',borderRadius:8}}><option value="">Selecciona personaje</option>{characters.map(p=><option key={p.name} value={normalize(p.name.trim())}>{p.name}</option>)}</select>}
      {colorTarget==='background' && <select aria-label="Escenario que recibirá el color" value={selectedSceneColor} onChange={e=>setSelectedSceneColor(e.target.value)} style={{width:'100%',padding:9,marginBottom:9,background:'#111014',color:'#fff',borderRadius:8}}><option value="all">Todos los escenarios</option>{Array.from({length:selectedTakes},(_,i)=><option key={i} value={String(i)}>Solo TOMA {i+1}</option>)}</select>}
      <div style={{display:'flex',gap:10,alignItems:'center',flexWrap:'wrap'}}>
        <input aria-label="Selector de color" type="color" value={color.hex} onChange={e=>updateColor({hex:e.target.value})}/>
        <input aria-label="Código HEX" value={color.hex} onChange={e=>updateColor({hex:e.target.value})} style={{width:115,padding:8,background:'#111014',color:'#fff',border:'1px solid #555',borderRadius:8}}/>
        <div style={{width:58,height:42,borderRadius:9,background:color.hex,opacity:color.a,border:'1px solid #fff'}}/>
        <button type="button" style={button} onClick={()=>updateColor({h:Math.floor(Math.random()*361),s:Math.floor(Math.random()*101),l:Math.floor(Math.random()*101)})}>🎲 Aleatorio</button>
        <button type="button" style={{...button,background:'#393247',color:'#fff'}} onClick={()=>navigator.clipboard?.writeText(color.hex)}>📋 Copiar HEX</button>
      </div>
      {[[ 'h','Tono (Hue)',0,360,1],['s','Saturación',0,100,1],['l','Brillo',0,100,1],['a','Opacidad',0,1,.01]].map(([key,label,min,max,step])=><label key={key} style={{display:'block',marginTop:10,fontSize:12}}>{label}: {color[key]}{key==='h'?'°':key==='a'?'':'%'}<input type="range" min={min} max={max} step={step} value={color[key]} onChange={e=>updateColor({[key]:Number(e.target.value)})} style={{display:'block',width:'100%'}}/></label>)}
      <div style={{display:'flex',gap:6,flexWrap:'wrap',marginTop:12}}>{Object.entries(COLOR_PALETTES).map(([name,swatches])=><div key={name} style={{background:'#252131',padding:7,borderRadius:9}}><button type="button" onClick={()=>applyPalette(name)} style={{...button,padding:'6px 9px',fontSize:11,background:'#393247',color:'#fff'}}>{({romantico:'💕 Romántico',tropical:'🌴 Tropical',neon:'⚡ Neón',pastel:'🍭 Pastel',atardecer:'🌅 Atardecer',noche:'🌙 Noche',dominicano:'🇩🇴 Dominicano'})[name]}</button><div style={{display:'flex',gap:3,marginTop:5}}>{swatches.map(hex=><button key={hex} aria-label={'Color '+hex} onClick={()=>updateColor({hex})} style={{width:18,height:18,borderRadius:20,border:0,background:hex}}/>)}</div></div>)}</div>
      <div style={{borderTop:'1px solid #494555',marginTop:15,paddingTop:13}}>
        <b>⭐ Formas para la escena</b>
        <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(125px,1fr))',gap:8,marginTop:9}}>
          <select value={shapeType} onChange={e=>setShapeType(e.target.value)} style={{padding:9,background:'#111014',color:'#fff',borderRadius:8}}>{Object.keys(SHAPE_PATHS).map(k=><option key={k} value={k}>{({corazon:'❤️ Corazón',estrella:'⭐ Estrella',circulo:'🔵 Círculo',cuadrado:'◼️ Cuadrado',triangulo:'🔺 Triángulo',nube:'☁️ Nube',gota:'💧 Gota',rayo:'⚡ Rayo',luna:'🌙 Luna',flor:'🌸 Flor',hoja:'🍃 Hoja',diamante:'💎 Diamante',flecha:'➡️ Flecha',burbuja:'💬 Burbuja',brillo:'✨ Brillo',marco:'🖼️ Marco',globo:'🎈 Globo'})[k]}</option>)}</select>
          <label style={{fontSize:11}}>Tamaño {shapeSize}<input type="range" min="20" max="300" value={shapeSize} onChange={e=>setShapeSize(Number(e.target.value))}/></label>
          <label style={{fontSize:11}}>Rotación {shapeRotation}°<input type="range" min="0" max="360" value={shapeRotation} onChange={e=>setShapeRotation(Number(e.target.value))}/></label>
          <label style={{fontSize:11,display:'flex',alignItems:'center',gap:7}}><input type="checkbox" checked={shapeFill} onChange={e=>setShapeFill(e.target.checked)}/> Rellenar forma nueva</label>
          <label style={{fontSize:11}}>Grosor del borde {shapeStroke}<input type="range" min="0" max="16" value={shapeStroke} onChange={e=>setShapeStroke(Number(e.target.value))}/></label><label style={{fontSize:11}}>Color del borde<input type="color" value={shapeStrokeColor} onChange={e=>setShapeStrokeColor(e.target.value)}/></label>
        </div>
        <button type="button" onClick={addShape} style={{...button,marginTop:10}}>➕ Agregar forma a la escena</button>
        {activeShape && shapes.some(x=>x.id===activeShape) && <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(130px,1fr))',gap:9,marginTop:12,padding:10,background:'#211f2c',borderRadius:10}}>
          <label style={{fontSize:11}}>Relleno <input type="color" value={shapes.find(x=>x.id===activeShape).fill} onChange={e=>updateActiveShape({fill:e.target.value})}/></label>
          <label style={{fontSize:11}}>Borde <input type="color" value={shapes.find(x=>x.id===activeShape).stroke} onChange={e=>updateActiveShape({stroke:e.target.value})}/></label>
          <label style={{fontSize:11}}>Tamaño <input type="range" min="20" max="300" value={shapes.find(x=>x.id===activeShape).size} onChange={e=>updateActiveShape({size:Number(e.target.value)})}/></label>
          <label style={{fontSize:11}}>Rotación <input type="range" min="0" max="360" value={shapes.find(x=>x.id===activeShape).rotation} onChange={e=>updateActiveShape({rotation:Number(e.target.value)})}/></label>
          <label style={{fontSize:11}}>Opacidad <input type="range" min="0" max="1" step=".01" value={shapes.find(x=>x.id===activeShape).alpha} onChange={e=>updateActiveShape({alpha:Number(e.target.value)})}/></label>
          <label style={{fontSize:11}}>Grosor <input type="range" min="0" max="16" value={shapes.find(x=>x.id===activeShape).strokeWidth} onChange={e=>updateActiveShape({strokeWidth:Number(e.target.value)})}/></label>
        </div>}

        {shapes.length>0 && <div style={{display:'flex',gap:6,flexWrap:'wrap',marginTop:9}}>{shapes.map((shape,i)=><button key={shape.id} onClick={()=>setActiveShape(shape.id)} style={{...button,background:activeShape===shape.id?'#ffd45c':'#393247',color:activeShape===shape.id?'#111':'#fff',padding:'6px 9px',fontSize:11}}>Forma {i+1}</button>)}<button onClick={()=>{setShapes(old=>old.filter(x=>x.id!==activeShape));setActiveShape(null)}} style={{...button,background:'#6b293b',color:'#fff',padding:'6px 9px'}}>Eliminar seleccionada</button></div>}
      </div>
      <div style={{marginTop:14}}>
        <b>Vista previa táctil: arrastra las formas con el dedo</b>
        <div ref={editorRef} style={{position:'relative',width:'100%',aspectRatio:format==='9:16'?'9 / 16':'16 / 9',maxHeight:420,overflow:'hidden',borderRadius:12,background:'linear-gradient(145deg,#273d67,#f0b17d)',touchAction:'none',border:'1px solid #777'}}>
          {shapes.map(shape=><svg key={shape.id} viewBox="0 0 100 100" onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);setActiveShape(shape.id)}} onPointerMove={e=>{if(e.buttons===1||e.pointerType==='touch')moveShape(shape.id,e)}} style={{position:'absolute',left:shape.x+'%',top:shape.y+'%',width:shape.size/100*22+'%',height:shape.size/100*22+'%',overflow:'visible',transform:'translate(-50%,-50%) rotate('+shape.rotation+'deg)',touchAction:'none',cursor:'grab'}}><path d={SHAPE_PATHS[shape.type]} fill={shape.type==='marco'?'none':shape.fill} fillOpacity={shape.alpha} stroke={activeShape===shape.id?'#fff':shape.stroke} strokeWidth={shape.strokeWidth} vectorEffect="non-scaling-stroke"/></svg>)}
        </div>
        <p style={{fontSize:11,color:'#ffcf82'}}>Las formas se incluyen en el render final. Selecciona una y arrástrala para colocarla donde quieras.</p>
      </div>
    </section>

    <section style={panel}><b>Personajes</b><p style={{ color: '#ffcf82', fontSize: 13 }}>Los nombres iniciales se eligen al azar, pero puedes escribir el nombre que prefieras o tocar «Nombre aleatorio». Usa esos mismos nombres delante de cada diálogo en las tomas. Cada personaje tiene una voz seleccionable e independiente.</p><p style={{ color: '#b9b6c4' }}>Sube cada personaje en PNG y elige su fruta. Si la imagen tiene fondo, el recorte superior se integra en la cabeza frutal y el cuerpo vectorial se anima por piezas. Si subes un PNG transparente de cuerpo entero, se conserva la ilustración completa y se anima como una figura, sin separar automáticamente brazos y piernas.</p><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 12 }}>{characters.map((person, index) => <div key={index} style={{ padding: 12, background: '#211f2c', borderRadius: 14 }}><input aria-label={`Nombre del personaje ${index + 1}`} value={person.name} disabled={busy} onChange={(event) => updateCharacter(index, { name: event.target.value })} placeholder="Escribe el nombre que quieras" style={{ width: '100%', boxSizing: 'border-box', padding: 9, background: '#111014', color: '#fff', border: '1px solid #494555', borderRadius: 8 }} /><button type="button" disabled={busy} onClick={() => updateCharacter(index, { name: randomCharacterName(characters.filter((_, i) => i !== index).map((item) => item.name)) })} style={{ marginTop: 6, padding: '6px 9px', borderRadius: 7, border: '1px solid #71677f', background: '#30283a', color: '#ffdf75', fontSize: 11 }}>🎲 Nombre aleatorio</button><label style={{ display: 'block', marginTop: 8, color: '#d8d1e6', fontSize: 12 }}>Fruta de la cabeza<select aria-label={`Fruta del personaje ${person.name || index + 1}`} value={person.fruitType || 'mango'} disabled={busy} onChange={(event) => updateCharacter(index, { fruitType: event.target.value })} style={{ display: 'block', width: '100%', marginTop: 5, padding: 9, color: '#fff', background: '#111014', border: '1px solid #71677f', borderRadius: 8 }}>{[['mango','Mango'],['strawberry','Fresa'],['orange','Naranja'],['apple','Manzana'],['pineapple','Piña'],['banana','Plátano'],['pear','Pera'],['coconut','Coco']].map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label><label style={{ display: 'block', marginTop: 8, color: '#d8d1e6', fontSize: 12 }}>Voz asignada<select value={voiceAssignments[normalize(person.name.trim())] || assignedVoice(normalize(person.name.trim()), characters, voiceAssignments).id} disabled={busy || !person.name.trim()} onChange={(event) => setVoiceAssignments((old) => ({ ...old, [normalize(person.name.trim())]: event.target.value }))} style={{ display: 'block', width: '100%', marginTop: 5, padding: 9, color: '#fff', background: '#111014', border: '1px solid #71677f', borderRadius: 8 }}>{VOICE_PRESETS.map((voice) => <option key={voice.id} value={voice.id}>{voice.label}</option>)}</select></label><button type="button" disabled={busy} onClick={() => setCharacters((old) => old.filter((_, i) => i !== index))} style={{ display: 'block', marginTop: 7, padding: '6px 9px', borderRadius: 7, border: '1px solid #69404a', background: '#2b1d25', color: '#ffb0bd', fontSize: 11 }}>Quitar personaje</button><div style={{ marginTop: 10, padding: 10, background: '#393247', borderRadius: 8 }}>
  <label htmlFor={`character-image-${index}`} style={{ display: 'block', color: '#ffdf75', fontWeight: 800, padding: '10px 12px', background: '#51415f', border: '1px solid #8e789e', borderRadius: 8, textAlign: 'center', cursor: 'pointer' }}>🖼️ SELECCIONAR FOTO DE LA GALERÍA</label>
  <input id={`character-image-${index}`} aria-label={`Imagen PNG del personaje ${person.name || index + 1}`} type="file" accept="image/*" disabled={busy} onChange={async (event) => {
    const original = event.target.files?.[0] || null;
    if (!original) return;
    try {
      setError('');
      setStatus('Preparando imagen del personaje…');
      const file = await convertCharacterToPng(original);
      updateCharacter(index, { file });
      setStatus('');
    } catch (caught) {
      setError(caught?.message || 'No se pudo cargar la imagen del personaje.');
      setStatus('');
    }
    event.target.value = '';
  }} style={{ display: 'block', width: '100%', marginTop: 9, color: '#fff', fontSize: 13 }} />
  <span style={{ display: 'block', marginTop: 6, color: '#cfc6d8', fontSize: 11 }}>Selecciona una foto guardada en la galería de tu celular (JPG, PNG o WEBP). La página la convierte automáticamente a PNG.</span>
</div>
{person.file && <div style={{ color: '#83d67a', fontSize: 12, marginTop: 6 }}>✓ Personaje cargado: {person.file.name}</div>}</div>)}</div><button style={{ ...button, marginTop: 12 }} disabled={busy} onClick={() => setCharacters((old) => [...old, { name: randomCharacterName(old.map((person) => person.name)), file: null, fruitType: ['orange','apple','pineapple','banana','pear','coconut'][old.length % 6] }])}>+ Agregar personaje</button></section>
    <section style={{ ...panel, borderColor: 'rgba(255,207,130,.42)' }}><b>Personajes 2D · cómo obtener el mejor resultado</b><p style={{ color: '#ffcf82', lineHeight: 1.55 }}>Elige la fruta de cada personaje (mango, fresa, naranja, manzana, piña, plátano, pera o coco). Con una foto normal o PNG con fondo, se usa el recorte superior en la cabeza frutal y el cuerpo vectorial tiene animación por piezas. Con un PNG transparente de cuerpo entero, se conserva el diseño original y se mueve como sprite. Una foto humana no se convierte automáticamente en una ilustración frutal profesional.</p></section>
    <section style={panel}>
      <b>Editor de tomas · {selectedTakes} de 6</b>
      <p style={{ color: '#b9b6c4' }}>Cada toma tiene su propio diálogo. La página crea automáticamente un escenario 2D según las palabras y acciones del guion; si quieres, puedes subir una imagen de fondo para reemplazar el escenario automático. Los personajes usan sus PNG cargados en la sección Personajes.</p>
      <div style={{ display: 'grid', gap: 12 }}>
        {Array.from({ length: selectedTakes }, (_, index) => {
          const lines = (parsed.shots[index] || []).map((line) => `${line.voice}: ${line.text}${line.action ? ` [ACCIÓN: ${line.action}]` : ''}`).join('\n');
          const cast = [...new Set((parsed.shots[index] || []).map((line) => line.voice))];
          return <div key={index} style={{ background: '#17141e', border: '1px solid #494555', borderRadius: 12, padding: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <b style={{ color: '#ffdf75' }}>TOMA {index + 1}</b>
              <span style={{ color: '#b9b6c4', fontSize: 11 }}>{cast.length ? `En escena: ${cast.join(', ')}` : 'Sin diálogos todavía'}</span>
            </div>
            <textarea aria-label={`Diálogos de toma ${index + 1}`} value={lines} disabled={busy} placeholder={`${characters[0]?.name || 'PERSONAJE 1'}: Escribe aquí su diálogo.\n${characters[1]?.name || 'PERSONAJE 2'}: Escribe aquí su respuesta.`} onChange={(event) => {
              const next = event.target.value;
              setScript((old) => replaceScriptTake(old, index, next, selectedTakes));
              setVideo('');
              const found = detectSpeakerNames(next);
              setCharacters((old) => {
                const known = new Set(old.map((item) => normalize(item.name.trim())));
                return [...old, ...found.filter((name) => !known.has(name)).map((name) => ({ name, file: null }))];
              });
            }} rows={4} style={{ width: '100%', boxSizing: 'border-box', padding: 12, color: '#fff', background: '#111014', border: '1px solid #33313d', borderRadius: 10, font: '14px system-ui' }} />
            <label style={{ display: 'block', marginTop: 10, padding: 10, borderRadius: 9, background: '#30283a', color: '#ffdf75' }}>🖼️ FONDO PERSONALIZADO (OPCIONAL) · TOMA {index + 1}
              <input aria-label={`Escenario de toma ${index + 1}`} type="file" accept="image/jpeg,image/png,.jpg,.jpeg,.png" disabled={busy} onChange={(event) => { const file = event.target.files?.[0] || null; if (file && !isJpgOrPng(file)) { setError('Los escenarios deben estar en JPG o PNG.'); event.target.value = ''; return; } setError(''); setTakeBackgroundFiles((old) => { const next = [...old]; next[index] = file; return next; }); }} style={{ display: 'block', width: '100%', marginTop: 8, color: '#fff' }} />
              <span style={{ display: 'block', marginTop: 5, color: takeBackgroundFiles[index] ? '#83d67a' : '#ffb0bd', fontSize: 12 }}>{takeBackgroundFiles[index] ? `Fondo personalizado: ${takeBackgroundFiles[index].name}` : `Escenario automático según el guion`}</span>
            </label>
          </div>;
        })}
      </div>
      <div style={{ display: 'flex', gap: 9, flexWrap: 'wrap', marginTop: 12 }}>
        <button type="button" disabled={busy || selectedTakes >= 6} onClick={() => { const count = Math.min(6, selectedTakes + 1); setSelectedTakes(count); setScript((old) => resizeScriptTakes(old, count)); setVideo(''); setError(''); }} style={button}>+ Agregar toma</button>
        <button type="button" disabled={busy || selectedTakes <= 2} onClick={() => { const count = Math.max(2, selectedTakes - 1); setSelectedTakes(count); setScript((old) => resizeScriptTakes(old, count)); setVideo(''); setError(''); }} style={{ ...button, background: '#393247', color: '#fff' }}>− Quitar última toma</button>
      </div>
      <div style={{ color: parsed.error ? '#ff6f9c' : '#83d67a', marginTop: 10 }}>{parsed.error || `${parsed.shots.reduce((sum, shot) => sum + shot.length, 0)} líneas · ${speakers.join(', ')}`}</div>
    </section>
    <section style={{ ...panel, border: '1px solid rgba(255,212,92,.55)', background: 'linear-gradient(135deg,rgba(255,212,92,.13),rgba(255,111,156,.08))' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}><b style={{ color: '#ffdf75', fontSize: 17 }}>🧠 Directora IA · La Pauta</b><span style={{ color: '#b9f4d0', fontSize: 11 }}>ANÁLISIS LOCAL ACTIVO</span></div>
      <p style={{ color: '#e2dce9', lineHeight: 1.55 }}>Analiza el guion, detecta quién participa y el lugar de cada toma, y prepara escenarios 2D, emociones, acciones y encuadres. El plan se actualiza al editar el guion.</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}><span style={{ background: '#30283a', borderRadius: 20, padding: '6px 10px', fontSize: 11 }}>{directorSummary.shots} tomas</span><span style={{ background: '#30283a', borderRadius: 20, padding: '6px 10px', fontSize: 11 }}>{directorSummary.dialogueLines} diálogos</span><span style={{ background: '#30283a', borderRadius: 20, padding: '6px 10px', fontSize: 11 }}>{directorSummary.actors} personajes</span></div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 9 }}>{directorPlan.shots.map((shot) => <div key={shot.number} style={{ background: 'rgba(12,10,18,.55)', border: '1px solid rgba(255,255,255,.08)', borderRadius: 12, padding: 11 }}><b style={{ color: '#ffdf75', fontSize: 12 }}>TOMA {shot.number}</b><div style={{ color: '#fff', fontSize: 12, marginTop: 5 }}>{shot.summary}</div><div style={{ color: '#b9b6c4', fontSize: 11, marginTop: 6 }}>En escena: {shot.cast.join(', ') || '—'}</div>{shot.performances.map((p,j)=><div key={j} style={{ color: '#d7c8f2', fontSize: 10, marginTop: 5 }}>{p.speaker}: {p.emotion} · {p.action} · cámara {p.camera}</div>)}</div>)}</div>
      <p style={{ color: '#ffcf82', fontSize: 10, lineHeight: 1.5, marginBottom: 0 }}>Transparencia: esta primera versión es un motor propio de dirección por reglas y continuidad; todavía no es un modelo neuronal generativo ni crea imágenes nuevas por sí solo. No usa Runway, Kling ni otro generador externo.</p>
    </section>

    <section style={panel}><b>Motor de vídeo</b><p style={{ color: '#d2d0da', lineHeight: 1.55 }}>Cada personaje habla únicamente en su turno, con su propia línea de diálogo y sin narrador. No se agrega voz en off. Los personajes cartoon 2D pueden caminar, correr, sentarse, arrodillarse, caer, levantarse, abrazar, llorar, saludar, señalar y usar el teléfono. El director cambia los gestos, la posición y las reacciones según cada toma. Las fotos PNG sirven como referencia de color para dibujar personajes 2D articulados. Brazos, piernas, cabeza, ojos y boca se animan según la acción y el diálogo; la sincronización de la boca es aproximada, no fonética exacta.</p><p style={{ color: '#ffcf82' }}>Las voces se generan en tu servidor con eSpeak NG, un motor de código abierto que no usa créditos ni API de pago. El servidor incorpora el audio y los subtítulos al MP4. La voz es sintética y su acento/calidad dependen del paquete de voz instalado.</p></section>
    <button onClick={generateOnOwnServer} disabled={busy} style={{ ...button, width: '100%', fontSize: 16, opacity: busy ? .55 : 1 }}>{busy ? 'Generando…' : 'Generar vídeo con voces gratis'}</button>
    {status && <p style={{ color: '#83d67a' }}>{status}</p>}{error && <p style={{ color: '#ff6f9c' }}>{error}</p>}
    <canvas ref={canvasRef} width={dimensions[0]} height={dimensions[1]} style={{ width: '100%', maxWidth: format === '9:16' ? 380 : '100%', aspectRatio: `${dimensions[0]}/${dimensions[1]}`, display: busy ? 'block' : 'none', margin: '16px auto', background: '#000' }} />
    {video && <section style={panel}><video src={video} controls playsInline style={{ width: '100%', maxWidth: format === '9:16' ? 380 : '100%', display: 'block', margin: 'auto' }} /><a href={videoDownload || video} download={`la-pauta-videoshot-${format.replace(':', 'x')}.${extension}`} style={{ ...button, display: 'inline-block', marginTop: 12, textDecoration: 'none' }}>Descargar {extension.toUpperCase()}</a>{extension !== 'mp4' && <p style={{ color: '#ffcf82' }}>Este navegador no pudo codificar MP4; se generó WebM, un formato compatible alternativo.</p>}</section>}
  </main>;
}

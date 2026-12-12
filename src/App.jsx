import { useEffect, useMemo, useRef, useState } from 'react';
import { makeEnvelope, shotComposition } from './acting-engine.js';
import { sampleDialogueSync } from './animation/dialogue-sync.js';
import { createPuppetStage } from './puppet-2d.js';
import { directScene } from './scene-director.js';
import { getMobileRuntimeProfile } from './mobile-runtime.js';
import { drawFrutiBackdrop } from './fruti-backdrop.js';
import { buildDirectorPlan, directorStatus } from './director-ai.js';
import { buildProductionPayload, checkProductionServer, submitProductionJob, waitForProductionResult } from './production-api.js';
import { createWebCodecsMp4Capture } from './mp4-export.js';

const FORMATS = { '9:16': [720, 1280], '16:9': [1280, 720] };
const VOICE_PRESETS = [
  { id: 'Pedro', voice: 'Pedro', engine: 'neural', language: 'es-US', label: 'Pedro · Español latino' },
  { id: 'Lupe', voice: 'Lupe', engine: 'neural', language: 'es-US', label: 'Lupe · Español latino' },
  { id: 'Sergio', voice: 'Sergio', engine: 'neural', language: 'es-ES', label: 'Sergio · Español España' },
  { id: 'Andres', voice: 'Andres', engine: 'neural', language: 'es-MX', label: 'Andrés · Español México' },
  { id: 'Penelope', voice: 'Penelope', engine: 'standard', language: 'es-US', label: 'Penélope · Español latino' },
  { id: 'Miguel', voice: 'Miguel', engine: 'standard', language: 'es-US', label: 'Miguel · Español latino' },
  { id: 'Enrique', voice: 'Enrique', engine: 'standard', language: 'es-ES', label: 'Enrique · Español España' },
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

let puterPromise;
async function getPuter() {
  if (window.puter) return window.puter;
  if (!puterPromise) puterPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://js.puter.com/v2/';
    script.onload = () => window.puter ? resolve(window.puter) : reject(new Error('Puter.js no está disponible.'));
    script.onerror = () => { puterPromise = null; reject(new Error('No se pudo cargar el servicio de voz. Comprueba tu conexión.')); };
    document.head.appendChild(script);
  });
  return puterPromise;
}

async function getVoice(puter, context, voice, text) {
  let audio;
  try {
    audio = await puter.ai.txt2speech(text, voice);
  } catch (error) {
    throw new Error(`No se pudo generar la voz asignada (${voice.label || voice.voice}): ${error?.message || 'error de conexión'}.`);
  }
  const source = audio?.src || audio?.currentSrc;
  if (!source) throw new Error(`La voz ${voice.label || voice.voice} no devolvió un audio válido.`);
  let response;
  try {
    response = await fetch(source);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  } catch (browserError) {
    if (/^https?:\/\//i.test(source) && typeof puter.net?.fetch === 'function') {
      try {
        response = await puter.net.fetch(source);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
      } catch (puterError) {
        throw new Error(`La voz ${voice.label || voice.voice} se generó, pero no se pudo descargar (navegador: ${browserError?.message || 'fallo de red'}; Puter: ${puterError?.message || 'fallo de red'}).`);
      }
    } else {
      throw new Error(`La voz ${voice.label || voice.voice} se generó, pero el navegador no pudo leer el audio (${browserError?.message || 'fallo de red'}).`);
    }
  }
  const data = await response.arrayBuffer();
  if (!data.byteLength) throw new Error(`El audio de ${voice.label || voice.voice} llegó vacío.`);
  try {
    return await context.decodeAudioData(data);
  } catch (error) {
    throw new Error(`El audio de ${voice.label || voice.voice} no se pudo decodificar: ${error?.message || 'formato no válido'}.`);
  }
}

function audioBufferToWavDataUrl(buffer) {
  const samples = buffer.getChannelData(0);
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const writeText = (offset, value) => { for (let i = 0; i < value.length; i += 1) bytes[offset + i] = value.charCodeAt(i); };
  writeText(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeText(8, 'WAVE');
  writeText(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i += 1) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true);
  }
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return 'data:audio/wav;base64,' + btoa(binary);
}

async function buildSpanishVoiceTracks(shots, characters, assignments) {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) throw new Error('Este navegador no permite preparar las voces para el servidor.');
  const context = new AudioContextClass();
  try {
    await context.resume();
    const puter = await getPuter();
    const tracks = [];
    for (let takeIndex = 0; takeIndex < shots.length; takeIndex += 1) {
      const parts = [];
      for (const line of shots[takeIndex]) {
        const voice = assignedVoice(line.voice, characters, assignments);
        const audio = await getVoice(puter, context, voice, line.text);
        parts.push({ audio, text: line.text, speaker: line.voice });
      }
      const gapSamples = Math.round(context.sampleRate * 0.45);
      const totalSamples = parts.reduce((total, part) => total + part.audio.length, 0) + Math.max(0, parts.length - 1) * gapSamples;
      const combined = context.createBuffer(1, Math.max(1, totalSamples), context.sampleRate);
      const output = combined.getChannelData(0);
      const cues = [];
      let cursor = 0;
      for (let i = 0; i < parts.length; i += 1) {
        const part = parts[i];
        const length = Math.min(part.audio.length, output.length - cursor);
        const left = part.audio.getChannelData(0);
        const right = part.audio.numberOfChannels > 1 ? part.audio.getChannelData(1) : left;
        for (let sample = 0; sample < length; sample += 1) output[cursor + sample] = (left[sample] + right[sample]) * 0.5;
        const start = cursor / context.sampleRate;
        cursor += length;
        cues.push({ speaker: part.speaker, text: part.text, startSeconds: start, endSeconds: cursor / context.sampleRate });
        if (i < parts.length - 1) cursor += gapSamples;
      }
      tracks.push({ mimeType: 'audio/wav', dataUrl: audioBufferToWavDataUrl(combined), cues });
    }
    return tracks;
  } finally {
    await context.close().catch(() => {});
  }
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

  async function generateOnOwnServer() {
    setError(''); setStatus(''); setVideo(''); setVideoDownload('');
    if (parsed.error) { setError(parsed.error); return; }
    if (shotCount < 2 || shotCount > 6 || shotCount !== selectedTakes) { setError('Completa las 2 a 6 tomas seleccionadas antes de enviar el guion.'); return; }
    if (!serverStatus.generationReady) { setError('El servidor está conectado o configurado, pero todavía no tiene un motor generativo real disponible.'); return; }
    setBusy(true);
    try {
      setStatus('Generando voces en español para cada toma…');
      const voiceTracks = await buildSpanishVoiceTracks(parsed.shots, characters, voiceAssignments);
      setStatus('Preparando fotos y diálogos para el servidor propio…');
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
        voiceTracks,
      });
      const jobId = await submitProductionJob(serverUrl, payload, fetch, serverToken);
      setStatus('Trabajo enviado al servidor. Esperando la producción…');
      const result = await waitForProductionResult(serverUrl, jobId, {
        token: serverToken,
        onProgress: (job) => setStatus(`Producción propia: ${job.phase || job.status} · ${Math.round(job.progress || 0)}%`),
      });
      setVideo(result.url);
      setVideoDownload(result.downloadUrl || result.url);
      setExtension((result.mimeType || '').includes('mp4') ? 'mp4' : 'webm');
      setStatus('Vídeo terminado por el servidor propio.');
    } catch (caught) {
      setError(caught?.message || 'No se pudo completar la generación en el servidor.');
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

  async function generate() {
    setError(''); setStatus(''); setVideo(''); setVideoDownload('');
    if (parsed.error) { setError(parsed.error); return; }
    if (shotCount !== selectedTakes) { setError(`Has elegido ${selectedTakes} tomas, pero el guion contiene ${shotCount}. Revisa los encabezados TOMA 1 a TOMA ${selectedTakes}.`); return; }
    const emptyTake = parsed.shots.findIndex((shot) => !shot.length);
    if (emptyTake !== -1) { setError(`Completa la TOMA ${emptyTake + 1} con al menos un diálogo de personaje.`); return; }
    const names = characters.map((person) => normalize(person.name.trim()));
    const missingName = speakers.find((name) => !names.includes(name));
    if (missingName) { setError(`Agrega el personaje ${missingName} en la lista.`); return; }
    const missingPhoto = speakers.find((name) => !characters.find((person) => normalize(person.name.trim()) === name)?.file);
    if (missingPhoto) { setError(`Falta la fotografía de ${missingPhoto}. Sube las fotos de todos los personajes que hablan.`); return; }
    const nonPngPhoto = speakers.find((name) => !isPngImage(characters.find((person) => normalize(person.name.trim()) === name)?.file));
    if (nonPngPhoto) { setError(`La imagen de ${nonPngPhoto} debe estar en formato PNG. Exporta la foto como PNG y vuelve a subirla.`); return; }
    if (!canvasRef.current?.captureStream || typeof MediaStream === 'undefined') { setError('Este navegador no permite capturar el escenario. Prueba Chrome, Edge o Safari actualizado.'); return; }

    setBusy(true);
    let audioContext;
    let riggedStage;
    let stream;
    let renderTimer;
    let originalCanvasStyle = null;
    let recorder;
    let canvasStream;
    let destination;
    let mp4Capture;
    let mime = '';
    let ext = '';
    let chunks = [];
    let done;
    let exportMode = '';
    try {
      audioContext = new (window.AudioContext || window.webkitAudioContext)();
      await audioContext.resume();
      setStatus('Generando voces…');
      const puter = await getPuter();
      setStatus('Preparando el escenario 2D…');
      riggedStage = createPuppetStage({ width: dimensions[0], height: dimensions[1] });
      for (const person of characters) {
        const name = normalize(person.name.trim());
        if (!name || !speakers.includes(name)) continue;
        await riggedStage.addPhotoCharacter(name, person.file, (message) => setStatus(name + ': ' + message), person.fruitType || 'mango');
      }
      const itemsByShot = [];
      for (let index = 0; index < shotCount; index += 1) {
        let cursor = 0.25;
        const items = [];
        for (const [dialogueIndex, line] of parsed.shots[index].entries()) {
          for (const text of splitText(line.text)) {
            setStatus(`Generando voz de ${line.voice} (${assignedVoice(line.voice, characters, voiceAssignments).label})…`);
            const voiceConfig = assignedVoice(line.voice, characters, voiceAssignments);
            const buffer = await getVoice(puter, audioContext, voiceConfig, text);
            const rate = 1;
            const item = { ...line, text, directorLineIndex: dialogueIndex, buffer, rate, env: makeEnvelope(buffer), start: cursor, end: cursor + buffer.duration / rate };
            items.push(item);
            cursor = item.end + 0.32;
          }
        }
        itemsByShot.push({ items, duration: Math.max(30, cursor + 0.25) });
      }
      let elapsed = 0;
      itemsByShot.forEach((shot) => { shot.start = elapsed; elapsed += shot.duration; });
      const total = elapsed;

      const canvas = canvasRef.current;
      const [width, height] = dimensions;
      const ctx = canvas.getContext('2d');
      const offscreen = document.createElement('canvas');
      offscreen.width = width; offscreen.height = height;
      const stage = offscreen.getContext('2d');
      // Los fondos no cambian dentro de una toma. Se dibujan una sola vez
      // para que el render de cada fotograma se concentre en los personajes.
      const backdropCanvases = await Promise.all(Array.from({ length: shotCount }, async (_, shotIndex) => {
        const backdrop = document.createElement('canvas');
        backdrop.width = width; backdrop.height = height;
        const backdropContext = backdrop.getContext('2d');
        const uploadedBackground = takeBackgroundFiles[shotIndex];
        if (uploadedBackground) {
          const image = await imageFromFile(uploadedBackground);
          backdropContext.drawImage(image, 0, 0, width, height);
          URL.revokeObjectURL(image.src);
        } else {
          const sceneText = parsed.shots[shotIndex].map((line) => [line.text, line.action].filter(Boolean).join(' ')).join(' ');
          drawFrutiBackdrop(backdropContext, width, height, shotIndex, null, sceneText);
        }
        if (colorApplied && colorTarget === 'background' && (selectedSceneColor === 'all' || Number(selectedSceneColor) === shotIndex)) {
          backdropContext.save();
          backdropContext.globalCompositeOperation = 'source-atop';
          backdropContext.globalAlpha = color.a;
          backdropContext.fillStyle = color.hex;
          backdropContext.fillRect(0, 0, width, height);
          backdropContext.restore();
        }
        return backdrop;
      }));
      const drawShot = (index, time) => {
        const plan = itemsByShot[index];
        const local = Math.max(0, time - plan.start);
        const current = plan.items.find((item) => local >= item.start && local < item.end);
        const previous = [...plan.items].reverse().find((item) => item.end <= local);
        const activeName = current?.voice;
        stage.clearRect(0, 0, width, height);
        // Cámara 2D cinematográfica: cada toma tiene un encuadre y un movimiento
        // suave distintos, sin recortar bruscamente a los personajes.
        const shotProgress = Math.max(0, Math.min(1, local / Math.max(0.1, plan.duration)));
        const cameraStyles = [
          { zoom: 1.035, driftX: -0.012, driftY: 0.004 },
          { zoom: 1.085, driftX: 0.014, driftY: -0.006 },
          { zoom: 1.055, driftX: -0.009, driftY: -0.004 },
          { zoom: 1.095, driftX: 0.01, driftY: 0.005 },
          { zoom: 1.025, driftX: 0.006, driftY: -0.003 },
          { zoom: 1.07, driftX: -0.013, driftY: 0.002 },
        ];
        const camera = cameraStyles[index % cameraStyles.length];
        const zoom = 1 + (camera.zoom - 1) * (0.5 - 0.5 * Math.cos(shotProgress * Math.PI));
        const driftX = Math.sin(shotProgress * Math.PI) * camera.driftX * width;
        const driftY = Math.sin(shotProgress * Math.PI) * camera.driftY * height;
        stage.save();
        stage.translate(width * 0.5 + driftX, height * 0.5 + driftY);
        stage.scale(zoom, zoom);
        stage.translate(-width * 0.5, -height * 0.5);
        stage.drawImage(backdropCanvases[index], 0, 0, width, height);
        const shotPeople = [...new Set(plan.items.map((item) => item.voice).filter(Boolean))];
        const people = activeName && !shotPeople.includes(activeName) ? [activeName, ...shotPeople] : shotPeople;
        if (riggedStage) {
          const modelStates = {};
          const composition = shotComposition(index, people.length, width / height);
          people.forEach((name, personIndex) => {
            const isSpeaking = name === activeName;
            const item = isSpeaking ? current : previous;
            const elapsedLine = item ? Math.max(0, local - item.start) : 0;
            const actorX = composition.positions[personIndex] ?? 0;
            const partnerX = composition.positions.length > 1 ? composition.positions[personIndex === 0 ? 1 : 0] : 0;
            const activeItem = current || item;
            const activeItemIndex = activeItem ? plan.items.indexOf(activeItem) : -1;
            const contextBefore = activeItemIndex > 0
              ? plan.items.slice(Math.max(0, activeItemIndex - 3), activeItemIndex).map((entry) => entry.text).join(' ')
              : '';
            const contextAfter = activeItemIndex >= 0
              ? plan.items.slice(activeItemIndex + 1, activeItemIndex + 3).map((entry) => entry.text).join(' ')
              : '';
            const direction = directScene({
              text: current?.text || item?.text || '',
              explicitAction: current?.action || item?.action || '',
              isSpeaking,
              listenerText: current?.text || '',
              contextBefore,
              contextAfter,
            });
            const directorLineIndex = activeItem?.directorLineIndex;
            const plannedPerformance = Number.isInteger(directorLineIndex) ? directorPlan.shots[index]?.performances[directorLineIndex] : null;
            if (plannedPerformance && isSpeaking) {
              const actionMap = { walk: 'walk', run: 'run', jump: 'jump', 'walk-away': 'exit', exit: 'exit', point: 'point', hug: 'embrace', embrace: 'embrace', wave: 'wave', greet: 'greet', farewell: 'farewell', 'sad-reaction': 'cry', cry: 'cry', 'soft-gesture': 'reassure', reassure: 'reassure', gesture: 'talk', 'look-partner': 'turn', turn: 'turn', nod: 'nod', 'hand-on-chest': 'hand-on-chest', fall: 'fall', getup: 'getup', kneel: 'kneel', sit: 'sit', stand: 'stand', phone: 'phone', recoil: 'recoil', angry: 'angry', laugh: 'laugh', happy: 'happy' };
              const emotionMap = { enamorado: 'happy', enamorada: 'happy', alegre: 'happy', feliz: 'happy', enojado: 'angry', enojada: 'angry', triste: 'sad', sorprendido: 'surprise', sorprendida: 'surprise', asustado: 'afraid', asustada: 'afraid', serio: 'neutral', confiado: 'happy', pensativo: 'neutral' };
              direction.action = actionMap[plannedPerformance.action] || 'talk';
              direction.emotion = emotionMap[plannedPerformance.emotion] || 'neutral';
              direction.intensity = plannedPerformance.intensity;
            }
            const mouth = sampleDialogueSync({ text: item?.text || '', seconds: elapsedLine, duration: item ? item.buffer.duration / item.rate : 0, envelope: item?.env, rate: item?.rate || 1, isSpeaking });
            modelStates[name] = {
              shotIndex: index,
              characterIndex: personIndex,
              characterName: name,
              x: actorX,
              z: composition.depths[personIndex] ?? 0,
              lookAtX: partnerX,
              action: direction.action,
              actionTime: elapsedLine,
              time: local + index * 0.73,
              isSpeaking,
              speechLevel: mouth.speechLevel,
              viseme: mouth.viseme,
              emotion: direction.emotion,
              intensity: direction.intensity,
              cameraAngle: composition.cameraAngle,
              cameraHeight: composition.cameraHeight,
              cameraDistance: composition.cameraDistance,
              cameraTargetY: composition.cameraTargetY,
            };
          });
          if(colorApplied && colorTarget==='character' && selectedCharacterColor) riggedStage.setCharacterColor?.(selectedCharacterColor,color.hex,color.a);
          riggedStage.render(modelStates);
          stage.drawImage(riggedStage.canvas, 0, 0, width, height);
        }
        stage.restore();

      };
      // El escenario ahora es Canvas 2D articulado: es mucho más ligero que
      // WebGL y puede actualizarse a la misma cadencia que la captura móvil.
      let renderCalls = 0;
      const renderDurationsMs = [];
      let maxRenderMs = 0;
      let maxMainThreadBlockMs = 0;
      let longTaskCount = 0;
      let longTaskObserver = null;
      try {
        if ('PerformanceObserver' in window) {
          longTaskObserver = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              longTaskCount += 1;
              maxMainThreadBlockMs = Math.max(maxMainThreadBlockMs, Number(entry.duration) || 0);
            }
          });
          longTaskObserver.observe({ entryTypes: ['longtask'] });
        }
      } catch { longTaskObserver = null; }
      const render = (time) => {
        const renderStartedAt = performance.now();
        renderCalls += 1;
        window.__PAUTA_CAPTURE_DEBUG__ = {
          renderCalls, lastTime: time,
          canvasDisplay: getComputedStyle(canvas).display,
          canvasRect: (() => { const rect = canvas.getBoundingClientRect(); return { width: rect.width, height: rect.height, top: rect.top, bottom: rect.bottom }; })()
        };
        const index = Math.min(shotCount - 1, Math.max(0, itemsByShot.findIndex((shot) => time < shot.start + shot.duration)));
        // El fondo ya está cacheado; redibujar los personajes en cada tick
        // mantiene vivos parpadeos, gestos y caminatas a la cadencia de salida.
        drawShot(index, time);
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(offscreen, 0, 0);
        const item = itemsByShot[index].items.find((candidate) => time - itemsByShot[index].start >= candidate.start && time - itemsByShot[index].start < candidate.end);
        if (item) {
          ctx.fillStyle = 'rgba(12,10,14,.82)';
          const font = Math.round(width * 0.047);
          ctx.font = `800 ${font}px system-ui, sans-serif`;
          ctx.textAlign = 'left';
          const words = item.text.trim().split(/\s+/).filter(Boolean);
          const elapsed = Math.max(0, time - itemsByShot[index].start - item.start);
          const progress = Math.min(0.999, elapsed / Math.max(0.08, item.end - item.start));
          const activeWord = Math.min(words.length - 1, Math.floor(progress * words.length));
          const maxLineWidth = width * 0.82;
          const lines = [[]];
          let lineText = '';
          words.forEach((word, wordIndex) => {
            const candidate = lineText ? lineText + ' ' + word : word;
            if (lineText && ctx.measureText(candidate).width > maxLineWidth) {
              lines.push([{ word, wordIndex }]);
              lineText = word;
            } else {
              lines[lines.length - 1].push({ word, wordIndex });
              lineText = candidate;
            }
          });
          const boxHeight = (lines.length + 1) * font * 1.35 + 22;
          const boxTop = height - boxHeight - height * 0.055;
          ctx.fillRect(width * 0.045, boxTop, width * 0.91, boxHeight);
          ctx.fillStyle = colorApplied && colorTarget==='text' ? color.hex : COLORS[names.indexOf(item.voice) % COLORS.length];
          ctx.fillText(item.voice, width * 0.075, boxTop + font * 1.15);
          lines.slice(0, 4).forEach((line, row) => {
            let x = width * 0.075;
            const y = boxTop + font * (2.35 + row * 1.3);
            line.forEach(({ word, wordIndex }) => {
              ctx.fillStyle = colorApplied && colorTarget==='text' ? color.hex : (wordIndex === activeWord ? '#ffd84d' : '#ffffff');
              ctx.globalAlpha = colorApplied && colorTarget==='text' ? color.a : 1;
              ctx.fillText(word, x, y);
              ctx.globalAlpha = 1;
              x += ctx.measureText(word + ' ').width;
            });
          });
        }
        shapes.forEach(shape=>{
          const path=new Path2D(SHAPE_PATHS[shape.type]||SHAPE_PATHS.corazon);
          const size=shape.size/100*Math.min(width,height)*.22;
          ctx.save();ctx.translate(width*shape.x/100,height*shape.y/100);ctx.rotate(shape.rotation*Math.PI/180);ctx.scale(size/100,size/100);
          ctx.globalAlpha=shape.alpha??1;ctx.lineWidth=shape.strokeWidth||3;ctx.strokeStyle=shape.stroke||'#fff';ctx.fillStyle=shape.fill||'#ff2d55';
          if(shape.type==='marco'){ctx.stroke(path);}else{if(shape.fill!== 'none')ctx.fill(path);ctx.stroke(path);}ctx.restore();
        });
        // Algunos navegadores omiten cuadros de canvas idénticos. Este píxel
        // alterna dos tonos casi negros para mantener viva la pista de vídeo
        // durante pausas de diálogo sin alterar visualmente la escena.
        const capturePulse = Math.floor(time * runtimeProfile.frameRate) % 2 ? 2 : 3;
        ctx.fillStyle = `rgb(${capturePulse},${capturePulse},${capturePulse})`;
        ctx.fillRect(width - 1, height - 1, 1, 1);
        const renderDurationMs = performance.now() - renderStartedAt;
        renderDurationsMs.push(renderDurationMs);
        maxRenderMs = Math.max(maxRenderMs, renderDurationMs);
        window.__PAUTA_CAPTURE_DEBUG__ = {
          ...(window.__PAUTA_CAPTURE_DEBUG__ || {}),
          renderCalls,
          lastTime: time,
          lastRenderMs: renderDurationMs,
          maxRenderMs,
          averageRenderMs: renderDurationsMs.reduce((sum, value) => sum + value, 0) / renderDurationsMs.length,
          renderSamplesMs: [...renderDurationsMs],
          maxMainThreadBlockMs,
          longTaskCount,
          canvasDisplay: getComputedStyle(canvas).display,
          canvasRect: (() => { const rect = canvas.getBoundingClientRect(); return { width: rect.width, height: rect.height, top: rect.top, bottom: rect.bottom }; })()
        };
      };

      setStatus('Preparando grabación…');
      // El escenario 2D es ligero: usamos la captura nativa continua del
      // navegador. Evita que requestFrame manual deje la pista de vídeo corta
      // mientras el audio continúa hasta el final del guion.
      // Durante la grabación fijamos la previsualización dentro del viewport.
      // Algunos móviles suspenden la captura de canvas cuando queda fuera de
      // pantalla, aunque la pestaña siga activa.
      originalCanvasStyle = canvas.getAttribute('style');
      canvas.style.cssText += ';position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(100vw,380px);height:auto;max-width:100vw;max-height:100vh;z-index:9999;background:#000;';
      canvasStream = canvas.captureStream(runtimeProfile.frameRate);
      destination = audioContext.createMediaStreamDestination();
      stream = new MediaStream([...canvasStream.getVideoTracks(), ...destination.stream.getAudioTracks()]);
      mp4Capture = await createWebCodecsMp4Capture({
        videoStream: canvasStream,
        audioStream: destination.stream,
        width,
        height,
        frameRate: runtimeProfile.frameRate,
        sampleRate: audioContext.sampleRate,
        videoBitrate: runtimeProfile.videoBitsPerSecond,
        audioBitrate: 128000,
      });
      if (mp4Capture) {
        mime = 'video/mp4';
        ext = 'mp4';
        exportMode = 'webcodecs-mp4';
      } else {
        const webmOptions = [
          ['video/webm;codecs=vp9,opus', 'webm'], ['video/webm;codecs=vp8,opus', 'webm'], ['video/webm', 'webm'],
        ];
        const fallback = window.MediaRecorder && typeof MediaRecorder.isTypeSupported === 'function'
          ? webmOptions.find(([type]) => MediaRecorder.isTypeSupported(type))
          : null;
        if (!fallback) throw new Error('Este navegador no ofrece codificación H.264/AAC ni una grabación WebM compatible.');
        [mime, ext] = fallback;
        exportMode = 'mediarecorder-webm';
      }
      setExtension(ext);
      if (!mp4Capture) {
        if (!window.MediaRecorder) throw new Error('Este navegador no dispone de MediaRecorder para la alternativa WebM.');
        recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: runtimeProfile.videoBitsPerSecond });
        recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
        done = new Promise((resolve, reject) => { recorder.onstop = resolve; recorder.onerror = () => reject(new Error('Falló la grabación.')); });
        recorder.start(250);
      }
      const audioStart = audioContext.currentTime + 0.15;
      // Mantiene viva la pista de audio durante toda la duración visual,
      // incluso cuando hay pausas largas entre diálogos o al final de una toma.
      // Sin este tono silencioso, MediaRecorder corta la pista en el último
      // paquete de voz y el vídeo queda con decenas de segundos sin audio.
      const silence = audioContext.createGain();
      silence.gain.value = 0;
      const keepAudioTrackAlive = audioContext.createOscillator();
      keepAudioTrackAlive.frequency.value = 20;
      keepAudioTrackAlive.connect(silence);
      silence.connect(destination);
      keepAudioTrackAlive.start(audioStart);
      keepAudioTrackAlive.stop(audioStart + total + 0.3);
      itemsByShot.forEach((shot) => shot.items.forEach((item) => {
        const source = audioContext.createBufferSource(); source.buffer = item.buffer; source.playbackRate.value = item.rate;
        source.connect(destination); source.start(audioStart + shot.start + item.start);
      }));
      setStatus(ext === 'mp4' ? 'Generando MP4 H.264/AAC… Mantén esta pestaña abierta.' : 'Grabando vídeo WebM con audio… Mantén esta pestaña abierta.');
      const recordingStartedAt = performance.now();
      await new Promise((resolve) => {
        const tick = () => {
          // Un temporizador a la cadencia de salida evita que requestAnimationFrame
          // baje a 1–3 FPS cuando el navegador limita la pestaña o el móvil.
          const time = (performance.now() - recordingStartedAt) / 1000;
          render(Math.min(total - 0.001, Math.max(0, time)));
          if (time >= total) {
            if (renderTimer) window.clearInterval(renderTimer);
            renderTimer = null;
            resolve();
          }
        };
        tick();
        renderTimer = window.setInterval(tick, 1000 / runtimeProfile.frameRate);
      });
      let finalBlob;
      if (mp4Capture) {
        finalBlob = await mp4Capture.finish();
      } else {
        if (recorder?.state === 'recording') recorder.stop();
        await done;
        finalBlob = new Blob(chunks, { type: mime });
      }
      stream.getTracks().forEach((track) => track.stop());
      await audioContext.close();
      if (originalCanvasStyle === null) canvas.removeAttribute('style'); else canvas.setAttribute('style', originalCanvasStyle);
      for (const entry of longTaskObserver?.takeRecords() || []) {
        longTaskCount += 1;
        maxMainThreadBlockMs = Math.max(maxMainThreadBlockMs, Number(entry.duration) || 0);
      }
      longTaskObserver?.disconnect();
      window.__PAUTA_CAPTURE_DEBUG__ = {
        ...(window.__PAUTA_CAPTURE_DEBUG__ || {}),
        renderCalls, finished: true, exportMode, extension: ext,
        videoTrackState: canvasStream.getVideoTracks()[0]?.readyState,
        maxRenderMs, maxMainThreadBlockMs, longTaskCount,
        renderSamplesMs: [...renderDurationsMs]
      };
      const finalVideoUrl = URL.createObjectURL(finalBlob);
      setVideo(finalVideoUrl);
      setVideoDownload(finalVideoUrl);
      setStatus(`Video listo · ${shotCount} tomas · ${Math.round(total)} s · ${ext.toUpperCase()}.`);
    } catch (caught) {
      console.error(caught);
      if (renderTimer) window.clearInterval(renderTimer);
      if (recorder?.state === 'recording') recorder.stop();
      if (mp4Capture) { try { await mp4Capture.cancel(); } catch { /* Se conserva el error original de exportación. */ } }
      stream?.getTracks().forEach((track) => track.stop());
      if (audioContext && audioContext.state !== 'closed') await audioContext.close();
      setError(caught?.message || 'No se pudo crear el video.'); setStatus('');
    } finally { riggedStage?.dispose(); setBusy(false); }
  }

  const panel = { background: 'linear-gradient(145deg,rgba(30,27,43,.96),rgba(18,17,27,.98))', border: '1px solid rgba(255,255,255,.1)', borderRadius: 22, padding: 20, marginBottom: 18 };
  const button = { background: 'linear-gradient(135deg,#ffdf75,#ff9b69)', color: '#21131a', border: 0, borderRadius: 999, padding: '12px 18px', fontWeight: 800, cursor: 'pointer' };
  return <main style={{ maxWidth: 820, margin: '0 auto', padding: 22, color: '#fff', minHeight: '100vh', background: 'radial-gradient(ellipse at 12% 0%,rgba(130,62,125,.28),transparent 38%),#111018', fontFamily: 'system-ui,sans-serif' }}>
    <h1>La Pauta VideoShot</h1>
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
    <section style={{ ...panel, border: '1px solid rgba(255,212,92,.5)' }}>
      <b>Servidor propio de producción</b>
      <p style={{ color: '#d2d0da', lineHeight: 1.5 }}>La página puede enviar las fotos y el guion a tu propio servidor. La dirección y el token de acceso de tu servidor se guardan solo en este navegador. La clave del proveedor de vídeo va únicamente en el servidor; nunca la pegues aquí.</p>
      <input aria-label="Dirección del servidor propio" value={serverUrl} disabled={busy} onChange={(event) => setServerUrl(event.target.value)} placeholder="https://tu-servidor.com" style={{ width: '100%', boxSizing: 'border-box', padding: 11, borderRadius: 9, background: '#111014', color: '#fff', border: '1px solid #494555' }} />
      <input aria-label="Token de acceso del servidor" type="password" autoComplete="off" value={serverToken} disabled={busy} onChange={(event) => setServerToken(event.target.value)} placeholder="Token de acceso del servidor" style={{ width: '100%', boxSizing: 'border-box', padding: 11, marginTop: 8, borderRadius: 9, background: '#111014', color: '#fff', border: '1px solid #494555' }} />
      <button type="button" disabled={busy || serverChecking} onClick={verifyProductionServer} style={{ ...button, marginTop: 10, background: '#393247', color: '#fff' }}>{serverChecking ? 'Comprobando…' : 'Comprobar servidor'}</button>
      <p role="status" style={{ color: serverStatus.generationReady ? '#83d67a' : '#ffcf82', fontSize: 12, lineHeight: 1.5, marginBottom: 0 }}>
        {serverStatus.online ? 'Servidor conectado. ' : ''}{serverStatus.message}
      </p>
      <button type="button" disabled={busy || !serverStatus.generationReady} onClick={generateOnOwnServer} style={{ ...button, width: '100%', marginTop: 12, opacity: serverStatus.generationReady ? 1 : .55 }}>
        Generar en mi servidor propio
      </button>
    </section>
    <section style={panel}><b>Motor de vídeo</b><p style={{ color: '#d2d0da', lineHeight: 1.55 }}>Cada personaje habla únicamente en su turno, con su propia línea de diálogo y sin narrador. No se agrega voz en off. Los personajes cartoon 2D pueden caminar, correr, sentarse, arrodillarse, caer, levantarse, abrazar, llorar, saludar, señalar y usar el teléfono. El director cambia los gestos, la posición y las reacciones según cada toma. Las fotos PNG sirven como referencia de color para dibujar personajes 2D articulados. Brazos, piernas, cabeza, ojos y boca se animan según la acción y el diálogo; la sincronización de la boca es aproximada, no fonética exacta.</p><p style={{ color: '#ffcf82' }}>Aviso: la síntesis de voz actual sigue usando Puter.js y requiere conexión a internet. La ilustración y la animación 2D se ejecutan localmente en el navegador.</p></section>
    <button onClick={generate} disabled={busy} style={{ ...button, width: '100%', fontSize: 16, opacity: busy ? .65 : 1 }}>{busy ? 'Generando…' : 'Generar video'}</button>
    {status && <p style={{ color: '#83d67a' }}>{status}</p>}{error && <p style={{ color: '#ff6f9c' }}>{error}</p>}
    <canvas ref={canvasRef} width={dimensions[0]} height={dimensions[1]} style={{ width: '100%', maxWidth: format === '9:16' ? 380 : '100%', aspectRatio: `${dimensions[0]}/${dimensions[1]}`, display: busy ? 'block' : 'none', margin: '16px auto', background: '#000' }} />
    {video && <section style={panel}><video src={video} controls playsInline style={{ width: '100%', maxWidth: format === '9:16' ? 380 : '100%', display: 'block', margin: 'auto' }} /><a href={videoDownload || video} download={`la-pauta-videoshot-${format.replace(':', 'x')}.${extension}`} style={{ ...button, display: 'inline-block', marginTop: 12, textDecoration: 'none' }}>Descargar {extension.toUpperCase()}</a>{extension !== 'mp4' && <p style={{ color: '#ffcf82' }}>Este navegador no pudo codificar MP4; se generó WebM, un formato compatible alternativo.</p>}</section>}
  </main>;
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { getMobileRuntimeProfile } from './mobile-runtime.js';
import { buildDirectorPlan, directorStatus } from './director-ai.js';
import { buildProductionPayload, checkProductionServer, submitProductionJob, waitForProductionResult, waitForProductionServer } from './production-api.js';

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
async function createAutoCharacterFile(name, index = 0, fruitType = 'mango') {
  const designs = {
    mango: { main:'#f5a623', shade:'#a84e12', light:'#ffe08a', leaf:'#438b42', shape:'M256 74 C174 69 116 133 126 234 C136 343 190 404 256 405 C322 404 376 343 386 234 C396 133 338 69 256 74Z', detail:'<path d="M160 170 Q185 118 226 116" fill="none" stroke="#fff0ba" stroke-width="13" stroke-linecap="round" opacity=".45"/>' },
    strawberry: { main:'#e84259', shade:'#94243d', light:'#ff9b9e', leaf:'#39894a', shape:'M256 68 C178 58 121 116 126 207 C131 288 210 379 256 411 C302 379 381 288 386 207 C391 116 334 58 256 68Z', detail:Array.from({length:18},(_,i)=>{const x=166+(i%5)*42+(Math.floor(i/5)%2)*12,y=153+Math.floor(i/5)*49;return '<ellipse cx="'+x+'" cy="'+y+'" rx="5" ry="10" fill="#ffd56d" transform="rotate(18 '+x+' '+y+')" />';}).join('') },
    orange: { main:'#ff982e', shade:'#a94d13', light:'#ffd08a', leaf:'#438b42', shape:'M256 70 C177 70 119 132 119 236 C119 340 180 405 256 405 C332 405 393 340 393 236 C393 132 335 70 256 70Z', detail:'<g fill="#ffd08a" opacity=".28"><circle cx="171" cy="176" r="5"/><circle cx="340" cy="205" r="5"/><circle cx="188" cy="302" r="4"/><circle cx="325" cy="321" r="5"/><circle cx="254" cy="143" r="4"/></g>' },
    apple: { main:'#d94342', shade:'#802b35', light:'#ff9b84', leaf:'#438b42', shape:'M256 116 C219 82 165 90 139 135 C102 198 129 333 197 386 C221 405 242 395 256 389 C270 395 291 405 315 386 C383 333 410 198 373 135 C347 90 293 82 256 116Z', detail:'<path d="M166 174 Q187 125 218 128" fill="none" stroke="#ffd0b0" stroke-width="12" stroke-linecap="round" opacity=".42"/>' },
    pineapple: { main:'#e9b83f', shade:'#8d6420', light:'#ffe58a', leaf:'#32834a', shape:'M256 106 L350 139 L374 239 L337 360 L256 407 L175 360 L138 239 L162 139Z', detail:'<path d="M160 158 L352 351 M352 158 L160 351 M138 239 H374 M256 106 V407" fill="none" stroke="#a77924" stroke-width="8" opacity=".65"/>' },
    banana: { main:'#f5d44e', shade:'#9b7622', light:'#fff0a1', leaf:'#4a8a3f', shape:'M146 112 C194 66 306 69 360 130 C404 180 383 297 316 366 C255 429 160 395 129 324 C105 270 119 164 146 112Z', detail:'<path d="M164 145 Q205 94 269 111" fill="none" stroke="#fff3b5" stroke-width="15" stroke-linecap="round" opacity=".55"/>' },
    pear: { main:'#9acb4b', shade:'#4b7629', light:'#d8f29a', leaf:'#438b42', shape:'M256 80 C217 80 226 154 192 193 C133 260 143 359 211 394 C240 409 272 409 301 394 C369 359 379 260 320 193 C286 154 295 80 256 80Z', detail:'<path d="M170 282 Q180 220 222 207" fill="none" stroke="#eaffba" stroke-width="13" stroke-linecap="round" opacity=".5"/>' },
    coconut: { main:'#98613e', shade:'#4e3026', light:'#d6a078', leaf:'#438b42', shape:'M256 77 C173 77 118 143 118 239 C118 335 176 404 256 404 C336 404 394 335 394 239 C394 143 339 77 256 77Z', detail:'<path d="M158 174 Q183 117 226 116" fill="none" stroke="#e6bd96" stroke-width="12" stroke-linecap="round" opacity=".35"/>' }
  };
  const p = designs[fruitType] || designs.mango;
  const shirt = ['#243b65','#6b294f','#285b4b','#5b3b83','#31556c'][index % 5];
  const safeName = String(name).replace(/[&<>"]/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="768" height="1024" viewBox="0 0 512 682">
  <defs>
    <linearGradient id="fruit" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${p.light}"/><stop offset=".38" stop-color="${p.main}"/><stop offset="1" stop-color="${p.shade}"/></linearGradient>
    <linearGradient id="cloth" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ffffff" stop-opacity=".28"/><stop offset=".45" stop-color="${shirt}"/><stop offset="1" stop-color="#090d1b"/></linearGradient>
    <linearGradient id="skin" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ffd9ae"/><stop offset="1" stop-color="#b96e4c"/></linearGradient>
    <filter id="shadow" x="-30%" y="-30%" width="160%" height="170%"><feGaussianBlur stdDeviation="7"/></filter>
  </defs>
  <ellipse cx="256" cy="652" rx="115" ry="17" fill="#000" opacity=".23" filter="url(#shadow)"/>
  <path d="M231 104 Q222 57 260 31 Q285 19 306 38 Q291 75 264 111Z" fill="${p.leaf}" stroke="#245a32" stroke-width="8"/>
  <path d="M254 91 Q282 57 300 43" fill="none" stroke="#b6d88b" stroke-width="5" stroke-linecap="round"/>
  <path d="M247 108 Q220 72 194 78 Q198 112 244 130" fill="${p.leaf}" stroke="#245a32" stroke-width="7"/>
  <path d="${p.shape}" fill="url(#fruit)" stroke="${p.shade}" stroke-width="10" stroke-linejoin="round"/>
  ${p.detail}
  <ellipse cx="201" cy="246" rx="38" ry="48" fill="#fff" stroke="#643d31" stroke-width="5"/>
  <ellipse cx="311" cy="246" rx="38" ry="48" fill="#fff" stroke="#643d31" stroke-width="5"/>
  <ellipse cx="211" cy="251" rx="17" ry="25" fill="#49302a"/><ellipse cx="301" cy="251" rx="17" ry="25" fill="#49302a"/>
  <circle cx="217" cy="239" r="7" fill="#fff"/><circle cx="307" cy="239" r="7" fill="#fff"/>
  <path d="M164 188 Q197 164 228 185 M284 185 Q316 164 348 188" fill="none" stroke="${p.shade}" stroke-width="10" stroke-linecap="round"/>
  <ellipse cx="164" cy="302" rx="26" ry="13" fill="#ff8b82" opacity=".42"/><ellipse cx="348" cy="302" rx="26" ry="13" fill="#ff8b82" opacity=".42"/>
  <path d="M224 326 Q256 351 288 326" fill="none" stroke="#682b35" stroke-width="11" stroke-linecap="round"/>
  <path d="M175 404 Q256 372 337 404 L363 536 Q256 574 149 536Z" fill="url(#cloth)" stroke="#111a2b" stroke-width="9"/>
  <path d="M202 405 L256 462 L310 405" fill="none" stroke="#f6d8a9" stroke-width="8"/>
  <path d="M181 426 Q145 438 132 493 L115 550" fill="none" stroke="${p.shade}" stroke-width="34" stroke-linecap="round"/>
  <path d="M331 426 Q367 438 380 493 L397 550" fill="none" stroke="${p.shade}" stroke-width="34" stroke-linecap="round"/>
  <path d="M115 550 Q101 566 118 579 Q136 586 149 566 L142 548Z M397 550 Q411 566 394 579 Q376 586 363 566 L370 548Z" fill="url(#skin)" stroke="#704b3b" stroke-width="6"/>
  <path d="M190 545 L187 625 Q187 640 205 640 H235 Q248 636 245 620 L250 551Z M262 551 L267 620 Q264 636 277 640 H307 Q325 640 325 625 L322 545Z" fill="#27344d" stroke="#111a2b" stroke-width="8"/>
  <path d="M177 624 Q211 610 246 626 L251 651 Q215 664 176 650Z M261 626 Q296 610 335 624 L336 650 Q297 664 258 651Z" fill="#171b2b" stroke="#080b13" stroke-width="8"/>
  <path d="M184 634 L237 634 M270 634 L324 634" stroke="#d7dce8" stroke-width="5" opacity=".65"/>
  <path d="M256 463 V538" stroke="#f5dca6" stroke-width="5" opacity=".7"/>
  <circle cx="256" cy="494" r="7" fill="#f5dca6"/><circle cx="256" cy="520" r="7" fill="#f5dca6"/>
  <path d="M156 443 Q130 452 119 482 M356 443 Q382 452 393 482" fill="none" stroke="#ffffff" stroke-width="7" opacity=".2"/>
  </svg>`;
  const image = new Image();
  const source = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = source; });
    const canvas = document.createElement('canvas'); canvas.width = 768; canvas.height = 1024;
    const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('No se pudo crear el personaje 3D de referencia.');
    ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('No se pudo preparar el personaje de referencia.');
    return new File([blob], 'personaje-' + fruitType + '-' + index + '.png', { type: 'image/png', lastModified: Date.now() });
  } finally { URL.revokeObjectURL(source); }
}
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
    try { return localStorage.getItem('pauta-videoshot-server') || 'https://la-pauta-videoshot-api.onrender.com'; }
    catch { return 'https://la-pauta-videoshot-api.onrender.com'; }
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
  useEffect(() => { setSelectedTakes(Math.max(1, shotCount)); }, [shotCount]);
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
    if (serverChecking || busy) return;
    setServerChecking(true);
    setServerStatus({ online: false, generationReady: false, message: 'Comprobando conexión con Render…' });
    try {
      const checked = await checkProductionServer(serverUrl, fetch);
      setServerStatus(checked);
      try {
        if (serverUrl.trim()) localStorage.setItem('pauta-videoshot-server', serverUrl.trim());
        else localStorage.removeItem('pauta-videoshot-server');
        if (serverToken.trim()) localStorage.setItem('pauta-videoshot-server-token', serverToken.trim());
        else localStorage.removeItem('pauta-videoshot-server-token');
      } catch { /* El almacenamiento del navegador puede estar deshabilitado. */ }
    } finally {
      setServerChecking(false);
    }
  }

  async function generateOnOwnServer() {
    setError(''); setStatus(''); setVideo(''); setVideoDownload('');
    if (parsed.error) { setError(parsed.error); return; }
    if (!parsed.shots[0]?.length) { setError('Completa la TOMA 1 con al menos un diálogo de personaje.'); return; }
    if (shotCount < 2 || shotCount > 6 || parsed.shots.some((take) => !take.length)) { setError('El guion debe tener entre 2 y 6 tomas y cada toma debe incluir al menos un diálogo válido. Usa TOMA 1, TOMA 2, etc.'); return; }
    if (!serverStatus.generationReady) { setError('Conecta un servidor propio con un motor generativo disponible antes de producir el vídeo.'); return; }
    setBusy(true);
    try {
      setStatus('Despertando y comprobando Render antes de enviar el vídeo…');
      await waitForProductionServer(serverUrl, {
        onWaiting: (attempt, total) => setStatus(`Esperando que Render despierte… comprobación ${attempt + 1} de ${total}`),
      });
      setStatus('Servidor listo. Diseñando personajes frutales completos como referencias para la animación 3D…');
      const usedNames = [...new Set(parsed.shots.flat().map((line) => normalize(line.voice)))];
      const remoteCharacters = [];
      for (let index = 0; index < usedNames.length; index += 1) {
        const name = usedNames[index];
        const fruitType = characters.find((person) => normalize(person.name.trim()) === name)?.fruitType || ['mango','strawberry','orange','apple','pineapple'][index % 5];
        const file = await createAutoCharacterFile(name, index, fruitType);
        const voiceId = voiceAssignments[name] || DEFAULT_VOICES[index % DEFAULT_VOICES.length];
        remoteCharacters.push({ name, file, fruitType, normalizedName: name, voiceId });
      }
      const generatedVoices = Object.fromEntries(remoteCharacters.map((person) => [person.normalizedName, person.voiceId]));
      const payload = await buildProductionPayload({ characters: remoteCharacters, shots: parsed.shots, format, voiceAssignments: generatedVoices, directorPlan, takeBackgroundFiles });
      setStatus(`Enviando el guion completo (${payload.takes.length} tomas) a Render en un solo trabajo…`);
      const jobId = await submitProductionJob(serverUrl, payload, fetch, serverToken);
      const result = await waitForProductionResult(serverUrl, jobId, {
        token: serverToken,
        maxPolls: payload.takes.length * 180 + 60,
        onProgress: (job) => setStatus(`Producción en Render: ${job.phase || job.status} · ${Math.round(job.progress || 0)}%`),
      });
      setVideo(result.url);
      setVideoDownload(result.downloadUrl || result.url);
      setExtension((result.mimeType || '').includes('mp4') ? 'mp4' : 'webm');
      setStatus('Vídeo terminado: todas las tomas se generaron por separado y se unieron correctamente.');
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
    <section style={{ ...panel, border: '2px solid #ffd45c', background: 'linear-gradient(135deg,rgba(255,212,92,.16),rgba(255,111,156,.10))' }}><b style={{ color: '#ffd45c', fontSize: 17 }}>PRODUCCIÓN: FRUTI-NOVELA 3D CINEMATOGRÁFICA</b><p style={{ marginBottom: 0, lineHeight: 1.6 }}>Los personajes se diseñan como referencias frutales de cuerpo completo y se envían al motor de vídeo para producir animación 3D CGI. Cada uno habla solo cuando le corresponde según el guion. La aplicación no utiliza narrador ni voz en off. Escribe toda la historia en un solo cuadro y marca sus divisiones con TOMA 1, TOMA 2, etc. El número de tomas se detecta automáticamente.</p></section>
    <p style={{ color: '#b9b6c4' }}>Escribe los nombres de tus personajes y sus diálogos. Las fotografías no son obligatorias: la aplicación crea automáticamente referencias de personajes frutales desde el guion.</p>
    <section style={panel}><b>Formato del vídeo</b><p style={{ color: '#ffcf82', fontSize: 12 }}>Perfil: {runtimeProfile.label}. Resolución: {dimensions[0]} × {dimensions[1]} · {runtimeProfile.frameRate} FPS.</p>{Object.keys(FORMATS).map((key) => <button key={key} style={{ ...button, background: format === key ? '#ffd45c' : '#33313d', color: format === key ? '#111' : '#fff' }} onClick={() => { setFormat(key); setVideo(''); }}>{key} {key === '9:16' ? 'vertical' : 'horizontal'}</button>)}<p style={{ color: '#d2d0da', fontSize: 12 }}>El número de tomas se detecta automáticamente en el guion.</p></section>
    <section style={panel}><b>Personajes y diseño de frutas</b><p style={{ color: '#ffcf82', fontSize: 13 }}>Los nombres iniciales se eligen al azar, pero puedes escribir el nombre que prefieras o tocar «Nombre aleatorio». Usa esos mismos nombres delante de cada diálogo en las tomas. Cada personaje tiene una voz seleccionable e independiente.</p><p style={{ color: '#b9b6c4' }}>La imagen es opcional: puedes dejar que la aplicación cree la referencia automáticamente. Elige la fruta de cada personaje. Si la imagen tiene fondo, el recorte superior se integra en la cabeza frutal y el cuerpo vectorial se anima por piezas. Si subes un PNG transparente de cuerpo entero, se conserva la ilustración completa y se anima como una figura, sin separar automáticamente brazos y piernas.</p><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 12 }}>{characters.map((person, index) => <div key={index} style={{ padding: 12, background: '#211f2c', borderRadius: 14 }}><input aria-label={`Nombre del personaje ${index + 1}`} value={person.name} disabled={busy} onChange={(event) => updateCharacter(index, { name: event.target.value })} placeholder="Escribe el nombre que quieras" style={{ width: '100%', boxSizing: 'border-box', padding: 9, background: '#111014', color: '#fff', border: '1px solid #494555', borderRadius: 8 }} /><button type="button" disabled={busy} onClick={() => updateCharacter(index, { name: randomCharacterName(characters.filter((_, i) => i !== index).map((item) => item.name)) })} style={{ marginTop: 6, padding: '6px 9px', borderRadius: 7, border: '1px solid #71677f', background: '#30283a', color: '#ffdf75', fontSize: 11 }}>🎲 Nombre aleatorio</button><label style={{ display: 'block', marginTop: 8, color: '#d8d1e6', fontSize: 12 }}>Fruta de la cabeza<select aria-label={`Fruta del personaje ${person.name || index + 1}`} value={person.fruitType || 'mango'} disabled={busy} onChange={(event) => updateCharacter(index, { fruitType: event.target.value })} style={{ display: 'block', width: '100%', marginTop: 5, padding: 9, color: '#fff', background: '#111014', border: '1px solid #71677f', borderRadius: 8 }}>{[['mango','Mango'],['strawberry','Fresa'],['orange','Naranja'],['apple','Manzana'],['pineapple','Piña'],['banana','Plátano'],['pear','Pera'],['coconut','Coco']].map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label><label style={{ display: 'block', marginTop: 8, color: '#d8d1e6', fontSize: 12 }}>Voz asignada<select value={voiceAssignments[normalize(person.name.trim())] || assignedVoice(normalize(person.name.trim()), characters, voiceAssignments).id} disabled={busy || !person.name.trim()} onChange={(event) => setVoiceAssignments((old) => ({ ...old, [normalize(person.name.trim())]: event.target.value }))} style={{ display: 'block', width: '100%', marginTop: 5, padding: 9, color: '#fff', background: '#111014', border: '1px solid #71677f', borderRadius: 8 }}>{VOICE_PRESETS.map((voice) => <option key={voice.id} value={voice.id}>{voice.label}</option>)}</select></label><button type="button" disabled={busy} onClick={() => setCharacters((old) => old.filter((_, i) => i !== index))} style={{ display: 'block', marginTop: 7, padding: '6px 9px', borderRadius: 7, border: '1px solid #69404a', background: '#2b1d25', color: '#ffb0bd', fontSize: 11 }}>Quitar personaje</button><div style={{ marginTop: 10, padding: 10, background: '#393247', borderRadius: 8 }}>
  <label htmlFor={`character-image-${index}`} style={{ display: 'block', color: '#ffdf75', fontWeight: 800, padding: '10px 12px', background: '#51415f', border: '1px solid #8e789e', borderRadius: 8, textAlign: 'center', cursor: 'pointer' }}>🖼️ FOTO OPCIONAL DEL PERSONAJE</label>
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
    <section style={{ ...panel, borderColor: 'rgba(255,207,130,.42)' }}><b>Personajes frutales · cómo obtener el mejor resultado</b><p style={{ color: '#ffcf82', lineHeight: 1.55 }}>Elige la fruta de cada personaje (mango, fresa, naranja, manzana, piña, plátano, pera o coco). La aplicación crea una referencia visual de cuerpo completo con ropa, rostro, manos y zapatos. El motor remoto debe convertir esa referencia en una actuación 3D; el acabado final depende de la calidad del proveedor.</p></section>
    <section style={panel}>
      <b>📝 Guion único inteligente</b>
      <p style={{ color: '#b9b6c4', lineHeight: 1.55 }}>Escribe toda la historia en un solo cuadro. Divide las escenas escribiendo TOMA 1, TOMA 2, TOMA 3… y coloca debajo los diálogos con el formato PERSONAJE: diálogo.</p>
      <p style={{ color: '#ffdf75' }}>{shotCount} tomas detectadas · {parsed.shots.reduce((sum, shot) => sum + shot.length, 0)} diálogos · {speakers.length} personajes hablantes</p>
      <textarea aria-label="Guion completo de todas las tomas" value={script} disabled={busy} onChange={(event) => {
        const next = event.target.value;
        setScript(next); setVideo(''); setError('');
        const found = detectSpeakerNames(next);
        setCharacters((old) => {
          const known = new Set(old.map((item) => normalize(item.name.trim())));
          return [...old, ...found.filter((name) => !known.has(name)).map((name) => ({ name, file: null, fruitType: 'mango' }))];
        });
      }} rows={16} placeholder={"TOMA 1\nRUBÉN: Luisa, tenemos que hablar.\nLUISA: Te escucho.\n\nTOMA 2\nLUISA: Me voy, Rubén.\nRUBÉN: ¡Espera!"} style={{ width: '100%', minHeight: 280, boxSizing: 'border-box', padding: 14, color: '#fff', background: '#111014', border: '1px solid #71677f', borderRadius: 12, font: '14px/1.65 system-ui' }} />
      <div style={{ color: parsed.error ? '#ff6f9c' : '#83d67a', marginTop: 10 }}>{parsed.error || ('Guion reconocido: ' + shotCount + ' tomas · ' + speakers.join(', '))}</div>
    </section>
    <section style={panel}><b>Motor de vídeo</b><p style={{ color: '#d2d0da', lineHeight: 1.55 }}>Cada personaje habla únicamente en su turno, con su propia línea de diálogo y sin narrador. No se agrega voz en off. Las escenas pueden incluir caminar, correr, sentarse, arrodillarse, caer, levantarse, abrazar, llorar, saludar, señalar y usar el teléfono. El director cambia los gestos, la posición y las reacciones según cada toma. El motor remoto genera las escenas en 3D a partir de las referencias de cada personaje, las acciones del guion y el estilo cinematográfico. La aplicación incorpora las voces españolas y ensambla las tomas. La sincronización de la boca es visual y aproximada, no fonética exacta.</p><p style={{ color: '#ffcf82' }}>Las voces se generan en tu servidor con eSpeak NG, un motor de código abierto que no usa créditos ni API de pago. El servidor incorpora el audio y los subtítulos al MP4. La voz es sintética y su acento/calidad dependen del paquete de voz instalado.</p></section>
    <button onClick={generateOnOwnServer} disabled={busy} style={{ ...button, width: '100%', fontSize: 16, opacity: busy ? .55 : 1 }}>{busy ? 'Generando…' : 'Generar vídeo con voces gratis'}</button>
    {status && <p style={{ color: '#83d67a' }}>{status}</p>}{error && <p style={{ color: '#ff6f9c' }}>{error}</p>}
    <canvas ref={canvasRef} width={dimensions[0]} height={dimensions[1]} style={{ width: '100%', maxWidth: format === '9:16' ? 380 : '100%', aspectRatio: `${dimensions[0]}/${dimensions[1]}`, display: busy ? 'block' : 'none', margin: '16px auto', background: '#000' }} />
    {video && <section style={panel}><video src={video} controls playsInline style={{ width: '100%', maxWidth: format === '9:16' ? 380 : '100%', display: 'block', margin: 'auto' }} /><a href={videoDownload || video} download={`la-pauta-videoshot-${format.replace(':', 'x')}.${extension}`} style={{ ...button, display: 'inline-block', marginTop: 12, textDecoration: 'none' }}>Descargar {extension.toUpperCase()}</a>{extension !== 'mp4' && <p style={{ color: '#ffcf82' }}>Este navegador no pudo codificar MP4; se generó WebM, un formato compatible alternativo.</p>}</section>}
  </main>;
}

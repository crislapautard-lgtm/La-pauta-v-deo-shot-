import { useEffect, useMemo, useRef, useState } from 'react';
import { makeEnvelope, shotComposition } from './acting-engine.js';
import { sampleDialogueSync } from './animation/dialogue-sync.js';
import { createPuppetStage } from './puppet-2d.js';
import { directScene } from './scene-director.js';
import { getMobileRuntimeProfile } from './mobile-runtime.js';
import { drawFrutiBackdrop } from './fruti-backdrop.js';
import { buildDirectorPlan, directorStatus } from './director-ai.js';
import { buildProductionPayload, checkProductionServer, submitProductionJob, waitForProductionResult } from './production-api.js';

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

function imageFromFile(file) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`No se pudo abrir ${file.name}.`));
    image.src = URL.createObjectURL(file);
  });
}


export default function App() {
  const [format, setFormat] = useState('9:16');
  const [selectedTakes, setSelectedTakes] = useState(2);
  const [characters, setCharacters] = useState([{ name: 'CARLOS', file: null }, { name: 'ROCÍO', file: null }]);
  const [voiceAssignments, setVoiceAssignments] = useState({});
  const [script, setScript] = useState('TOMA 1\nCARLOS: Rocío, tenemos que hablar. Últimamente siento que ya no eres la misma conmigo.\nROCÍO: Carlos, no empieces otra vez. Sabes que te quiero.\n\nTOMA 2\nCARLOS: Entonces dime quién es ese hombre que te escribe todas las noches.\nROCÍO: Está bien, Carlos. Hay alguien más en mi vida.\nCARLOS: ¿Después de todo lo que hice por ti? ¡No puedo creerlo!\nROCÍO: ¡Carlos, espera!');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [video, setVideo] = useState('');
  const [extension, setExtension] = useState('webm');
  const [serverUrl, setServerUrl] = useState(() => {
    try { return localStorage.getItem('pauta-videoshot-server') || ''; } catch { return ''; }
  });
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
    checkProductionServer(serverUrl).then((status) => { if (active) setServerStatus(status); });
    return () => { active = false; };
  }, [serverUrl]);

  async function verifyProductionServer() {
    setServerChecking(true);
    const status = await checkProductionServer(serverUrl);
    setServerStatus(status);
    setServerChecking(false);
    try {
      if (serverUrl.trim()) localStorage.setItem('pauta-videoshot-server', serverUrl.trim());
      else localStorage.removeItem('pauta-videoshot-server');
    } catch { /* El almacenamiento del navegador puede estar deshabilitado. */ }  }

  async function generateOnOwnServer() {
    setError(''); setStatus(''); setVideo('');
    if (parsed.error) { setError(parsed.error); return; }
    if (shotCount < 2 || shotCount > 6 || shotCount !== selectedTakes) { setError('Completa las 2 a 6 tomas seleccionadas antes de enviar el guion.'); return; }
    if (!serverStatus.generationReady) { setError('El servidor está conectado o configurado, pero todavía no tiene un motor generativo real disponible.'); return; }
    setBusy(true);
    try {
      setStatus('Preparando fotos y diálogos para el servidor propio…');
      const payload = await buildProductionPayload({
        characters: characters.map((person) => ({ ...person, normalizedName: normalize(person.name.trim()) })),
        shots: parsed.shots,
        format,
        voiceAssignments,
      });
      const jobId = await submitProductionJob(serverUrl, payload);
      setStatus('Trabajo enviado al servidor. Esperando la producción…');
      const result = await waitForProductionResult(serverUrl, jobId, {
        onProgress: (job) => setStatus(`Producción propia: ${job.phase || job.status} · ${Math.round(job.progress || 0)}%`),
      });
      setVideo(result.url);
      setExtension((result.mimeType || '').includes('mp4') ? 'mp4' : 'webm');
      setStatus('Vídeo terminado por el servidor propio.');
    } catch (caught) {
      setError(caught?.message || 'No se pudo completar la generación en el servidor.');
      setStatus('');
    } finally {
      setBusy(false);
    }
  }

  function updateTake(index, value) {
    const sections = script.split(/(?=^TOMA\\s*\\d+\\s*:?\\s*$)/gim);
    const header = `TOMA ${index + 1}`;
    const replacement = `${header}\\n${value}`;
    const found = sections.findIndex((section) => new RegExp(`^TOMA\\\\s*${index + 1}\\\\s*:?\\\\s*import { useEffect, useMemo, useRef, useState } from 'react';
import { makeEnvelope, shotComposition } from './acting-engine.js';
import { sampleDialogueSync } from './animation/dialogue-sync.js';
import { createPuppetStage } from './puppet-2d.js';
import { directScene } from './scene-director.js';
import { getMobileRuntimeProfile } from './mobile-runtime.js';
import { drawFrutiBackdrop } from './fruti-backdrop.js';
import { buildDirectorPlan, directorStatus } from './director-ai.js';
import { buildProductionPayload, checkProductionServer, submitProductionJob, waitForProductionResult } from './production-api.js';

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

function imageFromFile(file) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`No se pudo abrir ${file.name}.`));
    image.src = URL.createObjectURL(file);
  });
}


export default function App() {
  const [format, setFormat] = useState('9:16');
  const [selectedTakes, setSelectedTakes] = useState(2);
  const [characters, setCharacters] = useState([{ name: 'CARLOS', file: null }, { name: 'ROCÍO', file: null }]);
  const [voiceAssignments, setVoiceAssignments] = useState({});
  const [script, setScript] = useState('TOMA 1\nCARLOS: Rocío, tenemos que hablar. Últimamente siento que ya no eres la misma conmigo.\nROCÍO: Carlos, no empieces otra vez. Sabes que te quiero.\n\nTOMA 2\nCARLOS: Entonces dime quién es ese hombre que te escribe todas las noches.\nROCÍO: Está bien, Carlos. Hay alguien más en mi vida.\nCARLOS: ¿Después de todo lo que hice por ti? ¡No puedo creerlo!\nROCÍO: ¡Carlos, espera!');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [video, setVideo] = useState('');
  const [extension, setExtension] = useState('webm');
  const [serverUrl, setServerUrl] = useState(() => {
    try { return localStorage.getItem('pauta-videoshot-server') || ''; } catch { return ''; }
  });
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
    checkProductionServer(serverUrl).then((status) => { if (active) setServerStatus(status); });
    return () => { active = false; };
  }, [serverUrl]);

  async function verifyProductionServer() {
    setServerChecking(true);
    const status = await checkProductionServer(serverUrl);
    setServerStatus(status);
    setServerChecking(false);
    try {
      if (serverUrl.trim()) localStorage.setItem('pauta-videoshot-server', serverUrl.trim());
      else localStorage.removeItem('pauta-videoshot-server');
    } catch { /* El almacenamiento del navegador puede estar deshabilitado. */ }  }

  async function generateOnOwnServer() {
    setError(''); setStatus(''); setVideo('');
    if (parsed.error) { setError(parsed.error); return; }
    if (shotCount < 2 || shotCount > 6 || shotCount !== selectedTakes) { setError('Completa las 2 a 6 tomas seleccionadas antes de enviar el guion.'); return; }
    if (!serverStatus.generationReady) { setError('El servidor está conectado o configurado, pero todavía no tiene un motor generativo real disponible.'); return; }
    setBusy(true);
    try {
      setStatus('Preparando fotos y diálogos para el servidor propio…');
      const payload = await buildProductionPayload({
        characters: characters.map((person) => ({ ...person, normalizedName: normalize(person.name.trim()) })),
        shots: parsed.shots,
        format,
        voiceAssignments,
      });
      const jobId = await submitProductionJob(serverUrl, payload);
      setStatus('Trabajo enviado al servidor. Esperando la producción…');
      const result = await waitForProductionResult(serverUrl, jobId, {
        onProgress: (job) => setStatus(`Producción propia: ${job.phase || job.status} · ${Math.round(job.progress || 0)}%`),
      });
      setVideo(result.url);
      setExtension((result.mimeType || '').includes('mp4') ? 'mp4' : 'webm');
      setStatus('Vídeo terminado por el servidor propio.');
    } catch (caught) {
      setError(caught?.message || 'No se pudo completar la generación en el servidor.');
      setStatus('');
    } finally {
      setBusy(false);
    }
  }

, 'im').test(section.trimStart()));
    if (found >= 0) sections[found] = replacement;
    else sections.push(replacement);
    setScript(sections.join('\\n\\n').trim());
    setVideo('');
    setError('');
  }

  function updateCharacter(index, changes) {
    setCharacters((old) => old.map((person, i) => i === index ? { ...person, ...changes } : person));
    setVideo('');
  }

  async function generate() {
    setError(''); setStatus(''); setVideo('');
    if (parsed.error) { setError(parsed.error); return; }
    if (shotCount !== selectedTakes) { setError(`Has elegido ${selectedTakes} tomas, pero el guion contiene ${shotCount}. Revisa los encabezados TOMA 1 a TOMA ${selectedTakes}.`); return; }
    const emptyTake = parsed.shots.findIndex((shot) => !shot.length);
    if (emptyTake !== -1) { setError(`Completa la TOMA ${emptyTake + 1} con al menos un diálogo de personaje.`); return; }
    const names = characters.map((person) => normalize(person.name.trim()));
    const missingName = speakers.find((name) => !names.includes(name));
    if (missingName) { setError(`Agrega el personaje ${missingName} en la lista.`); return; }
    const missingPhoto = speakers.find((name) => !characters.find((person) => normalize(person.name.trim()) === name)?.file);
    if (missingPhoto) { setError(`Falta la fotografía de ${missingPhoto}. Cada personaje necesita una foto para preparar su personaje 2D.`); return; }
    if (!window.MediaRecorder || !canvasRef.current?.captureStream) { setError('Este navegador no permite grabar video. Prueba Chrome, Edge o Safari actualizado.'); return; }

    setBusy(true);
    let audioContext;
    let riggedStage;
    let stream;
    let renderTimer;
    let originalCanvasStyle = null;
    let recorder;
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
        await riggedStage.addPhotoCharacter(name, person.file, (message) => setStatus(name + ': ' + message));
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
        itemsByShot.push({ items, duration: Math.max(2.5, cursor + 0.25) });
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
      const backdropCanvases = Array.from({ length: shotCount }, (_, shotIndex) => {
        const backdrop = document.createElement('canvas');
        backdrop.width = width; backdrop.height = height;
        drawFrutiBackdrop(backdrop.getContext('2d'), width, height, shotIndex, null, itemsByShot[shotIndex]?.items.map((item) => item.text).join(' ') || '');
        return backdrop;
      });
      const drawShot = (index, time) => {
        const plan = itemsByShot[index];
        const local = Math.max(0, time - plan.start);
        const current = plan.items.find((item) => local >= item.start && local < item.end);
        const previous = [...plan.items].reverse().find((item) => item.end <= local);
        const activeName = current?.voice;
        stage.clearRect(0, 0, width, height);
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
              const actionMap = { walk: 'walk', run: 'run', 'walk-away': 'exit', exit: 'exit', point: 'point', hug: 'embrace', embrace: 'embrace', wave: 'wave', greet: 'greet', farewell: 'farewell', 'sad-reaction': 'cry', cry: 'cry', 'soft-gesture': 'reassure', reassure: 'reassure', gesture: 'talk', 'look-partner': 'turn', turn: 'turn', nod: 'nod', 'hand-on-chest': 'hand-on-chest', fall: 'fall', getup: 'getup', kneel: 'kneel', sit: 'sit', stand: 'stand', phone: 'phone', recoil: 'recoil', angry: 'angry', laugh: 'laugh', happy: 'happy' };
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
          riggedStage.render(modelStates);
          stage.drawImage(riggedStage.canvas, 0, 0, width, height);
        }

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
            }          });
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
          ctx.fillStyle = COLORS[names.indexOf(item.voice) % COLORS.length];
          ctx.fillText(item.voice, width * 0.075, boxTop + font * 1.15);
          lines.slice(0, 4).forEach((line, row) => {
            let x = width * 0.075;
            const y = boxTop + font * (2.35 + row * 1.3);
            line.forEach(({ word, wordIndex }) => {
              ctx.fillStyle = wordIndex === activeWord ? '#ffd84d' : '#ffffff';
              ctx.fillText(word, x, y);
              x += ctx.measureText(word + ' ').width;
            });
          });
        }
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
      const canvasStream = canvas.captureStream(runtimeProfile.frameRate);
      const destination = audioContext.createMediaStreamDestination();
      stream = new MediaStream([...canvasStream.getVideoTracks(), ...destination.stream.getAudioTracks()]);
      const options = [
        ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'mp4'], ['video/webm;codecs=vp9,opus', 'webm'], ['video/webm;codecs=vp8,opus', 'webm'], ['video/webm', 'webm'],
      ].find(([type]) => MediaRecorder.isTypeSupported(type));
      if (!options) throw new Error('Este navegador no ofrece un formato de video compatible. Prueba Chrome o Safari actualizado.');
      const [mime, ext] = options; setExtension(ext);
      const chunks = [];
      recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: runtimeProfile.videoBitsPerSecond });
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      const done = new Promise((resolve, reject) => { recorder.onstop = resolve; recorder.onerror = () => reject(new Error('Falló la grabación.')); });
      recorder.start(250);
      const audioStart = audioContext.currentTime + 0.15;
      itemsByShot.forEach((shot) => shot.items.forEach((item) => {
        const source = audioContext.createBufferSource(); source.buffer = item.buffer; source.playbackRate.value = item.rate;
        source.connect(destination); source.start(audioStart + shot.start + item.start);
      }));
      setStatus('Grabando escenas, voces y actuación sincronizadas… Mantén esta pestaña abierta.');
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
      if (recorder.state === 'recording') recorder.stop();
      await done;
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
        renderCalls, finished: true,
        videoTrackState: canvasStream.getVideoTracks()[0]?.readyState,
        maxRenderMs, maxMainThreadBlockMs, longTaskCount,
        renderSamplesMs: [...renderDurationsMs]
      };
      setVideo(URL.createObjectURL(new Blob(chunks, { type: mime })));
      setStatus(`Video listo · ${shotCount} tomas · ${Math.round(total)} s · ${ext.toUpperCase()}.`);
    } catch (caught) {
      console.error(caught);
      if (renderTimer) window.clearInterval(renderTimer);
      if (recorder?.state === 'recording') recorder.stop();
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
    <p style={{ color: '#b9b6c4' }}>Sube las fotos, escribe los diálogos y crea una historia animada 2D con voz, movimientos y subtítulos karaoke.</p>
    <section style={panel}><b>Formato y tomas</b><p style={{ color: '#ffcf82', fontSize: 12, lineHeight: 1.5 }}>Perfil del dispositivo: {runtimeProfile.label}. {runtimeProfile.description} Resolución de salida: {dimensions[0]} × {dimensions[1]} · {runtimeProfile.frameRate} FPS.</p><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>{Object.keys(FORMATS).map((key) => <button key={key} style={{ ...button, background: format === key ? '#ffd45c' : '#33313d', color: format === key ? '#111' : '#fff' }} onClick={() => { setFormat(key); setVideo(''); }}>{key} {key === '9:16' ? 'vertical' : 'horizontal'}</button>)}<label style={{ color: '#fff', display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>Número de tomas <select value={selectedTakes} disabled={busy} onChange={(event) => { const count = Number(event.target.value); setSelectedTakes(count); setScript((old) => resizeScriptTakes(old, count)); setVideo(''); setError(''); }} style={{ padding: '8px 10px', borderRadius: 8, color: '#fff', background: '#211f2c', border: '1px solid #71677f' }}>{[2,3,4,5,6].map((count) => <option key={count} value={count}>{count} tomas</option>)}</select></label><span style={{ color: '#d2d0da', fontSize: 13 }}>Tomas del guion: {shotCount}/{selectedTakes}</span></div></section>
    <section style={panel}><b>Personajes</b><p style={{ color: '#ffcf82', fontSize: 13 }}>La foto sirve como referencia de color para crear una caricatura 2D articulada. Cada personaje tiene una voz seleccionable e independiente; la boca y los gestos se animan durante su turno.</p><p style={{ color: '#b9b6c4' }}>Sube una foto por personaje. Se utiliza como referencia visual de colores para dibujar una caricatura nueva con cabeza, cara, brazos, torso y piernas animables; no se mueve la fotografía original. Usa una imagen clara y bien iluminada.</p><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 12 }}>{characters.map((person, index) => <div key={index} style={{ padding: 12, background: '#211f2c', borderRadius: 14 }}><input value={person.name} disabled={busy} onChange={(event) => updateCharacter(index, { name: event.target.value })} placeholder="Nombre" style={{ width: '100%', boxSizing: 'border-box', padding: 9, background: '#111014', color: '#fff', border: '1px solid #494555', borderRadius: 8 }} /><label style={{ display: 'block', marginTop: 8, color: '#d8d1e6', fontSize: 12 }}>Voz asignada<select value={voiceAssignments[normalize(person.name.trim())] || assignedVoice(normalize(person.name.trim()), characters, voiceAssignments).id} disabled={busy || !person.name.trim()} onChange={(event) => setVoiceAssignments((old) => ({ ...old, [normalize(person.name.trim())]: event.target.value }))} style={{ display: 'block', width: '100%', marginTop: 5, padding: 9, color: '#fff', background: '#111014', border: '1px solid #71677f', borderRadius: 8 }}>{VOICE_PRESETS.map((voice) => <option key={voice.id} value={voice.id}>{voice.label}</option>)}</select></label><button type="button" disabled={busy} onClick={() => setCharacters((old) => old.filter((_, i) => i !== index))} style={{ display: 'block', marginTop: 7, padding: '6px 9px', borderRadius: 7, border: '1px solid #69404a', background: '#2b1d25', color: '#ffb0bd', fontSize: 11 }}>Quitar personaje</button><label style={{ display: 'block', marginTop: 10, padding: 10, background: '#393247', borderRadius: 8, cursor: 'pointer' }}>📷 Elegir fotografía<input type="file" accept="image/*" disabled={busy} onChange={(event) => updateCharacter(index, { file: event.target.files?.[0] || null })} style={{ display: 'block', width: '100%', marginTop: 8 }} /></label>{person.file && <div style={{ color: '#83d67a', fontSize: 12, marginTop: 6 }}>Foto: {person.file.name}</div>}</div>)}</div><button style={{ ...button, marginTop: 12 }} disabled={busy} onClick={() => setCharacters((old) => [...old, { name: '', file: null }])}>+ Agregar personaje</button></section>
    <section style={{ ...panel, borderColor: 'rgba(255,207,130,.42)' }}><b>Caricaturas 2D articuladas desde fotos de referencia</b><p style={{ color: '#ffcf82', lineHeight: 1.55 }}>La aplicación dibuja un personaje caricaturizado nuevo usando los colores de la foto. La cabeza, los ojos, la boca, el torso, los brazos y las piernas se dibujan por separado para permitir gestos, parpadeos, respiración y caminatas. Cada personaje habla con la voz asignada; los demás reaccionan. El escenario cambia entre tomas.</p><p style={{ color: '#d2d0da', lineHeight: 1.55 }}>Importante: no es una copia facial exacta ni una animación de la foto original. Es una caricatura 2D estilizada; la foto aporta referencia cromática. El motor se ejecuta localmente en Canvas 2D para reducir el consumo y no requiere GPU.</p></section>
    <section style={panel}>
      <b>Editor de tomas independientes</b>
      <p style={{ color: '#b9b6c4' }}>Cada toma tiene su propio espacio para diálogos. Edita una toma sin mezclarla con las demás. Usa PERSONAJE: diálogo y no escribas narrador.</p>
      <div style={{ display: 'grid', gap: 12 }}>
        {Array.from({ length: selectedTakes }, (_, index) => {
          const shot = parsed.shots[index] || [];
          const takeText = shot.map((line) => `${line.voice}: ${line.text}${line.action ? ` [ACCIÓN: ${line.action}]` : ''}`).join('\\n');
          return <div key={index} style={{ padding: 13, borderRadius: 14, background: '#211f2c', border: '1px solid rgba(255,212,92,.28)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <b style={{ color: '#ffdf75' }}>TOMA {index + 1}</b>
              <span style={{ color: '#b9b6c4', fontSize: 11 }}>{shot.length} diálogos</span>
            </div>
            <textarea value={takeText} disabled={busy} onChange={(event) => updateTake(index, event.target.value)} rows={4} placeholder={`CARLOS: Escribe aquí el diálogo de la toma ${index + 1}.\\nROCÍO: Responde aquí.`} style={{ width: '100%', boxSizing: 'border-box', marginTop: 9, padding: 12, color: '#fff', background: '#111014', border: '1px solid #494555', borderRadius: 10, font: '14px system-ui' }} />
            <div style={{ color: '#b9b6c4', fontSize: 11, marginTop: 6 }}>Solo aparecerán los personajes que tengan diálogo en esta toma.</div>
          </div>;
        })}
      </div>
      <div style={{ display: 'flex', gap: 9, flexWrap: 'wrap', marginTop: 12 }}>
        <button type="button" disabled={busy || selectedTakes >= 6} onClick={() => { const count = Math.min(6, selectedTakes + 1); setSelectedTakes(count); setScript((old) => resizeScriptTakes(old, count)); setVideo(''); setError(''); }} style={button}>+ Agregar toma</button>
        <button type="button" disabled={busy || selectedTakes <= 2} onClick={() => { const count = Math.max(2, selectedTakes - 1); setSelectedTakes(count); setScript((old) => resizeScriptTakes(old, count)); setVideo(''); setError(''); }} style={{ ...button, background: '#393247', color: '#fff' }}>− Quitar última toma</button>
      </div>
      <div style={{ color: parsed.error ? '#ff6f9c' : '#83d67a', marginTop: 10 }}>{parsed.error || `${parsed.shots.reduce((sum, shot) => sum + shot.length, 0)} líneas · ${speakers.join(', ')}`}</div>
    </section>
    <section style={{ ...panel, border: '1px solid rgba(255,212,92,.5)' }}>
      <b>Servidor propio de producción</b>
      <p style={{ color: '#d2d0da', lineHeight: 1.5 }}>La página puede enviar las fotos y el guion a tu propio servidor. La dirección se guarda solo en este navegador. No escribas aquí contraseñas ni claves privadas.</p>
      <input aria-label="Dirección del servidor propio" value={serverUrl} disabled={busy} onChange={(event) => setServerUrl(event.target.value)} placeholder="https://tu-servidor.com" style={{ width: '100%', boxSizing: 'border-box', padding: 11, borderRadius: 9, background: '#111014', color: '#fff', border: '1px solid #494555' }} />
      <button type="button" disabled={busy || serverChecking} onClick={verifyProductionServer} style={{ ...button, marginTop: 10, background: '#393247', color: '#fff' }}>{serverChecking ? 'Comprobando…' : 'Comprobar servidor'}</button>
      <p role="status" style={{ color: serverStatus.generationReady ? '#83d67a' : '#ffcf82', fontSize: 12, lineHeight: 1.5, marginBottom: 0 }}>
        {serverStatus.online ? 'Servidor conectado. ' : ''}{serverStatus.message}
      </p>
      <button type="button" disabled={busy || !serverStatus.generationReady} onClick={generateOnOwnServer} style={{ ...button, width: '100%', marginTop: 12, opacity: serverStatus.generationReady ? 1 : .55 }}>
        Generar en mi servidor propio
      </button>
    </section>
    <section style={panel}><b>Motor de vídeo</b><p style={{ color: '#d2d0da', lineHeight: 1.55 }}>Cada personaje habla únicamente en su turno, con su propia línea de diálogo y sin narrador. No se agrega voz en off. Los personajes 2D tipo caricatura reciben movimientos de caminar, hablar, saludar, señalar, girar y reaccionar. El director cambia el gesto, la posición y la actuación según cada toma. Las fotos son referencias de color; el resultado es un dibujo 2D articulado. La boca se anima durante el diálogo, aunque no es sincronización fonética exacta.</p><p style={{ color: '#ffcf82' }}>Aviso: la síntesis de voz actual sigue usando Puter.js y requiere conexión a internet. La ilustración y la animación 2D se ejecutan localmente en el navegador.</p></section>
    <button onClick={generate} disabled={busy} style={{ ...button, width: '100%', fontSize: 16, opacity: busy ? .65 : 1 }}>{busy ? 'Generando…' : 'Generar video'}</button>
    {status && <p style={{ color: '#83d67a' }}>{status}</p>}{error && <p style={{ color: '#ff6f9c' }}>{error}</p>}
    <canvas ref={canvasRef} width={dimensions[0]} height={dimensions[1]} style={{ width: '100%', maxWidth: format === '9:16' ? 380 : '100%', aspectRatio: `${dimensions[0]}/${dimensions[1]}`, display: busy ? 'block' : 'none', margin: '16px auto', background: '#000' }} />
    {video && <section style={panel}><video src={video} controls playsInline style={{ width: '100%', maxWidth: format === '9:16' ? 380 : '100%', display: 'block', margin: 'auto' }} /><a href={video} download={`la-pauta-videoshot-${format.replace(':', 'x')}.${extension}`} style={{ ...button, display: 'inline-block', marginTop: 12, textDecoration: 'none' }}>Descargar {extension.toUpperCase()}</a>{extension !== 'mp4' && <p style={{ color: '#ffcf82' }}>Este navegador no pudo codificar MP4; se generó WebM, un formato compatible alternativo.</p>}</section>}
  </main>;
}
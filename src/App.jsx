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
    const sections = script.split(/(?=^TOMA\s*\d+\s*:?\s*$)/gim);
    const replacement = `TOMA ${index + 1}\n${value}`;
    const found = sections.findIndex((section) => new RegExp(`^TOMA\\s*${index + 1}\\s*:?\\s*$`, 'im').test(section.trimStart()));
    if (found >= 0) sections[found] = replacement;
    else sections.push(replacement);
    setScript(sections.join('\n\n').trim());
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
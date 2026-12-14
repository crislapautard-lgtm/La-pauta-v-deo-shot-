const DEFAULT_POLL_MS = 2500;
const MAX_POLLS = 720;
const MAX_TRANSIENT_RETRIES = 8;

async function fetchWithRetry(fetchImpl, url, options, sleep) {
  let lastError;
  for (let attempt = 0; attempt <= MAX_TRANSIENT_RETRIES; attempt += 1) {
    try {
      const response = await fetchImpl(url, options);
      if (![429, 502, 503, 504].includes(response.status) || attempt === MAX_TRANSIENT_RETRIES) return response;
      lastError = new Error(`Render respondió HTTP ${response.status}; se volverá a consultar.`);
    } catch (error) {
      lastError = error;
      if (attempt === MAX_TRANSIENT_RETRIES) {
        throw new Error('No se pudo consultar Render después de varios intentos: ' + (error?.message || 'error de conexión'));
      }
    }
    await sleep(Math.min(1000 * (2 ** attempt), 8000));
  }
  throw lastError || new Error('No se pudo consultar el trabajo.');
}

function savedServerToken() {
  try { return localStorage.getItem('pauta-videoshot-server-token') || ''; }
  catch { return ''; }
}

function authHeaders(token = savedServerToken()) {
  return token ? { authorization: 'Bearer ' + token } : {};
}

export function normalizeApiUrl(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

export async function checkProductionServer(baseUrl, fetchImpl = fetch, token = savedServerToken()) {
  const url = normalizeApiUrl(baseUrl);
  if (!url) return { online: false, generationReady: false, message: 'Escribe la dirección de tu servidor para conectarlo.' };
  try {
    const response = await fetchImpl(url + '/api/health', { headers: { accept: 'application/json', ...authHeaders(token) } });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || `HTTP ${response.status}`);
    return { online: data.status === 'online', generationReady: data.generationReady === true, pipeline: data.pipeline || 'not-configured', message: data.message || 'Servidor conectado.' };
  } catch (error) {
    return { online: false, generationReady: false, message: error?.message || 'No se pudo conectar con el servidor.' };
  }
}

function fileAsDataUrl(file) {
  if (typeof FileReader === 'undefined' && typeof file.arrayBuffer === 'function' && typeof Buffer !== 'undefined') {
    return file.arrayBuffer().then((bytes) => 'data:' + file.type + ';base64,' + Buffer.from(bytes).toString('base64'));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`No se pudo leer ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

export async function buildProductionPayload({ characters, shots, format, voiceAssignments = {}, voiceTracks = [], directorPlan = null, takeBackgroundFiles = [] }) {
  const usedNames = new Set(shots.flat().map((line) => line.voice));
  const selected = characters.filter((person) => usedNames.has(person.normalizedName));
  const prepared = [];
  for (let index = 0; index < selected.length; index += 1) {
    const person = selected[index];
    const character = { id: `character-${index + 1}`, name: person.name, voiceId: voiceAssignments[person.normalizedName] || null, fruitType: person.fruitType || 'mango' };
    if (person.file) {
      if (person.file.size > 4.5 * 1024 * 1024) throw new Error(`La fotografía de ${person.name} supera 4.5 MB. Reduce su tamaño antes de enviarla.`);
      const dataUrl = await fileAsDataUrl(person.file);
      const mimeType = person.file.type;
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(mimeType)) throw new Error('Usa fotografías PNG, JPEG o WebP.');
      character.image = { mimeType, dataUrl };
    }
    prepared.push(character);
  }
  const ids = new Map(prepared.map((person) => [person.name.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toUpperCase(), person.id]));
  const preparedBackgrounds = await Promise.all(shots.map(async (_lines, index) => {
    const file = takeBackgroundFiles[index];
    if (!file) return null;
    if (file.size > 4.5 * 1024 * 1024) throw new Error(`El fondo de la toma ${index + 1} supera 4.5 MB.`);
    if (!['image/png', 'image/jpeg'].includes(file.type)) throw new Error('Los fondos deben ser PNG o JPEG.');
    return { mimeType: file.type, dataUrl: await fileAsDataUrl(file) };
  }));
  return {
    format,
    characters: prepared,
    takes: shots.map((lines, index) => ({
      number: index + 1,
      ...(voiceTracks[index] ? { voiceTrack: voiceTracks[index] } : {}),
      ...(directorPlan?.shots?.[index] ? { director: directorPlan.shots[index] } : {}),
      ...(preparedBackgrounds[index] ? { background: preparedBackgrounds[index] } : {}),
      dialogues: lines.map((line) => ({
        characterId: ids.get(line.voice),
        text: line.text,
        ...(line.action ? { action: line.action } : {}),
      })),
    })),
  };
}

export async function submitProductionJob(baseUrl, payload, fetchImpl = fetch, token = savedServerToken()) {
  const url = normalizeApiUrl(baseUrl);
  if (!url) throw new Error('Configura primero la dirección del servidor.');
  const response = await fetchImpl(url + '/api/jobs', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', ...authHeaders(token) },
    body: JSON.stringify(payload),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || data.error || `El servidor respondió HTTP ${response.status}.`);
  if (!data.jobId) throw new Error('El servidor no devolvió el identificador del trabajo.');
  return data.jobId;
}

export async function waitForProductionResult(baseUrl, jobId, {
  fetchImpl = fetch,
  onProgress = () => {},
  pollMs = DEFAULT_POLL_MS,
  maxPolls = MAX_POLLS,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  token = savedServerToken(),
} = {}) {
  const url = normalizeApiUrl(baseUrl);
  for (let attempt = 0; attempt < maxPolls; attempt += 1) {
    const response = await fetchWithRetry(fetchImpl, `${url}/api/jobs/${jobId}`, { headers: { accept: 'application/json', ...authHeaders(token) } }, sleep);
    const state = await response.json();
    if (!response.ok) throw new Error(state.message || `No se pudo consultar el trabajo (HTTP ${response.status}).`);
    onProgress(state);
    if (state.status === 'failed') throw new Error(state.error || 'Falló la generación en el servidor.');
    if (state.status === 'completed') {
      const resultResponse = await fetchWithRetry(fetchImpl, `${url}/api/jobs/${jobId}/result`, { headers: { accept: 'application/json', ...authHeaders(token) } }, sleep);
      const result = await resultResponse.json();
      if (!resultResponse.ok) throw new Error(result.message || 'El vídeo todavía no está disponible.');
      if (!result.url || !/^https?:\/\//.test(result.url)) throw new Error('El servidor entregó una dirección de vídeo inválida.');
      return result;
    }
    await sleep(pollMs);
  }
  throw new Error('El trabajo sigue en proceso. Vuelve a consultar el servidor más tarde.');
}

const DEFAULT_POLL_MS = 5000;
const MAX_POLLS = 900;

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

export async function checkProductionServer(baseUrl, fetchImpl = fetch) {
  const url = normalizeApiUrl(baseUrl);
  if (!url) return { online: false, generationReady: false, message: 'Escribe la dirección de tu servidor para conectarlo.' };
  try {
    const response = await fetchImpl(url + '/api/health', {
      method: 'GET',
      mode: 'cors',
      cache: 'no-store',
      credentials: 'omit',
      headers: { accept: 'application/json' },
    });
    const raw = await response.text();
    let data;
    try { data = JSON.parse(raw); }
    catch { throw new Error(`El servidor respondió algo que no es JSON (HTTP ${response.status}).`); }
    if (!response.ok) throw new Error(data.message || `El servidor respondió HTTP ${response.status}.`);
    if (data.status !== 'online') throw new Error(data.message || 'El servidor respondió, pero no aparece online.');
    return {
      online: true,
      generationReady: data.generationReady === true,
      pipeline: data.pipeline || 'not-configured',
      message: data.message || 'Servidor conectado correctamente.',
    };
  } catch (error) {
    const message = error?.name === 'TypeError'
      ? 'No se pudo alcanzar la API desde la página. Revisa CORS, conexión o que Render siga activo.'
      : (error?.message || 'No se pudo conectar con el servidor.');
    return { online: false, generationReady: false, message };
  }
}

function fileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`No se pudo leer ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

export async function buildProductionPayload({ characters, shots, format, voiceAssignments = {}, voiceTracks = [] }) {
  const usedNames = new Set(shots.flat().map((line) => line.voice));
  const selected = characters.filter((person) => usedNames.has(person.normalizedName));
  const prepared = [];
  for (let index = 0; index < selected.length; index += 1) {
    const person = selected[index];
    if (!person.file) throw new Error(`Falta la fotografía de ${person.name}.`);
    if (person.file.size > 4.5 * 1024 * 1024) throw new Error(`La fotografía de ${person.name} supera 4.5 MB. Reduce su tamaño antes de enviarla.`);
    const dataUrl = await fileAsDataUrl(person.file);
    const mimeType = person.file.type;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(mimeType)) throw new Error('Usa fotografías PNG, JPEG o WebP.');
    prepared.push({ id: `character-${index + 1}`, name: person.name, image: { mimeType, dataUrl }, voiceId: voiceAssignments[person.normalizedName] || null });
  }
  const ids = new Map(prepared.map((person) => [person.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase(), person.id]));
  return {
    format,
    characters: prepared,
    takes: shots.map((lines, index) => ({
      number: index + 1,
      ...(voiceTracks[index] ? { voiceTrack: voiceTracks[index] } : {}),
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

async function fetchReadWithRetry(fetchImpl, url, options, attempts = 4) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await fetchImpl(url, options);
    } catch (error) {
      lastError = error;
      if (error?.name !== 'TypeError' || attempt === attempts - 1) break;
      await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
    }
  }
  throw new Error('Se perdió temporalmente la conexión con Render al consultar el progreso. La tarea no se ha reenviado para evitar generar tomas duplicadas. ' + (lastError?.message || ''));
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
    const response = await fetchReadWithRetry(fetchImpl, `${url}/api/jobs/${jobId}`, { headers: { accept: 'application/json', ...authHeaders(token) } });
    const state = await response.json();
    if (!response.ok) throw new Error(state.message || `No se pudo consultar el trabajo (HTTP ${response.status}).`);
    onProgress(state);
    if (state.status === 'failed') throw new Error(state.error || 'Falló la generación en el servidor.');
    if (state.status === 'completed') {
      const resultResponse = await fetchReadWithRetry(fetchImpl, `${url}/api/jobs/${jobId}/result`, { headers: { accept: 'application/json', ...authHeaders(token) } });
      const result = await resultResponse.json();
      if (!resultResponse.ok) throw new Error(result.message || 'El vídeo todavía no está disponible.');
      if (!result.url || !/^https?:\/\//.test(result.url)) throw new Error('El servidor entregó una dirección de vídeo inválida.');
      return result;
    }
    await sleep(pollMs);
  }
  throw new Error('La generación sigue trabajando después de 75 minutos. El trabajo no se cancela en el servidor; vuelve a consultar su estado antes de iniciar otra generación.');
}

export async function waitForProductionServer(baseUrl, {
  fetchImpl = fetch,
  onWaiting = () => {},
  attempts = 30,
  intervalMs = 3000,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  const url = normalizeApiUrl(baseUrl);
  if (!url) throw new Error('Configura primero la dirección del servidor.');
  let lastError = '';
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetchImpl(url + '/api/health', {
        method: 'GET',
        mode: 'cors',
        cache: 'no-store',
        credentials: 'omit',
        headers: { accept: 'application/json' },
      });
      const raw = await response.text();
      let data;
      try { data = JSON.parse(raw); }
      catch { throw new Error('Render respondió con un formato inesperado.'); }
      if (response.ok && data.status === 'online' && data.generationReady === true) return data;
      if (response.status >= 400 && response.status !== 503) {
        throw new Error(data.message || `Render respondió HTTP ${response.status}.`);
      }
      lastError = data.message || 'El servidor todavía está despertando.';
    } catch (error) {
      lastError = error?.name === 'TypeError'
        ? 'Render todavía no responde desde la página; puede estar despertando o existir un problema de CORS.'
        : (error?.message || 'No se pudo comprobar el servidor.');
    }
    if (attempt < attempts - 1) {
      onWaiting(attempt + 1, attempts, lastError);
      await sleep(intervalMs);
    }
  }
  throw new Error(`No se pudo preparar el servidor después de ${Math.round(attempts * intervalMs / 1000)} segundos. ${lastError} Comprueba que CORS_ORIGIN permita https://crislapautard-lgtm.github.io.`);
}

export async function createProductionSession(baseUrl, payload, fetchImpl = fetch, token = savedServerToken()) {
  const url = normalizeApiUrl(baseUrl);
  if (!url) throw new Error('Configura primero la dirección del servidor.');
  const response = await fetchImpl(url + '/api/sessions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', ...authHeaders(token) },
    body: JSON.stringify({ format: payload.format, characters: payload.characters }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || data.error || `No se pudo iniciar la sesión (HTTP ${response.status}).`);
  if (!data.sessionId) throw new Error('Render no devolvió el identificador de la sesión.');
  return data.sessionId;
}

export async function submitProductionTake(baseUrl, sessionId, take, fetchImpl = fetch, token = savedServerToken()) {
  const url = normalizeApiUrl(baseUrl);
  const response = await fetchImpl(`${url}/api/sessions/${sessionId}/jobs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', ...authHeaders(token) },
    body: JSON.stringify({ takes: [take] }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || data.error || `No se pudo enviar la toma ${take.number} (HTTP ${response.status}).`);
  if (!data.jobId) throw new Error(`Render no devolvió el trabajo de la toma ${take.number}.`);
  return data.jobId;
}

export async function assembleProductionSession(baseUrl, sessionId, jobIds, fetchImpl = fetch, token = savedServerToken()) {
  const url = normalizeApiUrl(baseUrl);
  const response = await fetchImpl(`${url}/api/sessions/${sessionId}/assemble`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', ...authHeaders(token) },
    body: JSON.stringify({ jobIds }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || data.error || 'No se pudieron unir las tomas.');
  if (!data.url) throw new Error('Render no entregó el vídeo final.');
  return data;
}

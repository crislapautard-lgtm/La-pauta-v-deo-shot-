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

function normalizeCharacterName(value) {
  return String(value || '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
}

function splitLongDialogue(value, maxLength = 1800) {
  const words = String(value || '').trim().split(/\s+/).filter(Boolean);
  const chunks = [];
  let current = '';
  for (const word of words) {
    if (word.length > maxLength) {
      if (current) chunks.push(current);
      current = '';
      for (let offset = 0; offset < word.length; offset += maxLength) {
        chunks.push(word.slice(offset, offset + maxLength));
      }
      continue;
    }
    const next = current ? current + ' ' + word : word;
    if (next.length > maxLength) {
      if (current) chunks.push(current);
      current = word;
    } else current = next;
  }
  if (current) chunks.push(current);
  return chunks;
}

export function normalizeProductionShots(shots) {
  if (!Array.isArray(shots)) throw new Error('El guion no llegó en un formato de tomas válido.');
  return shots.map((take, takeIndex) => {
    if (!Array.isArray(take)) throw new Error(`La Toma ${takeIndex + 1} no contiene una lista de diálogos válida.`);
    return take.map((line, lineIndex) => {
      if (typeof line === 'string') {
        const match = line.trim().match(/^([\p{L}][\p{L}0-9 _-]{0,29})\s*:\s*(.+)$/u);
        if (match) return { voice: match[1].trim(), text: match[2].trim(), action: '' };
      }
      if (!line || typeof line !== 'object') {
        throw new Error(`El diálogo ${lineIndex + 1} de la Toma ${takeIndex + 1} no tiene un personaje válido.`);
      }
      let voice = line.voice ?? line.speaker ?? line.characterName ?? line.character ?? line.name ?? '';
      let text = line.text ?? line.dialogue ?? line.dialog ?? '';
      if (!String(voice).trim() && typeof text === 'string') {
        const match = text.trim().match(/^([\p{L}][\p{L}0-9 _-]{0,29})\s*:\s*(.+)$/u);
        if (match) { voice = match[1].trim(); text = match[2].trim(); }
      }
      return { ...line, voice: String(voice || '').trim(), text: String(text || '').trim() };
    });
  });
}

export async function buildProductionPayload({ characters, shots, format, voiceAssignments = {}, voiceTracks = [], directorPlan = null, takeBackgroundFiles = [] }) {
  shots = normalizeProductionShots(shots);
  const characterByName = new Map();
  for (const person of characters) {
    const key = normalizeCharacterName(person.normalizedName || person.name);
    if (key && !characterByName.has(key)) characterByName.set(key, person);
  }

  const allLines = shots.flatMap((lines, takeIndex) => lines.map((line) => ({ ...line, takeNumber: takeIndex + 1 })));
  const missingSpeaker = allLines.find((line) => !normalizeCharacterName(line.voice));
  if (missingSpeaker) throw new Error(`Hay un diálogo sin nombre de personaje en la toma ${missingSpeaker.takeNumber}. Escribe el nombre antes de los dos puntos, por ejemplo: MARIA: Hola.`);
  const usedNames = [...new Set(allLines.map((line) => normalizeCharacterName(line.voice)))];
  const selected = usedNames.map((name) => {
    const person = characterByName.get(name);
    if (!person) throw new Error(`Hay un personaje sin registrar en el guion: ${name}. Añádelo en Personajes y vuelve a intentarlo.`);
    return { ...person, normalizedName: name };
  });
  const prepared = [];
  for (let index = 0; index < selected.length; index += 1) {
    const person = selected[index];
    if (person.file && person.file.size > 4.5 * 1024 * 1024) throw new Error(`La fotografía de ${person.name} supera 4.5 MB. Reduce su tamaño antes de enviarla.`);
    const character = { id: `character-${index + 1}`, name: person.name, voiceId: voiceAssignments[person.normalizedName] || null, fruitType: person.fruitType || 'mango' };
    if (person.file) {
      const dataUrl = await fileAsDataUrl(person.file);
      const mimeType = person.file.type;
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(mimeType)) throw new Error('Usa fotografías PNG, JPEG o WebP.');
      character.image = { mimeType, dataUrl };
    }
    prepared.push(character);
  }
  const ids = new Map(prepared.map((person) => [normalizeCharacterName(person.name), person.id]));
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
      dialogues: lines.flatMap((line) => {
        const name = normalizeCharacterName(line.voice);
        const characterId = ids.get(name);
        if (!characterId) throw new Error(`En la toma ${index + 1}, “${line.voice}” no coincide con ningún personaje registrado. Revisa el nombre escrito antes de los dos puntos.`);
        const chunks = splitLongDialogue(line.text);
        if (!chunks.length) throw new Error(`Hay un diálogo vacío de ${line.voice} en la toma ${index + 1}.`);
        return chunks.map((text, chunkIndex) => ({
          characterId,
          text,
          ...(line.action && chunkIndex === chunks.length - 1 ? { action: line.action } : {}),
        }));
      }),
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

async function fetchReadWithRetry(fetchImpl, url, options, {
  attempts = 12,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetchImpl(url, options);
      if (![429, 502, 503, 504].includes(response.status) || attempt === attempts - 1) return response;
      lastError = new Error(`Render respondió HTTP ${response.status}; se volverá a consultar el mismo trabajo.`);
    } catch (error) {
      lastError = error;
      if (attempt === attempts - 1) break;
    }
    await sleep(Math.min(1500 * (attempt + 1), 8000));
  }
  throw new Error('Render perdió la conexión durante la consulta. La página seguirá usando el mismo identificador y no reenviará la generación. ' + (lastError?.message || ''));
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
    const response = await fetchReadWithRetry(fetchImpl, `${url}/api/jobs/${jobId}`, { headers: { accept: 'application/json', ...authHeaders(token) } }, { sleep });
    const state = await response.json();
    if (!response.ok) throw new Error(state.message || `No se pudo consultar el trabajo (HTTP ${response.status}).`);
    onProgress(state);
    if (state.status === 'failed') throw new Error(state.error || 'Falló la generación en el servidor.');
    if (state.status === 'completed') {
      const resultResponse = await fetchReadWithRetry(fetchImpl, `${url}/api/jobs/${jobId}/result`, { headers: { accept: 'application/json', ...authHeaders(token) } }, { sleep });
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

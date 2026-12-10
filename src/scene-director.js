const normalize = (value = '') => value.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase();
const words = {
  walk: /\\b(caminar|camina|caminando|andar|acercate|acercarse|ven aqui|corre|seguir)\\b/,
  exit: /\\b(salir|sale|salte|alejate|irse|vete|marchate)\\b/,
  sit: /\\b(sentarse|sientate|sentado|sentada)\\b/,
  stand: /\\b(levantate|levantarse|ponte de pie)\\b/,
  turn: /\\b(girarse|girar|voltearse|voltear|date vuelta)\\b/,
  greet: /\\b(saludar|saluda|hola|buenas|despedirse)\\b/,
  point: /\\b(senalar|senala|apuntar|apunta|mira|ahi|alli)\\b/,
  phone: /\\b(telefono|celular|movil|llamar)\\b/,
  angry: /\\b(basta|mentira|callate|furioso|enojado|vete)\\b/,
  sad: /\\b(triste|llorar|perdon|lo siento|me duele)\\b/,
  surprise: /\\b(increible|sorpresa|en serio|no puede ser)\\b/,
  laugh: /\\b(jaja|jeje|reir|riendo|carcajada)\\b/
};
function classify(line) {
  const source = normalize(`${line?.action || ''} ${line?.text || ''}`);
  for (const [action, pattern] of Object.entries(words)) if (pattern.test(source)) return action;
  return 'talk';
}
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const smooth = (v) => { const x = clamp(v, 0, 1); return x * x * (3 - 2 * x); };

/**
 * Deterministic per-shot director. It coordinates speaker/listener roles,
 * blocking and action timing without any network service.
 */
export function createSceneDirector(items = []) {
  const actors = [...new Set(items.map((item) => item.voice))].slice(0, 2);
  const first = actors[0];
  const second = actors[1];
  const total = Math.max(1, ...items.map((item) => item.end || 0));
  const ordered = [...items].sort((a, b) => a.start - b.start);

  function activeAt(time) {
    return ordered.find((item) => time >= item.start && time < item.end) || null;
  }

  function performance(name, time) {
    const current = activeAt(time);
    const last = [...ordered].reverse().find((item) => item.end <= time) || null;
    const isSpeaking = current?.voice === name;
    const source = isSpeaking ? current : last;
    let action = source ? classify(source) : 'listen';
    if (!isSpeaking && action === 'walk') action = 'listen';
    if (!isSpeaking && action === 'point') action = 'listen';
    if (!isSpeaking && action === 'greet') action = 'listen';
    const elapsed = source ? clamp(time - source.start, 0, Math.max(.1, source.end - source.start)) : 0;
    const duration = source ? Math.max(.1, source.end - source.start) : 1;
    const phase = elapsed / duration;
    const listenerReacting = !isSpeaking && current && current.voice !== name;
    if (listenerReacting && action === 'talk') {
      const text = normalize(current.text);
      action = /\\b(no|que|como|enserio|increible)\\b|[!?]/.test(text) ? 'surprise' : 'listen';
    }
    return { action, isSpeaking, listenerReacting, elapsed, phase, intensity: isSpeaking ? .8 : listenerReacting ? .55 : .25, direction: name === first ? 1 : -1 };
  }

  function placement(name, time) {
    const index = actors.indexOf(name);
    const side = index <= 0 ? -1 : 1;
    const perf = performance(name, time);
    const active = activeAt(time);
    const progress = active ? smooth((time - active.start) / Math.max(.2, active.end - active.start)) : 0;
    let x = side * .24;
    let y = 0;
    if (perf.action === 'walk') x += -side * .18 * progress;
    if (perf.action === 'exit') x += side * .58 * progress;
    if (perf.action === 'sit') y = .075;
    if (perf.action === 'stand') y = -.025 * (1 - progress);
    if (perf.listenerReacting) x += side * .025 * Math.sin(progress * Math.PI);
    return { x: clamp(x, -.48, .48), y, facing: side < 0 ? 1 : -1 };
  }

  return { actors, total, activeAt, performance, placement };
}

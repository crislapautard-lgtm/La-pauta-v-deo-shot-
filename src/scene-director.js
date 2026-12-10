const normalize = (value = '') => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const patterns = {
  walk: /\b(caminar|camina|caminando|andar|acercate|acercarse|ven aqui|corre|seguir)\b/,
  exit: /\b(salir|sale|salte|alejate|irse|vete|marchate)\b/,
  sit: /\b(sentarse|sientate|sentado|sentada)\b/,
  stand: /\b(levantate|levantarse|ponte de pie)\b/,
  turn: /\b(girarse|girar|voltearse|voltear|date vuelta)\b/,
  greet: /\b(saludar|saluda|hola|buenas|despedirse)\b/,
  point: /\b(senalar|senala|apuntar|apunta|mira|ahi|alli)\b/,
  phone: /\b(telefono|celular|movil|llamar)\b/,
  angry: /\b(basta|mentira|callate|furioso|enojado)\b/,
  sad: /\b(triste|llorar|perdon|lo siento|me duele)\b/,
  surprise: /\b(increible|sorpresa|en serio|no puede ser)\b/,
  laugh: /\b(jaja|jeje|reir|riendo|carcajada)\b/
};
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const smooth = (v) => { const x = clamp(v, 0, 1); return x * x * (3 - 2 * x); };

function classify(line) {
  const source = normalize(\`\${line?.action || ''} \${line?.text || ''}\`);
  for (const [action, pattern] of Object.entries(patterns)) if (pattern.test(source)) return action;
  return 'talk';
}

/** Local deterministic director: coordinates actors, speaking turns and blocking. */
export function createSceneDirector(items = []) {
  const actors = [...new Set(items.map((item) => item.voice))].slice(0, 2);
  const ordered = [...items].sort((a, b) => a.start - b.start);
  const activeAt = (time) => ordered.find((item) => time >= item.start && time < item.end) || null;

  function performance(name, time) {
    const current = activeAt(time);
    const previous = [...ordered].reverse().find((item) => item.end <= time) || null;
    const speaking = current?.voice === name;
    const source = speaking ? current : previous;
    let action = source ? classify(source) : 'listen';
    const listenerReacting = !speaking && !!current && current.voice !== name;
    if (!speaking && ['walk', 'exit', 'point', 'greet', 'phone', 'sit', 'stand'].includes(action)) action = 'listen';
    if (listenerReacting && action === 'talk') {
      const words = normalize(current.text);
      action = /[!?¿¡]|\b(no|que|como|enserio|increible)\b/.test(words) ? 'surprise' : 'listen';
    }
    const elapsed = source ? clamp(time - source.start, 0, Math.max(.1, source.end - source.start)) : 0;
    const duration = source ? Math.max(.1, source.end - source.start) : 1;
    return { action, isSpeaking: speaking, listenerReacting, elapsed, phase: elapsed / duration, intensity: speaking ? 1 : listenerReacting ? .65 : .25 };
  }

  function placement(name, time) {
    const actorIndex = Math.max(0, actors.indexOf(name));
    const side = actorIndex === 0 ? -1 : 1;
    const current = activeAt(time);
    const perf = performance(name, time);
    const progress = current ? smooth((time - current.start) / Math.max(.25, current.end - current.start)) : 0;
    let x = side * .22;
    let y = 0;
    if (perf.action === 'walk') x += -side * .17 * progress;
    if (perf.action === 'exit') x += side * .62 * progress;
    if (perf.action === 'sit') y = .07 * smooth(progress);
    if (perf.action === 'stand') y = .07 * (1 - smooth(progress));
    if (perf.listenerReacting) x += side * .025 * Math.sin(progress * Math.PI);
    return { x: clamp(x, -.48, .48), y, facing: side < 0 ? 1 : -1 };
  }
  return { actors, activeAt, performance, placement };
}

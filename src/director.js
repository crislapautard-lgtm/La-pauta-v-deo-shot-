// Director de escena: lee el guion ya con sus voces (tiempos reales) y decide, para cada
// personaje y cada instante, dónde está, si camina o se sienta, qué emoción tiene, a quién mira
// y cómo reacciona cuando el otro habla. Es una función pura del tiempo: sample(nombre, t).

import { sampleVoice } from './audio.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const plain = (text = '') => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const EMOTION_WORDS = [
  ['angry', /\b(basta|vete|mentira|mentiroso|callate|jamas|nunca|maldito|maldita|traidor|traidora|odio|enojado|enfadado|furioso|idiota|estupido|como te atreves|largo|fuera de aqui)\b/],
  ['sad', /\b(triste|llorar|lloro|perdon|lo siento|extrano|pena|me duele|adios|te perdi|sola|solo|lagrimas|dolor)\b/],
  ['surprise', /\b(increible|sorpresa|no puede ser|en serio|que haces|que tu haces|que dices|como es posible|imposible|no lo puedo creer|no puedo creerlo|que\?|\?)/],
  ['happy', /\b(feliz|alegria|gracias|te amo|te quiero|jaja|jeje|genial|maravilla|me encanta|bien|excelente|viva|si!)\b|😂|🤣|😍/],
];
export function emotionOf(text = '') {
  const t = plain(text);
  for (const [name, pattern] of EMOTION_WORDS) if (pattern.test(t)) return name;
  if (/!{2,}/.test(t)) return 'angry';
  if (/[¿?]/.test(t) && /!/.test(t)) return 'surprise';
  if (/!/.test(t)) return 'happy';
  return 'neutral';
}

const ACTION_CUES = [
  ['enter', /\b(entrar|entra|llegar|llega|aparecer|aparece)\b/],
  ['exit', /\b(salir|sale|salte|irse|se va|marcharse|exit)\b/],
  ['retreat', /\b(alejar|alejarse|aleja|retroceder|retrocede|atras)\b/],
  ['approach', /\b(acercar|acercarse|acerca|aproximar|aproximarse|ir hacia|caminar|camina|caminando|andar|walk)\b/],
  ['stand', /\b(levantar|levantarse|levanta|ponerse de pie|pararse|stand)\b/],
  ['sit', /\b(sentar|sentarse|sienta|sientate|sit)\b/],
  ['turn', /\b(girarse|girar|gira|voltearse|voltear|darse vuelta|date vuelta|turn)\b/],
  ['phone', /\b(usar telefono|usa telefono|mirar telefono|mira telefono|mostrar telefono|telefono|celular|movil|llamar|phone)\b/],
  ['greet', /\b(saludar|saluda|saludo|despedirse|wave|greet)\b/],
  ['point', /\b(senalar|senala|apuntar|apunta|point)\b/],
  ['shrug', /\b(encoger|encogerse|hombros|shrug)\b/],
  ['hips', /\b(jarra|cintura|hips)\b/],
  ['cross', /\b(cruzar|cruzados|cross)\b/],
  ['cover', /\b(taparse|cubrirse|cubre|llorar|cover)\b/],
];
export function actionOf(cue = '') {
  const t = plain(cue).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  for (const [name, pattern] of ACTION_CUES) if (pattern.test(t)) return name;
  return '';
}
const LOCOMOTION = new Set(['enter', 'exit', 'retreat', 'approach']);

export function planShot({ items, duration, people, width, height }) {
  const portrait = height > width;
  const many = people.length > 1;
  const slots = many ? (portrait ? [0.27, 0.73] : [0.3, 0.7]) : [0.5];
  const charH = height * (many ? (portrait ? 0.56 : 0.72) : (portrait ? 0.66 : 0.8));
  const groundY = height * (portrait ? 0.8 : 0.84);
  const gap = portrait ? 0.3 : 0.26;
  const speedPx = charH * 0.28, stridePx = charH * 0.3;
  const chars = {};
  people.forEach((name, i) => { chars[name] = { name, startX: slots[i] ?? 0.5, segs: [], sits: [], turns: [], hiddenUntil: 0, exitAt: Infinity }; });

  // Agrupa los trozos de voz de una misma línea del guion.
  const byLine = new Map();
  items.forEach((item) => {
    const id = item.lineId ?? `${item.voice}-${item.start}`;
    if (!byLine.has(id)) byLine.set(id, { id, who: item.voice, items: [], cue: item.action || '', text: '' });
    const line = byLine.get(id); line.items.push(item); line.text += `${line.text ? ' ' : ''}${item.text}`;
  });
  const lines = [...byLine.values()].filter((line) => chars[line.who]).map((line) => {
    line.start = line.items[0].start; line.end = line.items[line.items.length - 1].end;
    line.emotion = emotionOf(line.text);
    line.action = actionOf(line.cue);
    line.laugh = /jaj|jej|\b(reir|risa|carcajada)\b/.test(plain(line.text)) ? 1 : 0;
    let offset = 0;
    line.items.forEach((item) => {
      const beats = [...(item.track?.beats || [])];
      if (!beats.length || beats[0].time > 0.7) beats.unshift({ time: 0.12, strength: 0.7 });
      for (let i = 1; i < beats.length; i += 1) if (beats[i].time - beats[i - 1].time > 2) beats.splice(i, 0, { time: (beats[i].time + beats[i - 1].time) / 2, strength: 0.6 });
      item.beats = beats; item.beatOffset = offset; offset += beats.length;
    });
    return line;
  }).sort((a, b) => a.start - b.start);

  const xAt = (ch, t) => {
    let x = ch.startX;
    for (const s of ch.segs) { if (t < s.t0) return x; if (t <= s.t1) return lerp(s.x0, s.x1, smoothstep(0, 1, (t - s.t0) / (s.t1 - s.t0))); x = s.x1; }
    return x;
  };
  const move = (ch, t0, x1, extra = {}) => {
    const last = ch.segs[ch.segs.length - 1]; if (last && t0 < last.t1) t0 = last.t1;
    const x0 = xAt(ch, t0); const px = Math.abs(x1 - x0) * width; if (px < 4) return;
    ch.segs.push({ t0, t1: t0 + Math.max(1.1, px / speedPx), x0, x1, ...extra });
  };
  const other = (name) => people.find((n) => n !== name);

  let previous = null;
  for (const line of lines) {
    const ch = chars[line.who]; const mate = other(line.who) && chars[other(line.who)];
    const mateX = mate ? xAt(mate, line.start) : null; const myX = xAt(ch, line.start);
    const dir = mate ? Math.sign(mateX - myX) || 1 : 0;
    let action = line.action;
    if (!action && /\b(hola|buenos dias|buenas tardes|buenas noches|hasta luego|adios)\b/.test(plain(line.text))) action = 'greet';
    if (!action && mate && line.emotion === 'angry' && /\b(tu|usted|ti|contigo)\b/.test(plain(line.text))) action = 'point';
    line.actionId = action;
    if (action === 'approach') move(ch, line.start, mate ? mateX - dir * gap : 0.5);
    else if (action === 'retreat') move(ch, line.start, clamp(myX - (dir || 1) * 0.12, 0.12, 0.88));
    else if (action === 'exit') move(ch, line.start, myX < 0.5 ? -0.3 : 1.3, { exit: true });
    else if (action === 'enter') { ch.hiddenUntil = line.start; ch.startX = myX < 0.5 ? -0.3 : 1.3; const target = slots[people.indexOf(line.who)] ?? 0.5; ch.segs.push({ t0: line.start, t1: line.start + Math.max(1.4, Math.abs(target - ch.startX) * width / speedPx), x0: ch.startX, x1: target }); }
    else if (action === 'sit') ch.sits.push({ t: line.start, v: 1 });
    else if (action === 'stand') ch.sits.push({ t: line.start, v: 0 });
    else if (action === 'turn') ch.turns.push({ t: line.start });
    // al discutir (los dos enojados) se van acercando
    if (mate && line.emotion === 'angry' && previous && previous.who !== line.who && previous.emotion === 'angry' && !LOCOMOTION.has(action) && Math.abs(mateX - myX) > gap + 0.04) move(ch, line.start + 0.2, myX + dir * 0.05);
    // el oyente da un paso atrás ante una sorpresa o un grito
    if (mate && (line.emotion === 'surprise' || line.emotion === 'angry') && !LOCOMOTION.has(action)) {
      const mx = xAt(mate, line.start + 0.45);
      if (Math.abs(mx - mateX) < 0.01 && line.emotion === 'surprise') move(mate, line.start + 0.45, clamp(mx + dir * 0.035, 0.1, 0.9));
    }
    previous = line;
  }
  Object.values(chars).forEach((ch) => { const e = ch.segs.find((s) => s.exit); if (e) ch.exitAt = e.t1; });

  const sitAt = (ch, t) => {
    let value = 0;
    for (const e of ch.sits) { if (t < e.t) break; const p = smoothstep(0, 0.7, t - e.t); value = lerp(value, e.v, p); if (p < 1) break; value = e.v; }
    return value;
  };
  const flipAt = (ch, t) => {
    let sign = 1;
    for (const e of ch.turns) { if (t < e.t) break; if (t >= e.t + 0.6) sign = -sign; else return sign * Math.cos(Math.PI * (t - e.t) / 0.6); }
    return sign;
  };

  function sample(name, t) {
    const ch = chars[name];
    const x = xAt(ch, t);
    const visible = t >= ch.hiddenUntil - 1e-6 && t <= ch.exitAt + 1e-6 && x > -0.25 && x < 1.25;
    const seg = ch.segs.find((s) => t >= s.t0 && t <= s.t1);
    const mate = other(name) && chars[other(name)];
    const mateVisible = mate && t >= mate.hiddenUntil && t <= mate.exitAt;
    const mateX = mate ? xAt(mate, t) : null;
    const state = {
      visible, x, stageX: x * width, stageY: groundY, charH, flip: flipAt(ch, t), sit: sitAt(ch, t),
      moving: !!seg, walkPhase: 0, moveStrength: 1, speaking: false, emotion: 'neutral', emotionW: 0, action: null, actionW: 0, actionT: 0,
      voice: { level: 0, open: 0, round: 0, wide: 0 }, beatAge: 9, beatIndex: 0, beatStrength: 1, reaction: null, lookDir: 0, partner: null, laugh: 0,
    };
    if (seg) {
      const p = (t - seg.t0) / (seg.t1 - seg.t0);
      state.walkPhase = Math.PI / 2 + (2 * Math.PI * Math.abs(x - seg.x0) * width) / stridePx;
      state.moveStrength = smoothstep(0, 0.12, p) * smoothstep(1, 0.88, p) * 0.85 + 0.15 * Math.min(1, p * 10);
    }
    if (mateVisible && !(seg && seg.exit)) {
      state.lookDir = Math.sign(mateX - x) || 0;
      state.partner = { x: mateX * width, y: groundY - charH * 0.88 };
    }
    // línea propia (voz, emoción, acción)
    const own = lines.find((l) => l.who === name && t >= l.start && t < l.end + 0.9);
    if (own) {
      const lineT = t - own.start;
      state.emotion = own.emotion; state.laugh = own.laugh;
      state.emotionW = smoothstep(0, 0.3, lineT) * (1 - smoothstep(own.end - own.start, own.end - own.start + 0.9, lineT));
      const item = own.items.find((i) => t >= i.start && t < i.end);
      if (item) {
        const local = t - item.start;
        state.speaking = true; state.voice = sampleVoice(item.track, local);
        let n = -1; item.beats.forEach((b, k) => { if (b.time <= local) n = k; });
        if (n >= 0) { state.beatAge = local - item.beats[n].time; state.beatIndex = item.beatOffset + n; state.beatStrength = item.beats[n].strength; }
      }
      if (own.actionId && !LOCOMOTION.has(own.actionId) && !['sit', 'stand', 'turn'].includes(own.actionId)) {
        const len = own.end - own.start; state.action = own.actionId; state.actionT = lineT;
        state.actionW = smoothstep(0, 0.3, lineT) * (1 - smoothstep(len - 0.2, len + 0.5, lineT));
      }
    }
    // reacción al otro personaje
    const heard = lines.filter((l) => l.who !== name && t >= l.start + 0.3 && t < l.end + 0.9 && l.emotion !== 'neutral').pop();
    if (heard) {
      const w = smoothstep(heard.start + 0.3, heard.start + 0.9, t) * (1 - smoothstep(heard.end, heard.end + 0.9, t));
      if (w > 0.01) state.reaction = { emotion: heard.emotion, w };
    }
    return state;
  }

  return { sample, charH, groundY, people, chars, lines };
}

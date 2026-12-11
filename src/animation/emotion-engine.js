const normalize = (value = '') => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim();

const RULES = [
  ['enojado', /\b(furios[oa]s?|enojad[oa]s?|enfadad[oa]s?|rabia|odio|mentira|traicion|basta|callate|largate|no te soporto)\b/],
  ['triste', /\b(trist[ea]s?|llor[oa]|llorando|lagrimas|dolor|perdoname|me duele|me abandonas|terminamos|se acabo|no te vayas|me voy para siempre)\b/],
  ['sorprendido', /\b(en serio|de verdad|no puede ser|increible|que paso|que hiciste|sorpresa)\b/],
  ['asustado', /\b(miedo|ayuda|peligro|cuidado|terror|asustad[oa])\b/],
  ['enamorado', /\b(mi amor|corazon|beso|novi[oa]|enamorad[oa]|amor de mi vida)\b/],
  ['alegre', /\b(te amo|te quiero|feliz|alegria|jajaja|jejeje|gracias|genial|que alegria|te extrano|me encantas)\b/],
];

export function normalizeSpanish(value = '') { return normalize(value); }

export function inferSpanishEmotion(text = '', fallback = 'neutral') {
  const value = normalize(text);
  if (!value) return fallback;
  for (const [emotion, pattern] of RULES) if (pattern.test(value)) return emotion;
  if (/[!?]{2,}/.test(String(text))) return 'surprise';
  return fallback;
}

export function toRigEmotion(emotion = 'neutral') {
  const map = { enamorado: 'happy', alegre: 'happy', enamorada: 'happy', feliz: 'happy', triste: 'sad', enojado: 'angry', enojada: 'angry', furioso: 'angry', sorprendido: 'surprise', sorprendida: 'surprise', asustado: 'afraid', asustada: 'afraid', pensativo: 'neutral', serio: 'neutral', confiado: 'happy' };
  return map[normalize(emotion)] || normalize(emotion) || 'neutral';
}

export function emotionIntensity(emotion = 'neutral') {
  const value = normalize(emotion);
  if (['angry', 'enojado', 'enojada', 'afraid', 'asustado', 'asustada', 'surprise', 'sorprendido'].includes(value)) return 0.92;
  if (['sad', 'triste', 'enamorado', 'enamorada'].includes(value)) return 0.74;
  if (['happy', 'alegre', 'feliz'].includes(value)) return 0.68;
  return 0.48;
}

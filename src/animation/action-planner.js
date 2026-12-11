import { normalizeSpanish } from './emotion-engine.js';

const RULES = [
  ['fall', /\b(caete|caerse|me cai|se cayo|se cae|cayo|cae|caer|se desploma|desplomarse|tropieza|tropezar|se resbala|se resbalo)\b/],
  ['getup', /\b(levantate del suelo|levantarse del suelo|se levanta del suelo|ponte de pie|se pone de pie|incorporate|incorporarse)\b/],
  ['kneel', /\b(arrodillate|arrodillarse|de rodillas|se arrodilla)\b/],
  ['run', /\b(corre|corriendo|correr|sal corriendo|huye|escapa)\b/],
  ['cry', /\b(llora|lloro|llorar|llorando|llore)\b/],
  ['embrace', /\b(abrazame|abrazar|abraza|dame un abrazo)\b/],
  ['reassure', /\b(calmate|tranquilo|tranquila|estoy aqui|te voy a ayudar|no llores)\b/],
  ['recoil', /\b(retrocede|hacia atras|no te acerques|aparta)\b/],
  ['exit', /\b(alejate|vete|sal de aqui|largate|me voy|irse|salir|se va)\b/],
  ['walk', /\b(caminar|camina|caminando|acercate|ven aqui|ven conmigo|sigueme|entra)\b/],
  ['sit', /\b(sentarse|sientate|sentado|tomar asiento)\b/],
  ['stand', /\b(levantate|ponte de pie|levantarse)\b/],
  ['turn', /\b(girate|volteate|date vuelta|girarse|voltearse)\b/],
  ['phone', /\b(telefono|celular|movil|llamar|mensaje|mensajear)\b/],
  ['farewell', /\b(adios|hasta luego|me despido|nos vemos)\b/],
  ['greet', /\b(hola|buenos dias|buenas tardes|buenas noches|saludos)\b/],
  ['point', /\b(mira|observa|fijate|senala|apunta|ahi|alli)\b/],
];

const EXPLICIT = {
  caminar: 'walk', caminarse: 'walk', correr: 'run', alejarse: 'exit', alejate: 'exit',
  salir: 'exit', entrar: 'walk', llorar: 'cry', llorando: 'cry', abrazar: 'embrace',
  consolar: 'reassure', arrodillarse: 'kneel', arrodillate: 'kneel', caerse: 'fall',
  caer: 'fall', levantarse: 'stand', incorporarse: 'getup', sentarse: 'sit',
  girar: 'turn', saludar: 'greet', despedirse: 'farewell', senalar: 'point',
  apuntar: 'point', llamar: 'phone', usar_telefono: 'phone', reir: 'laugh',
  reirse: 'laugh', hablar: 'talk', dialogar: 'talk', enojarse: 'angry',
};

export function inferSpanishAction(text = '', explicit = '') {
  const cue = normalizeSpanish(explicit.replace(/^\[?\s*accion\s*:\s*/i, '').replace(/\]$/, ''));
  if (cue && EXPLICIT[cue]) return EXPLICIT[cue];
  const value = normalizeSpanish(explicit || text);
  for (const [action, pattern] of RULES) if (pattern.test(value)) return action;
  if (/\b(jaja|jeje|carcajada|que gracioso)\b/.test(value)) return 'laugh';
  return 'talk';
}

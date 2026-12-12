import { planListenerReaction } from './animation/scene-behavior.js';

const normalize = (value = '') => String(value)
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9ñ ]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const ACTION_RULES = [
  [/\b(caete|caerse|me cai|se cayo|se cae|cayo|cae|caer|caer al suelo|tirate al suelo|se desploma|desplomarse|tropieza|tropezar|se resbala|se resbalo|resbala|resbalo|resbalarse)\b/, 'fall'],
  [/\b(levantate del suelo|levantarse del suelo|se levanta del suelo|ponte de pie|se pone de pie|incorporate|incorporarse|se incorpora)\b/, 'getup'],
  [/\b(arrodillate|arrodillarse|ponte de rodillas|de rodillas|se arrodilla)\b/, 'kneel'],
  [/\b(salta|saltando|saltar|salto)\b/, 'jump'],
  [/\b(corre|corriendo|correr|sal corriendo|huye|escapa)\b/, 'run'],
  [/\b(llora|lloro|llorar|llorando|llore|estoy llorando)\b/, 'cry'],
  [/\b(abrazame|abrazar|abraza|dame un abrazo)\b/, 'embrace'],
  [/\b(calmate|tranquilo|tranquila|estoy aqui|te voy a ayudar)\b/, 'reassure'],
  [/\b(retrocede|hacia atras|no te acerques|aparta)\b/, 'recoil'],
  [/\b(alejate|vete|sal de aqui|largate|me voy|irse|salir|sale de aqui)\b/, 'exit'],
  [/\b(caminar|camina|caminando|acercate|ven aqui|ven conmigo|sigueme)\b/, 'walk'],
  [/\b(sentarse|sientate|sentado|tomar asiento)\b/, 'sit'],
  [/\b(levantate|ponte de pie|levantarse)\b/, 'stand'],
  [/\b(girate|volteate|date vuelta|girarse|voltearse)\b/, 'turn'],
  [/\b(telefono|celular|movil|llamar|mensaje|mensajear)\b/, 'phone'],
  [/\b(adios|hasta luego|me despido|nos vemos)\b/, 'farewell'],
  [/\b(hola|buenos dias|buenas tardes|buenas noches|saludos)\b/, 'greet'],
  [/\b(mira|observa|fijate|senala|apunta|ahi|alli)\b/, 'point'],
];

function inferEmotion(text) {
  const value = normalize(text);
  if (/\b(jaja|jeje|carcajada|me da risa|que gracioso)\b/.test(value)) return 'laugh';
  if (/\b(lloro|llorar|llorando|triste|me duele|perdi|perdon|lo siento|no te vayas|me abandonas|terminamos|se acabo|me voy)\b/.test(value)) return 'sad';
  if (/\b(basta|callate|mentira|furioso|enojado|odio|largate|no te soporto|traicion)\b/.test(value)) return 'angry';
  if (/\b(que|como|enserio|en serio|increible|no puede ser|que paso)\b/.test(value) || /[!?]{2,}/.test(text)) return 'surprise';
  if (/\b(te quiero|te amo|gracias|felicidades|que alegria|te extrane|te extrañe)\b/.test(value)) return 'happy';
  return 'neutral';
}

function inferAction(text) {
  const value = normalize(text);
  for (const [pattern, action] of ACTION_RULES) {
    if (pattern.test(value)) return action;
  }
  return 'talk';
}

function inferSceneIntent(text) {
  const value = normalize(text);
  if (/\b(terminamos|se acabo|me voy|no quiero seguir|no te quiero ver)\b/.test(value)) return 'breakup';
  if (/\b(perdon|lo siento|perdoname|fue mi culpa)\b/.test(value)) return 'reconciliation';
  if (/\b(hola|buenos dias|buenas tardes|buenas noches|mucho gusto)\b/.test(value)) return 'greeting';
  if (/\b(adios|hasta luego|me despido|nos vemos)\b/.test(value)) return 'farewell';
  if (/\b(telefono|celular|movil|llamar|mensaje)\b/.test(value)) return 'phone';
  if (/\b(basta|callate|odio|mentira|traicion|no te soporto|furioso|enojado|enfadado)\b/.test(value)) return 'conflict';
  if (/\b(te amo|te quiero|te extrane|te extrañe)\b/.test(value)) return 'affection';
  return 'conversation';
}

/**
 * Dirige una línea usando también el contexto anterior y siguiente de la toma.
 * Las órdenes [ACCIÓN:] explícitas tienen prioridad sobre la inferencia.
 */
export function directScene({
  text = '',
  explicitAction = '',
  isSpeaking = true,
  listenerText = '',
  contextBefore = '',
  contextAfter = '',
} = {}) {
  const context = [contextBefore, text].filter(Boolean).join(' ');
  const currentEmotion = inferEmotion(text);
  const contextEmotion = inferEmotion(context);
  const speakerEmotion = currentEmotion === 'neutral' ? contextEmotion : currentEmotion;
  const listenerEmotion = inferEmotion(listenerText || context) === 'neutral'
    ? contextEmotion
    : inferEmotion(listenerText || context);
  const intent = inferSceneIntent(context);
  const explicit = normalize(explicitAction);
  let speakerAction = explicit ? inferAction(explicit) : inferAction(text);
  if (explicit) {
    const aliases = {
      alejarse: 'exit', alejate: 'exit', llorar: 'cry', llorando: 'cry',
      caerse: 'fall', caer: 'fall', 'levantarse del suelo': 'getup',
      'ponerse de pie': 'getup', levantarse: 'getup', incorporarse: 'getup',
      caminar: 'walk', caminarse: 'walk', correr: 'run',
      arrodillarse: 'kneel', arrodillate: 'kneel', salir: 'exit', girar: 'turn',
      sentarse: 'sit', levantate: 'stand', saludar: 'greet', abrazar: 'embrace',
      consolar: 'reassure', despedirse: 'farewell',
      sorpresa: 'surprise', sorprender: 'surprise',
      hablar: 'talk', dialogar: 'talk', conversacion: 'talk',
      senalar: 'point', apuntar: 'point', caminar: 'walk', correr: 'run',
      saludar: 'greet', llorar: 'cry', llorando: 'cry', enojarse: 'angry',
      enojado: 'angry', reir: 'laugh', reirse: 'laugh', feliz: 'happy',
      triste: 'sad', alejarse: 'exit', entrar: 'walk', salir: 'exit',
      girar: 'turn', llamar: 'phone', usar_telefono: 'phone',
    };
    speakerAction = aliases[explicit] || speakerAction;
  }
  if (speakerEmotion === 'sad' && speakerAction === 'talk') speakerAction = 'sad';

  if (speakerEmotion === 'angry' && speakerAction === 'talk') speakerAction = 'angry';
  if (speakerEmotion === 'laugh' && speakerAction === 'talk') speakerAction = 'laugh';
  if (speakerEmotion === 'happy' && speakerAction === 'talk') speakerAction = 'happy';

  const normalizedText = normalize(text);
  const commandToListener = /\b(alejate|vete|largate|ven aqui|acercate|sientate|levantate|mirame)\b/.test(normalizedText);
  let listenerAction = 'listen';
  let reactionEmotion = listenerEmotion;
  if (commandToListener) {
    if (/\b(alejate|vete|largate)\b/.test(normalizedText)) listenerAction = 'exit';
    else if (/\b(ven aqui|acercate)\b/.test(normalizedText)) listenerAction = 'walk';
    else if (/\bsientate\b/.test(normalizedText)) listenerAction = 'sit';
    else if (/\blevantate\b/.test(normalizedText)) listenerAction = 'stand';
  } else if (listenerEmotion === 'surprise') listenerAction = 'surprise';
  else if (listenerEmotion === 'laugh') listenerAction = 'laugh';
  else if (listenerEmotion === 'happy') listenerAction = 'happy';
  else if (listenerEmotion === 'sad') listenerAction = 'sad';
  else if (listenerEmotion === 'angry') listenerAction = 'angry';

  if (intent === 'breakup' && listenerAction === 'listen') {
    listenerAction = 'sad';
    reactionEmotion = 'sad';
  }
  if (intent === 'conflict' && listenerAction === 'listen') {
    listenerAction = 'angry';
    reactionEmotion = 'angry';
  }
  if (intent === 'reconciliation' && listenerAction === 'listen') {
    listenerAction = 'reassure';
    reactionEmotion = 'happy';
  }
  if (speakerAction === 'embrace') listenerAction = 'embrace';
  if (speakerAction === 'cry') {
    listenerAction = 'reassure';
    reactionEmotion = 'sad';
  }
  if (speakerAction === 'angry') {
    listenerAction = 'recoil';
    reactionEmotion = 'surprise';
  }
  if ((speakerAction === 'exit' || speakerAction === 'farewell') && listenerAction === 'listen') {
    listenerAction = 'sad';
    reactionEmotion = 'sad';
  }
  if (speakerAction === 'reassure' && isSpeaking && listenerAction === 'listen') listenerAction = 'listen';
  if (speakerAction === 'recoil' && isSpeaking && listenerAction === 'listen') listenerAction = 'surprise';
  if (intent === 'farewell' && !isSpeaking && listenerAction === 'listen') {
    listenerAction = 'sad';
    reactionEmotion = 'sad';
  }

  if (!isSpeaking) {
    const reaction = planListenerReaction({
      speakerAction,
      speakerEmotion,
      listenerAction,
      listenerEmotion: reactionEmotion,
      intent,
    });
    listenerAction = reaction.action;
    reactionEmotion = reaction.emotion;
  }

  return {
    action: isSpeaking ? speakerAction : listenerAction,
    emotion: isSpeaking ? speakerEmotion : reactionEmotion,
    listenerAction,
    listenerEmotion: reactionEmotion,
    intent,
    intensity: speakerEmotion === 'angry' || speakerEmotion === 'surprise' ? 1 : speakerEmotion === 'sad' ? 0.72 : 0.45,
  };
}

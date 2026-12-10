const normalize = (value = '') => String(value)
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9ñ ]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const ACTION_RULES = [
  [/\b(alejate|vete|sal de aqui|largate|me voy|irse|salir|sale de aqui)\b/, 'exit'],
  [/\b(caminar|camina|caminando|acercate|ven aqui|ven conmigo|corre|sigueme)\b/, 'walk'],
  [/\b(sentarse|sientate|sentado|sientate|tomar asiento)\b/, 'sit'],
  [/\b(levantate|ponte de pie|levantarse)\b/, 'stand'],
  [/\b(girate|volteate|date vuelta|girarse|voltearse)\b/, 'turn'],
  [/\b(telefono|celular|movil|llamar|mensaje|mensajear)\b/, 'phone'],
  [/\b(hola|buenos dias|buenas tardes|buenas noches|adios|hasta luego|saludos)\b/, 'greet'],
  [/\b(mira|observa|fijate|senala|apunta|ahi|alli)\b/, 'point'],
];

function inferEmotion(text) {
  const value = normalize(text);
  if (/\b(jaja|jeje|carcajada|me da risa|que gracioso)\b/.test(value)) return 'laugh';
  if (/\b(lloro|llorar|llorando|triste|me duele|perdi|perdon|lo siento|no te vayas|me abandonas|terminamos|se acabo)\b/.test(value)) return 'sad';
  if (/\b(basta|callate|mentira|furioso|enojado|odio|largate|no te soporto)\b/.test(value)) return 'angry';
  if (/\b(que|como|enserio|en serio|increible|no puede ser|que paso)\b/.test(value) || /[!?]{2,}/.test(text)) return 'surprise';
  if (/\b(te quiero|te amo|gracias|felicidades|que alegria)\b/.test(value)) return 'happy';
  return 'neutral';
}

function inferAction(text) {
  const value = normalize(text);
  for (const [pattern, action] of ACTION_RULES) {
    if (pattern.test(value)) return action;
  }
  return 'talk';
}

/**
 * Convierte intención narrativa en órdenes de actuación para el personaje que
 * habla y una reacción distinta para quien escucha. Las indicaciones [ACCIÓN:]
 * del guion siempre tienen prioridad sobre la inferencia automática.
 */
export function directScene({ text = '', explicitAction = '', isSpeaking = true, listenerText = '' } = {}) {
  const speakerEmotion = inferEmotion(text);
  const listenerEmotion = inferEmotion(listenerText || text);
  const explicit = normalize(explicitAction);
  let speakerAction = explicit ? inferAction(explicit) : inferAction(text);
  if (explicit && speakerAction === 'talk') {
    const aliases = {
      alejarse: 'exit', alejate: 'exit', llorar: 'sad', llorando: 'sad',
      caminar: 'walk', caminarse: 'walk', salir: 'exit', girar: 'turn',
      sentarse: 'sit', levantarse: 'stand', saludar: 'greet',
    };
    speakerAction = aliases[explicit] || 'talk';
  }
  if (speakerEmotion === 'sad' && speakerAction === 'talk') speakerAction = 'sad';
  if (speakerEmotion === 'angry' && speakerAction === 'talk') speakerAction = 'angry';
  if (speakerEmotion === 'laugh' && speakerAction === 'talk') speakerAction = 'laugh';

  // Las órdenes dirigidas al interlocutor producen reacción en el oyente,
  // no hacen que el hablante ejecute la acción por error.
  const commandToListener = /\b(alejate|vete|largate|ven aqui|acercate|sientate|levantate|mirame)\b/.test(normalize(text));
  let listenerAction = 'listen';
  let reactionEmotion = listenerEmotion;
  if (commandToListener) {
    if (/\b(alejate|vete|largate)\b/.test(normalize(text))) listenerAction = 'exit';
    else if (/\b(ven aqui|acercate)\b/.test(normalize(text))) listenerAction = 'walk';
    else if (/\b(sientate)\b/.test(normalize(text))) listenerAction = 'sit';
    else if (/\b(levantate)\b/.test(normalize(text))) listenerAction = 'stand';
  } else if (listenerEmotion === 'surprise') listenerAction = 'surprise';
  else if (listenerEmotion === 'laugh') listenerAction = 'laugh';
  else if (listenerEmotion === 'sad') listenerAction = 'sad';
  else if (listenerEmotion === 'angry') listenerAction = 'angry';

  return isSpeaking
    ? { action: speakerAction, emotion: speakerEmotion, listenerAction, listenerEmotion: reactionEmotion }
    : { action: listenerAction, emotion: reactionEmotion, listenerAction, listenerEmotion: reactionEmotion };
}

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const esc = (value) => String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

const SCENES = {
  'drama-lluvia': ['#27395f', '#667d9a', '#24354b', 'lluvia'],
  'playa-romantica': ['#58bce8', '#f9d49b', '#e7b76c', 'playa'],
  'casa-interior': ['#f4c99b', '#e5a77c', '#9b654f', 'casa'],
  hospital: ['#c8edf1', '#f3faf8', '#91c9c5', 'hospital'],
  escuela: ['#7fc6e8', '#f5dcaa', '#7a9d63', 'escuela'],
  restaurante: ['#4a315b', '#b86c70', '#4d354b', 'restaurante'],
  'calle-ciudad': ['#79b6dd', '#f3c38d', '#718b6a', 'calle'],
  'noche-romantica': ['#14234e', '#4b5687', '#242d54', 'noche'],
  confrontacion: ['#7d384b', '#d17b67', '#593348', 'drama'],
  celebracion: ['#7fc5e6', '#f5c18d', '#72a66b', 'fiesta'],
  misterio: ['#202c49', '#5c5477', '#28344b', 'misterio'],
  'huerto-atardecer': ['#75b6d2', '#f7b36c', '#54864d', 'huerto'],
  'plaza-dia': ['#77c8e8', '#f5d29b', '#77a65c', 'parque'],
  'jardin-tarde': ['#76bdd8', '#f2bd8c', '#57934f', 'huerto'],
  'calle-noche': ['#202c52', '#5d5276', '#35405c', 'noche'],
  'parque-manana': ['#8bd2ed', '#ffe1a8', '#72a95c', 'parque'],
};

export function createSceneSvg(scene = 'huerto-atardecer', width = 720, height = 1280) {
  const data = SCENES[scene] || SCENES['huerto-atardecer'];
  const night = data[3] === 'noche' || data[3] === 'misterio';
  const groundY = Math.round(height * 0.69);
  const sun = night
    ? '<circle cx="' + Math.round(width * 0.78) + '" cy="' + Math.round(height * 0.17) + '" r="' + Math.round(width * 0.07) + '" fill="#fff0c7" opacity=".9"/><g fill="#fff5d6" opacity=".75"><circle cx="90" cy="130" r="3"/><circle cx="240" cy="95" r="2"/><circle cx="510" cy="180" r="3"/><circle cx="620" cy="80" r="2"/></g>'
    : '<circle cx="' + Math.round(width * 0.78) + '" cy="' + Math.round(height * 0.17) + '" r="' + Math.round(width * 0.09) + '" fill="#ffe59a"/>';
  let scenery = '';
  if (data[3] === 'playa') {
    scenery = '<path d="M0 ' + groundY + ' Q' + width * .3 + ' ' + (groundY - 110) + ' ' + width + ' ' + (groundY + 10) + ' V' + height + ' H0Z" fill="#e8c17e"/><path d="M0 ' + (groundY - 60) + ' Q' + width * .4 + ' ' + (groundY - 140) + ' ' + width + ' ' + (groundY - 40) + '" fill="none" stroke="#fff" stroke-width="18" opacity=".7"/>';
  } else if (data[3] === 'casa' || data[3] === 'hospital' || data[3] === 'escuela' || data[3] === 'restaurante') {
    const wall = data[3] === 'hospital' ? '#edf8f5' : data[3] === 'restaurante' ? '#70475f' : '#f5d4ac';
    scenery = '<rect y="' + groundY + '" width="' + width + '" height="' + (height - groundY) + '" fill="' + wall + '"/><rect x="' + width * .12 + '" y="' + height * .2 + '" width="' + width * .3 + '" height="' + height * .3 + '" rx="14" fill="#fff1d4" opacity=".75"/><rect x="' + width * .58 + '" y="' + height * .2 + '" width="' + width * .27 + '" height="' + height * .3 + '" rx="14" fill="#fff1d4" opacity=".7"/><path d="M' + width * .27 + ' ' + height * .2 + 'V' + height * .5 + ' M' + width * .12 + ' ' + height * .35 + 'H' + width * .42 + ' M' + width * .715 + ' ' + height * .2 + 'V' + height * .5 + ' M' + width * .58 + ' ' + height * .35 + 'H' + width * .85 + '" stroke="#b47e69" stroke-width="10" opacity=".6"/>';
  } else if (data[3] === 'calle' || data[3] === 'drama' || data[3] === 'misterio') {
    scenery = '<path d="M0 ' + groundY + 'V' + height + 'H' + width + 'V' + groundY + 'Z" fill="' + data[2] + '"/><g fill="#34445e" opacity=".7"><rect x="0" y="' + height * .3 + '" width="' + width * .18 + '" height="' + height * .4 + '"/><rect x="' + width * .2 + '" y="' + height * .22 + '" width="' + width * .2 + '" height="' + height * .48 + '"/><rect x="' + width * .73 + '" y="' + height * .28 + '" width="' + width * .27 + '" height="' + height * .42 + '"/></g><g fill="#ffe7a4" opacity=".8"><rect x="' + width * .04 + '" y="' + height * .37 + '" width="22" height="28"/><rect x="' + width * .25 + '" y="' + height * .3 + '" width="24" height="30"/><rect x="' + width * .8 + '" y="' + height * .36 + '" width="22" height="28"/></g>';
  } else {
    scenery = '<path d="M0 ' + groundY + ' Q' + width * .45 + ' ' + (groundY - 85) + ' ' + width + ' ' + groundY + ' V' + height + ' H0Z" fill="' + data[2] + '"/><g><path d="M' + width * .12 + ' ' + groundY + 'V' + height * .38 + ' M' + width * .12 + ' ' + height * .49 + 'q-' + width * .15 + ' -' + height * .2 + ' -' + width * .1 + ' -' + height * .28 + 'q' + width * .14 + ' ' + height * .01 + ' ' + width * .1 + ' ' + height * .28 + 'q' + width * .16 + ' -' + height * .18 + ' ' + width * .2 + ' -' + height * .16 + 'q-' + width * .02 + ' ' + height * .2 + ' -' + width * .2 + ' ' + height * .16 + '" fill="#3f7d49"/><path d="M' + width * .86 + ' ' + groundY + 'V' + height * .35 + ' M' + width * .86 + ' ' + height * .47 + 'q-' + width * .14 + ' -' + height * .16 + ' -' + width * .09 + ' -' + height * .25 + 'q' + width * .14 + ' 0 ' + width * .1 + ' ' + height * .24 + 'q' + width * .13 + ' -' + height * .17 + ' ' + width * .18 + ' -' + height * .14 + 'q-' + width * .04 + ' ' + height * .2 + ' -' + width * .19 + ' ' + height * .15 + '" fill="#4c8c4c"/></g>';
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="' + data[0] + '"/><stop offset="1" stop-color="' + data[1] + '"/></linearGradient><linearGradient id="floor" x2="0" y2="1"><stop stop-color="' + data[2] + '"/><stop offset="1" stop-color="#273b35"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#sky)"/>' + sun + scenery + '<path d="M0 ' + (height - 42) + 'Q' + width * .5 + ' ' + (height - 82) + ' ' + width + ' ' + (height - 42) + '" fill="none" stroke="#fff1cf" stroke-width="5" opacity=".12"/></svg>';
}

const FRUIT_PATHS = {
  mango: 'M160 42 C230 32 277 92 266 174 C256 251 208 286 143 278 C79 270 43 216 53 145 C62 80 107 49 160 42Z',
  strawberry: 'M160 36 C212 36 263 77 264 137 C265 197 203 268 160 292 C117 268 55 197 56 137 C57 77 108 36 160 36Z',
  orange: 'M160 42 C231 42 278 92 278 160 C278 230 229 278 160 278 C91 278 42 230 42 160 C42 92 89 42 160 42Z',
  apple: 'M160 66 C225 24 285 82 274 166 C263 252 211 284 160 270 C109 284 57 252 46 166 C35 82 95 24 160 66Z',
  pineapple: 'M160 45 C228 45 260 99 252 175 C244 247 210 282 160 282 C110 282 76 247 68 175 C60 99 92 45 160 45Z',
  banana: 'M160 44 C222 40 272 98 264 171 C256 245 207 279 145 270 C83 261 49 214 57 146 C65 83 107 47 160 44Z',
  pear: 'M160 38 C200 38 198 88 218 112 C261 165 263 230 221 267 C185 298 111 286 78 250 C40 208 59 151 104 111 C127 91 120 38 160 38Z',
  coconut: 'M160 44 C226 44 274 91 274 160 C274 229 226 276 160 276 C94 276 46 229 46 160 C46 91 94 44 160 44Z',
};
const FRUIT_COLORS = { mango: '#f5a623', strawberry: '#e94c70', orange: '#f58a24', apple: '#e34b42', pineapple: '#e7b52e', banana: '#f3d34a', pear: '#a9bd58', coconut: '#9b6749' };

function expressionFace(emotion, blink, mouthOpen) {
  const brows = emotion === 'enojado' ? '<path d="M99 125l40 12 M181 137l40 -12" stroke="#392b31" stroke-width="10" stroke-linecap="round"/>' : emotion === 'triste' ? '<path d="M100 132l38 -8 M182 124l38 8" stroke="#392b31" stroke-width="8" stroke-linecap="round"/>' : ['sorprendido', 'asustado'].includes(emotion) ? '<path d="M100 116q18 -18 38 -2 M182 114q20 -16 38 2" stroke="#392b31" stroke-width="9" fill="none" stroke-linecap="round"/>' : '<path d="M100 128q18 -12 38 0 M182 128q18 -12 38 0" stroke="#392b31" stroke-width="8" fill="none" stroke-linecap="round"/>';
  const eyes = blink
    ? '<path d="M105 157q18 10 36 0 M179 157q18 10 36 0" fill="none" stroke="#392b31" stroke-width="9" stroke-linecap="round"/>'
    : '<ellipse cx="119" cy="157" rx="13" ry="18" fill="#fff"/><ellipse cx="201" cy="157" rx="13" ry="18" fill="#fff"/><circle cx="122" cy="160" r="7" fill="#382d34"/><circle cx="204" cy="160" r="7" fill="#382d34"/>';
  const mouth = mouthOpen ? '<ellipse cx="160" cy="211" rx="13" ry="19" fill="#71343d"/>' : ['sorprendido', 'asustado'].includes(emotion) ? '<ellipse cx="160" cy="211" rx="18" ry="23" fill="#71343d"/>' : emotion === 'triste' ? '<path d="M137 218q23 -22 46 0" fill="none" stroke="#71343d" stroke-width="9" stroke-linecap="round"/>' : emotion === 'enojado' ? '<path d="M138 218h44" stroke="#71343d" stroke-width="10" stroke-linecap="round"/>' : emotion === 'alegre' || emotion === 'enamorado' ? '<path d="M135 203q25 39 50 0" fill="#8c3546" stroke="#71343d" stroke-width="7" stroke-linecap="round"/>' : '<ellipse cx="160" cy="211" rx="12" ry="8" fill="#71343d"/>';
  const hearts = emotion === 'enamorado' ? '<path d="M119 150 C105 132 86 151 119 177 C152 151 133 132 119 150 M201 150 C187 132 168 151 201 177 C234 151 215 132 201 150" fill="#e94c70" stroke="#a92f54" stroke-width="3"/>' : '';
  return brows + eyes + '<circle cx="91" cy="194" r="13" fill="#ff9d9d" opacity=".45"/><circle cx="229" cy="194" r="13" fill="#ff9d9d" opacity=".45"/>' + hearts + mouth;
}

export function createCharacterSvg(character = {}, performance = {}, options = {}) {
  const fruit = String(character.fruitType || 'mango').toLowerCase();
  const fruitPath = FRUIT_PATHS[fruit] || FRUIT_PATHS.mango;
  const fruitColor = FRUIT_COLORS[fruit] || FRUIT_COLORS.mango;
  const emotion = performance.emotion || 'neutral';
  const action = performance.action || 'talk';
  const body = options.bodyColor || '#315078';
  const pants = options.pantsColor || '#263246';
  let leftArm = 'M100 352 Q48 390 67 470';
  let rightArm = 'M220 352 Q272 390 253 470';
  let leftLeg = 'M125 495 Q116 548 108 594';
  let rightLeg = 'M195 495 Q204 548 212 594';
  if (['wave', 'greet'].includes(action)) rightArm = 'M220 352 Q278 305 258 230';
  if (['gesture', 'point', 'reassure', 'soft-gesture', 'angry'].includes(action)) rightArm = 'M220 352 Q286 326 292 285';
  if (['cry', 'sad-reaction'].includes(action) || emotion === 'triste') leftArm = 'M100 352 Q45 326 87 278';
  if (['walk', 'run', 'walk-away', 'exit', 'farewell'].includes(action)) {
    leftArm = 'M100 352 Q45 390 60 438';
    rightArm = 'M220 352 Q275 320 280 390';
    leftLeg = 'M125 495 Q75 540 90 594';
    rightLeg = 'M195 495 Q245 540 230 594';
  }
  if (action === 'phone') rightArm = 'M220 352 Q250 300 212 260';
  if (action === 'recoil') {
    leftArm = 'M100 352 Q38 320 35 260';
    rightArm = 'M220 352 Q282 320 285 260';
    leftLeg = 'M125 495 Q75 545 62 594';
    rightLeg = 'M195 495 Q245 545 258 594';
  }
  if (action === 'sit') {
    leftArm = 'M100 352 Q55 410 105 450';
    rightArm = 'M220 352 Q265 410 215 450';
    leftLeg = 'M125 495 Q75 535 108 594';
    rightLeg = 'M195 495 Q245 535 212 594';
  }
  if (action === 'kneel') {
    leftArm = 'M100 352 Q60 405 58 470';
    rightArm = 'M220 352 Q260 405 262 470';
    leftLeg = 'M125 495 Q120 545 70 580';
    rightLeg = 'M195 495 Q225 545 248 570';
  }
  if (action === 'fall') {
    leftArm = 'M100 352 Q40 320 18 370';
    rightArm = 'M220 352 Q280 320 302 370';
    leftLeg = 'M125 495 Q75 520 55 570';
    rightLeg = 'M195 495 Q245 520 265 570';
  }
  if (action === 'getup') {
    leftArm = 'M100 352 Q45 405 45 500';
    rightArm = 'M220 352 Q275 405 275 500';
    leftLeg = 'M125 495 Q80 545 110 594';
    rightLeg = 'M195 495 Q240 545 210 594';
  }
  if (options.alternatePose && ['walk', 'run', 'walk-away', 'exit', 'farewell'].includes(action)) {
    leftArm = 'M100 352 Q35 300 30 365';
    rightArm = 'M220 352 Q285 410 290 460';
    leftLeg = 'M125 495 Q160 545 178 594';
    rightLeg = 'M195 495 Q150 540 130 594';
  }
  if (action === 'hug' || action === 'embrace') {
    leftArm = 'M100 352 Q40 300 45 360';
    rightArm = 'M220 352 Q280 300 275 360';
  }
  const headTransform = action === 'turn' ? 'rotate(-14 160 180)' : 'translate(0 0)';
  const tears = ['cry', 'sad-reaction'].includes(action) || emotion === 'triste' ? '<path d="M119 177q-16 25 0 35q16 -10 0 -35 M201 177q-16 25 0 35q16 -10 0 -35" fill="#70d6ff" stroke="#3a9cc4" stroke-width="3"/>' : '';
  const phoneProp = action === 'phone' ? '<g transform="rotate(-12 215 252)"><rect x="203" y="230" width="24" height="42" rx="5" fill="#222b3b" stroke="#f7e9c9" stroke-width="4"/><rect x="207" y="236" width="16" height="28" rx="2" fill="#8ed4ef"/></g>' : '';
  const hairOrLeaves = fruit === 'pineapple'
    ? '<path d="M160 50q-65 -48 -82 -24q35 3 66 54q-25 -62 4 -80q18 32 12 76q18 -65 56 -68q-5 37 -47 76" fill="#4b9a4b" stroke="#347b3a" stroke-width="7"/>'
    : '<path d="M154 47q-4 -28 10 -43q16 14 10 43" fill="#438a46" stroke="#347b3a" stroke-width="7"/>';
  const eyes = expressionFace(emotion, options.blink === true, options.mouthOpen === true);
  const referenceImage = typeof options.referenceImageDataUrl === 'string' && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(options.referenceImageDataUrl) ? options.referenceImageDataUrl : ''; 
  const label = esc(character.name || 'Personaje');
  return '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="620" viewBox="0 0 320 620"><defs><linearGradient id="shirt" x2="0" y2="1"><stop stop-color="#6d9bc5"/><stop offset="1" stop-color="' + body + '"/></linearGradient><linearGradient id="fruit" x2="0" y2="1"><stop stop-color="#ffe29b"/><stop offset=".38" stop-color="' + fruitColor + '"/><stop offset="1" stop-color="' + fruitColor + '"/></linearGradient><clipPath id="fruitClip"><path d="' + fruitPath + '"/></clipPath></defs><ellipse cx="160" cy="606" rx="83" ry="12" fill="#172a36" opacity=".2"/><path d="' + leftLeg + '" fill="none" stroke="' + pants + '" stroke-width="30" stroke-linecap="round"/><path d="' + rightLeg + '" fill="none" stroke="' + pants + '" stroke-width="30" stroke-linecap="round"/><path d="M95 590q-28 10 -34 20h76q4 -15 -10 -20 M204 590q-12 5 -10 20h76q-6 -14 -34 -20" fill="#f0d7bd" stroke="#392f39" stroke-width="6" stroke-linejoin="round"/><path d="M108 310q52 -30 104 0l27 184q-78 34 -158 0Z" fill="url(#shirt)" stroke="#273b56" stroke-width="7"/><path d="' + leftArm + '" fill="none" stroke="#e6ad80" stroke-width="24" stroke-linecap="round"/><path d="' + rightArm + '" fill="none" stroke="#e6ad80" stroke-width="24" stroke-linecap="round"/><circle cx="67" cy="470" r="14" fill="#e6ad80"/><circle cx="' + (action === 'wave' ? 258 : action === 'gesture' ? 292 : action === 'phone' ? 212 : 253) + '" cy="' + (action === 'wave' ? 230 : action === 'gesture' ? 285 : action === 'phone' ? 260 : 470) + '" r="14" fill="#e6ad80"/><rect x="145" y="267" width="30" height="58" rx="12" fill="#e6ad80"/><g transform="' + headTransform + '"><path d="' + fruitPath + '" fill="url(#fruit)" stroke="#8e5437" stroke-width="7"/>' + (referenceImage ? '<image href="' + referenceImage + '" x="48" y="40" width="224" height="244" preserveAspectRatio="xMidYMid slice" clip-path="url(#fruitClip)" opacity=".78"/>' : '') + hairOrLeaves + eyes + '</g>' + tears + phoneProp + '<text x="160" y="327" text-anchor="middle" font-family="DejaVu Sans,sans-serif" font-size="16" font-weight="bold" fill="#fff" stroke="#263248" stroke-width="3" paint-order="stroke">' + label + '</text></svg>';
}

export async function rasterizeSvg(svgPath, pngPath, width, height, {
  runRsvg = (args) => execFileAsync(process.env.RSVG_CONVERT_PATH || 'rsvg-convert', args, { timeout: 30000, maxBuffer: 4 * 1024 * 1024 }),
} = {}) {
  await runRsvg(['-w', String(width), '-h', String(height), '-o', pngPath, svgPath]);
  return pngPath;
}

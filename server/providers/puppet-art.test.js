import test from 'node:test';
import assert from 'node:assert/strict';
import { createCharacterSvg, createSceneSvg } from './puppet-art.js';

test('crea un escenario vectorial con cielo, suelo y elementos de ambiente', () => {
  const svg = createSceneSvg('playa-romantica', 720, 1280);
  assert.match(svg, /linearGradient/);
  assert.match(svg, /#58bce8/);
  assert.match(svg, /#e8c17e/);
});

test('crea un personaje frutal de cuerpo completo y cambia su expresión y pose', () => {
  const svg = createCharacterSvg({ name: 'Luisa', fruitType: 'strawberry' }, { emotion: 'triste', action: 'sad-reaction' });
  assert.match(svg, /Luisa/);
  assert.match(svg, /#e94c70/);
  assert.match(svg, /q23 -22 46 0/);
  assert.match(svg, /M100 352 Q45 326 87 278/);
  assert.match(svg, /M160 36 C212 36/);
});

test('dibuja poses específicas de sentarse, arrodillarse, caer y usar el teléfono', () => {
  const sitting = createCharacterSvg({ name: 'Mango', fruitType: 'mango' }, { action: 'sit' });
  const kneeling = createCharacterSvg({ name: 'Mango', fruitType: 'mango' }, { action: 'kneel' });
  const falling = createCharacterSvg({ name: 'Mango', fruitType: 'mango' }, { action: 'fall' });
  const phone = createCharacterSvg({ name: 'Mango', fruitType: 'mango' }, { action: 'phone' });
  assert.match(sitting, /M125 495 Q75 535 108 594/);
  assert.match(kneeling, /M125 495 Q120 545 70 580/);
  assert.match(falling, /M100 352 Q40 320 18 370/);
  assert.match(phone, /<rect x="203" y="230" width="24" height="42"/);
});

test('integra una foto opcional como referencia dentro de la silueta frutal', () => {
  const photo = 'data:image/png;base64,aGVsbG8=';
  const svg = createCharacterSvg({ name: 'Luisa', fruitType: 'strawberry' }, { emotion: 'enamorado' }, { referenceImageDataUrl: photo });
  assert.match(svg, /clipPath id="fruitClip"/);
  assert.match(svg, /href="data:image\\/png;base64,aGVsbG8="/);
  assert.match(svg, /#e94c70/);
});
test('muestra lágrimas y ojos de enamorado según la emoción', () => {
  const sad = createCharacterSvg({ name: 'Luisa' }, { emotion: 'triste', action: 'talk' });
  const love = createCharacterSvg({ name: 'Luisa' }, { emotion: 'enamorado', action: 'talk' });
  const surprise = createCharacterSvg({ name: 'Luisa' }, { emotion: 'sorprendido', action: 'talk' });
  assert.match(sad, /#70d6ff/);
  assert.match(love, /#e94c70/);
  assert.match(surprise, /rx="18" ry="23"/);
});

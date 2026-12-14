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

import { test, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

test('personajes 2D articulados: rostro, cuerpo completo y movimiento', async ({ page }) => {
  await mkdir(path.resolve('test-results/2d'), { recursive: true });
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'load' });
  const result = await page.evaluate(async () => {
    const { createPuppetStage } = await import('/La-pauta-v-deo-shot-/src/puppet-2d.js');
    const width = 540, height = 960;
    const makeFruitCharacter = (fruit, shirt) => {
      const c = document.createElement('canvas'); c.width = 320; c.height = 420;
      const x = c.getContext('2d');
      x.fillStyle = fruit === 'mango' ? '#f6a72d' : '#ed3657';
      x.fillRect(0, 0, 320, 420);
      if (fruit === 'mango') {
        x.fillStyle = '#f6a72d'; x.beginPath();
        x.moveTo(160, 24); x.bezierCurveTo(255, 5, 285, 90, 250, 170);
        x.bezierCurveTo(220, 225, 110, 220, 70, 155);
        x.bezierCurveTo(30, 85, 78, 28, 160, 24); x.fill();
        x.fillStyle = '#4e9b49'; x.beginPath(); x.ellipse(205, 26, 42, 13, -.45, 0, Math.PI * 2); x.fill();
      } else {
        x.fillStyle = '#ed3657'; x.beginPath();
        x.moveTo(160, 24); x.bezierCurveTo(245, 10, 275, 82, 250, 135);
        x.bezierCurveTo(225, 185, 185, 210, 160, 226);
        x.bezierCurveTo(135, 210, 95, 185, 70, 135);
        x.bezierCurveTo(45, 82, 75, 10, 160, 24); x.fill();
        x.fillStyle = '#4e9b49'; for (let i=-2;i<=2;i++){x.beginPath();x.moveTo(160+i*15,42);x.quadraticCurveTo(160+i*28,0,180+i*12,20);x.quadraticCurveTo(170+i*10,36,160+i*15,42);x.fill();}
        x.fillStyle = '#ffe6a0'; for(let y=65;y<180;y+=34) for(let xx=100+(y%2)*14;xx<225;xx+=32){x.beginPath();x.ellipse(xx,y,3,6,.25,0,Math.PI*2);x.fill();}
      }
      x.fillStyle = shirt; x.beginPath(); x.roundRect(80, 245, 160, 165, 20); x.fill();
      return new Promise(resolve => c.toBlob(resolve, 'image/png'));
    };
    const first = new File([await makeFruitCharacter('mango', '#e56b52')], 'uno.png', { type: 'image/png' });
    const second = new File([await makeFruitCharacter('strawberry', '#4779b9')], 'dos.png', { type: 'image/png' });
    const stage = createPuppetStage({ width, height });
    await stage.addPhotoCharacter('UNO', first, null, 'mango');
    await stage.addPhotoCharacter('DOS', second, null, 'strawberry');
    const states = (time, action) => ({
      UNO: { x: -1.1, time, action, emotion: 'happy', speechLevel: action === 'talk' ? .7 : .04 },
      DOS: { x: 1.1, time: time + .7, action: 'listen', emotion: 'surprise', speechLevel: .02 }
    });
    const output = document.createElement('canvas'); output.width = width; output.height = height;
    const ctx = output.getContext('2d', { willReadFrequently: true });
    stage.render(states(.35, 'talk')); ctx.drawImage(stage.canvas, 0, 0);
    const talk = ctx.getImageData(0, 0, width, height).data;
    const talkPng = output.toDataURL('image/png');
    stage.render(states(1.8, 'walk')); ctx.clearRect(0, 0, width, height); ctx.drawImage(stage.canvas, 0, 0);
    const walk = ctx.getImageData(0, 0, width, height).data;
    const walkPng = output.toDataURL('image/png');
    let visible = 0, changed = 0, edge = 0, crownGreen = 0;
    for (let y = 0; y < height; y += 3) for (let x = 0; x < width; x += 3) {
      const i = (y * width + x) * 4;
      if (talk[i + 3] > 20) { visible++; if (x < 18 || x > width - 18) edge++; }
      if (y < height * .42 && talk[i + 1] > talk[i] * 1.18 && talk[i + 1] > talk[i + 2] * .92 && talk[i + 3] > 80) crownGreen++;
      if (Math.max(Math.abs(talk[i] - walk[i]), Math.abs(talk[i + 1] - walk[i + 1]), Math.abs(talk[i + 2] - walk[i + 2]), Math.abs(talk[i + 3] - walk[i + 3])) > 24) changed++;
    }
    stage.dispose();
    return { visible, changed, edge, crownGreen, talkPng, walkPng };
  });
  expect(result.visible, 'los personajes deben dibujarse').toBeGreaterThan(2500);
  expect(result.changed, 'caminar debe cambiar la pose entre fotogramas').toBeGreaterThan(300);
  expect(result.edge, 'los cuerpos deben quedar dentro del encuadre').toBeLessThan(80);
  expect(result.crownGreen, 'las cabezas frutales deben mostrar hojas o corona verde').toBeGreaterThan(80);
  const decode = (value) => Buffer.from(value.split(',')[1], 'base64');
  await writeFile(path.resolve('test-results/2d/puppet-talk.png'), decode(result.talkPng));
  await writeFile(path.resolve('test-results/2d/puppet-walk.png'), decode(result.walkPng));
});

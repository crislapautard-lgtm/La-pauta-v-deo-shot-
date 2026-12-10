import { test, expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const root = path.resolve('test-results/e2e');
const framesDir = path.join(root, 'frames');
const videoDir = path.join(root, 'video');

function makeWavBase64(seconds = 0.92, frequency = 440) {
  const rate = 22050;
  const count = Math.floor(rate * seconds);
  const data = Buffer.alloc(44 + count * 2);
  data.write('RIFF', 0); data.writeUInt32LE(36 + count * 2, 4);
  data.write('WAVE', 8); data.write('fmt ', 12);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22); data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 2, 28); data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34); data.write('data', 36);
  data.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i += 1) {
    const fade = Math.min(1, i / 300, (count - i) / 500);
    data.writeInt16LE(Math.round(Math.sin(2 * Math.PI * frequency * i / rate) * 5000 * fade), 44 + i * 2);
  }
  return data.toString('base64');
}

async function installSyntheticPuter(page) {
  const wav = makeWavBase64();
  await page.route('https://js.puter.com/v2/', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: `window.puter = { ai: { txt2speech: async () => {
        const audio = new Audio('data:audio/wav;base64,${wav}');
        return audio;
      } } };`
    });
  });
}

async function makePhoto(page, color, label) {
  return page.evaluate(({ color, label }) => {
    const canvas = document.createElement('canvas');
    canvas.width = 320; canvas.height = 420;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = color; ctx.fillRect(0, 0, 320, 420);
    ctx.fillStyle = '#fff2c9'; ctx.beginPath(); ctx.arc(160, 112, 66, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = color; ctx.fillRect(92, 205, 136, 175);
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 24px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(label, 160, 400);
    return canvas.toDataURL('image/png').split(',')[1];
  }, { color, label });
}

async function setCharacterPhotos(page, invalidFirst = false) {
  const first = Buffer.from(await makePhoto(page, '#e84d35', 'CARLOS'), 'base64');
  const second = Buffer.from(await makePhoto(page, '#277bd6', 'MARIA'), 'base64');
  const inputs = page.locator('input[type="file"][accept="image/*"]');
  await inputs.nth(0).setInputFiles({
    name: invalidFirst ? 'foto-rota.png' : 'carlos.png',
    mimeType: 'image/png',
    buffer: invalidFirst ? Buffer.from('esto no es un PNG') : first
  });
  await inputs.nth(1).setInputFiles({ name: 'maria.png', mimeType: 'image/png', buffer: second });
}

async function readFrameMetrics(page, pngPath, shotIndex) {
  const base64 = (await readFile(pngPath)).toString('base64');
  return page.evaluate(async ({ base64, shotIndex }) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + base64;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width; canvas.height = image.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let yellow = 0, dark = 0, clothing = 0, centerSamples = 0;
    for (let y = 0; y < canvas.height; y += 2) {
      for (let x = 0; x < canvas.width; x += 2) {
        const i = (y * canvas.width + x) * 4;
        const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
        if (r + g + b < 150) dark++;
        if (y > canvas.height * 0.68 && r > 185 && g > 125 && g > b * 1.45 && b < 145) yellow++;
        if (x > canvas.width * 0.08 && x < canvas.width * 0.92 && y > canvas.height * 0.22 && y < canvas.height * 0.78) {
          centerSamples++;
          if (shotIndex === 0 ? (r > 150 && r > g * 1.35 && r > b * 1.2) : (b > 120 && b > r * 1.25 && b > g * 1.08)) clothing++;
        }
      }
    }
    return {
      width: canvas.width, height: canvas.height,
      darkRatio: dark / ((canvas.width / 2) * (canvas.height / 2)),
      referenceColorPixels: clothing,
      centerSamples,
      karaokeYellowPixels: yellow
    };
  }, { base64, shotIndex });
}


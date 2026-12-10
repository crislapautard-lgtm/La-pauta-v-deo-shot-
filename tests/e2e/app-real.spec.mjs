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
    ctx.fillStyle = '#29223a'; ctx.fillRect(92, 205, 136, 175);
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
    const { drawFrutiBackdrop } = await import('/La-pauta-v-deo-shot-/assets/fruti-backdrop.js').catch(async () => {
      return import('/La-pauta-v-deo-shot-/src/fruti-backdrop.js');
    });
    const baseline = document.createElement('canvas');
    baseline.width = canvas.width; baseline.height = canvas.height;
    const bctx = baseline.getContext('2d', { willReadFrequently: true });
    drawFrutiBackdrop(bctx, canvas.width, canvas.height, shotIndex, null);
    const bg = bctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let changed = 0, samples = 0, yellow = 0, dark = 0;
    for (let y = 0; y < canvas.height; y += 2) {
      for (let x = 0; x < canvas.width; x += 2) {
        const i = (y * canvas.width + x) * 4;
        const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
        if (r + g + b < 150) dark++;
        if (y > canvas.height * 0.68 && r > 185 && g > 125 && g > b * 1.45 && b < 145) yellow++;
        if (x > canvas.width * 0.07 && x < canvas.width * 0.93 && y > canvas.height * 0.18 && y < canvas.height * 0.78) {
          samples++;
          if (Math.max(Math.abs(r - bg[i]), Math.abs(g - bg[i + 1]), Math.abs(b - bg[i + 2])) > 42) changed++;
        }
      }
    }
    return {
      width: canvas.width, height: canvas.height,
      darkRatio: dark / ((canvas.width / 2) * (canvas.height / 2)),
      characterDifferenceRatio: changed / samples,
      karaokeYellowPixels: yellow
    };
  }, { base64, shotIndex });
}

test('Fase 1c: flujo real de la app compilada, vídeo, subtítulos y validaciones', async ({ page }) => {
  test.setTimeout(240000);
  await mkdir(framesDir, { recursive: true });
  await mkdir(videoDir, { recursive: true });
  await installSyntheticPuter(page);
  await page.goto('http://127.0.0.1:4174/La-pauta-v-deo-shot-/');
  await expect(page.getByRole('heading', { name: 'La Pauta VideoShot' })).toBeVisible();

  await setCharacterPhotos(page);
  const script = page.locator('textarea');
  await script.fill([
    'TOMA 1',
    'CARLOS: María, hoy quiero hablar contigo. [ACCIÓN: HABLAR]',
    'MARÍA: Te estoy escuchando, Carlos. [ACCIÓN: SEÑALAR]',
    '',
    'TOMA 2',
    'MARÍA: Me voy caminando por el huerto. [ACCIÓN: CAMINAR]',
    'CARLOS: ¡Espera, no te vayas! [ACCIÓN: CORRER]'
  ].join('\n'));

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Generar video' }).click();
  await expect(page.locator('video')).toBeVisible({ timeout: 180000 });
  const download = await downloadPromise;
  const suggested = download.suggestedFilename();
  const downloadedPath = path.join(videoDir, suggested);
  await download.saveAs(downloadedPath);
  expect((await readFile(downloadedPath)).byteLength).toBeGreaterThan(20000);

  const probe = JSON.parse(execFileSync('ffprobe', [
    '-v', 'error', '-show_entries', 'stream=codec_type,codec_name',
    '-show_entries', 'format=duration,format_name', '-of', 'json', downloadedPath
  ], { encoding: 'utf8' }));
  const streamTypes = probe.streams.map((stream) => stream.codec_type);
  expect(streamTypes).toContain('video');
  expect(streamTypes).toContain('audio');
  const duration = Number(probe.format.duration);
  expect(duration).toBeGreaterThan(5.2);
  expect(duration).toBeLessThan(8.5);

  const frames = [];
  const localTimes = [0.62, 1.75, 2.48];
  const shotDuration = duration / 2;
  for (let shot = 0; shot < 2; shot += 1) {
    for (let index = 0; index < localTimes.length; index += 1) {
      const time = Math.min(duration - 0.08, shot * shotDuration + localTimes[index]);
      const framePath = path.join(framesDir, `toma-${shot + 1}-frame-${index + 1}.png`);
      execFileSync('ffmpeg', ['-y', '-ss', String(time), '-i', downloadedPath, '-frames:v', '1', '-vf', 'scale=540:960', framePath], { stdio: 'ignore' });
      const metrics = await readFrameMetrics(page, framePath, shot);
      expect(metrics.width).toBe(540);
      expect(metrics.height).toBe(960);
      expect(metrics.darkRatio, `Toma ${shot + 1}, fotograma ${index + 1}: fondo no vacío`).toBeLessThan(0.12);
      expect(metrics.characterDifferenceRatio, `Toma ${shot + 1}, fotograma ${index + 1}: personajes visibles`).toBeGreaterThan(0.012);
      expect(metrics.karaokeYellowPixels, `Toma ${shot + 1}, fotograma ${index + 1}: palabra karaoke resaltada`).toBeGreaterThan(8);
      frames.push({ shot: shot + 1, index: index + 1, time, ...metrics, file: path.basename(framePath) });
    }
  }

  const frameOne = await readFile(path.join(framesDir, 'toma-1-frame-2.png'));
  const frameTwo = await readFile(path.join(framesDir, 'toma-2-frame-2.png'));
  const diff = await page.evaluate(async ({ a, b }) => {
    const load = async (data) => { const image = new Image(); image.src = data; await image.decode(); const c = document.createElement('canvas'); c.width=image.width; c.height=image.height; const x=c.getContext('2d'); x.drawImage(image,0,0); return x.getImageData(0,0,c.width,c.height).data; };
    const [aa, bb] = await Promise.all([load(a), load(b)]);
    let changed=0, total=0;
    for(let i=0;i<aa.length;i+=16){ total++; if(Math.max(Math.abs(aa[i]-bb[i]),Math.abs(aa[i+1]-bb[i+1]),Math.abs(aa[i+2]-bb[i+2]))>35) changed++; }
    return changed/total;
  }, { a: 'data:image/png;base64,' + frameOne.toString('base64'), b: 'data:image/png;base64,' + frameTwo.toString('base64') });
  expect(diff, 'la toma 2 debe tener fondo/composición distinta').toBeGreaterThan(0.035);

  const report = {
    phase: '1c',
    app: 'Vite production build served by vite preview',
    voice: 'Puter.js call intercepted only at https://js.puter.com/v2/; synthetic WAV used. Real Puter voice NOT tested.',
    photoInputs: ['carlos.png', 'maria.png'],
    scriptShots: 2,
    durationSeconds: duration,
    actualFormat: probe.format.format_name,
    streams: probe.streams,
    shotDifferenceRatio: diff,
    frames,
    errors: {
      invalidPhoto: 'tested separately below',
      emptyScript: 'tested separately below',
      missingCharacterPhoto: 'tested separately below'
    }
  };
  await writeFile(path.join(root, 'e2e-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log('PHASE_1C_REPORT=' + JSON.stringify(report));
});

test('Fase 1c: mensajes de error claros y sin bloqueo', async ({ page }) => {
  test.setTimeout(90000);
  await page.goto('http://127.0.0.1:4174/La-pauta-v-deo-shot-/');
  const generate = page.getByRole('button', { name: 'Generar video' });

  await page.locator('textarea').fill('');
  await generate.click();
  await expect(page.getByText('Cada toma debe tener al menos una línea.')).toBeVisible();
  await expect(generate).toBeEnabled();

  await page.reload();
  await page.locator('textarea').fill('TOMA 1\nCARLOS: Hola.\nTOMA 2\nMARÍA: Adiós.');
  await generate.click();
  await expect(page.getByText(/Falta la fotografía de CARLOS|Falta la fotografía de MARÍA/)).toBeVisible();
  await expect(generate).toBeEnabled();

  await page.reload();
  await installSyntheticPuter(page);
  await setCharacterPhotos(page, true);
  await page.locator('textarea').fill('TOMA 1\nCARLOS: Hola.\nTOMA 2\nMARÍA: Adiós.');
  await generate.click();
  await expect(page.getByText('No se pudo abrir la fotografía.')).toBeVisible({ timeout: 30000 });
  await expect(generate).toBeEnabled();
  await writeFile(path.join(root, 'error-cases.json'), JSON.stringify({
    emptyScript: 'PASS: Cada toma debe tener al menos una línea.',
    missingPhoto: 'PASS: se informa qué personaje no tiene fotografía.',
    invalidPhoto: 'PASS: No se pudo abrir la fotografía.',
    pageRemainsResponsive: true
  }, null, 2) + '\n');
});

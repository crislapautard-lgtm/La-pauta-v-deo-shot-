import { test, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const outDir = path.resolve('test-results');
const framesDir = path.join(outDir, 'frames');
const videoDir = path.join(outDir, 'video');

function dataUrlBuffer(value) {
  return Buffer.from(value.slice(value.indexOf(',') + 1), 'base64');
}

test('render 3D real de dos personajes y grabación con audio', async ({ page }) => {
  await mkdir(framesDir, { recursive: true });
  await mkdir(videoDir, { recursive: true });

  await page.goto('http://127.0.0.1:4173/La-pauta-v-deo-shot-/');
  const result = await page.evaluate(async () => {
    const [{ createRiggedStage }, { drawFrutiBackdrop }] = await Promise.all([
      import('/La-pauta-v-deo-shot-/src/rigged-stage.js'),
      import('/La-pauta-v-deo-shot-/src/fruti-backdrop.js')
    ]);

    const width = 540;
    const height = 960;
    const stage = createRiggedStage({ width, height });
    stage.addProceduralCharacter('RUBEN', 11);
    stage.addProceduralCharacter('LUISA', 29);

    const finalCanvas = document.createElement('canvas');
    finalCanvas.id = 'render-final';
    finalCanvas.width = width;
    finalCanvas.height = height;
    finalCanvas.style.cssText = 'display:block;width:540px;height:960px;max-width:100%;object-fit:contain';
    document.body.replaceChildren(finalCanvas);
    const ctx = finalCanvas.getContext('2d', { willReadFrequently: true });

    const background = document.createElement('canvas');
    background.width = width;
    background.height = height;
    const backgroundCtx = background.getContext('2d', { willReadFrequently: true });
    drawFrutiBackdrop(backgroundCtx, width, height, 0, null);
    const backgroundPixels = backgroundCtx.getImageData(0, 0, width, height).data;

    const states = (time, firstAction, secondAction) => ({
      RUBEN: {
        x: -0.9, z: 0, lookAtX: 0.9, action: firstAction,
        emotion: 'happy', intensity: 0.95, time, actionTime: time,
        speechLevel: firstAction === 'talk' ? 0.72 : 0.16,
        viseme: firstAction === 'talk' ? 'A' : 'rest',
        cameraDistance: 9.15, cameraAngle: 0, cameraHeight: 2.12, cameraTargetY: 1.02
      },
      LUISA: {
        x: 0.9, z: 0, lookAtX: -0.9, action: secondAction,
        emotion: 'surprise', intensity: 0.9, time, actionTime: time,
        speechLevel: secondAction === 'talk' ? 0.65 : 0.03,
        viseme: secondAction === 'talk' ? 'O' : 'rest',
        cameraDistance: 9.15, cameraAngle: 0, cameraHeight: 2.12, cameraTargetY: 1.02
      }
    });

    const compose = (state) => {
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(background, 0, 0);
      stage.render(state);
      ctx.drawImage(stage.canvas, 0, 0, width, height);
      return ctx.getImageData(0, 0, width, height).data;
    };

    const analyse = (pixels, baseline, compareMovement = null) => {
      let dark = 0;
      let cornerR = 0, cornerG = 0, cornerB = 0, cornerCount = 0;
      let changed = 0, changedSaturation = 0, regionSamples = 0;
      let motionPixels = 0, motionSamples = 0, edgeChangedPixels = 0;
      const region = { left: 55, right: 485, top: 230, bottom: 900 };
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const i = (y * width + x) * 4;
          const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
          if (r + g + b < 150) dark += 1;
          if (x < 60 && y < 60) {
            cornerR += r; cornerG += g; cornerB += b; cornerCount += 1;
          }
          if (x >= region.left && x < region.right && y >= region.top && y < region.bottom) {
            regionSamples += 1;
            const dr = Math.abs(r - baseline[i]);
            const dg = Math.abs(g - baseline[i + 1]);
            const db = Math.abs(b - baseline[i + 2]);
            if (Math.max(dr, dg, db) > 45) {
              changed += 1;
              const max = Math.max(r, g, b) / 255;
              const min = Math.min(r, g, b) / 255;
              const delta = max - min;
              changedSaturation += max === 0 ? 0 : delta / max;
              if ((x < 12 || x >= width - 12) && y >= 200 && y < 860) edgeChangedPixels += 1;
            }
          }
          if (compareMovement) {
            motionSamples += 1;
            const md = Math.max(
              Math.abs(r - compareMovement[i]),
              Math.abs(g - compareMovement[i + 1]),
              Math.abs(b - compareMovement[i + 2])
            );
            if (md > 28) motionPixels += 1;
          }
        }
      }
      const meanR = cornerR / cornerCount;
      const meanG = cornerG / cornerCount;
      const meanB = cornerB / cornerCount;
      return {
        darkPixels: dark,
        totalPixels: width * height,
        darkRatio: dark / (width * height),
        skyCornerMean: { r: meanR, g: meanG, b: meanB },
        blueDominant: meanB > meanR * 1.25 && meanB > meanG * 1.1,
        changedPixels: changed,
        centralRegionPixels: regionSamples,
        changedRatio: changed / regionSamples,
        meanChangedSaturation: changed ? changedSaturation / changed : 0,
        edgeChangedPixels,
        movementDifferenceRatio: motionSamples ? motionPixels / motionSamples : null
      };
    };

    // Referencia limpia: el mismo fondo sin ningún personaje dibujado.
    ctx.drawImage(background, 0, 0);
    const talkPixels = compose(states(0.35, 'talk', 'listen'));
    const talkMetrics = analyse(talkPixels, backgroundPixels);
    const talkPng = finalCanvas.toDataURL('image/png');

    const actionPixels = compose(states(1.8, 'walk', 'point'));
    const actionMetrics = analyse(actionPixels, backgroundPixels, talkPixels);
    const actionPng = finalCanvas.toDataURL('image/png');

    const mimeCandidates = [
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm'
    ];
    const mimeType = mimeCandidates.find((type) => MediaRecorder.isTypeSupported(type));
    if (!mimeType) throw new Error('Chromium no ofrece ningún formato MediaRecorder compatible.');

    const videoStream = finalCanvas.captureStream(30);
    const audioContext = new AudioContext();
    await audioContext.resume();
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    const audioDestination = audioContext.createMediaStreamDestination();
    oscillator.type = 'sine';
    oscillator.frequency.value = 440;
    gain.gain.value = 0.035;
    oscillator.connect(gain);
    gain.connect(audioDestination);
    oscillator.start();

    const mixedStream = new MediaStream([
      ...videoStream.getVideoTracks(),
      ...audioDestination.stream.getAudioTracks()
    ]);
    const inputTracks = mixedStream.getTracks().map((track) => ({
      kind: track.kind, readyState: track.readyState, label: track.label
    }));
    const recorder = new MediaRecorder(mixedStream, { mimeType });
    const chunks = [];
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size) chunks.push(event.data);
    };
    const stopped = new Promise((resolve, reject) => {
      recorder.onerror = (event) => reject(event.error || new Error('MediaRecorder falló.'));
      recorder.onstop = resolve;
    });
    recorder.start(250);
    const recordingStart = performance.now();
    await new Promise((resolve) => {
      const tick = (now) => {
        const t = (now - recordingStart) / 1000;
        const firstAction = t < 1.0 ? 'talk' : t < 2.2 ? 'walk' : 'point';
        const secondAction = t < 1.4 ? 'listen' : 'point';
        compose(states(t, firstAction, secondAction));
        if (t < 3.15) requestAnimationFrame(tick);
        else resolve();
      };
      requestAnimationFrame(tick);
    });
    recorder.stop();
    await stopped;
    oscillator.stop();
    await audioContext.close();
    const blob = new Blob(chunks, { type: recorder.mimeType || mimeType });
    if (!blob.size) throw new Error('MediaRecorder generó un Blob vacío.');

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    const objectUrl = URL.createObjectURL(blob);
    video.src = objectUrl;
    await new Promise((resolve, reject) => {
      video.onloadedmetadata = resolve;
      video.onerror = () => reject(new Error('No se pudo decodificar el vídeo grabado.'));
    });
    const duration = video.duration;
    if (!Number.isFinite(duration) || duration < 2.5 || duration > 4.5) {
      throw new Error('Duración inesperada del vídeo: ' + duration);
    }
    await video.play();

    const extracted = [];
    for (const [index, fraction] of [0.05, 0.5, 0.93].entries()) {
      const target = Math.min(duration - 0.04, Math.max(0.02, duration * fraction));
      await new Promise((resolve, reject) => {
        const onSeeked = () => {
          cleanup();
          resolve();
        };
        const onError = () => {
          cleanup();
          reject(new Error('No se pudo extraer el fotograma ' + index));
        };
        const cleanup = () => {
          video.removeEventListener('seeked', onSeeked);
          video.removeEventListener('error', onError);
        };
        video.addEventListener('seeked', onSeeked, { once: true });
        video.addEventListener('error', onError, { once: true });
        video.currentTime = target;
      });
      if (typeof video.requestVideoFrameCallback === 'function') {
        await new Promise((resolve) => video.requestVideoFrameCallback(() => resolve()));
      }
      const frameCanvas = document.createElement('canvas');
      frameCanvas.width = width;
      frameCanvas.height = height;
      const frameCtx = frameCanvas.getContext('2d', { willReadFrequently: true });
      frameCtx.drawImage(video, 0, 0, width, height);
      const framePixels = frameCtx.getImageData(0, 0, width, height).data;
      extracted.push({
        index,
        time: video.currentTime,
        metrics: analyse(framePixels, backgroundPixels),
        png: frameCanvas.toDataURL('image/png')
      });
    }

    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    const blobBase64 = btoa(binary);
    const extension = (recorder.mimeType || mimeType).includes('mp4') ? 'mp4' : 'webm';
    const report = {
      mimeType: recorder.mimeType || mimeType,
      extension,
      duration,
      blobBytes: blob.size,
      inputTracks,
      preview: {
        talk: talkMetrics,
        walkPoint: actionMetrics,
        talkPng,
        walkPointPng: actionPng
      },
      videoFrames: extracted.map(({ index, time, metrics }) => ({ index, time, metrics }))
    };
    URL.revokeObjectURL(objectUrl);
    stage.dispose();
    for (const track of mixedStream.getTracks()) track.stop();
    return { report, blobBase64, videoFrames: extracted };
  });

  expect(result.report.inputTracks.filter((track) => track.kind === 'video')).toHaveLength(1);
  expect(result.report.inputTracks.filter((track) => track.kind === 'audio')).toHaveLength(1);
  expect(result.report.blobBytes).toBeGreaterThan(10000);

  const assertFrame = (metrics, label, minimumChanged = 0.10) => {
    expect(metrics.darkRatio, label + ': proporción de píxeles oscuros').toBeLessThan(0.02);
    expect(metrics.blueDominant, label + ': esquina del cielo azul').toBe(true);
    expect(metrics.changedRatio, label + ': personaje distinto del fondo').toBeGreaterThan(minimumChanged);
    expect(metrics.meanChangedSaturation, label + ': saturación HSV media').toBeGreaterThan(0.25);
    expect(metrics.edgeChangedPixels, label + ': no recortar cuerpos en los bordes').toBeLessThan(500);
  };

  assertFrame(result.report.preview.talk, 'preview talk');
  assertFrame(result.report.preview.walkPoint, 'preview walk/point');
  expect(
    result.report.preview.walkPoint.movementDifferenceRatio,
    'el fotograma con acciones distintas debe cambiar'
  ).toBeGreaterThan(0.003);

  await writeFile(path.join(framesDir, 'preview-talk.png'), dataUrlBuffer(result.report.preview.talkPng));
  await writeFile(path.join(framesDir, 'preview-walk-point.png'), dataUrlBuffer(result.report.preview.walkPointPng));

  const extension = result.report.mimeType.includes('mp4') ? 'mp4' : 'webm';
  const recordingPath = path.join(videoDir, 'recording.' + extension);
  await writeFile(recordingPath, Buffer.from(result.blobBase64, 'base64'));

  for (const frame of result.videoFrames) {
    assertFrame(frame.metrics, 'recorded frame ' + frame.index);
    await writeFile(
      path.join(framesDir, 'recorded-' + frame.index + '.png'),
      dataUrlBuffer(frame.png)
    );
  }

  const ffprobeText = execFileSync('ffprobe', [
    '-v', 'error',
    '-show_entries', 'stream=codec_type,codec_name',
    '-show_entries', 'format=duration,format_name',
    '-of', 'json',
    recordingPath
  ], { encoding: 'utf8' });
  const ffprobe = JSON.parse(ffprobeText);
  const streamTypes = ffprobe.streams.map((stream) => stream.codec_type);
  expect(streamTypes).toContain('video');
  expect(streamTypes).toContain('audio');
  const ffprobeDuration = Number(ffprobe.format.duration);
  expect(ffprobeDuration).toBeGreaterThan(2.5);
  expect(ffprobeDuration).toBeLessThan(4.5);

  const { talkPng, walkPointPng, ...previewMetrics } = result.report.preview;
  const fullReport = {
    ...result.report,
    preview: previewMetrics,
    ffprobe: {
      format: ffprobe.format,
      streams: ffprobe.streams
    },
    recordingFile: path.basename(recordingPath)
  };
  await writeFile(path.join(outDir, 'visual-report.json'), JSON.stringify(fullReport, null, 2) + '\n');
  console.log('FRUTI_VISUAL_REPORT=' + JSON.stringify(fullReport));

  expect(result.report.duration).toBeGreaterThan(2.5);
  expect(result.report.duration).toBeLessThan(4.5);
});

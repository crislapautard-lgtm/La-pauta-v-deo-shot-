import * as vision from '@mediapipe/tasks-vision';

export function makeEnvelope(buffer, samplesPerSecond = 60) {
  const channel = buffer.getChannelData(0), size = Math.max(1, Math.floor(buffer.sampleRate / samplesPerSecond));
  const result = new Float32Array(Math.ceil(channel.length / size)); let peak = 0;
  for (let i = 0; i < result.length; i += 1) { let sum = 0, n = 0; for (let j = i * size; j < Math.min(channel.length, (i + 1) * size); j += 3) { sum += channel[j] * channel[j]; n += 1; } result[i] = Math.sqrt(sum / Math.max(1, n)); peak = Math.max(peak, result[i]); }
  if (peak) for (let i = 0; i < result.length; i += 1) { const a = result[Math.max(0, i - 1)], b = result[Math.min(result.length - 1, i + 1)]; result[i] = Math.min(1, ((a + 2 * result[i] + b) / 4) / peak); }
  return result;
}
export function sampleEnvelope(env, seconds, rate = 1) { if (!env?.length || seconds < 0) return 0; const p = seconds * rate * 60, a = Math.min(env.length - 1, Math.floor(p)), b = Math.min(env.length - 1, a + 1), f = p - a; return env[a] * (1 - f) + env[b] * f; }

const VISemeForChar = (char) => {
  if (/[mbp]/.test(char)) return 'closed';
  if (/[fv]/.test(char)) return 'teeth';
  if (char === 'a') return 'A';
  if (char === 'e') return 'E';
  if (char === 'i' || char === 'y') return 'I';
  if (char === 'o') return 'O';
  if (char === 'u') return 'U';
  return 'neutral';
};

/** Estima formas de boca a lo largo de la línea; no sustituye alineación fonética por audio. */
export function visemeAt(text = '', seconds = 0, duration = 1) {
  const chars = text.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().match(/[a-zñ]/g) || [];
  if (!chars.length || seconds < 0 || seconds >= duration) return 'rest';
  const weighted = chars.map((char) => ({ shape: VISemeForChar(char), weight: /[aeiou]/.test(char) ? 1.35 : 0.78 }));
  const totalWeight = weighted.reduce((sum, item) => sum + item.weight, 0);
  let cursor = (seconds / Math.max(0.08, duration)) * totalWeight;
  for (const item of weighted) { cursor -= item.weight; if (cursor <= 0) return item.shape; }
  return weighted[weighted.length - 1].shape;
}

export async function loadPoseReferenceModel() {
  const assetBase = `${import.meta.env.BASE_URL}models/`;
  const wasmBase = `${import.meta.env.BASE_URL}mediapipe/wasm`;
  const files = await vision.FilesetResolver.forVisionTasks(wasmBase);
  const landmarker = await vision.PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: `${assetBase}pose_landmarker_lite.task` },
    runningMode: 'IMAGE',
    numPoses: 1,
    minPoseDetectionConfidence: 0.45,
    minPosePresenceConfidence: 0.45,
    minTrackingConfidence: 0.45,
  });
  return {
    detect(image) {
      try {
        return landmarker.detect(image).landmarks?.[0] || null;
      } catch (error) {
        console.warn('No se pudo estimar la postura de referencia:', error);
        return null;
      }
    },
    close() { landmarker.close(); },
  };
}


/** Plan de encuadre por toma: alterna eje, profundidad y distribución sin cortar cuerpos. */

export function shotComposition(index = 0, peopleCount = 2, aspectRatio = 16 / 9) {
  const layouts = [
    { positions: [-1.12, 1.12], depths: [0.08, 0.08], angle: 0, height: 2.12, distance: 9.15, targetY: 1.02 },
    { positions: [1.22, -1.22], depths: [-0.12, 0.16], angle: -0.22, height: 2.30, distance: 9.45, targetY: 1.06 },
    { positions: [-1.38, 0.86], depths: [0.20, -0.18], angle: 0.24, height: 2.04, distance: 9.05, targetY: 1.00 },
    { positions: [0.92, -1.38], depths: [-0.18, 0.22], angle: -0.14, height: 2.24, distance: 9.35, targetY: 1.08 },
    { positions: [-0.82, 1.42], depths: [0.24, -0.20], angle: 0.18, height: 2.16, distance: 9.25, targetY: 1.04 },
    { positions: [1.42, -0.82], depths: [-0.20, 0.24], angle: -0.26, height: 2.32, distance: 9.50, targetY: 1.10 },
  ];
  const layout = layouts[Math.abs(Math.trunc(index)) % layouts.length];
  return {
    positions: peopleCount > 1 ? [...layout.positions] : [layout.positions[0] * 0.42],
    depths: peopleCount > 1 ? [...layout.depths] : [0],
    cameraAngle: layout.angle,
    cameraHeight: layout.height,
    // En vertical, dos cuerpos necesitan más distancia horizontal para
    // conservar cabezas, manos y pies dentro del encuadre.
    cameraDistance: peopleCount > 1 && aspectRatio < 0.8 ? Math.max(layout.distance, 10.8) : layout.distance,
    cameraTargetY: layout.targetY,
  };
}

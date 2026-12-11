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

/** Plan de encuadre por toma: alterna eje, profundidad y distribución sin cortar cuerpos. */

export function shotComposition(index = 0, peopleCount = 2, aspectRatio = 16 / 9) {
  const layouts = [
    { angle: 0, height: 2.12, distance: 9.15, targetY: 1.02 },
    { angle: -0.16, height: 2.24, distance: 9.35, targetY: 1.06 },
    { angle: 0.18, height: 2.04, distance: 9.25, targetY: 1.00 },
    { angle: -0.12, height: 2.18, distance: 9.4, targetY: 1.08 },
  ];
  const layout = layouts[Math.abs(Math.trunc(index)) % layouts.length];
  const count = Math.max(1, Math.trunc(peopleCount) || 1);
  const spread = count === 1 ? 0 : Math.min(1.48, 1.1 + count * 0.055);
  // Variación leve por toma: mantiene el encuadre de actores, pero evita
  // repetir exactamente las mismas posiciones y planos en toda la historia.
  const shotShift = [0, 0.16, -0.14, 0.10][Math.abs(Math.trunc(index)) % 4];
  const positions = count === 1
    ? [shotShift]
    : Array.from({ length: count }, (_, i) => -spread + (2 * spread * i) / (count - 1) + shotShift);
  const depthBase = [0, 0.07, -0.06, 0.11][Math.abs(Math.trunc(index)) % 4];
  const depths = positions.map((_, i) => depthBase + ((i % 2) ? 1 : -1) * Math.min(.22, count * .025));
  const crowdDistance = count > 2 ? Math.min(16, layout.distance + (count - 2) * 1.05) : layout.distance;
  return {
    positions,
    depths,
    cameraAngle: layout.angle,
    cameraHeight: layout.height,
    cameraDistance: crowdDistance * (aspectRatio < .8 && count > 1 ? 1.19 : 1),
    cameraTargetY: layout.targetY,
  };
}

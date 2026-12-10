// Análisis de voz para la animación: abre la boca según lo que se oye (no solo el volumen)
// y detecta los "golpes" de énfasis para disparar gestos de las manos.
// Todo corre en el navegador sobre el AudioBuffer ya generado; no se envía nada fuera.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const VOICE_FPS = 60;

function smooth(values, passes = 1) {
  let current = values;
  for (let p = 0; p < passes; p += 1) {
    const next = new Float32Array(current.length);
    for (let i = 0; i < current.length; i += 1) {
      next[i] = (current[Math.max(0, i - 1)] + 2 * current[i] + current[Math.min(current.length - 1, i + 1)]) / 4;
    }
    current = next;
  }
  return current;
}

// Devuelve, a 60 cuadros por segundo: volumen, apertura de boca, redondeo (O/U) y ancho (E/I/S).
export function analyzeVoice(buffer) {
  const data = buffer.getChannelData(0);
  const rate = buffer.sampleRate;
  const win = Math.max(1, Math.floor(rate / VOICE_FPS));
  const count = Math.max(1, Math.ceil(data.length / win));
  const rms = new Float32Array(count);
  const freq = new Float32Array(count);
  let peak = 0;
  for (let i = 0; i < count; i += 1) {
    const start = i * win;
    const end = Math.min(data.length, start + win);
    let sum = 0;
    let crossings = 0;
    let previous = data[start] || 0;
    for (let j = start; j < end; j += 1) {
      const value = data[j];
      sum += value * value;
      if ((value >= 0) !== (previous >= 0)) crossings += 1;
      previous = value;
    }
    const length = Math.max(1, end - start);
    rms[i] = Math.sqrt(sum / length);
    freq[i] = (crossings / length) * rate * 0.5; // frecuencia dominante aproximada
    if (rms[i] > peak) peak = rms[i];
  }
  const level = smooth(rms, 2);
  if (peak > 0) for (let i = 0; i < count; i += 1) level[i] = Math.min(1, level[i] / peak);
  const pitch = smooth(freq, 2);
  const open = new Float32Array(count);
  const round = new Float32Array(count);
  const wide = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const voiced = level[i] > 0.05;
    open[i] = voiced ? clamp(Math.pow(level[i], 0.62) * 1.2, 0, 1) : 0;
    // Sonidos graves (o, u) → labios redondeados; agudos (e, i, s) → boca ancha y poco abierta.
    round[i] = voiced ? clamp((1250 - pitch[i]) / 650, 0, 1) : 0;
    wide[i] = voiced ? clamp((pitch[i] - 2300) / 1400, 0, 1) : 0;
    if (wide[i] > 0) open[i] *= 1 - 0.45 * wide[i];
  }
  const track = { level, open: smooth(open, 1), round: smooth(round, 2), wide: smooth(wide, 2), fps: VOICE_FPS, duration: data.length / rate };
  track.beats = findBeats(track);
  return track;
}

// Momentos de énfasis: picos de energía separados al menos medio segundo.
function findBeats(track) {
  const { level, fps } = track;
  const beats = [];
  let last = -1;
  for (let i = 4; i < level.length - 3; i += 1) {
    const value = level[i];
    if (value < 0.38 || value < level[i - 1] || value <= level[i + 1]) continue;
    let low = 1;
    for (let j = Math.max(0, i - 10); j < i; j += 1) low = Math.min(low, level[j]);
    if (value - low < 0.16) continue;
    const time = i / fps;
    if (time - last < 0.5) continue;
    beats.push({ time, strength: clamp(value, 0, 1) });
    last = time;
  }
  return beats;
}

export function sampleVoice(track, seconds) {
  if (!track || seconds < 0) return { level: 0, open: 0, round: 0, wide: 0 };
  const position = seconds * track.fps;
  const a = Math.min(track.level.length - 1, Math.floor(position));
  const b = Math.min(track.level.length - 1, a + 1);
  const f = position - a;
  const mix = (arr) => arr[a] * (1 - f) + arr[b] * f;
  return { level: mix(track.level), open: mix(track.open), round: mix(track.round), wide: mix(track.wide) };
}

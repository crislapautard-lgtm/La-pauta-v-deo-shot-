function hash(value) {
  let result = 2166136261;
  for (const char of String(value)) {
    result ^= char.charCodeAt(0);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

export function getMotionProfile({ action = 'listen', emotion = 'neutral', shotIndex = 0, actorIndex = 0, characterName = '' } = {}) {
  const seed = hash([characterName, shotIndex, actorIndex, action, emotion].join('|'));
  const unit = (seed % 10000) / 10000;
  const next = ((Math.imul(seed ^ 0x9e3779b9, 1664525) + 1013904223) >>> 0) / 4294967295;
  return {
    phaseOffset: unit * Math.PI * 2,
    gaitRate: 0.88 + next * 0.28,
    breathRate: 0.9 + unit * 0.22,
    gestureScale: 0.78 + next * 0.48,
    armBias: (unit - 0.5) * 12,
    swayScale: 0.82 + unit * 0.36,
    blinkOffset: (seed % 2700) / 1000,
  };
}

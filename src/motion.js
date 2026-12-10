// Generador de movimiento: convierte el estado de la escena (quién habla, qué emoción, qué
// acción, hacia dónde camina, dónde está el otro personaje) en ángulos de articulaciones.
// No hay fotos desplazadas: cada resultado son rotaciones de huesos que resuelve rig.js.
// Incluye ciclo de caminata, sentarse, gestos de énfasis a partir del audio e IK de 2 huesos
// para señalar o apuntar hacia el otro personaje.

import { applyM, invertPoint, torsoMatrix } from './rig.js';
import { blinkAmount, hashString, makeBlinks, mulberry } from './face.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const OUT = { A: 1, B: -1 }; // + = alejar el brazo del cuerpo (A está a la izquierda de la pantalla)
const SIDES = ['A', 'B'];

// Expresión base de cada emoción: cejas, entrecerrar ojos y sonrisa.
const EXPRESSIONS = {
  neutral: { raise: 0, angle: 0, squint: 0, smile: 0 },
  happy: { raise: 0.3, angle: 0, squint: 0.22, smile: 0.9 },
  angry: { raise: -0.35, angle: 1, squint: 0.3, smile: -0.3 },
  sad: { raise: 0.2, angle: -1, squint: 0.2, smile: -0.5 },
  surprise: { raise: 1, angle: 0, squint: -0.3, smile: 0 },
};

export class Animator {
  constructor(rig, name, duration = 120) {
    this.rig = rig; this.name = name;
    this.seed = hashString(name);
    this.rnd = mulberry(this.seed);
    this.phase = (this.seed % 1000) / 1000 * Math.PI * 2;
    this.blinks = makeBlinks(this.seed, duration);
  }

  blank() {
    return { tor: 0, head: 0, headDx: 0, headDy: 0, A: { s: 0, e: 0 }, B: { s: 0, e: 0 }, hipA: 0, hipB: 0, kneeA: 0, kneeB: 0, thighA: 1, thighB: 1, shinA: 1, shinB: 1, drop: 0, bob: 0, sway: 0, pelvis: 0, skirt: 0, skirtScale: 1 };
  }

  // Lleva el brazo hacia (o: separación, f: flexión del codo) con peso w.
  arm(pose, side, o, f, w = 1) {
    pose[side].s = lerp(pose[side].s, OUT[side] * o, w);
    pose[side].e = lerp(pose[side].e, -OUT[side] * f, w);
  }

  // IK de dos huesos: pone la mano sobre un punto del escenario (px de pantalla).
  aim(pose, side, target, G, w = 1, reach = 1.25) {
    const rig = this.rig, J = rig.joints;
    const t = invertPoint(G, target);
    const S = applyM(torsoMatrix(rig, pose), J.sh[side]);
    const L1 = rig.len.upper, L2 = rig.len.fore * reach;
    const dx = t.x - S.x, dy = t.y - S.y;
    const d = clamp(Math.hypot(dx, dy), Math.abs(L1 - L2) + 1, (L1 + L2) * 0.985);
    const phi = Math.atan2(dy, dx);
    const alpha = Math.acos(clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1));
    const beta = Math.acos(clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1));
    // dos soluciones (codo hacia arriba o hacia abajo): se elige la que deja el codo más bajo
    const options = [phi + alpha, phi - alpha].map((up) => {
      const elbowY = S.y + Math.sin(up) * L1;
      const fore = up + (up === phi + alpha ? -(Math.PI - beta) : (Math.PI - beta));
      return { up, fore, elbowY };
    });
    const pick = options[0].elbowY >= options[1].elbowY ? options[0] : options[1];
    const dirs = rig.dirs;
    const restUp = Math.atan2(dirs['up' + side].y, dirs['up' + side].x), restFo = Math.atan2(dirs['fo' + side].y, dirs['fo' + side].x);
    const s = wrap(pick.up - restUp - pose.tor);
    const e = wrap((pick.fore - pick.up) - (restFo - restUp));
    pose[side].s = lerp(pose[side].s, s, w); pose[side].e = lerp(pose[side].e, e, w);
  }

  // Gestos de énfasis (se disparan con los golpes de voz).
  gesture(pose, kind, g, t, side) {
    const other = side === 'A' ? 'B' : 'A';
    switch (kind) {
      case 'open': this.arm(pose, 'A', 0.45, 1.0, g); this.arm(pose, 'B', 0.45, 1.0, g); break;
      case 'openWide': this.arm(pose, 'A', 0.85, 0.8, g); this.arm(pose, 'B', 0.85, 0.8, g); break;
      case 'flick': this.arm(pose, side, 0.28, 1.35 + 0.22 * Math.sin(t * 14), g); break;
      case 'chest': this.arm(pose, side, 0.06, 2.3, g); break;
      case 'hold': this.arm(pose, 'A', 0.04, 1.4, g); this.arm(pose, 'B', 0.04, 1.4, g); break;
      case 'handsUp': this.arm(pose, 'A', 1.15, 1.2, g); this.arm(pose, 'B', 1.15, 1.2, g); break;
      case 'hips': this.arm(pose, 'A', 0.58, 1.8, g); this.arm(pose, 'B', 0.58, 1.8, g); break;
      case 'cross': this.arm(pose, 'A', -0.1, 2.5, g); this.arm(pose, 'B', -0.1, 2.5, g); break;
      case 'chop': this.arm(pose, side, 0.9 - 0.65 * Math.abs(Math.sin(t * 6)), 0.4, g); this.arm(pose, other, 0.12, 0.5, g * 0.4); break;
      case 'cover': this.arm(pose, side, 0.02, 2.75, g); break;
      default: break;
    }
  }

  pose(state, t, G) {
    const rig = this.rig, L = rig.len, ph = this.phase;
    const pose = this.blank();
    const speaking = state.speaking, sit = state.sit || 0;
    const voice = state.voice || { level: 0, open: 0, round: 0, wide: 0 };

    // Respiración y balanceo de reposo
    pose.bob = -0.004 * L.leg * (0.5 + 0.5 * Math.sin(t * 1.9 + ph));
    pose.tor = 0.012 * Math.sin(t * 0.8 + ph);
    this.arm(pose, 'A', 0.07 + 0.015 * Math.sin(t * 1.1 + ph), 0.12 + 0.03 * Math.sin(t * 1.7 + ph));
    this.arm(pose, 'B', 0.07 + 0.015 * Math.sin(t * 1.1 + ph + 1), 0.12 + 0.03 * Math.sin(t * 1.7 + ph + 1));
    pose.head = 0.02 * Math.sin(t * 0.6 + ph * 3);

    // Sentarse: la pelvis baja y los muslos se acortan por perspectiva
    if (sit > 0) {
      pose.drop = sit * L.leg * (rig.dress ? 0.2 : 0.3);
      pose.thighA = pose.thighB = lerp(1, 0.45, sit);
      pose.skirtScale = lerp(1, 0.82, sit);
    }

    // Caminar: piernas alternadas con levantamiento del pie, brazos contrarios, rebote y balanceo
    if (state.moving) {
      const f = state.walkPhase, k = state.moveStrength ?? 1;
      pose.hipA = 0.26 * Math.sin(f) * k; pose.hipB = -pose.hipA;
      const liftA = Math.max(0, Math.cos(f)), liftB = Math.max(0, -Math.cos(f));
      pose.thighA = 1 - 0.09 * liftA * k; pose.thighB = 1 - 0.09 * liftB * k;
      pose.shinA = 1 - 0.16 * liftA * k; pose.shinB = 1 - 0.16 * liftB * k;
      pose.kneeA = -OUT.A * 0.22 * liftA * k; pose.kneeB = -OUT.B * 0.22 * liftB * k;
      pose.skirt = 0.045 * Math.sin(f) * k; pose.skirtScale = 1 - 0.018 * Math.abs(Math.cos(f)) * k;
      pose.bob += -0.02 * L.leg * Math.abs(Math.sin(f)) * k;
      pose.tor += 0.035 * Math.sin(f) * k; pose.sway = 0.012 * L.torso * Math.sin(f) * k;
      this.arm(pose, 'A', 0.1 + 0.30 * Math.sin(f + Math.PI), 0.25 + 0.2 * Math.max(0, Math.sin(f + Math.PI)), k);
      this.arm(pose, 'B', 0.1 + 0.30 * Math.sin(f), 0.25 + 0.2 * Math.max(0, Math.sin(f)), k);
    }

    // Gestos al hablar: golpes de voz → gesto según la emoción
    if (speaking && !state.moving) {
      const em = state.emotion || 'neutral';
      const pools = {
        neutral: ['open', 'flick', 'open', 'flick'], happy: ['openWide', 'open', 'flick'],
        angry: ['chop', 'hips', 'chop', 'open'], sad: ['chest', 'hold', 'hold'], surprise: ['handsUp', 'chest', 'openWide'],
      };
      const pool = pools[em] || pools.neutral;
      const age = state.beatAge ?? 9;
      const g = age < 0.8 ? Math.pow(Math.sin(Math.PI * age / 0.8), 0.8) * (0.55 + 0.45 * (state.beatStrength ?? 1)) : 0;
      const index = state.beatIndex ?? 0;
      const side = (index + (this.seed & 1)) % 2 ? 'A' : 'B';
      if (g > 0.01) this.gesture(pose, pool[index % pool.length], g, t, side);
      // las manos suben un poco mientras la voz es fuerte
      this.arm(pose, 'A', 0.1 + 0.2 * voice.level, 0.2 + 0.7 * voice.level, 0.35);
      this.arm(pose, 'B', 0.1 + 0.2 * voice.level, 0.2 + 0.7 * voice.level, 0.35);
      pose.head += 0.045 * Math.sin(t * 2.3 + ph) * voice.level;
      pose.headDy += g * 0.02 * L.torso * (state.beatNod ?? 1);
      pose.tor += 0.015 * g * (state.lookDir || 0);
    }

    // Acción pedida en el guion
    const w = state.actionW ?? 0, a = state.action;
    if (a && w > 0.01) {
      const at = state.actionT || 0;
      if (a === 'greet') { this.arm(pose, 'B', 2.45, 0.35 + 0.55 * Math.sin(at * 9), w); pose.head += 0.07 * w; }
      else if (a === 'point' && state.partner) { this.aim(pose, (state.partner.x < state.stageX ? 'A' : 'B'), state.partner, G, w); pose.tor += 0.03 * (state.lookDir || 0) * w; }
      else if (a === 'point') { this.aim(pose, 'B', { x: state.stageX + 200, y: state.stageY - 160 }, G, w); }
      else if (a === 'phone') { this.arm(pose, 'B', 0.12, 2.2, w); pose.head += 0.1 * w; pose.headDy += 0.03 * L.torso * w; }
      else if (a === 'shrug') { this.arm(pose, 'A', 0.5, 0.95, w); this.arm(pose, 'B', 0.5, 0.95, w); pose.head += 0.12 * Math.sin(at * 3) * w; pose.bob += -0.01 * L.leg * w; }
      else if (a === 'hips') this.gesture(pose, 'hips', w, at, 'A');
      else if (a === 'cross') this.gesture(pose, 'cross', w, at, 'A');
      else if (a === 'cover') this.gesture(pose, 'cover', w, at, 'B');
      else if (a === 'wave') this.arm(pose, 'B', 2.45, 0.35 + 0.55 * Math.sin(at * 9), w);
    }

    // Reacción al que habla (oyente)
    const rx = state.reaction;
    if (rx && rx.w > 0.01 && !state.moving) {
      const r = rx.w;
      if (rx.emotion === 'surprise') { this.gesture(pose, 'handsUp', r * 0.75, t, 'A'); pose.headDy -= 0.03 * L.torso * r; pose.bob += -0.012 * L.leg * r; }
      else if (rx.emotion === 'angry') { this.gesture(pose, 'cross', r * 0.85, t, 'A'); pose.head += 0.05 * (state.lookDir || 0) * r; }
      else if (rx.emotion === 'sad') { this.gesture(pose, 'chest', r * 0.6, t, 'B'); pose.headDy += 0.05 * L.torso * r; pose.tor += 0.02 * r; }
      else if (rx.emotion === 'happy') { pose.bob += -0.012 * L.leg * r * Math.abs(Math.sin(t * 7 + ph)); this.gesture(pose, 'open', r * 0.4, t, 'A'); }
    }
    if (!speaking && !state.moving) pose.headDy += 0.012 * L.torso * Math.pow(Math.max(0, Math.sin(t * 1.3 + ph)), 3); // asentir al escuchar

    // Cabeza hacia el otro personaje
    const look = state.lookDir || 0;
    pose.head += look * 0.045; pose.headDx += look * 0.02 * rig.headW;
    if (state.emotion === 'sad' && speaking) pose.headDy += 0.03 * L.torso * (state.emotionW ?? 1);
    if (state.emotion === 'angry' && speaking) pose.tor += 0.02 * (state.emotionW ?? 1) * look;

    // Cara
    const ex = { raise: 0, angle: 0, squint: 0, smile: 0 };
    const add = (name, k) => { const e = EXPRESSIONS[name] || EXPRESSIONS.neutral; ex.raise += e.raise * k; ex.angle += e.angle * k; ex.squint += e.squint * k; ex.smile += e.smile * k; };
    if (speaking) add(state.emotion || 'neutral', state.emotionW ?? 1);
    if (rx) add(rx.emotion, rx.w * 0.8);
    let open = speaking ? voice.open : 0;
    if (rx && rx.emotion === 'surprise') open = Math.max(open, 0.34 * rx.w);
    if (speaking && state.emotion === 'surprise') open = Math.max(open, 0.2 * (state.emotionW ?? 1));
    if (speaking && state.emotion === 'happy' && (state.laugh || 0) > 0) open = Math.max(open, 0.25 + 0.2 * Math.abs(Math.sin(t * 11)));
    const glance = ((t + (this.seed % 97) * 0.07) % 5.3) < 0.55;
    pose.face = {
      open: clamp(open, 0, 1), round: speaking ? voice.round : 0, wide: speaking ? voice.wide : 0,
      blink: blinkAmount(this.blinks, t), squint: clamp(ex.squint, 0, 0.6),
      browRaise: clamp(ex.raise, -1, 1.2), browAngle: clamp(ex.angle, -1, 1), smile: clamp(ex.smile, -1, 1),
      gazeX: glance ? -look * 0.8 : look * 0.85, gazeY: glance ? 0.35 : (speaking ? -0.05 : 0.05),
    };
    return pose;
  }
}

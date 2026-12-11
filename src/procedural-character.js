import * as THREE from 'three';

const SKIN = ['#b97952', '#d39a72', '#8d5a42', '#e0b18b'];
const SHIRTS = ['#1676d2', '#ed3979', '#16a66a', '#7b42d8', '#f08b19'];
const PANTS = ['#263b73', '#354d72', '#28543f', '#694536'];

function rgbHex(r, g, b) {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}
function medianColor(pixels, predicate = () => true) {
  const chosen = pixels.filter(predicate);
  if (chosen.length < 8) return null;
  const channel = (index) => chosen.map((pixel) => pixel[index]).sort((a, b) => a - b)[Math.floor(chosen.length / 2)];
  return rgbHex(channel(0), channel(1), channel(2));
}
/* Lee zonas aproximadas de la foto como referencia cromática. No corta ni
   reutiliza píxeles en el render: solo adapta materiales del humanoide 3D. */
function appearanceFromPhoto(photo) {
  if (!photo) return {};
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 96; canvas.height = 128;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const scale = Math.max(canvas.width / photo.width, canvas.height / photo.height);
    const sw = photo.width * scale, sh = photo.height * scale;
    ctx.drawImage(photo, (canvas.width - sw) / 2, (canvas.height - sh) / 2, sw, sh);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const region = (x0, y0, x1, y1) => {
      const pixels = [];
      for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) {
        const i = (y * canvas.width + x) * 4;
        if (data[i + 3] > 180) pixels.push([data[i], data[i + 1], data[i + 2]]);
      }
      return pixels;
    };
    const face = region(30, 25, 66, 58);
    const hair = region(24, 5, 72, 29);
    const shirt = region(18, 57, 78, 91);
    const pants = region(20, 91, 76, 125);
    const skin = medianColor(face, ([r, g, b]) => {
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      return r > 55 && r >= g * 0.92 && r >= b * 1.02 && max - min > 12;
    });
    const darkHair = medianColor(hair, ([r, g, b]) => Math.max(r, g, b) < 105);
    const clothing = medianColor(shirt, ([r, g, b]) => {
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      return max > 72 && max < 245 && max - min > 24;
    });
    const lower = medianColor(pants, ([r, g, b]) => {
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      return max > 58 && max < 235 && max - min > 18;
    });
    return { skin: skin || null, hair: darkHair || null, shirt: clothing || null, pants: lower || null };
  } catch (error) {
    console.warn('No se pudo analizar la referencia de color de la fotografía:', error);
    return {};
  }
}

function proportionsFromPose(pose, photo) {
  if (!Array.isArray(pose) || pose.length < 29 || !photo?.width || !photo?.height) {
    return { shoulders: 1, hips: 1, arms: 1, legs: 1 };
  }
  const point = (index) => {
    const item = pose[index];
    if (!item || !Number.isFinite(item.x) || !Number.isFinite(item.y) || (item.visibility ?? 1) < 0.35) return null;
    return { x: item.x * photo.width, y: item.y * photo.height };
  };
  const distance = (a, b) => a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0;
  const midpoint = (a, b) => a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null;
  const shoulderL = point(11), shoulderR = point(12), hipL = point(23), hipR = point(24);
  const shoulderCenter = midpoint(shoulderL, shoulderR), hipCenter = midpoint(hipL, hipR);
  const shoulderWidth = distance(shoulderL, shoulderR);
  const hipWidth = distance(hipL, hipR);
  const torsoLength = distance(shoulderCenter, hipCenter);
  const armLength = (
    distance(shoulderL, point(13)) + distance(point(13), point(15)) +
    distance(shoulderR, point(14)) + distance(point(14), point(16))
  ) / 2;
  const legLength = (
    distance(hipL, point(25)) + distance(point(25), point(27)) +
    distance(hipR, point(26)) + distance(point(26), point(28))
  ) / 2;
  if (shoulderWidth < 8 || torsoLength < 8) return { shoulders: 1, hips: 1, arms: 1, legs: 1 };
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  return {
    shoulders: clamp((shoulderWidth / torsoLength) / 0.62, 0.84, 1.2),
    hips: hipWidth > 0 ? clamp((hipWidth / shoulderWidth) / 0.47, 0.82, 1.2) : 1,
    arms: armLength > 0 ? clamp((armLength / torsoLength) / 0.72, 0.8, 1.2) : 1,
    legs: legLength > 0 ? clamp((legLength / torsoLength) / 1.35, 0.82, 1.2) : 1,
  };
}

function capsule(radius, length, mat) {
  return new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 5, 10), mat);
}
function mat(color) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.58, metalness: 0.01 });
}

// Evita que una foto oscura convierta la ropa en tonos grises o embarrados.
// Conserva el matiz de referencia, pero recupera saturación y luminosidad.
function vividMat(color) {
  const vivid = new THREE.Color(color);
  const hsl = { h: 0, s: 0, l: 0 };
  vivid.getHSL(hsl);
  vivid.setHSL(hsl.h, Math.max(0.78, Math.min(0.98, hsl.s * 1.75)), Math.max(0.48, Math.min(0.68, hsl.l * 1.3)));
  return new THREE.MeshStandardMaterial({
    color: vivid,
    emissive: vivid,
    emissiveIntensity: 0.16,
    roughness: 0.42,
    metalness: 0.01,
  });
}
function pivot(parent, x, y, z) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  parent.add(group);
  return group;
}

/* Humanoide 3D procedural articulado. Es un personaje estilizado genérico,
   no una reconstrucción de la identidad de una fotografía. */
export function createProceduralCharacter(name, seed = 0, referencePhoto = null, referencePose = null) {
  const appearance = appearanceFromPhoto(referencePhoto);
  const proportions = proportionsFromPose(referencePose, referencePhoto);
  const skin = new THREE.MeshStandardMaterial({
    color: appearance.skin || SKIN[seed % SKIN.length],
    emissive: appearance.skin || SKIN[seed % SKIN.length],
    emissiveIntensity: 0.055,
    roughness: 0.72,
  });
  const shirt = vividMat(appearance.shirt || SHIRTS[seed % SHIRTS.length]);
  const pants = vividMat(appearance.pants || PANTS[seed % PANTS.length]);
  const shoes = mat('#171820');
  const dark = mat(appearance.hair || '#17131a');
  const white = mat('#fff4e9');
  const iris = mat('#211a19');
  const root = new THREE.Group();
  root.name = name;
  root.userData.referenceProportions = { ...proportions };
  const body = pivot(root, 0, 0, 0);

  const torso = capsule(0.31, 0.48, shirt);
  torso.position.y = 1.22;
  torso.scale.set(proportions.shoulders, 1, 1);
  body.add(torso);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.11, 0.16, 12), skin);
  neck.position.y = 1.58;
  body.add(neck);

  const head = pivot(body, 0, 1.83, 0);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.235, 20, 16), skin);
  skull.scale.set(0.86, 1.12, 0.9);
  head.add(skull);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.238, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.48), dark);
  hair.position.y = 0.075;
  hair.scale.set(0.9, 0.88, 0.94);
  head.add(hair);
  // Mechones laterales y volumen superior para evitar el aspecto de casco liso.
  for (const side of [-1, 1]) {
    const lock = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 10), dark);
    lock.scale.set(0.72, 1.8, 0.72);
    lock.position.set(side * 0.17, -0.075, 0.09);
    lock.rotation.z = side * -0.18;
    head.add(lock);
  }
  const hairCurl = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 10), dark);
  hairCurl.position.set(-0.055, 0.19, 0.105);
  hairCurl.scale.set(1.45, 0.72, 0.85);
  head.add(hairCurl);
  const brows = [];
  const eyes = [];
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), skin);
    ear.scale.set(0.62, 1.08, 0.52);
    ear.position.set(side * 0.196, -0.035, 0.005);
    head.add(ear);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.027, 12, 10), white);
    eye.position.set(side * 0.078, -0.012, 0.193);
    head.add(eye);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.013, 10, 8), iris);
    pupil.position.set(side * 0.078, -0.014, 0.216);
    head.add(pupil);
    const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, 0.075, 3, 7), dark);
    brow.position.set(side * 0.078, 0.055, 0.196);
    brow.rotation.z = side * -0.04;
    head.add(brow);
    brows.push({ mesh: brow, side });
    eyes.push({ eye, pupil });
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.027, 8, 6), skin);
  nose.position.set(0, -0.065, 0.211);
  head.add(nose);
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.034, 12, 10), dark);
  mouth.position.set(0, -0.125, 0.201);
  mouth.scale.set(1.25, 0.28, 0.35);
  head.add(mouth);
  const lowerLip = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 8), skin);
  lowerLip.position.set(0, -0.145, 0.205);
  lowerLip.scale.set(1.05, 0.25, 0.3);
  head.add(lowerLip);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.018, 8, 20), shirt);
  collar.position.set(0, 1.54, 0.012);
  collar.rotation.x = Math.PI / 2;
  body.add(collar);
  // Detalles de vestuario para que el cuerpo no parezca una cápsula lisa.
  const trim = new THREE.MeshStandardMaterial({ color: '#ffe36b', emissive: '#ffb52e', emissiveIntensity: 0.16, roughness: 0.38 });
  const accent = mat(seed % 2 ? '#fff0bd' : '#f8d5e1');
  // Vestuario con capas y silueta propia: solapas, corbata y botones.
  const lapelShape = new THREE.Shape();
  lapelShape.moveTo(0, 0.20); lapelShape.lineTo(0.16, 0.34); lapelShape.lineTo(0.12, 0.02); lapelShape.lineTo(0.025, -0.17); lapelShape.closePath();
  const lapelGeometry = new THREE.ShapeGeometry(lapelShape);
  for (const side of [-1, 1]) {
    const lapel = new THREE.Mesh(lapelGeometry, accent);
    lapel.position.set(side * 0.035, 1.28, 0.292);
    lapel.scale.x = side;
    body.add(lapel);
  }
  const tie = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.32, 4), trim);
  tie.position.set(0, 1.20, 0.315);
  tie.rotation.z = Math.PI;
  body.add(tie);
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.047, 10, 8), trim);
  knot.position.set(0, 1.42, 0.315);
  body.add(knot);
  for (let button = 0; button < 3; button += 1) {
    const detail = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), trim);
    detail.position.set(0.19, 1.35 - button * 0.14, 0.276);
    body.add(detail);
  }

  const arms = [];
  for (const side of [-1, 1]) {
    const shoulder = pivot(body, side * 0.34 * proportions.shoulders, 1.43, 0);
    const deltoid = new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 12), shirt);
    deltoid.scale.set(1.02, 1.08, 0.94);
    deltoid.position.set(side * 0.015, -0.035, 0);
    shoulder.add(deltoid);
    const upper = capsule(0.105, 0.30, shirt);
    upper.position.y = -0.20 * proportions.arms;
    upper.scale.y = proportions.arms;
    shoulder.add(upper);
    const elbow = pivot(shoulder, 0, -0.39 * proportions.arms, 0);
    const forearm = capsule(0.082, 0.29, skin);
    forearm.position.y = -0.18 * proportions.arms;
    forearm.scale.y = proportions.arms;
    elbow.add(forearm);
    const hand = pivot(elbow, 0, -0.385 * proportions.arms, 0.012);
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.073, 12, 10), skin);
    palm.scale.set(0.82, 1.08, 0.62);
    hand.add(palm);
    const fingers = [];
    for (let finger = 0; finger < 4; finger += 1) {
      const length = finger === 0 || finger === 3 ? 0.068 : 0.082;
      const digit = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, length, 4, 7), skin);
      digit.position.set((finger - 1.5) * 0.032, -0.085, 0.006);
      digit.rotation.z = (finger - 1.5) * -0.055;
      hand.add(digit);
      fingers.push(digit);
    }
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.019, 0.052, 4, 7), skin);
    thumb.position.set(side * -0.068, -0.025, 0.018);
    thumb.rotation.z = side * -0.72;
    hand.add(thumb);
    arms.push({ shoulder, elbow, hand, fingers, side });
  }

  const phone = new THREE.Group();
  const phoneBody = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.19, 0.025), mat('#171923'));
  const phoneScreen = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.16, 0.006), mat('#527d91'));
  phoneScreen.position.z = 0.016;
  phone.add(phoneBody, phoneScreen);
  phone.position.set(0, -0.45, 0.09);
  phone.visible = false;
  arms.find((arm) => arm.side > 0)?.elbow.add(phone);

  const legs = [];
  for (const side of [-1, 1]) {
    const hip = pivot(body, side * 0.16 * proportions.hips, 0.96, 0);
    const thigh = capsule(0.135, 0.34, pants);
    thigh.position.y = -0.22 * proportions.legs;
    thigh.scale.y = proportions.legs;
    hip.add(thigh);
    const knee = pivot(hip, 0, -0.43 * proportions.legs, 0);
    const shin = capsule(0.095, 0.34, pants);
    shin.position.y = -0.20 * proportions.legs;
    shin.scale.y = proportions.legs;
    knee.add(shin);
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.198, 0.035, 0.34), mat('#0d0e13'));
    sole.position.set(0, -0.455, 0.078);
    knee.add(sole);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.185, 0.09, 0.29), shoes);
    foot.position.set(0, -0.405, 0.065);
    knee.add(foot);
    const toe = new THREE.Mesh(new THREE.SphereGeometry(0.092, 12, 10), shoes);
    toe.scale.set(1, 0.72, 1.28);
    toe.position.set(0, -0.405, 0.19);
    knee.add(toe);
    const heel = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.075, 0.09), shoes);
    heel.position.set(0, -0.405, -0.085);
    knee.add(heel);
    legs.push({ hip, knee, side });
  }

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.48, 24),
    new THREE.MeshBasicMaterial({ color: '#090a10', transparent: true, opacity: 0.24, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.025;
  root.add(shadow);

  function update(state = {}) {
    const t = Math.max(0, Number(state.time) || 0);
    const action = state.action || 'talk';
    const emotion = state.emotion || 'neutral';
    const running = action === 'run';
    const kneeling = action === 'kneel';
    const fallen = action === 'fall';
    const gettingUp = action === 'getup';
    const actionTime = Math.max(0, Number.isFinite(state.actionTime) ? state.actionTime : t);
    const recovery = gettingUp ? THREE.MathUtils.clamp(actionTime / 1.45, 0, 1) : 0;
    const fallSettle = fallen ? THREE.MathUtils.clamp(actionTime / 0.55, 0, 1) : 0;
    const walking = action === 'walk' || action === 'exit' || running;
    const expressive = Math.max(0.25, Math.min(1.35, Number(state.intensity) || 0.65));
    const phase = t * (running ? 12.5 : walking ? 8.2 : 2.2);
    const swing = walking ? Math.sin(phase) * (running ? 0.72 : 0.48) : 0;
    // Restablecer la pose base en cada fotograma evita que una acción anterior
    // deje el torso o las manos deformados al cambiar de diálogo.
    body.rotation.set(0, 0, 0);
    body.position.y = walking ? Math.abs(Math.sin(phase * 2)) * (running ? 0.105 : 0.055) : kneeling ? -0.38 : fallen ? -0.46 * fallSettle : gettingUp ? -0.46 * (1 - recovery) : Math.sin(phase) * 0.012;
    body.rotation.x = kneeling ? -0.16 : running ? Math.sin(phase) * 0.035 : gettingUp ? -0.04 * (1 - recovery) : 0;
    body.rotation.z = fallen ? 1.18 * fallSettle : gettingUp ? 1.18 * (1 - recovery) : 0;
    const partnerOffset = Number.isFinite(state.lookAtX) ? state.lookAtX - (Number(state.x) || 0) : 0;
    const partnerFacing = THREE.MathUtils.clamp(Math.atan2(partnerOffset, 3.8), -0.52, 0.52);
    body.rotation.y = action === 'turn'
      ? partnerFacing + Math.sin(t * 2.2) * 0.72
      : partnerFacing * 0.72 + Math.sin(t * 0.8) * 0.025;
    body.rotation.z = fallen ? 1.18 : gettingUp ? 1.18 * (1 - recovery) : action === 'listen' ? Math.sin(t * 1.5) * 0.018 : 0;

    for (const arm of arms) {
      arm.shoulder.rotation.set(0, 0, 0);
      arm.elbow.rotation.set(0, 0, 0);
      arm.hand.rotation.set(0, 0, 0);
      arm.shoulder.rotation.x = walking ? swing * arm.side : 0;
      arm.shoulder.rotation.z = action === 'greet' && arm.side > 0
        ? -1.65 + Math.sin(t * 7) * 0.18
        : action === 'farewell' && arm.side > 0 ? -1.48 + Math.sin(t * 5.2) * 0.22
          : action === 'point' && arm.side > 0 ? -1.05
            : action === 'reassure' && arm.side > 0 ? -0.72
              : action === 'embrace' ? arm.side * -0.95
                : action === 'recoil' ? arm.side * -1.0
                    : fallen ? arm.side * (-1.35 + Math.sin(actionTime * 18 + arm.side) * 0.12 * (1 - fallSettle))
                      : gettingUp ? arm.side * (-0.75 * (1 - recovery))
                  : Math.sin(t * 1.8 + arm.side) * 0.035;
      arm.elbow.rotation.z = action === 'greet' && arm.side > 0 ? -0.28
        : action === 'farewell' && arm.side > 0 ? -0.32
          : action === 'point' && arm.side > 0 ? -0.55
            : action === 'reassure' && arm.side > 0 ? -0.48
              : action === 'embrace' ? arm.side * -0.72
                : action === 'recoil' ? arm.side * -0.35
            : fallen ? -0.9
              : gettingUp ? -0.55 * (1 - recovery) : 0;
      if (action === 'talk') arm.shoulder.rotation.x += Math.sin(t * 5 + arm.side) * 0.08 * expressive;
      if (action === 'surprise') arm.shoulder.rotation.z = arm.side * -0.9;
      if (action === 'laugh') arm.shoulder.rotation.x = -0.35;
      if (action === 'cry') {
        arm.shoulder.rotation.x = -0.32 + Math.sin(t * 8 + arm.side) * 0.045;
        arm.shoulder.rotation.z = arm.side > 0 ? -0.88 : 0.62;
        arm.elbow.rotation.z = arm.side > 0 ? -1.12 : 0.78;
        arm.hand.rotation.x = -0.35;
      }
      if (action === 'reassure') arm.hand.rotation.z = -0.08 + Math.sin(t * 2.4) * 0.06;
      arm.hand.rotation.z = action === 'greet' && arm.side > 0
        ? Math.sin(t * 7) * 0.16
        : action === 'farewell' && arm.side > 0 ? Math.sin(t * 5.2) * 0.22
          : action === 'point' && arm.side > 0 ? -0.12
            : action === 'reassure' && arm.side > 0 ? Math.sin(t * 2.4) * 0.08
              : action === 'cry' ? (arm.side > 0 ? -0.2 : 0.18)
                : Math.sin(t * 2.4 + arm.side) * 0.025;
      arm.hand.rotation.x = action === 'phone' && arm.side > 0 ? -0.18 : 0;
      arm.fingers.forEach((finger, index) => {
        finger.rotation.x = action === 'phone' ? -0.38 : emotion === 'angry' ? -0.22 : action === 'greet' ? -0.12 : Math.sin(t * 3 + index) * 0.025;
      });
    }
    phone.visible = action === 'phone';
    if (action === 'phone') {
      const phoneArm = arms.find((arm) => arm.side > 0);
      if (phoneArm) {
        phoneArm.shoulder.rotation.z = -0.62;
        phoneArm.shoulder.rotation.x = -0.12;
        phoneArm.elbow.rotation.z = -0.92;
      }
    }
    for (const leg of legs) {
      leg.hip.rotation.x = walking ? swing * leg.side : fallen ? 0.9 : gettingUp ? 0.9 * (1 - recovery) : 0;
      leg.knee.rotation.x = walking ? Math.max(0, -swing * leg.side) * (running ? 1.12 : 0.75) : kneeling ? 1.72 : fallen ? 1.35 : gettingUp ? 1.35 * (1 - recovery) : 0;
      if (kneeling) leg.hip.rotation.x = -1.28;
      if (action === 'sit') {
        leg.hip.rotation.x = -1.15;
        leg.knee.rotation.x = 1.25;
      }
    }
    const gazeOffset = Number.isFinite(state.lookAtX) ? state.lookAtX - root.position.x : 0;
    head.rotation.y = THREE.MathUtils.clamp(gazeOffset * 0.16, -0.32, 0.32)
      + (action === 'listen' ? Math.sin(t * 1.4) * 0.06 : Math.sin(t * 1.8) * 0.025);
    head.rotation.x = action === 'surprise' || emotion === 'surprise' ? -0.12
      : action === 'cry' || emotion === 'sad' ? 0.16
        : action === 'reassure' ? -0.035 : Math.sin(t * 2) * 0.018;
    if (action === 'cry') {
      body.rotation.x = Math.sin(t * 8) * 0.018;
      body.position.y -= Math.abs(Math.sin(t * 8)) * 0.018;
    }
    if (action === 'recoil') body.position.z = -Math.min(0.22, Math.max(0, t * 0.035));
    else body.position.z = 0;
    const blink = (Math.sin(t * 1.37 + 0.4) > 0.985 || Math.sin(t * 0.91 + 2.1) > 0.992) ? 0.12 : 1;
    for (const eye of eyes) {
      eye.eye.scale.y = blink;
      eye.pupil.scale.y = blink;
    }
    lowerLip.position.y = -0.145 - Math.max(0, Math.min(1, state.speechLevel || 0)) * 0.008;
    for (const brow of brows) {
      brow.mesh.rotation.z = emotion === 'angry'
        ? brow.side * 0.24
        : emotion === 'sad'
          ? -brow.side * 0.20
          : emotion === 'surprise'
            ? -brow.side * 0.10
            : brow.side * -0.04;
      brow.mesh.position.y = emotion === 'surprise' ? 0.072 : 0.055;
    }
    if (emotion === 'sad' && action !== 'cry' && !['fall', 'getup'].includes(action)) {
      body.rotation.z = Math.sin(t * 1.7) * 0.025;
      for (const arm of arms) arm.shoulder.rotation.z = arm.side * -0.16;
    } else if (emotion === 'angry' && !['recoil', 'exit', 'point', 'fall', 'getup'].includes(action)) {
      body.rotation.z = Math.sin(t * 7) * 0.012;
      for (const arm of arms) {
        arm.shoulder.rotation.x += Math.sin(t * 8 + arm.side) * 0.12;
        arm.elbow.rotation.z = -0.18;
      }
    } else if (emotion === 'emphatic' && !['greet', 'farewell', 'embrace', 'reassure'].includes(action)) {
      for (const arm of arms) arm.shoulder.rotation.z = arm.side * -0.34;
    }
    const speech = Math.max(0, Math.min(1, state.speechLevel || 0));
    const viseme = state.viseme || (speech > 0.08 ? 'A' : 'rest');
    const mouthShapes = {
      rest: [1.15, 0.24], neutral: [1.1, 0.32], closed: [1.05, 0.10],
      teeth: [1.28, 0.48], A: [1.25, 1.85], E: [1.48, 0.82],
      I: [0.88, 0.42], O: [0.88, 1.42], U: [0.72, 0.95],
    };
    const shape = mouthShapes[viseme] || mouthShapes.rest;
    mouth.scale.x = shape[0];
    mouth.scale.y = shape[1] * (0.72 + speech * 0.28);
    mouth.position.y = -0.125 - mouth.scale.y * 0.006;
    lowerLip.position.y = -0.145 - mouth.scale.y * 0.004;
    if (emotion === 'surprise') mouth.scale.y = Math.max(mouth.scale.y, 1.2);
    if (emotion === 'sad') mouth.scale.y = Math.min(mouth.scale.y, 0.22);
    const baseX = Number(state.x) || 0;
    const towardPartner = Number.isFinite(state.lookAtX) ? Math.sign(state.lookAtX - baseX) : 1;
    // Mantener una distancia mínima entre cuerpos: caminar y abrazar se
    // detienen antes de que los personajes atraviesen sus modelos.
    const partnerGap = Number.isFinite(state.lookAtX) ? Math.abs(state.lookAtX - baseX) : 3.8;
    const safeTravel = Math.max(0, partnerGap - 1.35);
    const walkTravel = action === 'walk' ? towardPartner * Math.min(0.42, safeTravel, actionTime * 0.12) : 0;
    const runTravel = action === 'run' ? towardPartner * Math.min(0.9, safeTravel, actionTime * 0.32) : 0;
    const embraceTravel = action === 'embrace' ? towardPartner * Math.min(0.28, safeTravel, actionTime * 0.07) : 0;
    const exitDirection = baseX === 0 ? 1 : Math.sign(baseX);
    const exitTravel = action === 'exit' ? exitDirection * Math.min(1.8, actionTime * 0.22) : 0;
    root.position.x = baseX + walkTravel + runTravel + embraceTravel + exitTravel;
    root.position.z = (Number(state.z) || 0) + (action === 'recoil' ? -Math.min(0.22, Math.max(0, t * 0.035)) : 0);
  }

  root.scale.setScalar(1.12);
  return {
    root,
    update,
    dispose() {
      root.traverse((object) => {
        if (!object.isMesh) return;
        object.geometry && object.geometry.dispose();
        if (Array.isArray(object.material)) object.material.forEach((m) => m.dispose());
        else object.material && object.material.dispose();
      });
    }
  };
}

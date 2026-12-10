import * as THREE from 'three';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const smooth = (value) => { const t = clamp(value, 0, 1); return t * t * (3 - 2 * t); };

function material(color, roughness = 0.78) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.02 });
}

function makeLimb(name, length, radius, color) {
  const pivot = new THREE.Group();
  pivot.name = name;
  const mesh = new THREE.Mesh(
    new THREE.CapsuleGeometry(radius, Math.max(0.04, length - radius * 2), 4, 8),
    material(color)
  );
  mesh.position.y = -length / 2;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  pivot.add(mesh);
  return pivot;
}

function makeJoint(radius, color) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 10), material(color));
  mesh.castShadow = true;
  return mesh;
}

/**
 * Creates a real, hierarchical Three.js character rig.
 * The rig is intentionally procedural: it does not pretend a 2D photo is a 3D model.
 */
export function createCharacterRig(options = {}) {
  const skin = material(options.skinColor || '#b97852');
  const clothes = options.clothesColor || '#252b39';
  const pants = options.pantsColor || '#303b4d';
  const hair = material(options.hairColor || '#211b1b');
  const root = new THREE.Group();
  root.name = options.name || 'La Pauta Character';
  const body = new THREE.Group();
  body.name = 'body';
  root.add(body);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.58, 5, 12), material(clothes));
  torso.position.y = 1.42;
  torso.castShadow = true;
  torso.receiveShadow = true;
  body.add(torso);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.13, 0.2, 12), skin);
  neck.position.y = 1.88;
  body.add(neck);

  const headPivot = new THREE.Group();
  headPivot.name = 'head';
  headPivot.position.set(0, 2.16, 0);
  body.add(headPivot);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 20, 16), skin);
  head.scale.set(0.88, 1.12, 0.9);
  head.castShadow = true;
  headPivot.add(head);
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.275, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.48), hair);
  hairCap.position.y = 0.075;
  hairCap.scale.set(0.9, 1.08, 0.92);
  headPivot.add(hairCap);

  const eyeMaterial = material('#201a19', 0.4);
  for (const x of [-0.105, 0.105]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 8), eyeMaterial);
    eye.position.set(x, 0.015, 0.235);
    headPivot.add(eye);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), skin);
  nose.position.set(0, -0.055, 0.25);
  headPivot.add(nose);
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.014, 0.012), material('#572d2c'));
  mouth.name = 'mouth';
  mouth.position.set(0, -0.14, 0.235);
  headPivot.add(mouth);

  const shoulderY = 1.72;
  const armLength = 0.58;
  const forearmLength = 0.53;
  const legLength = 0.72;
  const shinLength = 0.68;
  const limbs = {};
  for (const side of ['left', 'right']) {
    const sign = side === 'left' ? -1 : 1;
    const shoulder = new THREE.Group();
    shoulder.name = side + 'Shoulder';
    shoulder.position.set(sign * 0.39, shoulderY, 0);
    body.add(shoulder);
    shoulder.add(makeJoint(0.12, clothes));
    const upperArm = makeLimb(side + 'UpperArmMesh', armLength, 0.095, clothes);
    upperArm.position.y = -0.02;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.name = side + 'Elbow';
    elbow.position.y = -armLength;
    shoulder.add(elbow);
    elbow.add(makeJoint(0.075, '#b97852'));
    elbow.add(makeLimb(side + 'ForearmMesh', forearmLength, 0.072, clothes));
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), skin);
    hand.position.y = -forearmLength - 0.035;
    elbow.add(hand);

    const hip = new THREE.Group();
    hip.name = side + 'Hip';
    hip.position.set(sign * 0.19, 1.08, 0);
    body.add(hip);
    hip.add(makeJoint(0.13, pants));
    hip.add(makeLimb(side + 'ThighMesh', legLength, 0.13, pants));
    const knee = new THREE.Group();
    knee.name = side + 'Knee';
    knee.position.y = -legLength;
    hip.add(knee);
    knee.add(makeJoint(0.09, pants));
    knee.add(makeLimb(side + 'ShinMesh', shinLength, 0.09, pants));
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.3), material('#17191f'));
    shoe.position.set(0, -shinLength - 0.035, 0.075);
    knee.add(shoe);
    limbs[side] = { shoulder, elbow, hip, knee };
  }

  const rig = { root, body, headPivot, mouth, limbs, action: 'listen', elapsed: 0, disposed: false };
  root.userData.rig = rig;
  return rig;
}

export function animateCharacterRig(rig, action = 'listen', time = 0, speechLevel = 0) {
  if (!rig || rig.disposed) return false;
  const t = Math.max(0, Number.isFinite(time) ? time : 0);
  const phase = t * 7.2;
  const walking = action === 'walk' || action === 'exit';
  const stride = walking ? Math.sin(phase) : 0;
  const greet = action === 'greet';
  const point = action === 'point';
  const sit = action === 'sit' ? smooth(t / 0.7) : action === 'stand' ? 1 - smooth(t / 0.8) : 0;
  const left = rig.limbs.left;
  const right = rig.limbs.right;

  rig.body.rotation.z = action === 'turn' ? Math.sin(t * 2.1) * 0.42 : walking ? Math.sin(phase) * 0.045 : 0;
  rig.body.position.y = walking ? Math.abs(Math.sin(phase * 2)) * 0.045 : 0;
  rig.body.position.z = 0;
  rig.headPivot.rotation.y = action === 'turn' ? Math.sin(t * 2) * 0.48 : Math.sin(t * 1.4) * 0.035;
  rig.headPivot.rotation.z = action === 'listen' ? Math.sin(t * 1.7) * 0.025 : 0;
  rig.mouth.scale.y = 0.7 + clamp(speechLevel, 0, 1) * 5.5;

  left.shoulder.rotation.z = walking ? 0.35 + stride * 0.42 : greet ? -1.25 + Math.sin(t * 8) * 0.24 : point ? -1.35 : action === 'surprise' ? -0.8 : Math.sin(t * 1.6) * 0.035;
  right.shoulder.rotation.z = walking ? -0.35 - stride * 0.42 : greet ? 0.25 : point ? -1.15 : action === 'surprise' ? 0.8 : -Math.sin(t * 1.6) * 0.035;
  left.elbow.rotation.z = greet ? Math.sin(t * 8) * 0.42 : point ? -0.08 : walking ? 0.18 + Math.max(0, stride) * 0.18 : 0.08;
  right.elbow.rotation.z = point ? 0.08 : walking ? -0.18 - Math.max(0, -stride) * 0.18 : -0.08;
  left.hip.rotation.z = walking ? -stride * 0.52 : sit * 0.55;
  right.hip.rotation.z = walking ? stride * 0.52 : sit * 0.55;
  left.knee.rotation.z = walking ? Math.max(0, Math.cos(phase)) * 0.78 : sit * 1.18;
  right.knee.rotation.z = walking ? Math.max(0, -Math.cos(phase)) * 0.78 : sit * 1.18;
  rig.root.position.x = action === 'exit' ? Math.min(5, t * 0.7) : walking ? Math.min(1.1, t * 0.16) : 0;
  rig.root.rotation.y = action === 'turn' ? Math.sin(t * 1.8) * 0.55 : 0;
  return true;
}

export function createScene3D(options = {}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(options.background || '#25202a');
  scene.fog = new THREE.Fog(options.background || '#25202a', 8, 22);
  const camera = new THREE.PerspectiveCamera(32, 9 / 16, 0.1, 100);
  camera.position.set(0, 1.65, 8.5);
  camera.lookAt(0, 1.25, 0);
  const ambient = new THREE.HemisphereLight('#fff1df', '#3b3546', 2.0);
  scene.add(ambient);
  const key = new THREE.DirectionalLight('#fff2df', 2.3);
  key.position.set(-3, 7, 5);
  key.castShadow = true;
  scene.add(key);
  const fill = new THREE.PointLight('#8da9ff', 18, 14);
  fill.position.set(3, 3, 3);
  scene.add(fill);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), material('#34303a'));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.04;
  floor.receiveShadow = true;
  scene.add(floor);
  let renderer = null;
  if (options.canvas) {
    renderer = new THREE.WebGLRenderer({ canvas: options.canvas, antialias: true, alpha: false, preserveDrawingBuffer: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(options.pixelRatio || 1, 1.5));
    renderer.setSize(options.width || 720, options.height || 1280, false);
    renderer.shadowMap.enabled = false;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
  }
  const actors = new Map();
  return {
    scene, camera, renderer, actors,
    addCharacter(name, characterOptions = {}) {
      if (actors.has(name)) return actors.get(name);
      const rig = createCharacterRig({ ...characterOptions, name });
      scene.add(rig.root);
      actors.set(name, rig);
      return rig;
    },
    render(time = 0, states = {}) {
      for (const [name, rig] of actors) {
        const state = states[name] || {};
        animateCharacterRig(rig, state.action || 'listen', state.time ?? time, state.speechLevel || 0);
      }
      if (renderer) renderer.render(scene, camera);
    },
    resize(width, height) {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      if (renderer) renderer.setSize(width, height, false);
    },
    dispose() {
      for (const rig of actors.values()) {
        rig.root.traverse((object) => {
          if (!object.isMesh) return;
          object.geometry.dispose();
          if (Array.isArray(object.material)) object.material.forEach((entry) => entry.dispose());
          else object.material.dispose();
        });
        rig.disposed = true;
      }
      actors.clear();
      renderer?.dispose();
      renderer = null;
    },
  };
}

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createProceduralCharacter } from './procedural-character.js';

const ACTION_HINTS = {
  fall: /fall|fallen|drop|trip|slip|caer|caida|caída|desplom|tropez|resbal/i,
  sad: /sad|triste|llor|melanchol/i,
  angry: /angry|enoj|furios|ira/i,
  getup: /get.?up|rise|stand.?up|levantarse|incorpor|ponerse.?de.?pie/i,
  run: /run|sprint|jog|correr|huir/i,
  kneel: /kneel|kneeling|arrodill|rodillas/i,
  walk: /walk|locomot|caminar/i,
  exit: /walk|run|exit|leave|caminar|salir/i,
  greet: /wave|greet|hello|salud/i,
  point: /point|indicate|senal|señal/i,
  sit: /sit|sitting|sentar/i,
  stand: /stand|idle|levant|parar/i,
  turn: /turn|rotate|girar/i,
  listen: /listen|idle|breath|esperar/i,
  talk: /talk|speak|speech|hablar/i,
  surprise: /surpris|shock|sorprend/i,
  laugh: /laugh|smile|reir|reír/i,
  happy: /happy|joy|feliz|alegr|amor/i,
  phone: /phone|mobile|cell|telefono|teléfono/i,
  cry: /cry|llor|sob/i,
  embrace: /hug|embrac|abraz/i,
  reassure: /comfort|reassur|consol|calm/i,
  recoil: /recoil|step.?back|retroced/i,
  farewell: /farewell|goodbye|desped/i,
};

/** Detecta un GLB realmente riggeado: debe contener mallas skinned y huesos. */
export function inspectRiggedModel(root, clips = []) {
  let skinnedMeshes = 0;
  let bones = 0;
  root?.traverse?.((object) => {
    if (object.isSkinnedMesh && object.skeleton) {
      skinnedMeshes += 1;
      bones = Math.max(bones, object.skeleton.bones?.length || 0);
    }
  });
  return {
    isRigged: skinnedMeshes > 0 && bones > 0,
    skinnedMeshes,
    bones,
    animations: Array.isArray(clips) ? clips.length : 0,
  };
}

/** Elige el clip más apropiado para la acción que dicta el director. */
export function selectAnimationClip(clips = [], action = 'listen') {
  if (!Array.isArray(clips) || clips.length === 0) return null;
  const hint = ACTION_HINTS[action] || ACTION_HINTS.listen;
  return clips.find((clip) => hint.test(clip.name || ''))
    || clips.find((clip) => /idle|stand|rest|breath|base/i.test(clip.name || ''))
    || clips[0];
}

function parseGLB(file, loader) {
  return new Promise((resolve, reject) => {
    file.arrayBuffer().then((buffer) => {
      loader.parse(buffer, '', resolve, (error) => reject(error || new Error('No se pudo leer el modelo 3D.')));
    }).catch(reject);
  });
}

function disposeObject(root) {
  root.traverse((object) => {
    if (!object.isMesh) return;
    object.geometry?.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    materials.filter(Boolean).forEach((entry) => {
      for (const value of Object.values(entry)) if (value?.isTexture) value.dispose();
      entry.dispose();
    });
  });
}

/**
 * Stage WebGL transparente para renderizar modelos GLB riggeados dentro
 * del mismo canvas 2D que compone subtítulos, fondos y exportación.
 */
export function createRiggedStage({ width, height, pixelRatio = 1, maxModelBytes = 100 * 1024 * 1024 } = {}) {
  const canvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({
    canvas, alpha: true, premultipliedAlpha: false, antialias: true, preserveDrawingBuffer: true,
    powerPreference: 'low-power',
  });
  renderer.setPixelRatio(Math.min(pixelRatio, 1));
  renderer.setSize(width || 720, height || 1280, false);
  renderer.setClearColor(0x000000, 0);
  renderer.setClearAlpha(0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // No comprimir los colores saturados de la fruti-novela: el fondo 2D se compone
  // detrás de este canvas transparente y los personajes conservan sus tonos vivos.
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.toneMappingExposure = 1;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, (width || 720) / (height || 1280), 0.1, 100);
  camera.position.set(0, 2.15, 8.7);
  camera.lookAt(0, 1.05, 0);
  scene.add(new THREE.HemisphereLight('#fff8df', '#8bbd66', 2.7));
  const key = new THREE.DirectionalLight('#fff3d0', 3.2);
  key.position.set(-3, 7, 5);
  scene.add(key);
  const fill = new THREE.PointLight('#ffd36f', 15, 18);
  fill.position.set(3, 4, 3);
  scene.add(fill);
  const rim = new THREE.DirectionalLight('#ff9c70', 1.15);
  rim.position.set(2, 4, -4);
  scene.add(rim);

  // IMPORTANTE: este canvas debe permanecer transparente. El cielo, huerto,
  // árboles, frutas y suelo colorido se dibujan en drawSceneBackdrop() de App.jsx.
  // Una pared/suelo opacos aquí tapaban por completo aquel escenario 2D.

  const actors = new Map();
  const loader = new GLTFLoader();
  let disposed = false;
  let cameraFocusX = 0;
  let cameraDistance = 9.15;
  let cameraAngle = 0;
  let cameraHeight = 2.12;
  let cameraTargetY = 1.02;
  let cameraInitialized = false;

  return {
    canvas,
    async addCharacter(name, file) {
      if (disposed) throw new Error('El escenario 3D ya fue cerrado.');
      if (!file || !/\.glb$/i.test(file.name)) throw new Error(`El modelo de ${name} debe ser un archivo .glb.`);
      if (file.size > maxModelBytes) throw new Error(`El modelo de ${name} supera el límite de ${Math.round(maxModelBytes / 1024 / 1024)} MB recomendado para este dispositivo. Optimiza el GLB antes de cargarlo.`);
      const gltf = await parseGLB(file, loader);
      const model = gltf.scene;
      const rigInfo = inspectRiggedModel(model, gltf.animations || []);
      if (!rigInfo.isRigged) {
        throw new Error(`El GLB de ${name} no está riggeado: necesita una malla conectada a un esqueleto con huesos. Un modelo estático no sirve para caminar o gesticular.`);
      }
      if (!rigInfo.animations) {
        throw new Error(`El GLB de ${name} tiene esqueleto, pero no trae animaciones. Exporta el modelo con clips como Idle, Walk, Talk, Run o Wave.`);
      }
      model.name = name;
      model.traverse((object) => {
        if (object.isMesh) { object.castShadow = true; object.frustumCulled = false; }
      });
      const bounds = new THREE.Box3().setFromObject(model);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      bounds.getSize(size);
      bounds.getCenter(center);
      if (!Number.isFinite(size.y) || size.y <= 0.001) throw new Error(`El GLB de ${name} no contiene una figura 3D visible.`);
      const scale = 2.85 / size.y;
      model.scale.multiplyScalar(scale);
      model.position.x -= center.x * scale;
      model.position.y -= bounds.min.y * scale;
      model.position.z -= center.z * scale;
      const root = new THREE.Group();
      root.name = `${name}-placement`;
      root.add(model);
      scene.add(root);

      const mixer = new THREE.AnimationMixer(model);
      const clips = gltf.animations || [];
      const actor = {
        name, root, model, mixer, clips, activeAction: '', activeClip: null,
        activeActionObject: null, disposed: false, baseX: 0, lastStateTime: null,
      };
      actors.set(name, actor);
      return { name, animations: clips.map((clip) => clip.name), hasAnimations: clips.length > 0 };
    },
    async addPhotoCharacter(name, photoFile, onProgress) {
      if (disposed) throw new Error('El escenario 3D ya fue cerrado.');
      if (!photoFile || !photoFile.type?.startsWith('image/')) throw new Error(`Selecciona una fotografía válida para ${name}.`);
      if (photoFile.size > 15 * 1024 * 1024) throw new Error('La fotografía supera 15 MB. Elige una imagen más ligera para que funcione en celulares.');
      if (typeof onProgress === 'function') onProgress('Creando un personaje 3D ligero a partir de la referencia…');
      const objectUrl = URL.createObjectURL(photoFile);
      let photo;
      try {
        photo = await new Promise((resolve, reject) => {
          const image = new Image();
          image.onload = () => resolve(image);
          image.onerror = () => reject(new Error('No se pudo abrir la fotografía.'));
          image.src = objectUrl;
        });
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
      // Construcción procedural: no descarga modelos neuronales ni usa WebGPU.
      // La foto guía los colores del personaje; la geometría articulada se crea
      // con primitivas 3D ligeras para que también funcione en móviles modestos.
      const seed = [...String(name)].reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 7);
      const character = createProceduralCharacter(name, seed, photo, null);
      scene.add(character.root);
      actors.set(name, { name, kind: 'procedural', root: character.root, character });
      if (typeof onProgress === 'function') onProgress('Personaje 3D ligero creado.');
      return { name, generated: true, rigged: false, animations: ['Idle', 'Walk', 'Run', 'Talk', 'Wave', 'Point', 'Turn', 'Surprise', 'Cry', 'Laugh', 'Sit', 'Kneel', 'Fall', 'GetUp', 'Phone', 'Embrace'], hasAnimations: true };
    },
    addProceduralCharacter(name, seed = 0, referencePhoto = null, referencePose = null) {
      if (disposed) throw new Error('El escenario 3D ya fue cerrado.');
      const character = createProceduralCharacter(name, seed, referencePhoto, referencePose);
      scene.add(character.root);
      actors.set(name, { name, kind: 'procedural', root: character.root, character });
      return { name, generated: true, hasAnimations: true, animations: ['Idle', 'Walk', 'Talk', 'Wave', 'Point', 'Sit', 'Turn', 'Surprise', 'Laugh'] };
    },
    render(states = {}) {
      if (disposed) return;
      const activeTimes = Object.values(states).map((state) => Number(state?.time) || 0);
      const sceneTime = activeTimes.length ? Math.max(...activeTimes) : 0;
      const speakers = Object.values(states).filter((state) => Number(state?.speechLevel) > 0.035);
      const focus = speakers.sort((a, b) => (Number(b.speechLevel) || 0) - (Number(a.speechLevel) || 0))[0];
      const visibleXs = Object.values(states)
        .map((state) => state?.x)
        .filter((value) => Number.isFinite(value));
      const leftmostActor = visibleXs.length ? Math.min(...visibleXs) : 0;
      const rightmostActor = visibleXs.length ? Math.max(...visibleXs) : 0;
      const actorSpread = rightmostActor - leftmostActor;
      // En planos de dos personajes, centrar el conjunto evita que la cámara
      // siga solo al hablante y recorte al interlocutor del borde opuesto.
      const targetX = visibleXs.length > 1
        ? (leftmostActor + rightmostActor) / 2
        : focus && Number.isFinite(focus.x) ? focus.x * 0.42 : 0;
      const firstState = Object.values(states)[0] || {};
      const requestedDistance = Number.isFinite(firstState.cameraDistance) ? firstState.cameraDistance : 9.15;
      const targetDistance = Math.max(requestedDistance, visibleXs.length > 1 ? 8.3 + actorSpread * 1.05 : requestedDistance);
      const targetAngle = Number.isFinite(firstState.cameraAngle) ? firstState.cameraAngle : 0;
      const targetHeight = Number.isFinite(firstState.cameraHeight) ? firstState.cameraHeight : 2.12;
      const targetY = Number.isFinite(firstState.cameraTargetY) ? firstState.cameraTargetY : 1.02;
      if (!cameraInitialized) {
        // El primer fotograma ya debe usar el encuadre correcto; interpolar
        // desde la cámara genérica recortaba personajes en formato vertical.
        cameraFocusX = targetX;
        cameraDistance = targetDistance;
        cameraAngle = targetAngle;
        cameraHeight = targetHeight;
        cameraTargetY = targetY;
        cameraInitialized = true;
      } else {
        cameraFocusX += (targetX - cameraFocusX) * 0.045;
        cameraDistance += (targetDistance - cameraDistance) * 0.08;
        cameraAngle += (targetAngle - cameraAngle) * 0.055;
        cameraHeight += (targetHeight - cameraHeight) * 0.055;
        cameraTargetY += (targetY - cameraTargetY) * 0.055;
      }
      camera.position.x = cameraFocusX + Math.sin(cameraAngle) * cameraDistance + Math.sin(sceneTime * 0.22) * 0.018;
      camera.position.y = cameraHeight;
      camera.position.z = Math.cos(cameraAngle) * cameraDistance + Math.sin(sceneTime * 0.16) * 0.018;
      camera.lookAt(cameraFocusX, cameraTargetY, 0);
      for (const [name, actor] of actors) {
        const state = states[name];
        actor.root.visible = Boolean(state);
        if (!state) continue;
        if (actor.kind === 'procedural') {
          actor.character.update(state);
          continue;
        }
        const baseX = Number.isFinite(state.x) ? state.x : actor.baseX;
        const action = state.action || 'listen';
        const actionTime = Math.max(0, Number(state.time) || 0);
        const exitDirection = baseX === 0 ? 1 : Math.sign(baseX);
        const towardPartner = Number.isFinite(state.lookAtX) ? Math.sign(state.lookAtX - baseX) : (baseX <= 0 ? 1 : -1);
        const exitTravel = action === 'exit' ? exitDirection * Math.min(2.1, actionTime * 0.24) : 0;
        const walkTravel = action === 'walk' ? towardPartner * Math.min(1.25, actionTime * 0.17) : 0;
        const runTravel = action === 'run' ? towardPartner * Math.min(2.0, actionTime * 0.42) : 0;
        actor.root.position.x = baseX + exitTravel + walkTravel + runTravel;
        actor.root.position.z = Number.isFinite(state.z) ? state.z : 0;
        actor.root.rotation.y = Number.isFinite(state.lookAtX)
          ? THREE.MathUtils.clamp(Math.atan2(state.lookAtX - actor.root.position.x, 8), -0.34, 0.34)
          : 0;
        const clip = selectAnimationClip(actor.clips, action);
        if (clip !== actor.activeClip) {
          const previousAction = actor.activeActionObject;
          const nextAction = clip ? actor.mixer.clipAction(clip) : null;
          if (previousAction && previousAction !== nextAction) previousAction.crossFadeTo(nextAction, 0.24, false);
          if (nextAction) nextAction.reset().fadeIn(0.24).play();
          actor.activeActionObject = nextAction;
          actor.activeClip = clip;
          actor.activeAction = action;
        }
        // Avanzar el mezclador por delta real de la línea. setTime() en cada
        // fotograma reiniciaba la mezcla y anulaba el cross-fade entre clips.
        if (clip) {
          const previousTime = actor.lastStateTime;
          const rawDelta = previousTime === null ? 1 / 24 : actionTime - previousTime;
          const delta = rawDelta > 0
            ? THREE.MathUtils.clamp(rawDelta, 1 / 120, 0.1)
            : 1 / 24;
          actor.mixer.update(delta);
        }
        actor.lastStateTime = actionTime;
        const level = Math.max(0, Math.min(1, state.speechLevel || 0));
        // Los modelos GLB con morph targets usan visemas; la malla reconstruida
        // desde foto usa el hueso Jaw y la envolvente del audio para abrir/cerrar.
        const jaw = actor.model.skeleton?.getBoneByName?.('Jaw');
        if (jaw) jaw.rotation.x = -level * 0.20;
        actor.root.traverse((object) => {
          if (!object.isMesh || !object.morphTargetDictionary || !object.morphTargetInfluences) return;
          for (const [key, index] of Object.entries(object.morphTargetDictionary)) {
            if (/jawopen|mouthopen|viseme_aa|viseme_oh|mouth_a/i.test(key)) object.morphTargetInfluences[index] = level;
          }
        });

      }
      renderer.render(scene, camera);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const actor of actors.values()) {
        if (actor.kind === 'procedural') actor.character.dispose();
        else {
          actor.mixer.stopAllAction();
          actor.mixer.uncacheRoot(actor.model);
          disposeObject(actor.root);
        }
      }
      actors.clear();
      renderer.dispose();
    },
  };
}

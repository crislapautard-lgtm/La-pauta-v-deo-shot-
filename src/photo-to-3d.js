import * as THREE from 'three';
import * as ort from 'onnxruntime-web/webgpu';

const MODEL_ROOT = 'https://huggingface.co/cgb/triposr-onnx-webgpu/resolve/main/';
const MODEL_URL = MODEL_ROOT + 'triplane_q8.onnx';
const DECODER_URL = MODEL_ROOT + 'decoder.onnx';
const DEFAULT_GRID = 28;
const CHANNELS = 40;
const SIDE = 64;
let encoderPromise;
let decoderPromise;
let segmenterPromise;

function progress(onProgress, message) {
  if (typeof onProgress === 'function') onProgress(message);
}

async function loadSession(url) {
  const base = import.meta.env.BASE_URL || '/';
  ort.env.wasm.wasmPaths = base + 'ort/';
  const options = {
    executionProviders: ['webgpu'],
    graphOptimizationLevel: 'all',
    enableCpuMemArena: false,
  };
  // El encoder guarda casi todos sus pesos fuera del grafo ONNX.
  // ONNX Runtime Web no descarga ese archivo lateral automáticamente:
  // hay que declarar la ruta exacta que está escrita dentro del modelo.
  if (url === MODEL_URL) {
    options.externalData = [{
      path: 'triplane_q8.onnx.data',
      data: MODEL_ROOT + 'triplane_q8.onnx.data',
    }];
  }
  return ort.InferenceSession.create(url, options);
}

function getEncoder() {
  if (!encoderPromise) encoderPromise = loadSession(MODEL_URL).catch((error) => {
    encoderPromise = null;
    throw new Error('No se pudo cargar TripoSR en WebGPU. Comprueba que Chrome admita WebGPU y que haya memoria disponible. ' + (error?.message || ''));
  });
  return encoderPromise;
}

function getDecoder() {
  if (!decoderPromise) decoderPromise = loadSession(DECODER_URL).catch((error) => {
    decoderPromise = null;
    throw error;
  });
  return decoderPromise;
}

async function getSegmenter() {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      const vision = await import('@mediapipe/tasks-vision');
      const base = import.meta.env.BASE_URL || '/';
      const files = await vision.FilesetResolver.forVisionTasks(base + 'mediapipe/wasm');
      return vision.ImageSegmenter.createFromOptions(files, {
        baseOptions: { modelAssetPath: base + 'models/selfie_segmenter.tflite' },
        runningMode: 'IMAGE',
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      });
    })().catch((error) => {
      segmenterPromise = null;
      throw new Error('No se pudo iniciar la segmentación local del fondo. ' + (error?.message || ''));
    });
  }
  return segmenterPromise;
}

async function foregroundImage(image, onProgress) {
  const source = document.createElement('canvas');
  source.width = 512;
  source.height = 512;
  const ctx = source.getContext('2d', { willReadFrequently: true });
  const scale = Math.min(512 / image.width, 512 / image.height);
  const w = image.width * scale;
  const h = image.height * scale;
  const x = (512 - w) / 2;
  const y = (512 - h) / 2;
  ctx.clearRect(0, 0, 512, 512);
  ctx.drawImage(image, x, y, w, h);
  const pixels = ctx.getImageData(0, 0, 512, 512);

  // Si el usuario sube un PNG/WebP ya recortado, conserva su alfa.
  // MediaPipe Selfie Segmenter solo está entrenado para personas y puede
  // borrar cabezas de frutas, disfraces u otros personajes ilustrados.
  let transparentPixels = 0;
  for (let i = 3; i < pixels.data.length; i += 64) {
    if (pixels.data[i] < 245) transparentPixels += 1;
  }
  const hasAlpha = transparentPixels > 8;

  if (!hasAlpha) {
    progress(onProgress, 'Separando el fondo localmente…');
    const segmenter = await getSegmenter();
    const result = segmenter.segment(image);
    const mask = result.confidenceMasks?.[0];
    if (!mask) throw new Error('No se pudo separar el fondo. Para personajes de frutas o dibujos, sube un PNG con fondo transparente.');
    const values = mask.getAsFloat32Array();
    const mw = mask.width;
    const mh = mask.height;
    for (let py = 0; py < 512; py += 1) {
      const my = Math.min(mh - 1, Math.floor(py / 512 * mh));
      for (let px = 0; px < 512; px += 1) {
        const mx = Math.min(mw - 1, Math.floor(px / 512 * mw));
        const i = (py * 512 + px) * 4;
        const a = Math.max(0, Math.min(1, values[my * mw + mx] || 0));
        pixels.data[i + 3] = Math.round(a * 255);
      }
    }
  } else {
    progress(onProgress, 'Usando el recorte transparente de tu personaje…');
  }

  ctx.putImageData(pixels, 0, 0);
  const rgba = ctx.getImageData(0, 0, 512, 512);
  let minX = 512, minY = 512, maxX = -1, maxY = -1;
  for (let py = 0; py < 512; py += 2) for (let px = 0; px < 512; px += 2) {
    if (rgba.data[(py * 512 + px) * 4 + 3] > 64) {
      minX = Math.min(minX, px); minY = Math.min(minY, py);
      maxX = Math.max(maxX, px); maxY = Math.max(maxY, py);
    }
  }
  if (maxX <= minX || maxY <= minY) {
    throw new Error('No se detectó el personaje. Usa una imagen completa o un PNG transparente.');
  }

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const square = document.createElement('canvas');
  square.width = 512;
  square.height = 512;
  const out = square.getContext('2d', { willReadFrequently: true });
  const factor = Math.min(512 * 0.85 / cropW, 512 * 0.85 / cropH);
  const dw = cropW * factor;
  const dh = cropH * factor;
  const dx = (512 - dw) / 2;
  const dy = (512 - dh) / 2;
  out.fillStyle = 'rgb(128,128,128)';
  out.fillRect(0, 0, 512, 512);
  out.drawImage(source, minX, minY, cropW, cropH, dx, dy, dw, dh);
  const data = out.getImageData(0, 0, 512, 512);
  for (let i = 0; i < data.data.length; i += 4) {
    const a = data.data[i + 3] / 255;
    data.data[i] = data.data[i] * a + 128 * (1 - a);
    data.data[i + 1] = data.data[i + 1] * a + 128 * (1 - a);
    data.data[i + 2] = data.data[i + 2] * a + 128 * (1 - a);
    data.data[i + 3] = 255;
  }
  out.putImageData(data, 0, 0);
  return square;
}

function imageTensor(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const data = ctx.getImageData(0, 0, 512, 512).data;
  const tensor = new Float32Array(3 * 512 * 512);
  const plane = 512 * 512;
  for (let i = 0; i < plane; i += 1) {
    tensor[i] = data[i * 4] / 255;
    tensor[plane + i] = data[i * 4 + 1] / 255;
    tensor[plane * 2 + i] = data[i * 4 + 2] / 255;
  }
  return new ort.Tensor('float32', tensor, [1, 3, 512, 512]);
}

function samplePlane(triplane, plane, channel, u, v) {
  const x = Math.max(0, Math.min(SIDE - 1, (u * 0.5 + 0.5) * SIDE - 0.5));
  const y = Math.max(0, Math.min(SIDE - 1, (v * 0.5 + 0.5) * SIDE - 0.5));
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = Math.min(SIDE - 1, x0 + 1), y1 = Math.min(SIDE - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  const base = (plane * CHANNELS + channel) * SIDE * SIDE;
  const a = triplane[base + y0 * SIDE + x0];
  const b = triplane[base + y0 * SIDE + x1];
  const c = triplane[base + y1 * SIDE + x0];
  const d = triplane[base + y1 * SIDE + x1];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

function makeFeatures(triplane, points) {
  const result = new Float32Array(points.length / 3 * 120);
  const count = points.length / 3;
  for (let i = 0; i < count; i += 1) {
    const x = points[i * 3], y = points[i * 3 + 1], z = points[i * 3 + 2];
    const offset = i * 120;
    for (let c = 0; c < CHANNELS; c += 1) {
      result[offset + c] = samplePlane(triplane, 0, c, x, y);
      result[offset + CHANNELS + c] = samplePlane(triplane, 1, c, x, z);
      result[offset + CHANNELS * 2 + c] = samplePlane(triplane, 2, c, y, z);
    }
  }
  return result;
}

function gridPoints(start, end, grid = DEFAULT_GRID) {
  const count = grid * grid * grid;
  const points = new Float32Array(count * 3);
  const step = (end - start) / (grid - 1);
  let i = 0;
  for (let z = 0; z < grid; z += 1) for (let y = 0; y < grid; y += 1) for (let x = 0; x < grid; x += 1) {
    points[i++] = start + x * step;
    points[i++] = start + y * step;
    points[i++] = start + z * step;
  }
  return points;
}

function interpolate(a, b, va, vb, ca, cb, iso) {
  const t = Math.max(0, Math.min(1, (iso - va) / (vb - va || 1e-8)));
  return {
    p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
    c: [ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t],
  };
}

function polygonizeTetra(ids, points, density, colors, positions, vertexColors, iso) {
  const inside = ids.filter((id) => density[id] >= iso);
  const outside = ids.filter((id) => density[id] < iso);
  if (!inside.length || !outside.length) return;
  const edge = (a, b) => interpolate(
    [points[a * 3], points[a * 3 + 1], points[a * 3 + 2]],
    [points[b * 3], points[b * 3 + 1], points[b * 3 + 2]],
    density[a], density[b],
    [colors[a * 3], colors[a * 3 + 1], colors[a * 3 + 2]],
    [colors[b * 3], colors[b * 3 + 1], colors[b * 3 + 2]], iso
  );
  let triangles = [];
  if (inside.length === 1) {
    triangles = [[edge(inside[0], outside[0]), edge(inside[0], outside[1]), edge(inside[0], outside[2])]];
  } else if (inside.length === 3) {
    triangles = [[edge(outside[0], inside[0]), edge(outside[0], inside[2]), edge(outside[0], inside[1])]];
  } else {
    const a = edge(inside[0], outside[0]), b = edge(inside[0], outside[1]);
    const c = edge(inside[1], outside[0]), d = edge(inside[1], outside[1]);
    triangles = [[a, b, c], [b, d, c]];
  }
  for (const triangle of triangles) {
    // La densidad positiva representa el interior: orienta cada cara hacia fuera
    // para que las normales y la iluminación de Three.js no queden invertidas.
    const insideCenter = inside.reduce((sum, id) => {
      sum[0] += points[id * 3]; sum[1] += points[id * 3 + 1]; sum[2] += points[id * 3 + 2];
      return sum;
    }, [0, 0, 0]).map((value) => value / inside.length);
    const outsideCenter = outside.reduce((sum, id) => {
      sum[0] += points[id * 3]; sum[1] += points[id * 3 + 1]; sum[2] += points[id * 3 + 2];
      return sum;
    }, [0, 0, 0]).map((value) => value / outside.length);
    const a = triangle[0].p, b = triangle[1].p, c = triangle[2].p;
    const ab = [b[0]-a[0], b[1]-a[1], b[2]-a[2]];
    const ac = [c[0]-a[0], c[1]-a[1], c[2]-a[2]];
    const normal = [ab[1]*ac[2]-ab[2]*ac[1], ab[2]*ac[0]-ab[0]*ac[2], ab[0]*ac[1]-ab[1]*ac[0]];
    const outward = [outsideCenter[0]-insideCenter[0], outsideCenter[1]-insideCenter[1], outsideCenter[2]-insideCenter[2]];
    const oriented = normal[0]*outward[0] + normal[1]*outward[1] + normal[2]*outward[2] < 0
      ? [triangle[0], triangle[2], triangle[1]] : triangle;
    for (const vertex of oriented) {
      positions.push(vertex.p[0], vertex.p[1], vertex.p[2]);
      vertexColors.push(vertex.c[0], vertex.c[1], vertex.c[2]);
    }
  }
}

function extractSurface(points, density, colors, grid = DEFAULT_GRID) {
  const positions = [], vertexColors = [];
  const at = (x, y, z) => (z * grid + y) * grid + x;
  const tetra = [[0, 5, 1, 6], [0, 1, 2, 6], [0, 2, 3, 6], [0, 3, 7, 6], [0, 7, 4, 6], [0, 4, 5, 6]];
  const corners = [[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]];
  for (let z = 0; z < grid - 1; z += 1) for (let y = 0; y < grid - 1; y += 1) for (let x = 0; x < grid - 1; x += 1) {
    const ids = corners.map((c) => at(x + c[0], y + c[1], z + c[2]));
    for (const t of tetra) polygonizeTetra(t.map((i) => ids[i]), points, density, colors, positions, vertexColors, 25);
  }
  if (positions.length < 9) throw new Error('TripoSR no pudo extraer una superficie 3D válida. Prueba otra foto de cuerpo completo, bien iluminada y con fondo sencillo.');
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(vertexColors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  let bounds = geometry.boundingBox;
  let size = new THREE.Vector3();
  bounds.getSize(size);
  if (size.x > size.y && size.x >= size.z) geometry.rotateZ(Math.PI / 2);
  else if (size.z > size.y && size.z > size.x) geometry.rotateX(-Math.PI / 2);
  geometry.computeBoundingBox();
  bounds = geometry.boundingBox;
  bounds.getSize(size);
  if (!Number.isFinite(size.y) || size.y < 0.05) throw new Error('La reconstrucción no contiene una figura con altura suficiente.');
  geometry.translate(-((bounds.min.x + bounds.max.x) / 2), -bounds.min.y, -((bounds.min.z + bounds.max.z) / 2));
  geometry.scale(2.8 / size.y, 2.8 / size.y, 2.8 / size.y);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.computeVertexNormals();
  return geometry;
}

async function inferGeometry(canvas, onProgress) {
  progress(onProgress, 'Descargando una vez el modelo 3D local (aprox. 485 MB)…');
  const encoder = await getEncoder();
  const decoder = await getDecoder();
  progress(onProgress, 'Reconstruyendo la forma 3D desde la fotografía…');
  const imageInput = encoder.inputNames.find((name) => name.toLowerCase() === 'image') || encoder.inputNames[0];
  const triplaneOutput = encoder.outputNames.find((name) => name.toLowerCase().includes('triplane')) || encoder.outputNames[0];
  const encoded = await encoder.run({ [imageInput]: imageTensor(canvas) });
  const triplaneTensor = encoded[triplaneOutput];
  const triplane = triplaneTensor?.data;
  if (!triplane || triplane.length !== 3 * CHANNELS * SIDE * SIDE) {
    throw new Error('El modelo TripoSR devolvió un triplano con dimensiones inesperadas. No se puede reconstruir la malla de forma segura.');
  }
  const featureInput = decoder.inputNames.find((name) => name.toLowerCase() === 'features') || decoder.inputNames[0];
  const densityOutput = decoder.outputNames.find((name) => name.toLowerCase().includes('density')) || decoder.outputNames[0];
  const colorOutput = decoder.outputNames.find((name) => name.toLowerCase().includes('color')) || decoder.outputNames[1];
  if (!featureInput || !densityOutput || !colorOutput) {
    throw new Error('El decodificador TripoSR no expone las entradas y salidas esperadas (features, density y color).');
  }
  const memory = Number(navigator.deviceMemory) || 0;
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') || Number(navigator.maxTouchPoints || 0) > 1;
  const lowMemoryMobile = isMobile && (!memory || memory <= 4);
  const grid = lowMemoryMobile ? 22 : DEFAULT_GRID;
  const points = gridPoints(-0.87, 0.87, grid);
  const density = new Float32Array(points.length / 3);
  const colors = new Float32Array(points.length);
  const batch = lowMemoryMobile ? 256 : 768;
  for (let start = 0; start < density.length; start += batch) {
    const end = Math.min(density.length, start + batch);
    const pointBatch = points.subarray(start * 3, end * 3);
    const features = makeFeatures(triplane, pointBatch);
    const result = await decoder.run({
      [featureInput]: new ort.Tensor('float32', features, [end - start, 120]),
    });
    const d = result[densityOutput]?.data;
    const c = result[colorOutput]?.data;
    if (!d || d.length !== end - start || !c || c.length !== (end - start) * 3) {
      throw new Error('El decodificador devolvió datos 3D incompletos. Se detuvo la reconstrucción para evitar una malla dañada.');
    }
    density.set(d, start);
    colors.set(c, start * 3);
    if (start % (batch * 4) === 0) progress(onProgress, 'Calculando la superficie 3D… ' + Math.round(end / density.length * 100) + '%');
  }
  return extractSurface(points, density, colors, grid);
}

function makeRig(geometry) {
  const pos = geometry.attributes.position;
  const bounds = geometry.boundingBox || new THREE.Box3().setFromBufferAttribute(pos);
  const min = bounds.min, max = bounds.max;
  const h = Math.max(0.01, max.y - min.y);
  const cx = (min.x + max.x) * 0.5, cz = (min.z + max.z) * 0.5;
  const joint = {
    Hips:[cx,min.y+h*.52,cz], Spine:[cx,min.y+h*.62,cz], Chest:[cx,min.y+h*.74,cz],
    Neck:[cx,min.y+h*.85,cz], Head:[cx,min.y+h*.94,cz], Jaw:[cx,min.y+h*.875,cz+h*.055],
    LeftShoulder:[cx-h*.12,min.y+h*.80,cz], RightShoulder:[cx+h*.12,min.y+h*.80,cz],
    LeftArm:[cx-h*.22,min.y+h*.70,cz], RightArm:[cx+h*.22,min.y+h*.70,cz],
    LeftForeArm:[cx-h*.31,min.y+h*.55,cz], RightForeArm:[cx+h*.31,min.y+h*.55,cz],
    LeftHand:[cx-h*.37,min.y+h*.40,cz], RightHand:[cx+h*.37,min.y+h*.40,cz],
    LeftUpLeg:[cx-h*.08,min.y+h*.48,cz], RightUpLeg:[cx+h*.08,min.y+h*.48,cz],
    LeftLeg:[cx-h*.08,min.y+h*.25,cz], RightLeg:[cx+h*.08,min.y+h*.25,cz],
    LeftFoot:[cx-h*.09,min.y+h*.04,cz+h*.03], RightFoot:[cx+h*.09,min.y+h*.04,cz+h*.03],
  };
  const children = {
    Hips:['Spine','LeftUpLeg','RightUpLeg'], Spine:['Chest'], Chest:['Neck','LeftShoulder','RightShoulder'],
    Neck:['Head'], Head:['Jaw'], Jaw:[], LeftShoulder:['LeftArm'], LeftArm:['LeftForeArm'], LeftForeArm:['LeftHand'], LeftHand:[],
    RightShoulder:['RightArm'], RightArm:['RightForeArm'], RightForeArm:['RightHand'], RightHand:[],
    LeftUpLeg:['LeftLeg'], LeftLeg:['LeftFoot'], LeftFoot:[], RightUpLeg:['RightLeg'], RightLeg:['RightFoot'], RightFoot:[],
  };
  const bones = {};
  Object.keys(joint).forEach((name) => { bones[name] = new THREE.Bone(); bones[name].name = name; });
  for (const [parent, list] of Object.entries(children)) for (const child of list) {
    const a = joint[parent], b = joint[child];
    bones[child].position.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
    bones[parent].add(bones[child]);
  }
  bones.Hips.position.set(...joint.Hips);
  const boneList = Object.keys(joint).map((name) => bones[name]);
  // Cada tramo reparte la influencia entre el hueso padre y el hijo.
  // Antes todos los vértices de un antebrazo/pierna se asignaban solo al
  // hueso superior: el codo y la rodilla no podían doblarse correctamente.
  const segments = [];
  for (const [parent, list] of Object.entries(children)) {
    const a = joint[parent];
    for (const child of list.length ? list : [parent]) {
      const b = joint[child];
      segments.push({
        parentIndex: boneList.indexOf(bones[parent]),
        childIndex: boneList.indexOf(bones[child]),
        a, b,
      });
    }
  }
  const indices = new Uint16Array(pos.count * 4);
  const weights = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i += 1) {
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    const scores = new Float64Array(boneList.length);
    for (const segment of segments) {
      const abx = segment.b[0] - segment.a[0];
      const aby = segment.b[1] - segment.a[1];
      const abz = segment.b[2] - segment.a[2];
      const apx = px - segment.a[0], apy = py - segment.a[1], apz = pz - segment.a[2];
      const lengthSq = abx * abx + aby * aby + abz * abz;
      const t = lengthSq > 1e-10
        ? Math.max(0, Math.min(1, (apx * abx + apy * aby + apz * abz) / lengthSq))
        : 0;
      const dx = apx - abx * t, dy = apy - aby * t, dz = apz - abz * t;
      const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const influence = 1 / Math.pow(distance + 0.035, 2.1);
      scores[segment.parentIndex] += influence * (1 - t);
      scores[segment.childIndex] += influence * t;
    }
    let total = 0;
    for (let k = 0; k < 4; k += 1) {
      let bestIndex = 0, bestScore = -1;
      for (let j = 0; j < scores.length; j += 1) {
        if (scores[j] > bestScore) { bestScore = scores[j]; bestIndex = j; }
      }
      indices[i * 4 + k] = bestIndex;
      weights[i * 4 + k] = Math.max(0, bestScore);
      total += weights[i * 4 + k];
      scores[bestIndex] = -1;
    }
    if (total > 0) for (let k = 0; k < 4; k += 1) weights[i * 4 + k] /= total;
    else { indices[i * 4] = 0; weights[i * 4] = 1; }
  }
  geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(indices,4));
  geometry.setAttribute('skinWeight',new THREE.Float32BufferAttribute(weights,4));
  const skeleton = new THREE.Skeleton(boneList);
  const mesh = new THREE.SkinnedMesh(geometry,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.78,metalness:.02}));
  mesh.add(bones.Hips);
  mesh.bind(skeleton);
  mesh.normalizeSkinWeights();
  mesh.computeBoundingSphere();
  return { mesh, bones };
}

function makeClips(mesh) {
  const make = (name, specs, duration=1) => {
    const tracks=[];
    for(const [bone,axis,values] of specs) tracks.push(new THREE.NumberKeyframeTrack('.bones['+bone+'].rotation['+axis+']',[0,duration*.5,duration],values));
    return new THREE.AnimationClip(name,duration,tracks);
  };
  return [
    make('Idle',[['Spine','z',[0,.025,0]],['LeftArm','z',[0,.035,0]],['RightArm','z',[0,-.035,0]]],2),
    make('Talk',[['Spine','z',[0,.045,0]],['LeftArm','z',[0,.12,0]],['RightArm','z',[0,-.12,0]],['Neck','x',[0,-.035,0]],['Jaw','x',[0,.10,0]]],1),
    make('Walk',[['LeftUpLeg','x',[.42,-.42,.42]],['RightUpLeg','x',[-.42,.42,-.42]],['LeftArm','x',[-.28,.28,-.28]],['RightArm','x',[.28,-.28,.28]]],.8),
    make('Wave',[['RightArm','z',[-.75,-1.05,-.75]],['RightForeArm','z',[-.2,.25,-.2]]],.9),
    make('Point',[['RightArm','z',[-.45,-.25,-.45]],['RightForeArm','x',[0,-.2,0]]],.8),
    make('Turn',[['Spine','y',[0,.35,0]],['Neck','y',[0,.2,0]]],1),
    make('Surprise',[['Spine','x',[0,-.12,0]],['LeftArm','z',[0,.45,0]],['RightArm','z',[0,-.45,0]]],.7),
    make('Cry',[['Spine','x',[0,.09,0]],['Neck','x',[0,.14,0]],['LeftArm','z',[0,.18,0]],['RightArm','z',[0,-.18,0]]],1.2),
    make('Laugh',[['Spine','x',[0,-.08,0]],['Neck','x',[0,-.08,0]]],.8),
    make('Happy',[['Spine','x',[0,-.08,0]],['Neck','x',[0,-.08,0]],['LeftArm','z',[0,.42,0]],['RightArm','z',[0,-.42,0]]],1.1),
    make('Run',[['LeftUpLeg','x',[.72,-.72,.72]],['RightUpLeg','x',[-.72,.72,-.72]],['LeftArm','x',[-.48,.48,-.48]],['RightArm','x',[.48,-.48,.48]],['Spine','x',[0,-.06,0]]],.48),
    make('Sit',[['Spine','x',[-.08,-.18,-.08]],['LeftUpLeg','x',[0,1.05,1.05]],['RightUpLeg','x',[0,1.05,1.05]],['LeftLeg','x',[0,-1.0,-1.0]],['RightLeg','x',[0,-1.0,-1.0]]],1.1),
    make('Kneel',[['Spine','x',[0,.12,.12]],['LeftUpLeg','x',[0,.9,.9]],['RightUpLeg','x',[0,.9,.9]],['LeftLeg','x',[0,-1.2,-1.2]],['RightLeg','x',[0,-1.2,-1.2]]],1),
    make('Fall',[['Spine','z',[0,.55,1.0]],['Neck','z',[0,.25,.35]],['LeftArm','z',[0,.7,1.0]],['RightArm','z',[0,-.7,-1.0]]],.9),
    make('GetUp',[['Spine','z',[.7,.25,0]],['Neck','z',[.25,.08,0]],['LeftArm','z',[.5,.2,0]],['RightArm','z',[-.5,-.2,0]]],1.2),
    make('Phone',[['RightArm','z',[-.55,-.72,-.55]],['RightForeArm','z',[-.65,-.85,-.65]],['Neck','x',[0,-.12,0]]],1.4),
    make('Embrace',[['LeftArm','z',[.15,.85,.15]],['RightArm','z',[-.15,-.85,-.15]],['LeftForeArm','z',[0,.35,0]],['RightForeArm','z',[0,-.35,0]]],1.1),
    make('Reassure',[['RightArm','z',[-.15,-.55,-.15]],['RightForeArm','z',[0,.3,0]],['Spine','x',[0,-.04,0]]],1.3),
    make('Recoil',[['Spine','x',[0,-.22,0]],['Neck','x',[0,-.16,0]],['LeftArm','z',[0,.45,0]],['RightArm','z',[0,-.45,0]]],.8),
    make('Farewell',[['RightArm','z',[-.75,-1.0,-.75]],['RightForeArm','z',[-.15,.25,-.15]],['Spine','z',[0,.04,0]]],1.2),
    make('Sad',[['Spine','x',[0,.12,0]],['Neck','x',[0,.2,0]],['LeftArm','z',[0,.12,0]],['RightArm','z',[0,-.12,0]]],1.8),
    make('Angry',[['Spine','x',[0,-.12,0]],['LeftArm','z',[0,.38,0]],['RightArm','z',[0,-.38,0]],['LeftForeArm','z',[0,-.35,0]],['RightForeArm','z',[0,.35,0]]],.7),
  ];
}

export async function createPhotoRiggedCharacter(file, onProgress) {
  if (!file || !file.type.startsWith('image/')) throw new Error('Selecciona una fotografía válida.');
  if (!navigator.gpu) throw new Error('Este navegador no ofrece WebGPU. Abre la página en Chrome actualizado; este modelo 3D local no funciona en navegadores sin aceleración WebGPU.');
  progress(onProgress, 'Comprobando la GPU del dispositivo…');
  let adapter = null;
  try { adapter = await navigator.gpu.requestAdapter({ powerPreference: 'low-power' }); } catch {}
  if (!adapter) throw new Error('El navegador muestra WebGPU, pero no encontró una GPU compatible. No se ha enviado tu foto a ningún servidor. Prueba Chrome actualizado y cierra otras aplicaciones.');
  const memory = Number(navigator.deviceMemory) || 0;
  if (memory > 0 && memory <= 2) throw new Error('Este dispositivo informa 2 GB de RAM o menos. El modelo 3D necesita demasiada memoria y el navegador podría cerrarse. No se inició la descarga.');
  if (memory > 0 && memory <= 4) progress(onProgress, 'Modo móvil ligero: malla reducida para ahorrar memoria. La reconstrucción puede tardar.');
  const image = await new Promise((resolve,reject)=>{
    const objectUrl=URL.createObjectURL(file);
    const img=new Image();
    img.onload=()=>{URL.revokeObjectURL(objectUrl);resolve(img);};
    img.onerror=()=>{URL.revokeObjectURL(objectUrl);reject(new Error('No se pudo abrir la fotografía.'));};
    img.src=objectUrl;
  });
  const prepared = await foregroundImage(image,onProgress);
  const geometry = await inferGeometry(prepared,onProgress);
  progress(onProgress,'Creando esqueleto y pesos de movimiento…');
  const rig = makeRig(geometry);
  const clips = makeClips(rig.mesh);
  progress(onProgress,'Personaje 3D reconstruido y riggeado.');
  return { ...rig, clips };
}

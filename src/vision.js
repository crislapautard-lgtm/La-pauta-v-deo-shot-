// Modelos ligeros de MediaPipe que corren en el navegador (WebAssembly), con los archivos
// empaquetados en el propio sitio: ninguna foto sale de tu computadora.
//   · Pose lite (33 puntos del cuerpo)  · Face Landmarker (478 puntos)  · Selfie Segmenter (silueta)
import * as mp from '@mediapipe/tasks-vision';

export async function loadVision() {
  const assets = `${import.meta.env.BASE_URL}models/`;
  const files = await mp.FilesetResolver.forVisionTasks(`${import.meta.env.BASE_URL}mediapipe/wasm`);
  const [face, pose, segmenter] = await Promise.all([
    mp.FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: `${assets}face_landmarker.task` }, runningMode: 'IMAGE', numFaces: 1 }),
    mp.PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: `${assets}pose_landmarker_lite.task` }, runningMode: 'IMAGE', numPoses: 1 }),
    mp.ImageSegmenter.createFromOptions(files, { baseOptions: { modelAssetPath: `${assets}selfie_segmenter.tflite` }, runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true }),
  ]);
  return { face, pose, segmenter };
}

function sample(mask, x, y) {
  const px = Math.min(mask.width - 1, Math.max(0, Math.round(x * mask.width)));
  const py = Math.min(mask.height - 1, Math.max(0, Math.round(y * mask.height)));
  return mask.data[py * mask.width + px];
}

// Elige la máscara que representa a la persona (y la invierte si el modelo devuelve el fondo).
function pickPersonMask(result, pose) {
  const candidates = (result.confidenceMasks || []).map((m) => ({ data: m.getAsFloat32Array().slice(), width: m.width, height: m.height }));
  (result.confidenceMasks || []).forEach((m) => m.close?.());
  if (!candidates.length) return null;
  const torso = pose ? { x: (pose[11].x + pose[12].x + pose[23].x + pose[24].x) / 4, y: (pose[11].y + pose[12].y + pose[23].y + pose[24].y) / 4 } : { x: 0.5, y: 0.5 };
  let best = null;
  for (const mask of candidates) {
    const corners = (sample(mask, 0.02, 0.02) + sample(mask, 0.98, 0.02) + sample(mask, 0.02, 0.98) + sample(mask, 0.98, 0.98)) / 4;
    const contrast = sample(mask, torso.x, torso.y) - corners;
    if (!best || Math.abs(contrast) > Math.abs(best.contrast)) best = { mask, contrast };
  }
  if (best.contrast < 0) for (let i = 0; i < best.mask.data.length; i += 1) best.mask.data[i] = 1 - best.mask.data[i];
  return best.mask;
}

// Analiza una foto y devuelve pose, cara (si hay) y silueta. Para ahorrar memoria en equipos
// modestos, la foto se reduce a 1024 px antes de pasarla a los modelos.
export function detectCharacter(vision, image) {
  const iw = image.naturalWidth || image.width, ih = image.naturalHeight || image.height;
  const k = Math.min(1, 1024 / Math.max(iw, ih));
  const canvas = document.createElement('canvas'); canvas.width = Math.round(iw * k); canvas.height = Math.round(ih * k);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  const pose = vision.pose.detect(canvas).landmarks?.[0] || null;
  const face = vision.face.detect(canvas).faceLandmarks?.[0] || null;
  let mask = null;
  try { mask = pickPersonMask(vision.segmenter.segment(canvas), pose); }
  catch (error) { console.warn('No se pudo separar el fondo del personaje:', error); }
  return { pose, face, mask };
}

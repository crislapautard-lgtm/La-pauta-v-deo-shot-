/** Perfil prudente para Android de gama de entrada. deviceMemory es una estimación del navegador. */
export function getMobileRuntimeProfile(environment = {}) {
  const nav = environment.navigator || (typeof navigator !== 'undefined' ? navigator : {});
  const userAgent = String(nav.userAgent || '');
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent) || Number(nav.maxTouchPoints || 0) > 1;
  const memory = Number(nav.deviceMemory) || 0;
  const cores = Number(nav.hardwareConcurrency) || 0;
  const constrained = isMobile && (memory === 0 || memory <= 4 || (cores > 0 && cores <= 4));
  if (constrained) return {
    isConstrainedMobile: true,
    label: 'Android ligero (3–4 GB estimados)',
    description: 'Render reducido para cuidar memoria, temperatura y batería.',
    verticalSize: [480, 854], horizontalSize: [854, 480],
    frameRate: 20, pixelRatio: 0.75, videoBitsPerSecond: 1600000,
    maxModelBytes: 20 * 1024 * 1024, estimatedDeviceMemory: memory || null,
  };
  return {
    isConstrainedMobile: false,
    label: isMobile ? 'móvil estándar' : 'equipo de escritorio',
    description: 'Se utiliza la resolución normal de la aplicación.',
    verticalSize: [720, 1280], horizontalSize: [1280, 720],
    frameRate: 30, pixelRatio: 1, videoBitsPerSecond: 4500000,
    maxModelBytes: 100 * 1024 * 1024, estimatedDeviceMemory: memory || null,
  };
}

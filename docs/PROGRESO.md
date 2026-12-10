# Progreso — La Pauta VideoShot

## Rama de trabajo
- Rama: `fix/escenario-fruti-novela`
- Base: `main`
- `main` no se modifica y no se hará merge sin autorización.

## Auditoría inicial (2026-12-10)

### Verificado en el código de la rama
- `src/rigged-stage.js` crea un renderer Three.js con `alpha: true`, limpia con alpha 0 y no añade pared ni suelo opacos.
- `src/App.jsx` todavía contiene un `drawSceneBackdrop()` local; no importa `src/fruti-backdrop.js`.
- El fondo actual es un paisaje Canvas 2D básico con cielo, colinas, árboles, sol, nubes, frutas pequeñas y flores.
- La vista previa y la grabación usan la misma función `drawShot()` y el mismo canvas de composición.
- `src/procedural-character.js` construye un humanoide procedural articulado a partir de geometría Three.js; la foto solo aporta referencias aproximadas de color y proporciones, no una reconstrucción facial fiel.
- `src/scene-director.js`, `src/acting-engine.js` y `src/mobile-runtime.js` están presentes.
- La generación de voz carga Puter.js y envía el texto de diálogo para síntesis; el código no sube la fotografía del personaje a ese servicio.
- La exportación usa MediaRecorder y selecciona MP4 solo si el navegador declara soporte; si no, usa WebM.

### No encontrado / no demostrado
- El commit abreviado `2112e2a` no aparece en la búsqueda de commits del repositorio.
- `src/fruti-backdrop.js` y `docs/PROGRESO.md` no existían en `main` al iniciar esta rama.
- No hay evidencia todavía de un MP4 real inspeccionado, de una captura real de la vista previa ni de audio sincronizado comprobado.
- En el PR #7, GitHub Actions completó `npm install`, `npm test` y `npm run build` correctamente en el commit `1a405933fff6d29d06d152af478d8268c0529742`.
- Tras corregir el workflow de Pages, el commit `075255f40ab6d0db221eae9a19c759c1873214d9` volvió a completar instalación, pruebas y build; el job `deploy` quedó correctamente omitido en el PR.
- El workflow `3D character validation` del commit `2b499044d07c50b2ee1d10b5c8afd49fc5535543` terminó con éxito, incluido el artefacto de build.

## Fase 1b — Verificación visual real (2026-12-10)

### Paso 1 — Preparar
- [x] Se añadió `fix/escenario-fruti-novela` al trigger `push` de `.github/workflows/body-rig-validation.yml`.
- [x] `npm install`, `npm test` y `npm run build` terminaron correctamente en GitHub Actions (run 48670851401).
- [x] La instalación, las pruebas unitarias y el build volvieron a pasar en el run visual 48671396252.

### Paso 2 — Chromium y WebGL real
- [x] Se extrajo el fondo existente de `App.jsx` a `src/fruti-backdrop.js`; App.jsx importa el mismo módulo.
- [x] `tests/visual/render-personaje.spec.mjs` crea un renderer Three.js real a 540×960, dos personajes procedurales con semillas 11 y 29, fondo Canvas 2D y composición con `drawImage`.
- [x] Chromium headless ejecutó WebGL por software (SwiftShader); no se usaron mocks del renderizador.
- [x] La prueba pasó las comprobaciones de oscuridad, cielo azul, diferencia frente al fondo puro, saturación y cambio de acción.
- [x] Se guardaron dos fotogramas de vista previa.

**Números medidos en el run 48671396252 (antes de corregir el encuadre):**

| Métrica | Vista previa TALK | Vista previa WALK/POINT |
|---|---:|---:|
| Píxeles oscuros (r+g+b<150) | 7.224 / 518.400 (1,394 %) | 6.574 / 518.400 (1,268 %) |
| Media de esquina superior (R,G,B) | (81,2; 187,0; 240,8) | (81,2; 187,0; 240,8) |
| Azul dominante | Sí | Sí |
| Diferencia central contra fondo | 34,642 % | 34,402 % |
| Saturación HSV media de píxeles cambiados | 0,552 | 0,536 |

- Diferencia entre fotograma TALK y WALK/POINT: 13,554 % de píxeles distintos.

### Paso 3 — Grabación real
- [x] Se grabaron 3,14 segundos con `canvas.captureStream(30)`, `MediaRecorder` y una pista de audio sintético de 440 Hz procedente de AudioContext.
- [x] El archivo contiene una pista de vídeo y una pista de audio, confirmadas con ffprobe.
- [x] Se decodificaron tres fotogramas del archivo grabado (inicio, medio y final) y pasaron las comprobaciones de píxeles.

| Fotograma grabado | Oscuros | Diferencia central | Saturación HSV |
|---|---:|---:|---:|
| Inicio | 1,296 % | 34,311 % | 0,541 |
| Medio | 1,408 % | 29,253 % | 0,538 |
| Final | 1,321 % | 27,375 % | 0,541 |

- Formato real: contenedor **MP4** (`video/mp4;codecs=vp9,opus`), vídeo VP9 y audio Opus; duración ffprobe 3,140458 s; tamaño 268.287 bytes. No es H.264/AAC.
- El tono sintético prueba la pista de audio y la sincronización de captura básica; no valida Puter.js ni voces de diálogo.

### Revisión visual humana — problemas encontrados
- El fondo sí aparece: cielo azul, sol, nubes, árboles, colinas y flores. La paleta es luminosa, aunque el paisaje es todavía sencillo y plano.
- Los dos modelos sí son geometría 3D y se ven completos en la captura inicial de vista previa.
- **Problema real:** al revisar los fotogramas grabados, el personaje de la derecha queda parcialmente cortado por el borde derecho. Las comprobaciones de píxeles iniciales no detectaban ese recorte.
- Los cuerpos son humanoides genéricos de estilo cápsula: torsos ovalados grandes, manos y pies toscos. No son personajes frutales ni una reconstrucción fiel de las fotos.
- Esta prueba no comprueba subtítulos karaoke ni voces reales de Puter.js.

### Corrección posterior al hallazgo de recorte
- [x] En `src/rigged-stage.js`, el encuadre de planos con varios actores ahora centra el conjunto y aumenta la distancia de cámara según la separación entre ellos.
- [x] La prueba añade un conteo de píxeles de personaje en los bordes para detectar recortes.
- [ ] Pendiente volver a ejecutar Chromium y revisar los nuevos fotogramas con esta corrección.

### Paso 4 — GitHub Actions
- [x] El workflow instala Chromium con `npx playwright install --with-deps chromium` y ffmpeg.
- [x] Ejecuta `npm run test:visual`; las aserciones hacen fallar el job si no se cumplen los umbrales.
- [x] Sube capturas, vídeo y JSON de métricas como artefacto.

Artefactos del run 48671396252:
- [Pruebas visuales, tres fotogramas grabados, capturas de vista previa, vídeo MP4 y reporte JSON](https://github.com/crislapautard-lgtm/La-pauta-v-deo-shot-/actions/runs/48671396252/artifacts/16466023913)
- [Build de Vite](https://github.com/crislapautard-lgtm/La-pauta-v-deo-shot-/actions/runs/48671396252/artifacts/16467800942)

**Estado de Fase 1b: parcialmente verificada; todavía NO aprobada.** La prueba WebGL/MediaRecorder pasó, pero el recorte descubierto exige una nueva ejecución y revisión visual.
## Fase 1 — Verificación
**Estado: en curso; no aprobada.**

- [x] Instalar dependencias en GitHub Actions.
- [x] Ejecutar `npm test` en GitHub Actions.
- [x] Ejecutar `npm run build` en GitHub Actions.
- [x] Corregir el workflow para que el job de despliegue de Pages no se ejecute desde un PR.
- [ ] Generar un vídeo de ejemplo y extraer fotogramas de la vista previa y del archivo exportado.
- [ ] Verificar fondo, personajes, subtítulos y audio en el resultado real.
- [ ] Añadir prueba de navegador/canvas que compruebe por píxeles que no existe un fondo oscuro vacío.
- [ ] Ejecutar `.github/workflows/body-rig-validation.yml` en esta rama.

## Siguiente paso
Completar render WebGL real en Chromium, comprobar píxeles y grabar/inspeccionar un archivo de vídeo con pista de audio.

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
- [x] Instalación, pruebas unitarias y build también pasaron en el run visual 48671733066.

### Paso 2 — Chromium y WebGL real
- [x] El fondo existente se extrajo de `App.jsx` a `src/fruti-backdrop.js`; App.jsx importa el mismo módulo.
- [x] `tests/visual/render-personaje.spec.mjs` crea un renderer Three.js real a 540×960, dos personajes procedurales con semillas 11 y 29, fondo Canvas 2D y composición con `drawImage`.
- [x] Chromium headless ejecutó WebGL por software (SwiftShader); no se usaron mocks del renderizador.
- [x] Las comprobaciones de oscuridad, cielo azul, diferencia frente al fondo puro, saturación, cambio de acción y recorte en los bordes pasaron.
- [x] Se guardaron capturas de vista previa y fotogramas del vídeo grabado.

**Números medidos en el run 48671733066:**

| Métrica | Vista previa TALK | Vista previa WALK/POINT |
|---|---:|---:|
| Píxeles oscuros (r+g+b<150) | 7.082 / 518.400 (1,366 %) | 6.315 / 518.400 (1,218 %) |
| Media de esquina superior (R,G,B) | (81,2; 187,0; 240,8) | (81,2; 187,0; 240,8) |
| Azul dominante | Sí | Sí |
| Diferencia central contra fondo | 34,398 % | 34,279 % |
| Saturación HSV media de píxeles cambiados | 0,554 | 0,540 |
| Píxeles de personaje en franjas de borde | 0 | 0 |

- Diferencia entre fotograma TALK y WALK/POINT: 12,478 % de píxeles distintos.

### Paso 3 — Grabación real
- [x] Se grabaron 3,14 segundos con `canvas.captureStream(30)`, `MediaRecorder` y una pista de audio sintético de 440 Hz procedente de AudioContext.
- [x] ffprobe confirmó una pista de vídeo y una pista de audio.
- [x] Se decodificaron tres fotogramas del archivo grabado (inicio, medio y final); todos pasaron las comprobaciones de píxeles y el control de recorte.

| Fotograma grabado | Oscuros | Diferencia central | Saturación HSV | Píxeles de borde |
|---|---:|---:|---:|---:|
| Inicio | 1,258 % | 34,218 % | 0,546 | 0 |
| Medio | 1,114 % | 31,635 % | 0,549 | 0 |
| Final | 1,096 % | 29,224 % | 0,559 | 0 |

- Formato real: contenedor **MP4** (`video/mp4;codecs=vp9,opus`), vídeo VP9 y audio Opus; duración ffprobe 3,140458 s; tamaño 284.216 bytes. No es H.264/AAC.
- El tono sintético prueba que el archivo contiene audio; no valida Puter.js ni voces de diálogo.

### Revisión visual humana
- El fondo sí aparece: cielo azul, sol, nubes, árboles, colinas y flores. Es luminoso, pero todavía sencillo y plano; no tiene acabado cinematográfico complejo.
- Los dos modelos sí son geometría 3D procedural, con cuerpo completo visible en vista previa y en los tres fotogramas grabados.
- La primera prueba visual (run 48671396252) reveló que el personaje derecho se cortaba en el borde. Se corrigió el encuadre de planos dobles en `src/rigged-stage.js`: ahora centra el conjunto y ajusta la distancia de cámara según la separación. La nueva prueba confirmó cero píxeles de personaje en las franjas de borde.
- La forma de los personajes sigue siendo muy simplificada: humanoides genéricos con torsos ovalados/capsulares grandes, manos y pies toscos. No son personajes frutales ni reconstrucciones fieles de fotografías.
- Esta prueba no comprueba subtítulos karaoke ni voces reales de Puter.js.

### Paso 4 — GitHub Actions
- [x] El workflow instala Chromium con `npx playwright install --with-deps chromium` y ffmpeg.
- [x] Ejecuta `npm run test:visual`; las aserciones hacen fallar el job si no se cumplen los umbrales.
- [x] Sube capturas, vídeo y JSON de métricas como artefacto.

Artefactos del run 48671733066:
- [Pruebas visuales, tres fotogramas grabados, capturas de vista previa, vídeo MP4 y reporte JSON](https://github.com/crislapautard-lgtm/La-pauta-v-deo-shot-/actions/runs/48671733066/artifacts/16468280410)
- [Build de Vite](https://github.com/crislapautard-lgtm/La-pauta-v-deo-shot-/actions/runs/48671733066/artifacts/16467424506)

**Estado de Fase 1b: prueba visual técnica aprobada en el montaje de prueba.** No se declara arreglado el vídeo final de la aplicación: falta comprobar el flujo completo con un guion real, subtítulos karaoke y voces Puter.js. La Fase 2 sigue sin empezar.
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

## Incidencia de exportación — sincronización de captura (2026-12-10)

- El run `48680948129` confirmó que la prueba WebGL aislada grabó audio/vídeo durante 3,14 s, pero la prueba integral produjo una pista de vídeo de solo 2,11 s frente a una escena esperada de aproximadamente 10,6 s.
- Causa operativa observada: el render WebGL por software no sostiene los 20–30 FPS solicitados por `canvas.captureStream()`; el flujo de vídeo queda con una cadencia de fotogramas demasiado alta para la cantidad real de cuadros que puede entregar el render.
- Mitigación aplicada en `src/mobile-runtime.js`: limitar temporalmente la cadencia de captura a 6 FPS para que el tiempo de los cuadros exportados no se comprima respecto al reloj de la escena.
- **Límite explícito:** esta mitigación prioriza duración/sincronía y compatibilidad en dispositivos modestos; no satisface todavía el objetivo de 24 FPS fluidos. La calidad temporal debe mejorarse posteriormente con una composición desacoplada del render 3D (fotogramas 2D duplicados/interpolados) y volver a medirse en un dispositivo real.
- Estado: corrección subida a la rama; pendiente de nueva ejecución E2E. No se declara aprobada la Fase 1c hasta que ffprobe confirme duración de vídeo/audio dentro de 0,6 s y se revisen los seis fotogramas exportados.


## Corrección de timestamps de exportación — 2026-12-11

- El run de Actions `48686340317` confirmó que `npm test`, `npm run build` y la prueba WebGL/MediaRecorder aislada pasan, pero la prueba E2E de la aplicación completa falla: la pista de vídeo mide **4,126 s** frente a una escena esperada de más de **10,5 s**.
- La causa inmediata está en la captura manual `captureStream(0) + requestFrame()`: el navegador asigna timestamps según la cadencia declarada de 24 FPS, aunque el hilo principal solo alcanza a solicitar muchos menos cuadros. El resultado comprime el tiempo del vídeo.
- Se eliminó la captura manual y se volvió a `canvas.captureStream(frameRate)`, dejando que el navegador genere los timestamps de captura.
- Se ajustó la frecuencia máxima a **6 FPS en móviles restringidos** y **8 FPS en escritorio**. Es una solución de compatibilidad y sincronización; no equivale a 24 FPS fluidos.
- Las pruebas unitarias ahora verifican ambos perfiles.
- **Pendiente:** ejecutar Actions con este cambio y exigir que ffprobe confirme que vídeo, audio y contenedor duren dentro de 0,6 s del tiempo calculado del guion. No declarar aprobada la Fase 1c hasta que pase esa prueba y se revisen los seis fotogramas exportados.


## Segundo ajuste de timestamps — 2026-12-11

- El run `48689939777` volvió a fallar en la exportación integral: build, pruebas unitarias y WebGL aislado pasaron, pero la pista de vídeo quedó en **2,84 s** para una escena superior a **10,5 s**.
- El flujo de captura automática por FPS fijo no resolvió el problema en el render WebGL lento.
- Nuevo cambio en `src/App.jsx`: usar `canvas.captureStream(0)` y solicitar exactamente un fotograma después de cada render completado mediante `CanvasCaptureMediaStreamTrack.requestFrame()`. Esto evita solicitar cuadros en ráfagas por temporizadores y busca conservar el tiempo real entre renders.
- Si el navegador no soporta `requestFrame()`, se mantiene la captura automática como compatibilidad.
- **Pendiente de validación:** Actions debe confirmar duración de vídeo/audio dentro de 0,6 s y generar los seis fotogramas de inspección. No declarar lista la exportación hasta ese resultado.


## Captura desacoplada del render WebGL — 2026-12-11

- La validación `48701168505` confirmó que el parche de captura bajo demanda no bastó: build, pruebas unitarias y prueba WebGL aislada pasaron; E2E integral falló porque la pista de vídeo duró 2,106 s frente a una escena/audio de más de 10,5 s.
- Diagnóstico: solicitar un cuadro únicamente al terminar cada render ata la cadencia/timestamps del vídeo a la velocidad variable del WebGL.
- Cambio: la pista manual ahora solicita cuadros con un temporizador estable a la frecuencia del perfil del dispositivo, mientras el render actualiza el canvas cuando puede. Si el móvil renderiza lento, se conserva el último cuadro en vez de comprimir el tiempo total.
- El temporizador se detiene antes de cerrar MediaRecorder y también en el manejo de errores.
- Pendiente: E2E debe comprobar pista de vídeo/audio y duración final dentro de 0,6 s; inspección de fotogramas sigue siendo requisito independiente.


## Resultado de validación y auditoría estética — 2026-12-11

- El run de Actions `48768568686` terminó en **failure**. `npm install`, `npm test`, `npm run build` y la prueba aislada de WebGL/MediaRecorder pasaron; la prueba E2E de la aplicación real falló.
- ffprobe midió una pista de vídeo de **1,950067 s**, cuando el guion/audio de prueba requiere más de **10,5 s**. Las tres pruebas negativas (guion vacío, foto ausente y archivo que no es imagen) sí pasaron.
- La prueba visual aislada produjo un MP4 de 3,14 s con pistas VP9 y Opus, pero no sustituye la prueba E2E ni demuestra sincronía de la aplicación completa.
- Se descargó e inspeccionó el artefacto `16514326654`. La captura real confirma que la composición sigue siendo demasiado básica para el objetivo: personajes humanoides genéricos con cabezas humanas, cuerpos cápsula y ropa lisa; el huerto es plano, con árboles esquemáticos y cielo azul uniforme. **No alcanza el estilo fruti-novela de referencia ni puede calificarse todavía como agradable/acabado.**
- Las métricas actuales solo detectan colores, diferencia de píxeles y existencia de pistas; no miden calidad artística, semejanza con la referencia ni naturalidad de la actuación. No deben usarse como aprobación estética.
- Próximas correcciones obligatorias antes de aprobar: (1) desacoplar de verdad la duración/timestamps del vídeo del render WebGL lento; (2) rediseñar los personajes para que tengan identidad frutal y siluetas/vestuario más elaborados, sin pegar recortes de fotos; (3) dar profundidad cinematográfica al huerto con filas de árboles, follaje y fruta reconocible, luz cálida, desenfoque y suelo con perspectiva; (4) revisar fotogramas reales exportados, no solo el test visual aislado.
- **Estado de Fase 1c: NO aprobada.** Fase 2/3/5 no se declara completada ni se presenta la página como lista para generar vídeos finales.


## Criterio creativo actualizado — estilo propio y vídeos publicables (2026-12-11)

La referencia de vídeo compartida por el usuario es una guía de movimiento y actuación, no una plantilla estética que deba copiarse. La aplicación debe desarrollar una identidad visual 3D propia.

### Objetivo de producto
- Generar vídeos sencillos, atractivos y pegajosos, con acabado suficientemente cuidado para compartirlos con público en redes sociales.
- No se exige replicar exactamente las fruti-novelas de referencia ni su diseño de personajes, paleta o escenario.
- Sí se toma como referencia la intención de movimiento: diálogo corporal, gestos legibles, parpadeo, movimiento de cabeza, acciones con propósito y cambios de posición entre tomas.
- Cada toma debe responder al guion y a la emoción de la escena; evitar poses y movimientos idénticos repetidos.
- Priorizar personajes reconocibles, composición limpia, buena iluminación, escenarios agradables, ritmo visual y subtítulos legibles sobre complejidad técnica innecesaria.
- Mantener el render ligero y adaptable a móviles modestos. No depender de servicios de generación de vídeo de pago ni de GPU.

### Aceptación visual
La revisión debe responder: «¿Se ve como un vídeo 3D sencillo pero atractivo que alguien compartiría?» y no «¿Copia exactamente la referencia?». Se debe inspeccionar el vídeo exportado completo y comprobar continuidad, legibilidad, encuadre, movimiento y acabado general. La aprobación técnica de build/exportación no sustituye esta revisión.


## Primera mejora de acabado visual propio — 2026-12-11

- Se añadieron detalles de vestuario por capas al personaje procedural (solapas, corbata, botones y mechones de cabello) para alejarlo de la silueta de cápsula lisa sin aumentar dependencias ni descargar modelos grandes.
- Se enriqueció el fondo 2D con sendero en perspectiva, líneas de profundidad, brillos ambientales, follaje desenfocado en los bordes, luz cálida y viñeta suave. El centro queda despejado para la actuación.
- Estas mejoras son una primera iteración estética, no una aprobación visual. Hay que inspeccionar fotogramas reales y ajustar si los detalles tapan el cuerpo, generan artefactos o no se perciben en móvil.
- Mantener la dirección creativa original: vídeo 3D sencillo, atractivo y compartible, con identidad propia; el vídeo de referencia orienta el movimiento, no exige copiar su estilo.
- Siguiente validación: unit tests, build, WebGL y E2E de exportación con duración y pistas de audio/vídeo; después revisar fotogramas de inicio, mitad y final.


## Cambio de dirección aprobado — motor 2D articulado (2026-12-11)

El usuario aprobó sustituir el render 3D pesado por una estética 2D articulada para priorizar compatibilidad con móviles modestos y vídeos sencillos, atractivos y publicables. La referencia visual sirve como orientación de acabado y actuación, no para copiar personajes ajenos.

### Implementación inicial en rama aislada
- Rama nueva: `feature/2d-articulated-puppets`, creada desde `fix/escenario-fruti-novela`. No se modifica `main` ni se integra ningún PR.
- Se añadió `src/puppet-2d.js`: render Canvas 2D, cuerpo dibujado por piezas, brazos y piernas con oscilación, respiración, inclinación, parpadeo y boca animada durante el diálogo.
- La fotografía se procesa en el navegador y se usa como referencia visual recortada para la cabeza; el resto del cuerpo es ilustración generada por el motor. No es reconstrucción automática perfecta ni rigging de la fotografía original.
- `src/App.jsx` ahora crea el escenario 2D para la composición principal. Se conservan guion, director de escenas, síntesis de voz Puter.js, subtítulos karaoke y MediaRecorder.
- Se añadió `tests/visual/puppet-2d.spec.mjs` para comprobar que aparecen dos personajes, que caminar cambia la pose y que no se recortan en los bordes.
- El workflow de Actions se habilitó para esta rama.

### Pendiente de validar
- Build, pruebas unitarias, pruebas visuales y E2E de la aplicación real.
- Inspeccionar fotogramas exportados para comprobar que el estilo 2D resulta agradable y que la foto queda bien integrada en la cabeza.
- Confirmar duración y presencia de pistas de audio/vídeo con el flujo integral. La prueba E2E usa una voz WAV sintética simulada; no valida el servicio real de Puter.js.
- Comprobar que los movimientos y expresiones cambian con cada TOMA y no se repiten mecánicamente.
- No presentar la aplicación como terminada hasta que Actions y la revisión visual lo confirmen.


### Evidencia integral del motor 2D (CI, 2026-12-11)
La ejecución de Actions `48787802602` terminó en verde con el motor 2D y exportación integral:
- Unit tests y build Vite: correctos.
- Prueba visual del personaje 2D y MediaRecorder: correcta.
- E2E sobre build de producción: correcto; dos personajes, dos TOMAS, sin errores de página ni consola.
- Archivo exportado: WebM, VP9 + Opus, 720×1280, 11.017 s frente a 11.100 s esperados (diferencia 0.083 s), con pistas de vídeo y audio.
- FFprobe decodificó 70 fotogramas de vídeo; el director/render actualizó 72 veces durante el guion.
- Se verificaron gestos en diálogo (diferencia central 0.0130), caminata en la segunda toma (0.1624), cambios entre tomas (0.2778) y subtítulos karaoke en los puntos con diálogo activo.
- Fotos sintéticas del test se mantuvieron locales; Puter.js fue simulado con WAV de prueba. La voz real de Puter no se validó.
- El perfil del dispositivo real Android del usuario no se pudo probar desde CI; el modo móvil reducido apunta a 480×854 y 6 FPS.

### Última iteración
- Fondos cacheados una vez por toma; personajes redibujados en cada tick de grabación.
- Temporizador de render sincronizado con el perfil de captura; canvas fijado al viewport durante la exportación para evitar suspensión de captura fuera de pantalla.
- El test verifica duración por timestamps de paquetes, no por `stream.duration` (que puede venir vacío en WebM).
- La rama `feature/2d-articulated-puppets` mantiene aislados los cambios. `main` no se modificó ni se fusionó.

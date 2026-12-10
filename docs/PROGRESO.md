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
- [x] `npm install`: correcto en GitHub Actions, ejecución 48670851401.
- [x] `npm test`: correcto en GitHub Actions, ejecución 48670851401.
- [x] `npm run build`: correcto en GitHub Actions, ejecución 48670851401.
- Resultado del job `validate`: `success`; artefacto de build subido.

### Paso 2 — Chromium con dos personajes
- [ ] Pendiente implementar y ejecutar render WebGL real con dos personajes procedurales.

### Paso 3 — Grabación
- [ ] Pendiente grabar MediaRecorder con pista sintética y analizar el archivo real.

### Paso 4 — Actions
- [x] El workflow de validación incluye push en la rama de trabajo.
- [ ] Pendiente añadir Playwright/Chromium y subir capturas/grabación como artefactos.

### Paso 5 — Informe
- [ ] Pendiente: no hay todavía números de píxeles ni formato real de vídeo.

**Estado de Fase 1b: en curso; no aprobada.**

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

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
- El workflow `3D character validation` del commit más reciente ejecutó instalación, pruebas y build correctamente; el paso final de subir el artefacto estaba terminando al actualizar este documento.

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
Añadir la prueba de composición en navegador y conseguir fotogramas reales de una vista previa y un MP4 con voz antes de dar por aprobada la Fase 1.

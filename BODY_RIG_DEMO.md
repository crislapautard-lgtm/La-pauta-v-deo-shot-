# Rig articulado: demostración y límites de esta etapa

La etapa usa MediaPipe Pose Landmarker local para tomar las coordenadas normalizadas de hombros, codos, muñecas, caderas, rodillas y tobillos. `createBodyRig` extrae capas de la foto con máscaras de forma articulada y segmentación; `drawBodyRig` transforma cada capa alrededor de sus articulaciones y aplica una mezcla angular suave al cambiar de acción. La animación es una marioneta 2D por piezas, no una reconstrucción 3D ni una generación de píxeles ocultos.

Para una primera prueba visual en la aplicación, carga una foto frontal de cuerpo entero donde brazos y piernas no estén ocultos, incluye en el guion una indicación como `[ACCIÓN: saluda]`, `[ACCIÓN: caminar]`, `[ACCIÓN: señala]` o `[ACCIÓN: girar]`, y genera el video. Las indicaciones `sentarse` y `levantarse` activan poses/ciclos básicos, no reconstruyen una silla ni crean geometría que no esté en la fotografía. La boca sigue dependiendo de landmarks faciales y la señal de energía del audio.

Pruebas automatizadas:

```bash
npm test
npm run build
```

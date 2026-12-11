# Hoja de ruta del generador propio de La Pauta VideoShot

Este documento define la arquitectura para completar la producción sin trasladar modelos pesados al teléfono y sin depender de servicios comerciales externos.

## Reglas de arquitectura

- El navegador móvil es solo cliente: carga guion y fotos, muestra el plan, reproduce el resultado y descarga el vídeo.
- La generación de imágenes, la síntesis de voz y el render de escenas complejas deben ejecutarse en un servidor controlado por el proyecto.
- No se deben descargar modelos grandes en Android de gama baja ni activar TripoSR/WebGPU en el flujo normal de generación.
- No se afirmará que una función neuronal está lista hasta que exista un modelo desplegado, una ruta de inferencia funcional y una prueba de extremo a extremo.
- Preferir modelos de código abierto autoalojados y licencias compatibles. "Código abierto" no significa que la inferencia sea gratis: el servidor y su cómputo tienen coste.

## Pipeline de producción objetivo

1. **Director de guion** — analizar tomas, personajes, continuidad, emociones, acciones y encuadres. La primera versión local por reglas ya está integrada; debe evolucionar con pruebas de historias completas.
2. **Diseñador visual** — generar una caricatura 2D consistente por personaje a partir de una foto de referencia y conservar una ficha visual por personaje.
3. **Animador** — rig 2D con poses, caminata, gestos, reacciones, expresiones y visemas sincronizados con el audio.
4. **Director de voz** — voz separada por personaje, idioma/acento y parámetros estables; sin narrador ni voz en off.
5. **Editor** — montar escenas, fondos, transiciones, diálogos, subtítulos karaoke y mezcla de audio; exportar MP4 cuando el codificador del servidor esté disponible.
6. **Entrega móvil** — API de trabajos asíncronos, progreso, reintentos, límites de tamaño y vídeo comprimido para Android de entrada.

## Contrato mínimo del servidor (pendiente de implementar)

- `POST /api/jobs`: recibe guion estructurado y referencias de personajes; responde con `jobId`.
- `GET /api/jobs/:jobId`: estado, fase, progreso y errores.
- `GET /api/jobs/:jobId/result`: metadatos y URL temporal del vídeo terminado.
- El servidor valida formato, duración, cantidad de tomas, tamaño de archivos y nombres de personajes.
- Los trabajos se procesan fuera del hilo principal del navegador; el teléfono nunca ejecuta el modelo generativo.
- El servidor debe permitir seleccionar voz por personaje y entregar pistas de audio alineadas por frase o fonema para el animador.

## Dependencias técnicas que faltan

- Elegir un modelo de generación de imágenes 2D que pueda ejecutarse en el hardware real disponible.
- Disponer de un servidor con CPU/GPU suficiente o una máquina propia; GitHub Pages no ejecuta inferencia neuronal.
- Desplegar TTS autoalojado y confirmar licencia, voces españolas y calidad.
- Implementar alineación temporal audio-fonema; el visema actual estimado a partir del texto no es sincronización fonética real.
- Implementar render de servidor y exportación MP4 con audio integrado.
- Probar carga, memoria, tiempos y reproducción en Android de gama baja.

## Estado honesto

La Directora local, el rig 2D, las voces actuales mediante Puter.js y la grabación de navegador existen en el proyecto con distintos niveles de validación. El generador neuronal propio, TTS autoalojado, alineación fonética real y render de servidor no están desplegados. No se simularán con botones o mensajes de éxito.

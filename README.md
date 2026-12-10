# Pauta Video Shot

Aplicación web en español para crear videos con personajes 3D generados automáticamente desde fotografías y un guion. La duración del video corresponde a cinco segundos por toma (por ejemplo, tres tomas producen 15 segundos).

## Generar voces y video con audio

El generador local `voice:generate` acepta las etiquetas `RUBEN:`, `LUISA:`, `ALVARO:` y `PLATANO:`. Consulta [VOCES_SIN_API.md](VOCES_SIN_API.md) para instalar eSpeak/FFmpeg, generar voces distintas por personaje, añadirlas a un video y entender el plan alternativo cuando eSpeak falla.

```bash
npm run voice:generate -- guion.txt --salida voz.mp3 --video video.mp4
```

El resultado `video-con-voz.mp4` mantiene la duración del video original y contiene una pista de audio. Si no hay un sintetizador de voz disponible, el proceso falla explícitamente en vez de entregar silenciosamente un video mudo.

## Generación automática de personajes 3D desde fotografías

La aplicación utiliza exclusivamente fotografías como entrada de personajes. No ofrece una opción para cargar modelos GLB ni requiere que el usuario busque, descargue, prepare o riggee modelos 3D. Al generar el vídeo, cada foto de personaje se procesa en el navegador, se reconstruye una malla 3D y se incorpora al escenario de las tomas. La foto no se utiliza como fondo ni se pegan fragmentos 2D sobre el cuerpo.

La página solicita una foto de cuerpo completo por cada personaje que habla en el guion. Si falta una fotografía, detiene la generación y señala qué personaje necesita su imagen. No sustituye silenciosamente una foto faltante con un modelo genérico.

## Conversión local de fotografía a personaje 3D

La página incluye un pipeline experimental de TripoSR exportado a ONNX y ejecutado con ONNX Runtime WebGPU. La foto se segmenta en el navegador, se reconstruye una malla 3D y se genera un esqueleto heurístico de 20 huesos con pesos de piel calculados por proximidad entre vértices y segmentos óseos. Se añade un hueso de mandíbula para que la apertura responda a la envolvente de audio. La foto no se envía a un servidor de generación.

- El encoder cuantizado requiere descargar aproximadamente 485 MB de pesos la primera vez; el navegador puede conservarlos en caché.
- Requiere un navegador y una GPU compatibles con WebGPU. La página comprueba la disponibilidad del adaptador antes de iniciar.
- En móviles con memoria estimada de hasta 4 GB se reduce la resolución de la malla. En dispositivos con 2 GB estimados o menos se detiene antes de descargar el modelo.
- El esqueleto de 20 huesos y los pesos son una aproximación geométrica; no equivalen al auto-rigging neuronal completo de UniRig. La calidad depende de la foto y de la forma reconstruida.
- Una sola imagen no contiene la parte trasera ni los detalles ocultos del personaje. No se garantiza anatomía perfecta, identidad facial ni deformación natural en todos los movimientos.
- La mandíbula sigue la intensidad general de la voz; no hay sincronización fonética exacta ni generación de morph targets faciales.
- La voz de la página todavía usa Puter.js y requiere internet. La conversión 3D se ejecuta localmente.

La validación de GitHub Actions comprueba dependencias, pruebas unitarias, compilación y empaquetado de los recursos web. No sustituye una prueba de inferencia con una fotografía real en cada modelo de teléfono.

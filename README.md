# Pauta Video Shot

Aplicación web en español para crear vídeos con personajes 3D estilizados generados desde fotografías y un guion.

## Generación de personajes 3D ligeros

La página recibe una fotografía por personaje y crea un humanoide 3D articulado mediante geometría procedural de Three.js. La imagen sirve como referencia cromática para adaptar piel, cabello y ropa. No se exige cargar archivos GLB, no se descargan modelos neuronales de cientos de MB y no se requiere WebGPU.

Este enfoque reduce considerablemente el consumo de memoria y permite usar el generador en una gama más amplia de teléfonos y computadoras. El personaje resultante es un avatar 3D estilizado: no es una reconstrucción exacta de la identidad, el rostro ni la anatomía de la fotografía. La foto no se envía a un servidor de generación.

- Se recomienda una fotografía clara y de cuerpo completo.
- Las imágenes de personaje tienen un límite de 15 MB.
- Los movimientos se calculan con articulaciones procedurales: caminar, correr, hablar, saludar, señalar, girar, llorar, reír, sentarse, arrodillarse, caer y levantarse.
- El rendimiento final depende del navegador, WebGL y la memoria disponible; ningún sitio puede garantizar funcionamiento en absolutamente todos los dispositivos.
- La voz web todavía utiliza Puter.js y necesita conexión a internet.
- El vídeo se graba con las capacidades de MediaRecorder del navegador; el formato disponible depende del dispositivo.

## Generar voces y video con audio desde consola

El generador local `voice:generate` acepta las etiquetas `RUBEN:`, `LUISA:`, `ALVARO:` y `PLATANO:`. Consulta [VOCES_SIN_API.md](VOCES_SIN_API.md) para instalar eSpeak/FFmpeg y generar voces desde consola.

```bash
npm run voice:generate -- guion.txt --salida voz.mp3 --video video.mp4
```

La validación de GitHub Actions comprueba dependencias, pruebas unitarias y compilación. No sustituye una prueba de grabación real en cada modelo de teléfono.

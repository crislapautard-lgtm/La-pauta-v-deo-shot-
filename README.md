# La Pauta VideoShot

Aplicación web en español para crear vídeos verticales u horizontales con personajes ilustrados 2D articulados, fotografías de referencia, guion por TOMAS, voces y subtítulos karaoke.

## Personajes 2D frutales

La página prepara los personajes en un escenario Canvas 2D ligero. Cada personaje puede elegir una cabeza de mango, fresa, naranja, manzana, piña, plátano, pera o coco.

- Con una foto normal o un PNG con fondo, el recorte superior de la imagen se integra dentro de la silueta de fruta y el cuerpo vectorial se anima por piezas.
- Con un PNG transparente de cuerpo entero, se conserva la ilustración original y se anima como una figura completa; no se separan automáticamente sus brazos y piernas.
- Para mejores resultados, sube una ilustración de personaje frutal de cuerpo entero, clara y bien iluminada. Una foto humana no se transforma automáticamente en una caricatura frutal profesional ni conserva exactamente la identidad facial.
- Gestos: hablar, saludar, señalar, usar el teléfono, consolar y abrazar.
- Movimiento: caminar, correr y salir de la escena; el director ajusta la actuación según el diálogo y la acción indicada.
- Expresiones: neutral, alegría, tristeza, llanto, enojo y sorpresa, con parpadeo, boca animada y respiración.
- Escenarios, formas, colores y subtítulos se componen en Canvas 2D; la captura se adapta a la cadencia del perfil móvil.
- Los perfiles de bajo consumo reducen resolución y FPS. El rendimiento depende del navegador y la memoria disponible; no se puede garantizar compatibilidad absoluta con todos los dispositivos.
- Las fotografías se procesan en el navegador y no se suben a un servicio de generación. No se necesita una GPU dedicada.
- La voz web utiliza Puter.js y necesita conexión a internet. La prueba automatizada simula el servicio de voz, por lo que no demuestra la disponibilidad de Puter en todos los teléfonos.
- Para exportar, se intenta MP4 H.264/AAC con WebCodecs cuando ambos códecs están disponibles. Si el dispositivo no los admite, se usa WebM VP9/VP8 + Opus. La extensión se elige según el formato real; no se etiqueta un vídeo VP9/Opus como MP4.

## Generación remota con proveedor de vídeo

La rama de producción incorpora un primer adaptador real para Agnes Video 2.5 Flash. Envía las fotos de los personajes que hablan como referencias, genera tres clips de 10 segundos por TOMA y concatena los clips en un MP4 mediante FFmpeg. La API privada debe ejecutarse en un servidor con FFmpeg; GitHub Pages solo sirve la interfaz.

La modalidad Flash se anuncia como gratuita durante una promoción, no como un servicio gratuito garantizado para siempre. Hace falta una clave de proveedor configurada como secreto del servidor. No introduzcas claves privadas en la página ni en el repositorio.

Esta primera integración todavía no es un sistema multi-proveedor: el segundo proveedor, la voz española independiente y la mezcla final de audio quedan pendientes de pruebas e implementación. Consulta [API_SERVIDOR.md](docs/API_SERVIDOR.md) para configuración y límites. La integración simulada de CI no sustituye una generación real con una clave válida.

## Guion

Usa tantos encabezados `TOMA 1`, `TOMA 2`, etc., como necesites, y líneas con el formato `PERSONAJE: diálogo`. No existe un máximo fijo de tomas ni de líneas. Cada línea se convierte en el turno hablado por ese personaje; no se añade narrador ni voz en off. Puedes añadir una acción explícita al final, por ejemplo `[ACCIÓN: CAMINAR]`, `[ACCIÓN: LLORAR]` o `[ACCIÓN: SALIR]`. Los nombres del guion deben coincidir con los personajes añadidos en la página.

## Generar voces y vídeo con audio desde consola

El generador local `voice:generate` acepta las etiquetas `RUBEN:`, `LUISA:`, `ALVARO:` y `PLATANO:`. Consulta [VOCES_SIN_API.md](VOCES_SIN_API.md) para instalar eSpeak/FFmpeg y generar voces desde consola.

```bash
npm run voice:generate -- guion.txt --salida voz.mp3 --video video.mp4
```

## Validación

```bash
npm test
npm run build
npm run test:visual
npm run test:e2e
```

GitHub Actions valida el build, el render 2D, la captura de vídeo y la presencia de audio. Las pruebas de voz automatizadas usan un WAV sintético; no sustituyen una prueba con Puter.js real en cada dispositivo.

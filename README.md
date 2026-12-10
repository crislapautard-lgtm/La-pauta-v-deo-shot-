# Pauta Video Shot

Aplicación web en español para preparar videos a partir de un guion y fotografías. La duración del video corresponde a cinco segundos por toma (por ejemplo, tres tomas producen 15 segundos).

## Generar voces y video con audio

El generador local `voice:generate` acepta las etiquetas `RUBEN:`, `LUISA:`, `ALVARO:` y `PLATANO:`. Consulta [VOCES_SIN_API.md](VOCES_SIN_API.md) para instalar eSpeak/FFmpeg, generar voces distintas por personaje, añadirlas a un video y entender el plan alternativo cuando eSpeak falla.

```bash
npm run voice:generate -- guion.txt --salida voz.mp3 --video video.mp4
```

El resultado `video-con-voz.mp4` mantiene la duración del video original y contiene una pista de audio. Si no hay un sintetizador de voz disponible, el proceso falla explícitamente en vez de entregar silenciosamente un video mudo.

## Render de personajes y alcance actual

El render web conserva cada fotografía del personaje como una sola imagen con máscara de fondo. No divide cabeza, torso, brazos ni piernas en recortes independientes; esto evita piezas flotantes, caras duplicadas y cuerpos tipo collage. La boca se sincroniza con el audio y el cuerpo completo recibe movimientos suaves de cámara/balanceo.

**Importante:** una fotografía 2D no contiene la geometría ni las partes ocultas necesarias para producir un personaje 3D articulado realista. El rig Three.js procedural incluido es una prueba técnica genérica y todavía no representa la identidad de las fotografías ni está conectado al render final. Para caminar, sentarse o gesticular con articulaciones reales se necesita un modelo 3D riggeado (por ejemplo, GLB/GLTF) del personaje; no se debe presentar el recorte de una foto como si fuera ese modelo.

La generación de voz dentro de la página aún utiliza Puter.js. El script local voice:generate es una ruta separada de escritorio y no está conectado al navegador.

## Desarrollo

- `npm install`
- `npm run dev`
- `npm run build`

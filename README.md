# Pauta Video Shot

Aplicación web en español para preparar videos a partir de un guion y fotografías. La duración del video corresponde a cinco segundos por toma (por ejemplo, tres tomas producen 15 segundos).

## Generar voces y video con audio

El generador local `voice:generate` acepta las etiquetas `RUBEN:`, `LUISA:`, `ALVARO:` y `PLATANO:`. Consulta [VOCES_SIN_API.md](VOCES_SIN_API.md) para instalar eSpeak/FFmpeg, generar voces distintas por personaje, añadirlas a un video y entender el plan alternativo cuando eSpeak falla.

```bash
npm run voice:generate -- guion.txt --salida voz.mp3 --video video.mp4
```

El resultado `video-con-voz.mp4` mantiene la duración del video original y contiene una pista de audio. Si no hay un sintetizador de voz disponible, el proceso falla explícitamente en vez de entregar silenciosamente un video mudo.

## Desarrollo

- `npm install`
- `npm run dev`
- `npm run build`

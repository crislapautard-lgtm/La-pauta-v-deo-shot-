# Pauta Video Shot

Aplicación web en español para preparar videos a partir de un guion y fotografías. La duración del video corresponde a cinco segundos por toma (por ejemplo, tres tomas producen 15 segundos).

## Generar voces y video con audio

El generador local `voice:generate` acepta las etiquetas `RUBEN:`, `LUISA:`, `ALVARO:` y `PLATANO:`. Consulta [VOCES_SIN_API.md](VOCES_SIN_API.md) para instalar eSpeak/FFmpeg, generar voces distintas por personaje, añadirlas a un video y entender el plan alternativo cuando eSpeak falla.

```bash
npm run voice:generate -- guion.txt --salida voz.mp3 --video video.mp4
```

El resultado `video-con-voz.mp4` mantiene la duración del video original y contiene una pista de audio. Si no hay un sintetizador de voz disponible, el proceso falla explícitamente en vez de entregar silenciosamente un video mudo.

## Animación de personajes (local, sin servicios externos)

Cada foto de **cuerpo entero** se corta en piezas y se mueve con un esqueleto 2D (no hay zoom ni deformación de la foto):
caminar, sentarse, gestos al ritmo de la voz, señalar, reaccionar al otro personaje, parpadeo, mirada y boca según el sonido.
Todo corre en el navegador con MediaPipe (modelos incluidos en el sitio); solo las voces usan Puter.js.
Acciones en el guion: `[ACCIÓN: CAMINAR | ALEJARSE | SALIR | ENTRAR | SENTARSE | LEVANTARSE | GIRARSE | SALUDAR | SEÑALAR | USAR TELÉFONO | ENCOGER HOMBROS | MANOS EN LA CINTURA | CRUZAR BRAZOS | CUBRIRSE]`.
Detalles de diseño, límites y estado por fases: [docs/PROGRESO.md](docs/PROGRESO.md).

**Requisitos:** Chrome/Edge reciente. En equipos modestos (≈4 GB / 2 núcleos) elige *Calidad: Ligera* (540p).
Fotos: cuerpo entero, de frente, sin brazos ni piernas tapados, fondo con contraste (o PNG recortado con transparencia).
Si una foto sin rostro detectable tiene cuerpo válido, se usa boca y ojos básicos. Para vestidos largos marca *Vestido largo*.

## Pruebas del motor
Servir la carpeta del proyecto (`python3 -m http.server`) y abrir `tests/animation/test.html` o `test-record.html`
(muñeco sintético; no requieren MediaPipe).

## Desarrollo

- `npm install`
- `npm run dev`
- `npm run build`

# Generar voces y añadirlas al video

El proyecto incluye un generador local de voz que convierte un guion en un MP3 y, opcionalmente, lo añade a un video. No necesita cuenta, clave API ni conexión a un servicio de voz. Las voces son sintéticas y se generan en tu equipo.

## Instalar los programas necesarios

- **Windows:** instala eSpeak NG y FFmpeg (incluye `ffprobe`) y asegúrate de que `espeak-ng` y `ffmpeg` se puedan ejecutar desde PowerShell. Si eSpeak no está disponible, se intenta la voz integrada de Windows.
- **macOS:** `brew install espeak-ng ffmpeg`. Si eSpeak no está disponible, se intenta la voz integrada de macOS.
- **Ubuntu/Debian:** `sudo apt install espeak-ng ffmpeg`. Si `espeak-ng` no está disponible, el generador también intenta `espeak`.

## Escribir el guion

Empieza cada línea de diálogo con el nombre del personaje. Se aceptan las variantes con o sin acento y entre corchetes:

```text
RUBEN: No te preocupes, yo me encargo.
LUISA: ¡Gracias! Sabía que podía contar contigo.
ALVARO: Todo va a salir bien.
PLATANO: Vamos, que ya es hora.
```

Las líneas siguientes conservan la última voz hasta que aparezca otro nombre. Si no se indica un personaje al principio, se usa RUBEN. Las voces eSpeak tienen perfiles diferenciados: RUBEN grave, LUISA aguda, ALVARO suave y PLATANO media-baja. El timbre exacto depende de las voces instaladas en el sistema.

## Crear el audio

Desde la raíz del proyecto:

```bash
npm run voice:generate -- guion.txt --salida voz.mp3
```

## Añadir audio al video

```bash
npm run voice:generate -- guion.txt --salida voz.mp3 --video video.mp4
```

Se crea `video-con-voz.mp4`. El generador consulta la duración real del video con `ffprobe` y ajusta el audio a esa duración: por ejemplo, un video de 3 tomas de 5 segundos dura 15 segundos, y su pista de audio también queda limitada a 15 segundos. Si la voz no alcanza el final, se completa con silencio; si excede el video, se recorta al final para no alargarlo.

Si eSpeak NG falla, se intenta eSpeak clásico y luego el sintetizador de voz del sistema (Windows/macOS). El programa avisa cuando usa la alternativa. Si no hay ningún sintetizador disponible o falla la generación, se detiene con un error claro y **no** presenta el resultado como un video con audio. FFmpeg y `ffprobe` siguen siendo necesarios para codificar y sincronizar el video.

El procesamiento es local: el guion, las imágenes y el video no se envían a un servicio externo.

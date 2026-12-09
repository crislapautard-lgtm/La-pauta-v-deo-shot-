# Generar voces sin API

El proyecto incluye un generador local de voz que convierte un guion en un MP3 usando eSpeak NG y FFmpeg. No necesita cuenta, clave API ni conexión a un servicio de voz. Las voces son sintéticas y algo robóticas; el género y la calidad disponibles dependen de las voces instaladas con eSpeak NG.

## Instalar los programas necesarios

- **Windows:** instala eSpeak NG y FFmpeg y asegúrate de que `espeak-ng` y `ffmpeg` se puedan ejecutar desde PowerShell. Puedes instalar FFmpeg con `winget install Gyan.FFmpeg`.
- **macOS:** `brew install espeak-ng ffmpeg`
- **Ubuntu/Debian:** `sudo apt install espeak-ng ffmpeg`

## Escribir el guion

Guarda un archivo UTF-8, por ejemplo `guion.txt`. Usa etiquetas para cambiar de voz:

```text
Narrador: En un pequeño pueblo comienza una aventura.
Mujer: ¿Estás listo para salir?
Hombre: Sí, vamos ahora mismo.
Narrador: Y así emprendieron el viaje.
```

Se reconocen `Narrador:`, `Mujer:` y `Hombre:` (también `Femenina:` y `Masculina:`). Las líneas siguientes conservan la última voz hasta que aparezca otra etiqueta. Los nombres de personajes propios no se clasifican automáticamente: asigna la voz escribiendo `Mujer:` o `Hombre:` delante del diálogo.

## Crear el MP3

Desde la raíz del proyecto:

```bash
npm run voice:generate -- guion.txt --salida voz.mp3
```

Para añadir la narración a un video MP4 existente y crear `nombre-del-video-con-voz.mp4`:

```bash
npm run voice:generate -- guion.txt --salida voz.mp3 --video video.mp4
```

El audio se alarga con silencio hasta el final del video; si la narración es más larga que el video, el archivo final durará lo necesario para incluirla. Las imágenes y el texto se procesan localmente.

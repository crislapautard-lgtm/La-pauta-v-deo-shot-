# API de producción de LA PAUTA VIDEOSHOT

La página estática de GitHub Pages no puede ejecutar modelos de vídeo ni guardar claves privadas. Esta API Node.js es el puente entre el navegador y los proveedores externos.

## Primer proveedor conectado: Agnes Video 2.5 Flash

El adaptador real se encuentra en `server/providers/agnes-video.js`.

- Recibe las fotos de los personajes que hablan en cada TOMA y las envía como imágenes de referencia.
- Construye prompts en español con el diálogo, las acciones y el formato vertical u horizontal.
- Divide cada TOMA en tres clips de 10 segundos (30 segundos en total por TOMA).
- Envía los trabajos a Agnes, consulta su estado, descarga los clips y los concatena con FFmpeg.
- Entrega el MP4 desde la propia API para que la página lo reproduzca y descargue.

**Límites de esta primera fase:** el proveedor actual es solo Agnes; no hay todavía distribución entre varios proveedores. El adaptador no añade todavía una pista de voz española independiente ni garantiza que el audio generado por el modelo pronuncie el diálogo exactamente. La continuidad de identidad y las acciones deben probarse con fotos reales. El modo Flash de Agnes se anuncia como gratuito durante una promoción, no como gratuito permanente; disponibilidad, colas y condiciones pueden cambiar. No se envían solicitudes a sitios web manuales ni se sortean CAPTCHA.

## Configuración segura del servidor

Variables de entorno:

| Variable | Obligatoria | Uso |
|---|---|---|
| `AGNES_API_KEY` | Sí | Clave privada de Agnes. Guardarla como secreto del servidor, nunca en la página. |
| `PUBLIC_BASE_URL` | Sí | URL HTTPS pública de esta API, sin ruta final. |
| `CORS_ORIGIN` | Sí en producción | Origen exacto autorizado, por ejemplo `https://crislapautard-lgtm.github.io`. |
| `VIDEO_OUTPUT_DIR` | No | Carpeta persistente para MP4; por defecto `video-output`. |
| `FFMPEG_PATH` | No | Ruta a FFmpeg; por defecto `ffmpeg`. |

Ejemplo de ejecución local:

```bash
AGNES_API_KEY="tu_clave" \
PUBLIC_BASE_URL="https://tu-api.example.com" \
CORS_ORIGIN="https://crislapautard-lgtm.github.io" \
npm run server
```

No pegues la clave en el código, en GitHub, en un issue ni en el campo de URL de la página.

## Despliegue con Docker

La imagen incluye Node.js y FFmpeg:

```bash
docker build -t la-pauta-videoshot-api .
docker run --rm -p 8787:8787 \
  -e AGNES_API_KEY="$AGNES_API_KEY" \
  -e PUBLIC_BASE_URL="https://tu-api.example.com" \
  -e CORS_ORIGIN="https://crislapautard-lgtm.github.io" \
  -v pauta-videoshot-output:/app/video-output \
  la-pauta-videoshot-api
```

El almacenamiento de salida debe ser persistente. El estado de los trabajos aún reside en memoria: si el contenedor se reinicia, se pierde el estado de los trabajos en curso.

## Rutas

- `GET /api/health`: informa si el proveedor está configurado.
- `POST /api/jobs`: valida y envía un guion.
- `GET /api/jobs/:id`: consulta fase y progreso.
- `GET /api/jobs/:id/result`: devuelve URL, formato y duración.
- `GET /api/jobs/:id/video`: transmite el MP4, con soporte de solicitudes Range para el reproductor.

El formato de entrada conserva `format`, `characters` (imágenes PNG/JPEG/WebP en data URL) y `takes` (diálogos asociados a los IDs de personaje). El cuerpo HTTP admite hasta 40 MB.

## Pruebas

```bash
npm run test:server
```

Las pruebas del adaptador simulan respuestas del proveedor y FFmpeg. Validan el contrato, el conteo de clips y la concatenación simulada; **no equivalen a una generación real con una clave Agnes**. Para declarar la integración lista hay que hacer una prueba real con una cuenta autorizada y verificar que el MP4 se descarga y reproduce.

## Próximas fases

1. Ejecutar una prueba real del proveedor con las fotos de personajes del usuario.
2. Añadir segundo proveedor mediante otro adaptador y una cola con fallback respetando límites y condiciones.
3. Integrar voces en español, subtítulos y mezcla final de audio.
4. Añadir cola persistente, autenticación, cuotas, limpieza de archivos y protección contra abuso antes de abrir el servidor al público.
5. Desplegar la API; GitHub Pages seguirá siendo solo la interfaz web.

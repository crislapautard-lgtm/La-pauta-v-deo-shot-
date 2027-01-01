# API de producción de LA PAUTA VIDEOSHOT

GitHub Pages solo sirve la interfaz. La generación remota necesita un servidor Node.js con FFmpeg, almacenamiento persistente y claves de proveedores guardadas como secretos del servidor.

## Estilo visual 3D de fruti-novela\n\nLos proveedores reciben instrucciones para generar una fruti-novela en animación 3D CGI cinematográfica: personajes-fruta antropomórficos de cuerpo completo, modelos con volumen, materiales y texturas detalladas, iluminación, sombras, gestos faciales y movimiento corporal. Las imágenes de referencia siguen siendo necesarias para conservar la identidad visual. El prompt guía al modelo, pero la fidelidad del resultado depende de las capacidades y límites del proveedor; no garantiza rigging perfecto ni continuidad idéntica entre clips.\n\n## Dos proveedores disponibles

### Agnes Video 2.5 Flash

- API: `POST https://apihub.agnes-ai.com/v1/videos`.
- Modelo: `agnes-video-2.5-flash`.
- Recibe hasta cinco imágenes de referencia por toma, usando el modo `reference`.
- Clips de 10 segundos, 720P.
- El catálogo de integración publicado indica una promoción de $0/segundo por tiempo limitado; puede cambiar y debe confirmarse en la cuenta antes de generar.

### Zhipu CogVideoX-3

- API: `POST https://open.bigmodel.cn/api/paas/v4/videos/generations`.
- Consulta: `GET /api/paas/v4/async-result/:id`.
- Usa una imagen del primer personaje hablante como primer fotograma. No ofrece el mismo número de referencias de personajes que Agnes.
- Clips de 10 segundos, calidad rápida, 720×1280 o 1280×720.
- La API permite activar audio generado, pero ese audio no equivale a las líneas habladas del guion. La pista hablada española se añade por separado. No se presume que CogVideoX-3 sea gratuito: revisa la tarifa y el saldo de tu cuenta antes de usarlo.

## Reparto entre proveedores

Configura `VIDEO_PROVIDER`:

| Valor | Comportamiento |
|---|---|
| `auto` | Prefiere Agnes si está configurado; si no, usa CogVideoX-3. No reparte ni activa un proveedor adicional sin que lo selecciones. |
| `balanced` | Exige ambas claves y reparte TOMA 1, TOMA 2, etc. entre los proveedores. Puede consumir saldo de Zhipu; actívalo solo si aceptas ese coste. |
| `agnes` | Usa solo Agnes. |
| `zhipu` | Usa solo CogVideoX-3. |

Cada toma se genera con tres clips de 10 segundos y se une a 30 segundos. Los tres clips de una misma toma se mantienen en el mismo proveedor. En modo equilibrado, tomas distintas pueden tener una apariencia algo diferente porque los modelos no son idénticos; no se mezclan proveedores dentro de una misma toma.

## Voz y subtítulos

La interfaz genera cada diálogo en español con el servicio de voz Puter.js que ya usa la aplicación. Envía una pista WAV por toma al servidor. El servidor une las pistas en el orden del guion, reemplaza el audio generado por el modelo con las voces habladas, rellena el resto de la duración con silencio y agrega subtítulos SRT como pista seleccionable dentro del MP4.

Los subtítulos actuales son por frase/personaje, no karaoke palabra por palabra. La voz depende de la disponibilidad y condiciones del servicio Puter.js y requiere internet en el navegador.

## Configuración segura del servidor

Variables de entorno:

| Variable | Obligatoria | Uso |
|---|---|---|
| `VIDEO_API_TOKEN` | Sí | Token privado de acceso entre tu navegador y tu servidor. No es la clave de Agnes ni de Zhipu. |
| `PUBLIC_BASE_URL` | Sí | URL HTTPS pública de la API. |
| `CORS_ORIGIN` | Sí en producción | Origen exacto autorizado, por ejemplo `https://crislapautard-lgtm.github.io`. |
| `VIDEO_PROVIDER` | No | `auto`, `balanced`, `agnes` o `zhipu`. |
| `AGNES_API_KEY` | Si usas Agnes | Clave de Agnes Platform. |
| `ZHIPU_API_KEY` | Si usas Zhipu | Clave de BigModel/Zhipu. |
| `VIDEO_OUTPUT_DIR` | No | Carpeta persistente de MP4; por defecto `video-output`. |
| `FFMPEG_PATH` | No | Ruta a FFmpeg; por defecto `ffmpeg`. |

Copia `.env.example` a `.env` en el servidor y completa los valores. El archivo `.env` real debe permanecer fuera de Git. Ejemplo (configura solo las claves de los proveedores que tengas):

```bash
VIDEO_API_TOKEN="un-token-largo-y-aleatorio"
PUBLIC_BASE_URL="https://tu-api.example.com"
CORS_ORIGIN="https://crislapautard-lgtm.github.io"
VIDEO_PROVIDER="auto"
AGNES_API_KEY="tu-clave-agnes"
ZHIPU_API_KEY="tu-clave-zhipu"
npm run server
```

No pongas claves de proveedores en GitHub, en el código de la página ni en el campo de token del navegador. En la página se introduce únicamente `VIDEO_API_TOKEN`.

La API exige el token para crear trabajos y consultar su estado. La URL final de vídeo usa un identificador aleatorio largo y permite reproducir/descargar el MP4 desde el navegador sin añadir cabeceras especiales al elemento de vídeo.

## Docker

```bash
docker build -t la-pauta-videoshot-api .
docker run --rm -p 8787:8787 \
  -e VIDEO_API_TOKEN="$VIDEO_API_TOKEN" \
  -e PUBLIC_BASE_URL="https://tu-api.example.com" \
  -e CORS_ORIGIN="https://crislapautard-lgtm.github.io" \
  -e VIDEO_PROVIDER="auto" \
  -e AGNES_API_KEY="$AGNES_API_KEY" \
  -e ZHIPU_API_KEY="$ZHIPU_API_KEY" \
  -v pauta-videoshot-output:/app/video-output \
  la-pauta-videoshot-api
```

El estado de los trabajos sigue en memoria; reiniciar el contenedor borra el estado de trabajos en curso. Antes de abrir el servicio al público hace falta añadir cola persistente, cuotas por usuario, limpieza automática de archivos y monitorización de costes.

## Rutas

- `GET /api/health`: informa del proveedor configurado y si está listo.
- `POST /api/jobs`: valida el guion, fotos y pista de voz.
- `GET /api/jobs/:id`: consulta fase y progreso (token requerido).
- `GET /api/jobs/:id/result`: devuelve URL, formato y duración (token requerido).
- `GET /api/jobs/:id/video`: transmite el MP4 con soporte Range; el ID aleatorio permite usar el reproductor nativo.

## Pruebas y límites

```bash
npm run test:server
npm test
npm run build
```

Las pruebas simulan las respuestas de los proveedores y FFmpeg; **no prueban una generación real**. Para probar de verdad se necesitan claves válidas, cuentas autorizadas, saldo/cuota suficiente y un servidor público HTTPS con FFmpeg. El sistema no crea cuentas, no rota claves para evitar límites y no automatiza páginas manuales ni CAPTCHA.

La estabilidad de identidad de personajes depende de las funciones de referencia de cada modelo. Agnes recibe hasta cinco referencias; CogVideoX-3 usa una sola imagen inicial. La consistencia entre tomas generadas por distintos proveedores no está garantizada.

## Pendiente antes de publicar

1. Configurar y desplegar el servidor con almacenamiento persistente y FFmpeg.
2. Introducir el token de acceso en la página.
3. Probar una toma real con fotos propias y verificar vídeo, voz y subtítulos en Android.
4. Ajustar encuadre/identidad y tiempos de voz según la primera prueba.
5. Añadir cola persistente, límites de uso y eliminación automática de archivos.

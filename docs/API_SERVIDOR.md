# API del servidor propio

Esta primera base agrega una API Node.js sin dependencias externas. No instala modelos, no consume servicios de vídeo comerciales y no ejecuta inferencia en el teléfono.

## Conectar la página

En la sección **Servidor propio de producción** de la página, escribe la URL pública de la API y pulsa **Comprobar servidor**. Si el motor está configurado, se habilitará **Generar en mi servidor propio**. La URL queda guardada en el almacenamiento local del navegador; no guardes contraseñas ni claves ahí.

El servidor público debe configurar `CORS_ORIGIN` con el origen exacto de GitHub Pages, por ejemplo `https://crislapautard-lgtm.github.io`. Debe servirse por HTTPS. El navegador enviará las fotos (PNG/JPEG/WebP, máximo 4.5 MB por personaje), voces elegidas y diálogos estructurados.

## Ejecutar localmente

Requiere Node.js 20 o superior:

```bash
npm run server
```

La API escucha en `http://localhost:8787`.

- `GET /api/health`: informa si existe un adaptador de producción conectado.
- `POST /api/jobs`: valida un trabajo y lo entrega al adaptador de producción.
- `GET /api/jobs/:id`: consulta fase, estado y progreso.
- `GET /api/jobs/:id/result`: devuelve el vídeo solo cuando el adaptador ha terminado.

## Contrato de entrada

`POST /api/jobs` recibe JSON con:

- `format`: `9:16` o `16:9`.
- `characters`: de 1 a 6 elementos con `id`, `name` e `image` (`mimeType` PNG/JPEG/WebP y `dataUrl` base64).
- `takes`: de 2 a 6 tomas numeradas, cada una con `dialogues`; cada diálogo contiene `characterId`, `text` y opcionalmente `action`.

El servidor limita el cuerpo a 28 MB y cada imagen a 6 MB codificados. Valida que todos los diálogos correspondan a personajes registrados.

## Adaptador de producción

`createVideoShotServer({ pipeline })` permite conectar un motor que implemente:

```js
{
  name: 'motor-propio',
  async process(payload, { jobId, reportProgress }) {
    reportProgress({ phase: 'character-design', progress: 15 });
    // Generar caricaturas, voces, alineación de fonemas y render final.
    return { url: 'https://servidor-propio/video.mp4', mimeType: 'video/mp4', durationSeconds: 20 };
  }
}
```

El adaptador es intencionalmente una interfaz, no un modelo simulado. Si no se conecta, `POST /api/jobs` responde `503 PIPELINE_NOT_CONFIGURED` y no afirma que se creó un vídeo.

## Pendiente antes de producción pública

- Implementar adaptadores reales de generación de caricatura, TTS español autoalojado, alineación fonética y render FFmpeg.
- Sustituir el almacenamiento en memoria por cola persistente y almacenamiento de archivos.
- Añadir autenticación, límites por usuario, eliminación automática de fotos y vídeos, y protección frente a abuso.
- Desplegar la API en un servidor controlado por el proyecto. GitHub Pages solo aloja el cliente estático y no puede ejecutar esta API.
- Conectar el formulario web al contrato y probarlo con un servidor real y un dispositivo Android de gama baja.

El servidor no está desplegado públicamente todavía. La base se valida con pruebas automáticas locales.

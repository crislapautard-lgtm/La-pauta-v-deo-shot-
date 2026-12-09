# Conectar Viggle a LA PAUTA VIDEOSHOT

La app está publicada en GitHub Pages, por eso la clave privada de Viggle nunca debe ir en src/App.jsx, GitHub Pages ni en un archivo público. Este Worker funciona como puente seguro entre la app y la API oficial de Viggle.

## 1. Crear el Worker gratuito

1. Entra en https://dash.cloudflare.com/ y crea una cuenta si no tienes.
2. Abre Workers & Pages → Create → Create Worker.
3. Ponle un nombre como la-pauta-viggle.
4. En el editor del Worker, reemplaza el código de ejemplo por el contenido completo de cloudflare/viggle-worker.js y pulsa Deploy.
5. Abre Settings → Variables and Secrets y crea estos dos secretos (tipo Secret):
   - VIGGLE_API_KEY: tu clave API creada en https://viggle.ai/developers
   - WORKER_ACCESS_TOKEN: crea una contraseña larga propia. No uses la clave de Viggle aquí.
6. Guarda los secretos y vuelve a desplegar si Cloudflare lo solicita.
7. Copia la dirección del Worker, por ejemplo https://la-pauta-viggle.TUUSUARIO.workers.dev.

## 2. Usarlo desde la app

En LA PAUTA VIDEOSHOT, pega la URL del Worker y el mismo WORKER_ACCESS_TOKEN en el panel Viggle. Selecciona un video de movimiento MP4/MOV/WebM y pulsa Animar personajes. La app enviará cada foto de personaje junto con ese video a Viggle, esperará el render y descargará un ZIP con los MP4 generados.

## Costos y límites

- Viggle API anuncia 100 créditos iniciales en cuentas nuevas; 1 crédito equivale a US$0.01.
- Video Remix cuesta US$0.01 por personaje por segundo de video terminado. Un video de movimiento de 10 segundos para 3 personajes cuesta aproximadamente US$0.30.
- No es gratis ilimitado. Revisa el saldo antes de procesar varios personajes.
- La foto puede pesar hasta 20 MB y el video de movimiento hasta 100 MB; duración admitida por Viggle: 0.5 a 600 segundos.
- Los resultados de video se eliminan de Viggle después de 24 horas; descarga el ZIP al terminar.

## Seguridad

No publiques VIGGLE_API_KEY ni WORKER_ACCESS_TOKEN en el repositorio. El Worker restringe solicitudes al dominio GitHub Pages de esta app y exige el token de acceso. No compartas ese token.

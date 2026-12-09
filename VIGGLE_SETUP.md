# Conectar Viggle a LA PAUTA VIDEOSHOT

Esta integración utiliza el flujo oficial de Viggle documentado en https://viggle.ai/doc:
1. Subir la imagen y crear un personaje reutilizable.
2. Subir el video de referencia y crear una escena de movimiento.
3. Esperar a que ambos recursos estén listos.
4. Crear un render por personaje y consultar su estado hasta obtener el MP4.

La clave de Viggle vive únicamente en Cloudflare. No la pegues en React, GitHub Pages ni en este repositorio.

## 1. Crear el Worker

1. Entra en https://dash.cloudflare.com/ e inicia sesión.
2. Abre **Workers & Pages → Create → Create Worker**.
3. Nómbralo, por ejemplo, `la-pauta-viggle`.
4. Abre el editor del Worker, reemplaza todo el código de ejemplo por el archivo `cloudflare/viggle-worker.js` de este repositorio y pulsa **Deploy**.
5. En **Settings → Variables and Secrets**, crea dos valores de tipo **Secret**:
   - `VIGGLE_API_KEY`: tu clave API privada de https://viggle.ai/developers.
   - `WORKER_ACCESS_TOKEN`: una contraseña larga y distinta que tú inventes.
6. Guarda los secretos y vuelve a desplegar si Cloudflare lo solicita.
7. Copia la URL del Worker, por ejemplo `https://la-pauta-viggle.TUUSUARIO.workers.dev`.

## 2. Usar la animación desde la app

1. Genera primero el proyecto en LA PAUTA VIDEOSHOT para que queden preparadas las voces y los personajes.
2. En el panel **Animación corporal con Viggle**, pega la URL del Worker y el mismo `WORKER_ACCESS_TOKEN`.
3. Selecciona un video de movimiento donde se vea claramente el cuerpo y los gestos. Evita videos con varias personas si quieres transferir el movimiento a un solo personaje.
4. Pulsa **Animar personajes con Viggle**. La app crea una escena de movimiento una sola vez, prepara cada personaje, crea un render por personaje y muestra el enlace al MP4 cuando termina.
5. Descarga cada MP4 pronto: los enlaces firmados pueden expirar y Viggle indica que los resultados se eliminan después de 24 horas.

## Costos y límites importantes

- Esta función usa la API de Viggle y **no es gratis ilimitada**. Revisa tu saldo y la tarifa vigente en tu panel antes de generar.
- En el flujo documentado en /doc, crear un personaje consume 1 crédito y procesar una escena reserva créditos según la duración del video (la documentación indica 1 crédito por segundo). El render también requiere créditos según tu cuenta/plan.
- La app crea un render independiente por cada personaje que habla. Si hay tres personajes, se generan tres renders.
- El Worker limita la foto a 20 MB y el video a 100 MB. La aceptación final de formato y duración depende de las reglas vigentes de Viggle.
- La generación puede tardar varios minutos. No cierres la pestaña mientras la app está esperando los resultados.

## Lo que hace y lo que todavía no hace

- Viggle transfiere el movimiento corporal del video de referencia al personaje. La calidad depende de que la foto muestre bien al personaje y de que el video de movimiento tenga un cuerpo visible.
- Este paso no garantiza sincronización de labios con cada frase del guion. El audio hablado se genera por separado en LA PAUTA VIDEOSHOT; el lip-sync de IA y el montaje final de todos los clips con el WAV todavía requieren una etapa adicional.
- No promete que una sola foto produzca caminatas perfectas desde cualquier ángulo. Usa una referencia clara y prueba primero un personaje.

## Seguridad

- Nunca guardes `VIGGLE_API_KEY` ni `WORKER_ACCESS_TOKEN` en archivos del repositorio.
- El Worker acepta solicitudes del dominio público de GitHub Pages de esta app y exige el token privado.
- Si compartes la URL del Worker, no compartas el token.

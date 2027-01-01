# Progreso — La Pauta VideoShot

## Objetivo visual vigente
La producción remota debe crear fruti-novelas en animación 3D CGI cinematográfica. Los dibujos vectoriales generados por la página son referencias de diseño; no son el vídeo final ni se presentan como modelos 3D.

## Implementado en la rama feature/frutinovela-3d
- Generador de referencias PNG de cuerpo completo con ocho siluetas frutales diferenciadas: mango, fresa, naranja, manzana, piña, plátano, pera y coco.
- Referencias con rostro expresivo, vestuario, brazos, manos, piernas y zapatos; fondo transparente.
- La fruta elegida en la ficha del personaje se conserva al crear la referencia automática.
- Prompts de Agnes Video y CogVideoX-3 orientados a animación CGI 3D, identidad del personaje, anatomía coherente, iluminación y prevención de deformaciones.
- Agnes produce tres clips de 10 segundos por toma, con planos de cámara distintos y continuidad de fotograma clave.
- CogVideoX-3 solicita el modo `quality` y continúa cada clip desde el fotograma final anterior.
- Las pistas de voz se rellenan hasta 30 segundos por toma; así cada diálogo queda colocado en su escena y no se adelanta al vídeo.
- Los clips segundo y tercero de cada toma continúan desde el fotograma final del clip anterior mediante keyframes. El servidor publica esos fotogramas temporalmente mediante URLs HTTPS aleatorias y los elimina al finalizar el trabajo.
- Se incluyen referencias de fondo de la toma cuando el usuario las proporciona.
- Se actualizan las pruebas del proveedor Agnes para comprobar clips múltiples y el modo keyframe.

## Límites que no se deben ocultar
- El acabado 3D final lo genera el proveedor remoto; el código no convierte por sí solo un SVG en un modelo 3D riggeado.
- Los tres clips de 10 segundos se conectan mediante fotogramas clave, pero el proveedor todavía puede introducir pequeñas variaciones de identidad o movimiento.
- La voz sintética y la sincronización labial no equivalen a captura facial o fonemas perfectamente sincronizados.
- Los clips de vídeo pueden consumir créditos o saldo del proveedor. El coste y disponibilidad dependen de la cuenta; no se afirma que sea gratuito.
- La generación real no se considera validada hasta producir un vídeo con claves válidas, revisar visualmente las escenas y reproducir el MP4 final.

## Verificación pendiente
- Ejecutar `npm run test:server`, `npm test` y `npm run build`.
- Desplegar la rama en un entorno de prueba con FFmpeg y variables de entorno configuradas.
- Generar un vídeo de prueba de dos tomas y revisar identidad, escenarios, continuidad, voz y exportación en Android.
- No fusionar ni reemplazar la rama principal sin autorización del usuario.

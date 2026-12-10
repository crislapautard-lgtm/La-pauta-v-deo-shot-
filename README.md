# Pauta Video Shot

Aplicación web en español para preparar videos a partir de un guion y fotografías. La duración del video corresponde a cinco segundos por toma (por ejemplo, tres tomas producen 15 segundos).

## Generar voces y video con audio

El generador local `voice:generate` acepta las etiquetas `RUBEN:`, `LUISA:`, `ALVARO:` y `PLATANO:`. Consulta [VOCES_SIN_API.md](VOCES_SIN_API.md) para instalar eSpeak/FFmpeg, generar voces distintas por personaje, añadirlas a un video y entender el plan alternativo cuando eSpeak falla.

```bash
npm run voice:generate -- guion.txt --salida voz.mp3 --video video.mp4
```

El resultado `video-con-voz.mp4` mantiene la duración del video original y contiene una pista de audio. Si no hay un sintetizador de voz disponible, el proceso falla explícitamente en vez de entregar silenciosamente un video mudo.

## Render de personajes y alcance actual

El render web conserva cada fotografía como una sola imagen; no separa cara, manos, brazos ni piernas en recortes. La boca se sincroniza con el audio y la foto recibe movimiento suave. También se puede cargar un modelo **GLB 3D riggeado y animado** por personaje. El motor Three.js carga ese modelo, reproduce sus clips y compone el resultado en el mismo render que el fondo, los diálogos, el audio y los subtítulos; ese mismo canvas es el que se graba y exporta.

### Motor 3D procedural integrado

El modo **Crear cuerpos 3D automáticos** genera dentro del navegador personajes humanoides estilizados con cabeza, torso, brazos, antebrazos, manos, piernas y pies unidos por pivotes articulados. El motor anima caminar, hablar, escuchar, saludar, señalar, sentarse, girar, sorprenderse y reír. La boca responde al nivel de voz y el render 3D se mezcla en el mismo canvas que se exporta con audio y subtítulos.

Este modo funciona sin subir un modelo 3D. Si se proporciona una fotografía, el sistema usa modelos MediaPipe empaquetados localmente para estimar puntos corporales y adaptar de forma limitada la anchura de hombros y caderas, y la longitud de brazos y piernas. También analiza zonas de color para adaptar piel, cabello y ropa. No se recortan ni pegan partes de la fotografía sobre el cuerpo. El personaje resultante es un humanoide 3D estilizado: su rostro puede ser diferente y la estimación de proporciones depende de que la foto muestre suficiente cuerpo y tenga buena iluminación. Esto no es una reconstrucción facial ni una conversión completa de la fotografía a una malla 3D. Para conservar la identidad visual y disponer de anatomía, ropa y animaciones personalizadas, se debe cargar un GLB riggeado. El render utiliza Three.js en WebGL; el navegador y el dispositivo necesitan soporte WebGL.

## Usar modelos 3D propios

1. En la tarjeta del personaje, carga su fotografía o su modelo 3D `.glb`.
2. El GLB debe incluir malla, esqueleto/rig y clips de animación dentro del mismo archivo. Se limita a 100 MB por modelo.
3. Los nombres de animación recomendados son `Idle`, `Walk`, `Talk`, `Wave`, `Point`, `Sit` y `Turn` (también se reconocen variantes comunes en español).
4. Si cargas foto y GLB, se prioriza el GLB. Si solo cargas la foto y está activo el modo 3D automático, se crea un humanoide estilizado adaptado a sus colores y proporciones estimadas. Si desactivas el modo 3D automático, se conserva la foto completa como retrato, sin separar el cuerpo en piezas.
5. El motor no inventa las animaciones que no existan en el archivo: si no hay clips, no permite exportar como personaje 3D animado.

**Límite importante:** una fotografía 2D no contiene la geometría ni las partes ocultas necesarias para reconstruir por sí sola un cuerpo 3D fiel. Para conservar la identidad del personaje durante movimientos corporales reales se necesita su modelo 3D riggeado.

La voz dentro de la página todavía utiliza Puter.js y requiere internet. El script local `voice:generate` sigue siendo una herramienta de escritorio separada; no está conectado al navegador.

## Desarrollo

- `npm install`
- `npm run dev`
- `npm run build`

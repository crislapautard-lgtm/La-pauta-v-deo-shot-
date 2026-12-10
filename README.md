# Pauta Video Shot

Aplicación web en español para crear videos con personajes 3D a partir de un guion, fotografías de referencia o modelos GLB. La duración del video corresponde a cinco segundos por toma (por ejemplo, tres tomas producen 15 segundos).

## Generar voces y video con audio

El generador local `voice:generate` acepta las etiquetas `RUBEN:`, `LUISA:`, `ALVARO:` y `PLATANO:`. Consulta [VOCES_SIN_API.md](VOCES_SIN_API.md) para instalar eSpeak/FFmpeg, generar voces distintas por personaje, añadirlas a un video y entender el plan alternativo cuando eSpeak falla.

```bash
npm run voice:generate -- guion.txt --salida voz.mp3 --video video.mp4
```

El resultado `video-con-voz.mp4` mantiene la duración del video original y contiene una pista de audio. Si no hay un sintetizador de voz disponible, el proceso falla explícitamente en vez de entregar silenciosamente un video mudo.

## Render de personajes y alcance actual

La aplicación ya no utiliza retratos 2D animados como sustituto de personajes 3D. Cada personaje se representa mediante geometría 3D procedural o un modelo **GLB 3D riggeado y animado**. El motor Three.js carga ese modelo, reproduce sus clips y compone el resultado en el mismo render que el fondo, los diálogos, el audio y los subtítulos; ese mismo canvas es el que se graba y exporta.

### Motor 3D procedural integrado

El modo 3D automático genera dentro del navegador personajes humanoides estilizados con cabeza, torso, brazos, antebrazos, manos, piernas y pies unidos por pivotes articulados. El motor anima caminar, hablar, escuchar, saludar, señalar, sentarse, girar, sorprenderse y reír. La boca responde al nivel de voz y el render 3D se mezcla en el mismo canvas que se exporta con audio y subtítulos.

Este modo funciona sin subir un modelo 3D. Si se proporciona una fotografía, el sistema usa modelos MediaPipe empaquetados localmente para estimar puntos corporales y adaptar de forma limitada la anchura de hombros y caderas, y la longitud de brazos y piernas. También analiza zonas de color para adaptar piel, cabello y ropa. No se recortan ni pegan partes de la fotografía sobre el cuerpo. El personaje resultante es un humanoide 3D estilizado: su rostro puede ser diferente y la estimación de proporciones depende de que la foto muestre suficiente cuerpo y tenga buena iluminación. Esto no es una reconstrucción facial ni una conversión completa de la fotografía a una malla 3D. Para conservar la identidad visual y disponer de anatomía, ropa y animaciones personalizadas, se debe cargar un GLB riggeado. El render utiliza Three.js en WebGL; el navegador y el dispositivo necesitan soporte WebGL.

## Usar modelos 3D propios

1. En la tarjeta del personaje, carga su fotografía o su modelo 3D `.glb`.
2. El GLB debe incluir malla, esqueleto/rig y clips de animación dentro del mismo archivo. Se limita a 100 MB por modelo.
3. Los nombres de animación recomendados son `Idle`, `Walk`, `Talk`, `Wave`, `Point`, `Sit` y `Turn` (también se reconocen variantes comunes en español).
4. Si cargas foto y GLB, se prioriza el GLB. Si solo cargas la foto, se crea un humanoide estilizado adaptado a sus colores y proporciones estimadas. No existe una ruta alternativa de retrato 2D.
5. El motor no inventa las animaciones que no existan en el archivo: si no hay clips, no permite exportar como personaje 3D animado.

**Límite importante:** una fotografía 2D no contiene la geometría ni las partes ocultas necesarias para reconstruir por sí sola un cuerpo 3D fiel. Para conservar la identidad del personaje durante movimientos corporales reales se necesita su modelo 3D riggeado.

La voz dentro de la página todavía utiliza Puter.js y requiere internet. El script local `voice:generate` sigue siendo una herramienta de escritorio separada; no está conectado al navegador.

## Desarrollo

- `npm install`
- `npm run dev`
- `npm run build`

## Personajes GLB riggeados

La aplicación acepta un archivo `.glb` por personaje. Para que pueda actuar, el archivo debe incluir:

- Una malla **Skinned Mesh** conectada a un esqueleto con huesos.
- Clips de animación incluidos en el propio GLB.
- Nombres de clips reconocibles por acción, por ejemplo `Idle`, `Walk`, `Run`, `Talk`, `Wave`, `Point`, `Sit`, `Cry`, `Fall` o `Turn`.

Al generar el vídeo, el motor valida el esqueleto y los clips. El director inteligente selecciona el movimiento que corresponda a cada toma y realiza transiciones suaves entre animaciones. Un GLB estático o sin clips se rechaza con un mensaje explicativo; no se presenta como un personaje animado.

Los GLB se cargan directamente en el navegador. Para un rendimiento razonable en móviles, conviene usar modelos optimizados y mantenerlos por debajo de 100 MB.


## Perfil para Android de gama de entrada

En móviles Android con memoria estimada de hasta 4 GB (o cuando el navegador no informa ese dato), la página activa automáticamente un perfil prudente: salida de 480×854 en vertical o 854×480 en horizontal, 20 FPS, render WebGL a 0.75 de escala y límite de 20 MB por GLB. En equipos no clasificados como móviles de memoria limitada se conserva el perfil normal.

La estimación usa `navigator.deviceMemory` y `navigator.hardwareConcurrency` cuando el navegador los expone; son indicadores aproximados, no una lectura de la RAM física. El perfil reducido baja el consumo, pero no garantiza que la reconstrucción de una fotografía en un modelo 3D riggeado pueda ejecutarse en el teléfono: esa conversión IA completa todavía no está implementada en esta versión. La aplicación sigue usando Puter.js en línea para las voces.


## Conversión local de fotografía a personaje 3D

La página incluye un pipeline experimental de TripoSR exportado a ONNX y ejecutado con ONNX Runtime WebGPU. La foto se segmenta en el navegador, se reconstruye una malla 3D y se genera un esqueleto heurístico de 20 huesos con pesos de piel calculados por proximidad entre vértices y segmentos óseos. Se añade un hueso de mandíbula para que la apertura responda a la envolvente de audio. La foto no se envía a un servidor de generación.

- El encoder cuantizado requiere descargar aproximadamente 485 MB de pesos la primera vez; el navegador puede conservarlos en caché.
- Requiere un navegador y una GPU compatibles con WebGPU. La página comprueba la disponibilidad del adaptador antes de iniciar.
- En móviles con memoria estimada de hasta 4 GB se reduce la resolución de la malla. En dispositivos con 2 GB estimados o menos se detiene antes de descargar el modelo.
- El esqueleto de 20 huesos y los pesos son una aproximación geométrica; no equivalen al auto-rigging neuronal completo de UniRig. La calidad depende de la foto y de la forma reconstruida.
- Una sola imagen no contiene la parte trasera ni los detalles ocultos del personaje. No se garantiza anatomía perfecta, identidad facial ni deformación natural en todos los movimientos.
- La mandíbula sigue la intensidad general de la voz; no hay sincronización fonética exacta ni generación de morph targets faciales.
- La voz de la página todavía usa Puter.js y requiere internet. La conversión 3D se ejecuta localmente.

La validación de GitHub Actions comprueba dependencias, pruebas unitarias, compilación y empaquetado de los recursos web. No sustituye una prueba de inferencia con una fotografía real en cada modelo de teléfono.

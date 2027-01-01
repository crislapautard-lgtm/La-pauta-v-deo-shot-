# Progreso — La Pauta VideoShot

## Dirección fija del proyecto
La dirección visual solicitada para la generación remota es una fruti-novela en animación 3D CGI cinematográfica. Los proveedores Agnes y CogVideoX-3 reciben prompts 3D; el render final depende del modelo remoto. La interfaz local Canvas 2D permanece separada y no se presenta como un motor de render 3D.

## Estado de la rama
- Rama de trabajo: `fix/usar-fotos-y-escenarios-por-toma`
- Pull request: #25, contra `main`; todavía no está fusionado.
- La rama contiene el flujo de personajes PNG, nombres editables, voces por personaje y fondos separados por toma.

## Implementado en el motor 2D
- Dibujo vectorial del personaje con torso, cabeza, brazos, manos, piernas y pies separados.
- Movimiento de caminar/correr, balanceo corporal, respiración, inclinación de cabeza y parpadeo.
- Boca animada durante el diálogo con formas de visema aproximadas.
- Gestos de hablar, saludar, señalar, teléfono, abrazo y mano al pecho.
- Expresiones de alegría, tristeza, llanto, enojo y sorpresa.
- Director local que analiza diálogos, acciones explícitas, continuidad emocional y reacciones del personaje que escucha.
- Perfil de render reducido para móviles modestos.
- PNG subido utilizado como referencia cromática para piel, cabello y ropa; el personaje dibujado no conserva fielmente el rostro original.

## Cambios recientes en esta rama
- El PNG ya no se dibuja como una fotografía completa que solo se balancea; alimenta los colores del personaje cartoon 2D articulado.
- Se añadieron fondos obligatorios por toma y validación de archivos de personaje PNG.
- Se alinearon acciones que produce el director (por ejemplo, walk-away, hug y soft-gesture) con las poses que entiende el rig 2D.
- Se están retirando módulos y pruebas antiguos que no pertenecen al flujo 2D.

## Límites pendientes, sin ocultarlos
- El parecido facial con la fotografía es aproximado: el motor actual dibuja una caricatura vectorial a partir de colores, no convierte automáticamente la foto en una caricatura idéntica.
- La sincronización de boca es aproximada por texto/energía de audio, no alineación fonética perfecta.
- La voz actual depende de Puter.js y conexión a internet; no es un modelo de voz autónomo incluido en la página.
- La exportación depende de MediaRecorder y de los formatos que admita el navegador; Android puede producir WebM en lugar de MP4.
- Hace falta validar visualmente un vídeo completo con fotos reales, voces, subtítulos y varias tomas en un teléfono de gama baja.

## Verificación
- GitHub Actions ejecuta pruebas unitarias, pruebas del servidor, build de Vite, pruebas visuales 2D y E2E.
- No se considerará listo hasta que el último commit pase todas las comprobaciones y se inspeccione el vídeo exportado.
- No se fusionará el PR ni se publicará una versión final sin autorización del usuario.

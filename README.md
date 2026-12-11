# La Pauta VideoShot

Aplicación web en español para crear vídeos verticales u horizontales con personajes ilustrados 2D articulados, fotografías de referencia, guion por TOMAS, voces y subtítulos karaoke.

## Personajes 2D articulados

La página prepara cada personaje en un escenario Canvas 2D ligero. Todos los personajes se dibujan como caricaturas 2D completas. La fotografía se procesa localmente solo como referencia visual de color; no se pega como cara fotográfica. El rostro, cabello y cuerpo ilustrados se dibujan por piezas para poder animar brazos, piernas, cabeza y torso. La foto aporta una referencia aproximada de color para ropa, piel y cabello; no se conserva la identidad facial exacta. No se suben las fotografías a un servicio de generación y no se necesitan modelos GLB, WebGPU ni una GPU dedicada.

**Importante:** no es una reconstrucción automática perfecta de la fotografía ni una animación de cada píxel original. El resultado es una caricatura 2D estilizada dibujada desde cero; la foto solo aporta referencia cromática. El rostro es ilustrado y puede no parecerse exactamente a la persona fotografiada. Se recomienda una foto clara y bien iluminada para extraer mejor los colores.

- Gestos: hablar, saludar, señalar, usar el teléfono, consolar y abrazar.
- Movimiento: caminar, correr y salir de la escena; el director ajusta la actuación según el diálogo y la acción indicada.
- Expresiones: neutral, alegría, tristeza, llanto, enojo y sorpresa, con parpadeo, boca animada y respiración.
- Escenarios y subtítulos se componen en Canvas 2D; la captura se adapta a la cadencia del perfil móvil.
- Los perfiles de bajo consumo reducen resolución y FPS. El rendimiento depende del navegador y la memoria disponible; no se puede garantizar compatibilidad absoluta con todos los dispositivos.
- La voz web utiliza Puter.js y necesita conexión a internet. La prueba automatizada simula el servicio de voz, por lo que no demuestra la disponibilidad de Puter en todos los teléfonos.
- El contenedor y los códecs de vídeo disponibles dependen del navegador. La aplicación utiliza MediaRecorder; en navegadores Android puede ofrecer WebM en vez de MP4.

## Guion

Usa tantos encabezados `TOMA 1`, `TOMA 2`, etc., como necesites, y líneas con el formato `PERSONAJE: diálogo`. No existe un máximo fijo de tomas ni de líneas. Cada línea se convierte en el turno hablado por ese personaje; no se añade narrador ni voz en off. Puedes añadir una acción explícita al final, por ejemplo `[ACCIÓN: CAMINAR]`, `[ACCIÓN: LLORAR]` o `[ACCIÓN: SALIR]`. Los nombres del guion deben coincidir con los personajes añadidos en la página.

## Generar voces y vídeo con audio desde consola

El generador local `voice:generate` acepta las etiquetas `RUBEN:`, `LUISA:`, `ALVARO:` y `PLATANO:`. Consulta [VOCES_SIN_API.md](VOCES_SIN_API.md) para instalar eSpeak/FFmpeg y generar voces desde consola.

```bash
npm run voice:generate -- guion.txt --salida voz.mp3 --video video.mp4
```

## Validación

```bash
npm test
npm run build
npm run test:visual
npm run test:e2e
```

GitHub Actions valida el build, el render 2D, la captura de vídeo y la presencia de audio. Las pruebas de voz automatizadas usan un WAV sintético; no sustituyen una prueba con Puter.js real en cada dispositivo.

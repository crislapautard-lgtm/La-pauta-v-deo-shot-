# Hoja de ruta del generador propio de La Pauta VideoShot

La Pauta VideoShot será una aplicación de fruti-novela con personajes cartoon 2D articulados. El render debe ejecutarse con Canvas 2D y mantenerse ligero para Android de gama baja.

## Reglas de arquitectura
- Mantener el motor de personajes en 2D; no incorporar renderizadores, modelos ni dependencias 3D.
- Evitar modelos grandes y cargas de inteligencia artificial que excedan la memoria de teléfonos modestos.
- El navegador debe poder dibujar y animar las escenas sin GPU dedicada.
- No afirmar que una función neuronal está lista si no existe una ruta de inferencia funcional y una prueba de extremo a extremo.
- Preferir soluciones gratuitas y autoalojables; un servidor propio también requiere hardware y mantenimiento.

## Pipeline objetivo
1. **Director de guion:** analizar tomas, personajes, continuidad, emociones, acciones y encuadres.
2. **Diseñador cartoon 2D:** usar la imagen PNG como referencia para crear una ficha visual coherente por personaje y mejorar la variedad de rasgos.
3. **Rig 2D:** animar cabeza, torso, brazos, manos, piernas, ojos y boca con poses reutilizables.
4. **Actuación:** caminar, correr, abrazar, llorar, señalar, reaccionar y cambiar de expresión según cada toma.
5. **Voces:** mantener una voz independiente por personaje, sin narrador ni voz en off.
6. **Edición:** fondos por toma, transiciones, diálogos, subtítulos karaoke y mezcla de audio.
7. **Entrega móvil:** progreso claro, reintentos, límites de tamaño y exportación compatible con Android.

## Pendientes técnicos
- Mejorar la extracción de rasgos visuales para que cada caricatura se diferencie más y recuerde mejor su PNG de referencia.
- Añadir poses completas y transiciones para sentarse, arrodillarse, caer y levantarse.
- Mejorar la sincronización de labios mediante marcas temporales reales del audio.
- Validar el vídeo final con guiones de 2 a 6 tomas y personajes reales.
- Revisar duración, pista de audio, subtítulos y formato final en Chrome Android.
- Evaluar una voz local gratuita solo si cabe en los recursos disponibles; Puter.js actualmente requiere conexión.

## Estado honesto
El director local, el rig 2D, las voces mediante Puter.js y la grabación en navegador existen con distintos niveles de validación. El parecido facial exacto, la sincronización fonética perfecta y una voz autónoma dentro de la página todavía no están resueltos.

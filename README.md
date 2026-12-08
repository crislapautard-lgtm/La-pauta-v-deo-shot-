# Pauta Video Shot

Aplicación web en español para planificar un video de 30 segundos en seis tomas de 5 segundos, preparar prompts con continuidad visual, cargar los clips generados y unirlos en un MP4 descargable.

## Requisitos

- Node.js 20 o superior y npm.
- Un navegador moderno con WebAssembly.
- Para la primera carga del editor, conexión a internet para descargar FFmpeg.wasm desde unpkg.

## Ejecutar localmente

```bash
npm install
npm run dev
```

Para validar la compilación de producción:

```bash
npm run build
npm run preview
```

## Flujo de uso

1. Escribe la idea principal; la app propone seis prompts editables para contar una historia con continuidad visual.
2. Copia cada prompt a un generador de video IA externo y genera un clip por toma. Cada clip debe tener al menos 5 segundos.
3. Carga los seis clips. Se aceptan formatos de video que FFmpeg pueda leer.
4. Pulsa **Crear video de 30 s**. FFmpeg.wasm recorta cada clip a 5 segundos, lo ajusta a 1280 × 720, elimina el audio y une los seis segmentos.
5. Revisa el resultado y descarga el MP4.

## Alcance actual

Esta versión organiza el proceso y ensambla clips generados por el usuario, pero **no se conecta por sí sola a un proveedor de generación de video IA**. Hace falta elegir un proveedor e integrar su API, con sus credenciales y costes, para que la generación de los seis clips ocurra dentro de la app. Los prompts se preparan en el navegador; los videos se procesan localmente y no se envían a un servidor de esta aplicación.

La exportación usa FFmpeg.wasm y puede consumir bastante memoria o tardar en teléfonos y equipos modestos. Para mejores resultados, usa clips cortos y archivos de tamaño moderado. Los segmentos se exportan sin audio para que la unión sea consistente.

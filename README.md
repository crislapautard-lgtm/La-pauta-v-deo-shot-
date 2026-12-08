# Pauta Video Shot

Aplicación web en español para preparar un video de 30 segundos a partir de un guion y seis imágenes.

## Uso
1. Escribe o pega el guion.
2. Sube una imagen para cada una de las seis tomas.
3. Pulsa **Generar video**. En el navegador se anima cada imagen durante cinco segundos y se unen las seis tomas en un único MP4 de 30 segundos.
4. Pulsa **Descargar video MP4 (30 s)** para guardar el archivo final.

El procesamiento es local en el navegador; no se suben las imágenes a un servidor. El resultado aplica movimiento de zoom/pan a las imágenes. No genera voz ni usa un servicio externo de generación de video.

## Desarrollo
- `npm install`
- `npm run dev`
- `npm run build`

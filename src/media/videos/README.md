# Videos Locales de Ejercicios

Coloca tus videos cortos (`.mp4` o `.webm`, idealmente comprimidos en H.264/VP9 y de menos de 10-15 MB para carga rápida en GitHub Pages) dentro de la carpeta correspondiente:

- `src/media/videos/morning/<id-del-ejercicio>.mp4`
- `src/media/videos/strength/<id-del-ejercicio>.mp4`
- `src/media/videos/night/<id-del-ejercicio>.mp4`

## Detección automática
Cuando hagas `git push` (o ejecutes `node src/scripts/generate-manifest.mjs`), el generador detecta automáticamente si existe el video referenciado en `[media].video` o un archivo `<id>.mp4` / `<id>.webm` en la carpeta de la categoría.

- Si el video **existe**, la app muestra el reproductor en bucle silencioso con control de pausa, velocidad (`0.5×`, `0.75×`, `1×`, `1.25×`) y modo espejo.
- Si el video **todavía no existe**, la app muestra automáticamente el diagrama geométrico animado de ritmo/tempo junto con la guía técnica paso a paso.

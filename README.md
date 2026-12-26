# AXION · Rutina Personal (GitHub Pages + TOML + Google Drive CSV)

Aplicación estática, instalable como PWA y lista para **GitHub Pages**, diseñada para organizar y ejecutar tu rutina diaria en tres bloques:

1. **Mañana (`01-morning`)** — Activación, respiración y movilidad articular.
2. **Fuerza (`02-strength`)** — Sobrecarga progresiva con splits por día de la semana y control de peso/RPE.
3. **Noche (`03-night`)** — Descompresión espinal, estiramiento y respiración parasimpática.

---

## Arquitectura del Proyecto

Todo el código vive dentro de `src/` y `index.html` en la raíz actúa como punto de carga limpio para GitHub Pages:

```text
.
├── index.html                           # Cargador raíz + metadatos SEO/PWA
├── manifest.webmanifest                 # Manifiesto PWA (rutas relativas)
├── sw.js                                # Service Worker para uso offline
├── .github/workflows/deploy-pages.yml   # Reconstruye manifest.json y despliega GitHub Pages
└── src/
    ├── config/app.toml                  # Horarios, audio y configuración de Google Drive
    ├── data/manifest.json               # Índice auto-generado de carpetas TOML y videos
    ├── icons/                           # Iconos SVG y PNG de la PWA
    ├── media/videos/                    # Carpeta para videos locales (.mp4 / .webm)
    │   ├── morning/
    │   ├── strength/
    │   └── night/
    ├── routines/
    │   ├── 01-morning/                  # _category.toml + ejercicios .toml
    │   ├── 02-strength/                 # _category.toml + ejercicios .toml
    │   └── 03-night/                    # _category.toml + ejercicios .toml
    ├── scripts/generate-manifest.mjs    # Escanea .toml y videos locales -> src/data/manifest.json
    ├── styles/                          # Tokens, bordes matemáticos flotantes, layout y runner
    └── js/                              # Parser TOML, estado, audio, runner, tempo SVG y Drive sync
```

---

## Cómo agregar o editar ejercicios (`.toml`)

1. Crea o edita un archivo `.toml` dentro de `src/routines/01-morning/`, `02-strength/` o `03-night/`.
2. Usa `order = 1`, `order = 2`, etc. para definir el orden y `enabled = true` o `false` para mostrar/ocultar un ejercicio sin borrarlo.
3. Usa `days = ["lun", "mie", "vie"]` (o los 7 días) para asignar días específicos a cada ejercicio.
4. Al hacer `git push` a `main`, el workflow `.github/workflows/deploy-pages.yml` ejecuta automáticamente `node src/scripts/generate-manifest.mjs` y publica el sitio actualizado en GitHub Pages.

Para probar localmente después de añadir archivos `.toml` o videos:

```bash
node src/scripts/generate-manifest.mjs
python3 -m http.server 8080
```

---

## Cómo agregar videos locales

Coloca tu video (`.mp4` o `.webm`) en `src/media/videos/<categoria>/<id-del-ejercicio>.mp4` (por ejemplo `src/media/videos/strength/flexiones-tempo.mp4`).

- Si el archivo existe, la tarjeta de detalle mostrará automáticamente el reproductor en bucle silencioso con pausa, velocidades (`0.5×`, `0.75×`, `1×`, `1.25×`) y modo espejo.
- Si todavía no existe, la app renderiza automáticamente un **diagrama geométrico animado de tempo o respiración** junto con los pasos técnicos, músculos trabajados y errores comunes.

---

## Sincronización por sesión con Google Drive (CSV gratis sin backend)

El registro de progreso usa **Google Identity Services (OAuth 2.0 en navegador)** con el permiso mínimo `drive.file` (solo accede a la carpeta `PersonalDevelopment_Rutinas` y al archivo `progreso_rutinas.csv` creados por esta app):

- El token de acceso vive **únicamente en memoria RAM** durante la sesión abierta. Al recargar la pestaña se pierde automáticamente.
- El archivo `progreso_rutinas.csv` es UTF-8 con BOM, compatible directamente con Google Sheets y Microsoft Excel.
- También puedes descargar o importar tu CSV localmente en cualquier momento sin conectar Drive.

### Configuración única del OAuth Client ID (gratis)
1. En [Google Cloud Console](https://console.cloud.google.com/), crea un proyecto y habilita **Google Drive API**.
2. Configura la pantalla de consentimiento OAuth como **Externo** y agrega tu correo como usuario de prueba.
3. En **Credenciales → Crear credenciales → ID de cliente OAuth → Aplicación web**, agrega en **Orígenes de JavaScript autorizados**:
   - `https://david-peralta-rd.github.io`
   - `http://localhost:8080` (opcional para pruebas locales)
4. Pega tu **Client ID** en `src/config/app.toml` en el campo `client_id` (o ingrésalo directamente en el panel **Drive · Conectar** dentro de la app).

---

## Activar GitHub Pages en tu repositorio

En GitHub ve a **Settings → Pages → Build and deployment → Source** y selecciona **GitHub Actions**. En cuanto subas a `main`, el sitio quedará publicado automáticamente en:

`https://david-peralta-rd.github.io/PersonalDevelopment/`
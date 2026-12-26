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
    │   ├── 01-morning/                  # category.toml + ejercicios .toml
    │   ├── 02-strength/                 # category.toml + ejercicios .toml
    │   └── 03-night/                    # category.toml + ejercicios .toml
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

## Personalización visual (sin tocar código) y archivos portables

Cualquier persona que use la página puede adaptarla a su propia rutina desde el botón **⚙ Configurar**:
- **Bloques y horarios:** cambiar nombres, títulos, subtítulos y ventanas horarias de Mañana, Tarde/Fuerza y Noche.
- **Tiempos y visibilidad:** ajustar series, repeticiones, segundos, descansos, tempo y días de cualquier ejercicio, u ocultar los que no realice.
- **Ejercicios propios:** crear nuevos ejercicios en cualquier bloque con su `id` y video vinculado.
- **Portabilidad (`config_personal.json` + CSV):** en **Datos / CSV** se pueden exportar e importar tanto el historial (`progreso_rutinas.csv`) como la configuración personal (`config_personal.json`) sin necesidad de cuenta ni backend.

---

## Videos de ejercicios (Carpeta local, Google Drive opcional o repositorio)

La vinculación funciona por `id` de ejercicio (`<id>.mp4`, `.webm` o `.mov`) siguiendo esta prioridad automática:
1. **Video local cargado en esta sesión** (desde **Datos / CSV → 📂 Vincular carpeta local** o desde **Detalles** de cada ejercicio; 0 configuración, sin subir archivos).
2. **Video personal en Google Drive** (si tu sesión está conectada y subiste el video desde la app).
3. **Video local del repositorio** en `src/media/videos/<categoria>/<id>.mp4` (o el definido en `[media].video`).
4. **Diagrama geométrico animado de tempo o respiración** junto con pasos técnicos, respiración y errores comunes.

---

## Sincronización opcional por sesión con Google Drive (CSV, Config y Videos)

Quien desee nube propia gratuita puede conectar su propio Google OAuth Client ID en **Datos / CSV → Google Drive Opcional** (usando el permiso mínimo `drive.file`). Al conectar, la app crea y sincroniza automáticamente:

```text
PersonalDevelopment_Rutinas/
├── progreso_rutinas.csv       # Historial compatible con Excel y Google Sheets
├── config_personal.json       # Títulos, horarios, tiempos y ejercicios propios
└── videos/
    ├── morning/
    ├── strength/
    └── night/
```

- El token de acceso y la caché temporal de reproducción (`Blob URLs`) viven **únicamente en memoria RAM** durante la sesión abierta y se liberan automáticamente al recargar la pestaña.
- Dentro de la página tienes el botón **? Ayuda** con la guía paso a paso y preguntas frecuentes (FAQ).

### Configuración única del OAuth Client ID (opcional, gratis)
1. En [Google Cloud Console](https://console.cloud.google.com/), crea un proyecto y habilita **Google Drive API**.
2. Configura la pantalla de consentimiento OAuth como **Externo** y agrega tu correo como usuario de prueba.
3. En **Credenciales → Crear credenciales → ID de cliente OAuth → Aplicación web**, agrega en **Orígenes de JavaScript autorizados**:
   - `https://david-peralta-rd.github.io`
   - `http://localhost:8080` (opcional para pruebas locales)
4. Pega tu **Client ID** en `src/config/app.toml` en el campo `client_id` o ingrésalo en **Datos / CSV → Google Drive Opcional**.

---

## Activar GitHub Pages en tu repositorio

En GitHub ve a **Settings → Pages → Build and deployment → Source** y selecciona **GitHub Actions**. En cuanto subas a `main`, el sitio quedará publicado automáticamente en:

`https://david-peralta-rd.github.io/PersonalDevelopment/`
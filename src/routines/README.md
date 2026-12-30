# Carpetas de Rutinas (`.toml`)

Las carpetas `01-morning/`, `02-strength/` y `03-night/` están limpias para que cada usuario cree sus propios ejercicios desde la interfaz (**⚙ Configurar → + Crear Ejercicio**) y los guarde en su **Google Drive** (`config_personal.json`) o mediante **Exportar / Importar JSON**.

Si también deseas dejar ejercicios fijos en el repositorio mediante archivos `.toml`, crea un archivo (por ejemplo `01-pesas-en-mancuerna.toml`) dentro de la carpeta correspondiente siguiendo esta plantilla:

```toml
id = "tarde_01_pesas_en_mancuerna"
name = "Pesas en Mancuerna"
subtitle = "Fuerza controlada"
order = 1
enabled = true

days = ["lun", "mie", "vie"]
split = "Fuerza"

mode = "reps" # "reps" o "time"
sets = 4
reps = "10-12"
duration_sec = 0
rest_sec = 75
tempo = "3-1-1-0"
track_weight = true
default_weight_kg = 12

muscles_primary = ["Brazos", "Espalda"]
breathing = "Inhala al bajar, exhala al subir."
cues = [
  "Mantén la postura estable y controla el recorrido."
]
common_mistakes = [
  "Usar impulso excesivo."
]

[media]
video = "src/media/videos/strength/tarde_01_pesas_en_mancuerna.mp4"

[visual]
pattern = "wave"
formula = "W = ∫ F·dx"
```

/**
 * Motor de configuración personal portable (config_personal.json) y
 * vinculación de videos locales por sesión (emparejados por id de ejercicio).
 *
 * Permite a cualquier usuario personalizar:
 * - Títulos, nombres, subtítulos y ventanas horarias de Mañana / Tarde-Fuerza / Noche.
 * - Tiempos, series, repeticiones, descanso, tempo, días o visibilidad de cualquier ejercicio.
 * - Ejercicios propios creados desde la interfaz en cualquier bloque (sin editar .toml).
 * - Exportar/Importar config_personal.json manualmente o sincronizarlo en Google Drive.
 */

export function createEmptyPersonalConfig() {
  return {
    version: 1,
    updatedAt: null,
    // { morning: { name, title, subtitle, start_hour, end_hour, estimated_minutes }, ... }
    categories: {},
    // { "strength::flexiones-tempo": { name, sets, reps, duration_sec, rest_sec, tempo, days, enabled, ... } }
    exerciseOverrides: {},
    // [{ id, categoryId, name, subtitle, order, enabled, days, split, mode, sets, reps, duration_sec, rest_sec, tempo, ... }]
    customExercises: []
  };
}

export function normalizePersonalConfig(raw) {
  const base = createEmptyPersonalConfig();
  if (!raw || typeof raw !== 'object') return base;
  return {
    version: Number(raw.version) || 1,
    updatedAt: raw.updatedAt || null,
    categories: raw.categories && typeof raw.categories === 'object' ? { ...raw.categories } : {},
    exerciseOverrides:
      raw.exerciseOverrides && typeof raw.exerciseOverrides === 'object'
        ? { ...raw.exerciseOverrides }
        : {},
    customExercises: Array.isArray(raw.customExercises)
      ? raw.customExercises.map((ex) => ({ ...ex }))
      : []
  };
}

/**
 * Formatea una ventana horaria legible "05:00 — 12:00" a partir de horas enteras (0..23).
 */
export function formatTimeWindow(startHour, endHour) {
  const s = ((Number(startHour) || 0) % 24 + 24) % 24;
  const e = ((Number(endHour) || 0) % 24 + 24) % 24;
  return `${String(s).padStart(2, '0')}:00 — ${String(e).padStart(2, '0')}:00`;
}

/**
 * Construye el horario efectivo (para detección automática del bloque según hora local)
 * combinando app.toml base + horas elegidas por el usuario.
 */
export function buildEffectiveSchedule(baseConfig = {}, personalConfig = createEmptyPersonalConfig()) {
  const baseSched = baseConfig.schedule || {};
  const cats = personalConfig.categories || {};
  return {
    morning_start: Number(cats.morning?.start_hour ?? baseSched.morning_start ?? 5),
    morning_end: Number(cats.morning?.end_hour ?? baseSched.morning_end ?? 12),
    strength_start: Number(cats.strength?.start_hour ?? baseSched.strength_start ?? 12),
    strength_end: Number(cats.strength?.end_hour ?? baseSched.strength_end ?? 20),
    night_start: Number(cats.night?.start_hour ?? baseSched.night_start ?? 20),
    night_end: Number(cats.night?.end_hour ?? baseSched.night_end ?? 5)
  };
}

/**
 * Aplica personalConfig sobre baseCategories (cargadas de los .toml) devolviendo
 * un nuevo arreglo de categorías listas para renderizar sin mutar los .toml base.
 */
export function applyPersonalConfig(baseCategories = [], personalConfig = createEmptyPersonalConfig()) {
  const cfg = normalizePersonalConfig(personalConfig);

  return baseCategories.map((baseCat) => {
    const catPatch = cfg.categories[baseCat.id] || {};
    const startHour = Number(catPatch.start_hour ?? baseCat.start_hour ?? 0);
    const endHour = Number(catPatch.end_hour ?? baseCat.end_hour ?? 0);

    const mergedBaseExercises = (baseCat.exercises || []).map((ex) => {
      const key = `${baseCat.id}::${ex.id}`;
      const patch = cfg.exerciseOverrides[key];
      if (!patch) return { ...ex, _isCustom: false, _hasOverride: false };
      return {
        ...ex,
        ...patch,
        id: ex.id,
        _isCustom: false,
        _hasOverride: true
      };
    });

    const customsForCat = cfg.customExercises
      .filter((ex) => ex.categoryId === baseCat.id)
      .map((ex, idx) => ({
        difficulty: 'Personalizado',
        equipment: ['Personal'],
        muscles_primary: [],
        muscles_secondary: [],
        cues: [],
        common_mistakes: [],
        breathing: '',
        visual: { pattern: ex.mode === 'time' ? 'breath' : 'wave', formula: 'f(t) = custom' },
        _videoExists: false,
        _videoPath: `src/media/videos/${baseCat.id}/${ex.id}.mp4`,
        _sourceFile: 'config_personal.json',
        ...ex,
        order: Number.isFinite(Number(ex.order)) ? Number(ex.order) : 100 + idx,
        enabled: ex.enabled !== false,
        _isCustom: true,
        _hasOverride: true
      }));

    const allExercises = [...mergedBaseExercises, ...customsForCat].sort(
      (a, b) => (Number(a.order) || 999) - (Number(b.order) || 999)
    );

    return {
      ...baseCat,
      ...catPatch,
      id: baseCat.id,
      start_hour: startHour,
      end_hour: endHour,
      time_window:
        catPatch.start_hour !== undefined || catPatch.end_hour !== undefined
          ? formatTimeWindow(startHour, endHour)
          : baseCat.time_window || formatTimeWindow(startHour, endHour),
      exercises: allExercises
    };
  });
}

export const CATEGORY_ID_PREFIX = {
  morning: 'manana',
  strength: 'tarde',
  night: 'noche'
};

export function getCategoryPrefix(categoryId) {
  if (CATEGORY_ID_PREFIX[categoryId]) return CATEGORY_ID_PREFIX[categoryId];
  return formatExerciseSlug(categoryId) || 'bloque';
}

/**
 * Formatea un nombre de ejercicio en minúsculas separadas por guion bajo.
 * Ejemplo: "Pesas en Mancuerna" -> "pesas_en_mancuerna"
 */
export function formatExerciseSlug(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

/**
 * Calcula el siguiente número secuencial disponible dentro de una categoría (1, 2, 3...).
 */
export function getNextExerciseNumber(categoryId, existingExercises = []) {
  const prefix = getCategoryPrefix(categoryId);
  const seqRe = new RegExp(`^${prefix}_(\\d+)_`);
  let maxNum = existingExercises.length;

  for (const ex of existingExercises) {
    const orderNum = Number(ex.order);
    if (Number.isFinite(orderNum) && orderNum > maxNum) {
      maxNum = orderNum;
    }
    const match = String(ex.id || '').match(seqRe);
    if (match) {
      const parsed = Number(match[1]);
      if (Number.isFinite(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }

  return maxNum + 1;
}

/**
 * Genera el ID único y nombre base de video para un ejercicio en su categoría:
 * Formato: `<manana|tarde|noche>_<NN>_<nombre_formateado>`
 * Ejemplo: `tarde_01_pesas_en_mancuerna`
 */
export function buildUniqueExerciseId(categoryId, name, existingExercises = []) {
  const prefix = getCategoryPrefix(categoryId);
  const slug = formatExerciseSlug(name) || 'ejercicio';
  const existingIds = new Set(existingExercises.map((e) => String(e.id || '').toLowerCase()));

  let num = getNextExerciseNumber(categoryId, existingExercises);
  let candidate = `${prefix}_${String(num).padStart(2, '0')}_${slug}`;
  while (existingIds.has(candidate)) {
    num += 1;
    candidate = `${prefix}_${String(num).padStart(2, '0')}_${slug}`;
  }
  return candidate;
}

/**
 * Verifica si ya existe un ejercicio con el mismo nombre formateado en la misma carpeta/categoría.
 */
export function findDuplicateExerciseInCategory(
  name,
  existingExercises = [],
  excludeExerciseId = null
) {
  const targetSlug = formatExerciseSlug(name);
  if (!targetSlug) return null;

  for (const ex of existingExercises) {
    if (excludeExerciseId && ex.id === excludeExerciseId) continue;
    const existingSlug = formatExerciseSlug(ex.name);
    const idStripped = String(ex.id || '')
      .toLowerCase()
      .replace(/^(manana|tarde|noche)_\d+_/, '');
    if (existingSlug === targetSlug || idStripped === targetSlug) {
      return { existing: ex, slug: targetSlug };
    }
  }
  return null;
}

/**
 * Alias de compatibilidad.
 */
export function slugifyExerciseId(name) {
  return formatExerciseSlug(name) || `ejercicio_${Date.now().toString(36)}`;
}

/**
 * Descarga la configuración personal como JSON portable.
 */
export function downloadPersonalConfigJson(personalConfig) {
  const payload = {
    ...normalizePersonalConfig(personalConfig),
    updatedAt: new Date().toISOString()
  };
  const blob = new Blob([JSON.stringify(payload, null, 2) + '\n'], {
    type: 'application/json;charset=utf-8'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'config_personal.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Lee y valida un archivo JSON de configuración personal.
 */
export async function readPersonalConfigFile(file) {
  const text = await file.text();
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('El archivo JSON no contiene una configuración válida.');
  }
  return normalizePersonalConfig(parsed);
}

/* ---------- Caché en memoria para videos locales elegidos en esta sesión ---------- */

const localSessionVideos = new Map(); // `${categoryId}::${exerciseId}` -> { url, name, size }

const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v)$/i;

const FOLDER_ALIASES = {
  morning: 'morning',
  '01-morning': 'morning',
  manana: 'morning',
  mañana: 'morning',
  strength: 'strength',
  '02-strength': 'strength',
  fuerza: 'strength',
  tarde: 'strength',
  night: 'night',
  '03-night': 'night',
  noche: 'night'
};

export function getLocalSessionVideo(categoryId, exerciseId) {
  return localSessionVideos.get(`${categoryId}::${exerciseId}`) || null;
}

export function getLocalSessionVideoCount() {
  return localSessionVideos.size;
}

export function setLocalSessionVideo(categoryId, exerciseId, file) {
  if (!file) return null;
  const key = `${categoryId}::${exerciseId}`;
  const prev = localSessionVideos.get(key);
  if (prev?.url) {
    try {
      URL.revokeObjectURL(prev.url);
    } catch {
      // ignore
    }
  }
  const entry = {
    url: URL.createObjectURL(file),
    name: file.name,
    size: file.size
  };
  localSessionVideos.set(key, entry);
  return entry;
}

export function removeLocalSessionVideo(categoryId, exerciseId) {
  const key = `${categoryId}::${exerciseId}`;
  const prev = localSessionVideos.get(key);
  if (prev?.url) {
    try {
      URL.revokeObjectURL(prev.url);
    } catch {
      // ignore
    }
  }
  localSessionVideos.delete(key);
}

export function clearAllLocalSessionVideos() {
  for (const entry of localSessionVideos.values()) {
    if (entry?.url) {
      try {
        URL.revokeObjectURL(entry.url);
      } catch {
        // ignore
      }
    }
  }
  localSessionVideos.clear();
}

/**
 * Empareja automáticamente una lista de archivos (de una carpeta local o selección múltiple)
 * con los ejercicios existentes usando el nombre de archivo `<id>.mp4` y carpeta opcional.
 */
export function matchLocalVideoFiles(fileList, categories = []) {
  const files = Array.from(fileList || []).filter((f) => VIDEO_EXT_RE.test(f.name || ''));
  let matched = 0;
  const unmatched = [];

  // Build lookup: exerciseId -> [categoryId, ...]
  const byId = new Map();
  for (const cat of categories) {
    for (const ex of cat.exercises || []) {
      const list = byId.get(ex.id) || [];
      list.push(cat.id);
      byId.set(ex.id, list);
    }
  }

  for (const file of files) {
    const baseId = file.name.replace(VIDEO_EXT_RE, '').trim();
    const relPath = (file.webkitRelativePath || '').toLowerCase();
    const segments = relPath.split('/').filter(Boolean);

    // Detect category folder from path if present
    let hintedCat = null;
    for (let i = segments.length - 2; i >= 0; i -= 1) {
      const alias = FOLDER_ALIASES[segments[i]];
      if (alias) {
        hintedCat = alias;
        break;
      }
    }

    const matchingCats = byId.get(baseId) || [];
    if (hintedCat && matchingCats.includes(hintedCat)) {
      setLocalSessionVideo(hintedCat, baseId, file);
      matched += 1;
    } else if (matchingCats.length > 0) {
      for (const catId of matchingCats) {
        setLocalSessionVideo(catId, baseId, file);
      }
      matched += 1;
    } else if (hintedCat) {
      // Even if an exercise hasn't been created yet under that id, keep indexed by hinted folder
      setLocalSessionVideo(hintedCat, baseId, file);
      matched += 1;
    } else {
      unmatched.push(file.name);
    }
  }

  return { totalVideoFiles: files.length, matched, unmatched };
}

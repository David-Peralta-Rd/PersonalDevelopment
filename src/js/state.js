/**
 * Estado central reactivo en memoria.
 * Nota de diseño: el token OAuth de Google Drive, los registros CSV, la configuración
 * personal y los videos de sesión viven en memoria (al recargar se cierra la sesión).
 */

import {
  getLocalDateISO,
  getLocalTimeHMS,
  getTodayWeekdayKey,
  getRecommendedCategoryId
} from './schedule.js';
import {
  createEmptyPersonalConfig,
  normalizePersonalConfig,
  applyPersonalConfig,
  buildEffectiveSchedule,
  buildUniqueExerciseId,
  findDuplicateExerciseInCategory,
  formatExerciseSlug
} from './personal-config.js';

const listeners = new Set();

export const state = {
  loaded: false,
  error: null,
  config: {},
  baseCategories: [],
  personalConfig: createEmptyPersonalConfig(),
  categories: [],
  recommendedCategoryId: 'morning',
  activeCategoryId: 'morning',
  todayWeekday: getTodayWeekdayKey(),
  selectedDay: 'today', // 'today' | 'all' | 'lun'..'dom'
  audioEnabled: true,

  // Registro de progreso en sesión (sincronizable con CSV en Google Drive o exportable localmente)
  logs: [],

  // Estado efímero de sesión con Google Drive (nunca se guarda el token en localStorage)
  drive: {
    clientId: '',
    folderName: 'PersonalDevelopment_Rutinas',
    csvFilename: 'progreso_rutinas.csv',
    configFilename: 'config_personal.json',
    connected: false,
    connecting: false,
    syncing: false,
    folderId: null,
    videosFolderId: null,
    videoFoldersByCategory: {}, // { morning: folderId, strength: folderId, night: folderId }
    fileId: null,
    configFileId: null,
    videos: {}, // { "strength::flexiones-tempo": { fileId, name, mimeType, size, modifiedTime } }
    videoLoadingKey: null,
    videoUpload: null, // { key, percent, fileName } | null
    lastSyncAt: null,
    dirty: false,
    configDirty: false,
    statusMessage: 'Desconectado · Modo local (CSV y archivos)'
  },

  // Modales activos
  detailExerciseKey: null, // `${categoryId}::${exerciseId}`
  driveModalOpen: false,
  driveTab: 'local', // 'local' | 'drive'
  historyModalOpen: false,
  helpModalOpen: false,
  helpTab: 'guide', // 'guide' | 'faq'
  configModalOpen: false,
  configTab: 'blocks', // 'blocks' | 'exercises' | 'new'
  editingExerciseKey: null // `${categoryId}::${exerciseId}`
};

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notify(reason = 'state') {
  for (const fn of listeners) {
    try {
      fn(state, reason);
    } catch (err) {
      console.error('[state listener error]', err);
    }
  }
}

export function setState(patch, reason = 'state') {
  Object.assign(state, patch);
  notify(reason);
}

export function setDriveState(patch, reason = 'drive') {
  Object.assign(state.drive, patch);
  notify(reason);
}

function recomputeCategoriesAndSchedule() {
  state.categories = applyPersonalConfig(state.baseCategories, state.personalConfig);
  const effSchedule = buildEffectiveSchedule(state.config, state.personalConfig);
  state.recommendedCategoryId = getRecommendedCategoryId(effSchedule);
}

export function setBaseRoutines(config, baseCategories) {
  state.config = config || {};
  state.baseCategories = baseCategories || [];
  recomputeCategoriesAndSchedule();
}

export function setPersonalConfig(nextConfig, { markDirty = true } = {}) {
  state.personalConfig = normalizePersonalConfig(nextConfig);
  state.personalConfig.updatedAt = new Date().toISOString();
  recomputeCategoriesAndSchedule();
  if (markDirty) {
    state.drive.configDirty = true;
  }
  notify();
}

export function updateCategoryPreference(categoryId, patch) {
  const next = normalizePersonalConfig(state.personalConfig);
  next.categories[categoryId] = {
    ...(next.categories[categoryId] || {}),
    ...patch
  };
  setPersonalConfig(next, { markDirty: true });
}

export function saveExerciseCustomization(categoryId, exerciseId, patch) {
  const cat = state.categories.find((c) => c.id === categoryId);
  const existingList = cat?.exercises || [];

  if (patch.name !== undefined) {
    const trimmedName = String(patch.name || '').trim();
    if (!trimmedName || !formatExerciseSlug(trimmedName)) {
      throw new Error('Ingresa un nombre válido para el ejercicio.');
    }
    const dup = findDuplicateExerciseInCategory(trimmedName, existingList, exerciseId);
    if (dup) {
      throw new Error(
        `Ya existe "${dup.existing.name}" (${dup.slug}) en la carpeta de ${cat?.name || categoryId}. No puede haber dos nombres iguales en la misma carpeta.`
      );
    }
  }

  const next = normalizePersonalConfig(state.personalConfig);
  const customIdx = next.customExercises.findIndex(
    (item) => item.categoryId === categoryId && item.id === exerciseId
  );

  if (customIdx !== -1) {
    next.customExercises[customIdx] = {
      ...next.customExercises[customIdx],
      ...patch
    };
  } else {
    const key = `${categoryId}::${exerciseId}`;
    next.exerciseOverrides[key] = {
      ...(next.exerciseOverrides[key] || {}),
      ...patch
    };
  }
  setPersonalConfig(next, { markDirty: true });
}

export function resetExerciseCustomization(categoryId, exerciseId) {
  const next = normalizePersonalConfig(state.personalConfig);
  const key = `${categoryId}::${exerciseId}`;
  delete next.exerciseOverrides[key];
  setPersonalConfig(next, { markDirty: true });
}

export function addCustomExercise({
  categoryId,
  name,
  subtitle = '',
  split = 'Personalizado',
  days = ['lun', 'mar', 'mie', 'jue', 'vie', 'sab', 'dom'],
  mode = 'reps',
  sets = 3,
  reps = '10-12',
  duration_sec = 45,
  rest_sec = 60,
  tempo = '2-1-2-0',
  track_weight = false,
  default_weight_kg = 0,
  breathing = '',
  cues = [],
  common_mistakes = [],
  muscles_primary = []
}) {
  const trimmedName = String(name || '').trim();
  if (!trimmedName || !formatExerciseSlug(trimmedName)) {
    throw new Error('Ingresa un nombre válido para el ejercicio.');
  }

  const next = normalizePersonalConfig(state.personalConfig);
  const cat = state.categories.find((c) => c.id === categoryId);
  const existingList = cat?.exercises || [];

  const dup = findDuplicateExerciseInCategory(trimmedName, existingList);
  if (dup) {
    throw new Error(
      `Ya existe "${dup.existing.name}" (${dup.slug}) en la carpeta de ${cat?.name || categoryId}. No puede haber dos nombres iguales en la misma carpeta.`
    );
  }

  const finalId = buildUniqueExerciseId(categoryId, trimmedName, existingList);
  const maxOrder = existingList.reduce(
    (max, ex) => Math.max(max, Number(ex.order) || 0),
    0
  );

  const newExercise = {
    id: finalId,
    categoryId,
    name: trimmedName,
    subtitle: String(subtitle || '').trim(),
    order: maxOrder + 1,
    enabled: true,
    days: Array.isArray(days) && days.length > 0 ? days : ['lun', 'mar', 'mie', 'jue', 'vie', 'sab', 'dom'],
    split: String(split || 'Personalizado').trim(),
    mode: mode === 'time' ? 'time' : 'reps',
    sets: Math.max(1, Number(sets) || 3),
    reps: mode === 'time' ? '' : String(reps || '10'),
    duration_sec: mode === 'time' ? Math.max(5, Number(duration_sec) || 45) : 0,
    rest_sec: Math.max(0, Number(rest_sec) || 0),
    tempo: String(tempo || '2-1-2-0').trim(),
    track_weight: Boolean(track_weight),
    default_weight_kg: Number(default_weight_kg) || 0,
    breathing: String(breathing || '').trim(),
    cues: Array.isArray(cues) ? cues.filter(Boolean) : [],
    common_mistakes: Array.isArray(common_mistakes) ? common_mistakes.filter(Boolean) : [],
    muscles_primary: Array.isArray(muscles_primary) ? muscles_primary.filter(Boolean) : []
  };

  next.customExercises.push(newExercise);
  setPersonalConfig(next, { markDirty: true });
  return newExercise;
}

export function deleteCustomExercise(categoryId, exerciseId) {
  const next = normalizePersonalConfig(state.personalConfig);
  next.customExercises = next.customExercises.filter(
    (item) => !(item.categoryId === categoryId && item.id === exerciseId)
  );
  setPersonalConfig(next, { markDirty: true });
}

export function getActiveCategory() {
  return state.categories.find((c) => c.id === state.activeCategoryId) || state.categories[0] || null;
}

export function findExercise(categoryId, exerciseId) {
  const cat = state.categories.find((c) => c.id === categoryId);
  if (!cat) return null;
  const ex = cat.exercises.find((e) => e.id === exerciseId);
  return ex ? { category: cat, exercise: ex } : null;
}

export function getEffectiveDayKey() {
  return state.selectedDay === 'today' ? state.todayWeekday : state.selectedDay;
}

/**
 * Devuelve cuántas series de un ejercicio se completaron hoy.
 */
export function getCompletedSetsToday(categoryId, exerciseId) {
  const today = getLocalDateISO();
  return state.logs
    .filter((row) => row.fecha === today && row.bloque === categoryId && row.ejercicio_id === exerciseId)
    .reduce((sum, row) => sum + (Number(row.series_completadas) || 0), 0);
}

/**
 * Último peso registrado (útil para prellenar peso en fuerza al volver de Drive).
 */
export function getLastWeightForExercise(exerciseId, fallback = 0) {
  for (let i = state.logs.length - 1; i >= 0; i -= 1) {
    const row = state.logs[i];
    if (row.ejercicio_id === exerciseId && Number(row.peso_kg) > 0) {
      return Number(row.peso_kg);
    }
  }
  return Number(fallback) || 0;
}

/**
 * Registra una serie o ejercicio completado en memoria.
 */
export function appendProgressLog({
  categoryId,
  exercise,
  setsDone = 1,
  repsOrSec = '',
  weightKg = 0,
  rpe = '',
  notes = ''
}) {
  const now = new Date();
  const entry = {
    fecha: getLocalDateISO(now),
    hora: getLocalTimeHMS(now),
    bloque: categoryId,
    ejercicio_id: exercise.id,
    ejercicio_nombre: exercise.name,
    series_objetivo: Number(exercise.sets) || 1,
    series_completadas: Number(setsDone) || 1,
    reps_o_seg:
      repsOrSec ||
      (exercise.mode === 'time' ? `${exercise.duration_sec || 0}s` : String(exercise.reps || '')),
    peso_kg: Number(weightKg) || 0,
    rpe: rpe === '' || rpe === null || rpe === undefined ? '' : String(rpe),
    notas: String(notes || '').trim()
  };

  state.logs = [...state.logs, entry];
  state.drive.dirty = true;
  notify();
  return entry;
}

/**
 * Calcula resumen de progreso de hoy por categoría y racha de días únicos en el historial.
 */
export function getProgressSummary() {
  const today = getLocalDateISO();
  const byCategory = {};
  let totalExercisesToday = 0;
  let completedExercisesToday = 0;

  for (const cat of state.categories) {
    let catDone = 0;
    const activeList = cat.exercises.filter((e) => e.enabled !== false);
    for (const ex of activeList) {
      const setsDone = getCompletedSetsToday(cat.id, ex.id);
      if (setsDone >= (Number(ex.sets) || 1)) {
        catDone += 1;
      }
    }
    byCategory[cat.id] = { done: catDone, total: activeList.length };
    totalExercisesToday += activeList.length;
    completedExercisesToday += catDone;
  }

  const uniqueDates = [...new Set(state.logs.map((r) => r.fecha).filter(Boolean))].sort().reverse();
  let streak = 0;
  if (uniqueDates.length > 0) {
    const cursor = new Date();
    if (uniqueDates[0] !== today) {
      cursor.setDate(cursor.getDate() - 1);
    }
    const dateSet = new Set(uniqueDates);
    while (dateSet.has(getLocalDateISO(cursor))) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
  }

  const todayLogsCount = state.logs.filter((r) => r.fecha === today).length;

  return {
    byCategory,
    totalExercisesToday,
    completedExercisesToday,
    todayLogsCount,
    totalLogs: state.logs.length,
    streak
  };
}

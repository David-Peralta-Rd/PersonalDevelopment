/**
 * Estado central reactivo en memoria.
 * Nota de diseño: el token OAuth de Google Drive y los registros cargados viven
 * exclusivamente en memoria durante la sesión activa (al recargar se cierra la sesión).
 */

import { getLocalDateISO, getLocalTimeHMS, getTodayWeekdayKey } from './schedule.js';

const listeners = new Set();

export const state = {
  loaded: false,
  error: null,
  config: {},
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
    connected: false,
    connecting: false,
    syncing: false,
    folderId: null,
    videosFolderId: null,
    videoFoldersByCategory: {}, // { morning: folderId, strength: folderId, night: folderId }
    fileId: null,
    videos: {}, // { "strength::flexiones-tempo": { fileId, name, mimeType, size, modifiedTime } }
    videoLoadingKey: null,
    videoUpload: null, // { key, percent, fileName } | null
    lastSyncAt: null,
    dirty: false,
    statusMessage: 'Desconectado · Sesión local en memoria'
  },

  // Modales activos
  detailExerciseKey: null, // `${categoryId}::${exerciseId}`
  driveModalOpen: false,
  historyModalOpen: false,
  helpModalOpen: false,
  helpTab: 'guide' // 'guide' | 'faq'
};

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notify() {
  for (const fn of listeners) {
    try {
      fn(state);
    } catch (err) {
      console.error('[state listener error]', err);
    }
  }
}

export function setState(patch) {
  Object.assign(state, patch);
  notify();
}

export function setDriveState(patch) {
  Object.assign(state.drive, patch);
  notify();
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

  // Unique logged dates for streak calculation
  const uniqueDates = [...new Set(state.logs.map((r) => r.fecha).filter(Boolean))].sort().reverse();
  let streak = 0;
  if (uniqueDates.length > 0) {
    const cursor = new Date();
    // If no log today yet, check starting from yesterday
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

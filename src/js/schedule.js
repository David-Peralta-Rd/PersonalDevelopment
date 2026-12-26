/**
 * Utilidades de horario inteligente, días de la semana y fechas locales (ES).
 */

export const WEEKDAYS = [
  { key: 'lun', short: 'Lun', full: 'Lunes', jsDay: 1 },
  { key: 'mar', short: 'Mar', full: 'Martes', jsDay: 2 },
  { key: 'mie', short: 'Mié', full: 'Miércoles', jsDay: 3 },
  { key: 'jue', short: 'Jue', full: 'Jueves', jsDay: 4 },
  { key: 'vie', short: 'Vie', full: 'Viernes', jsDay: 5 },
  { key: 'sab', short: 'Sáb', full: 'Sábado', jsDay: 6 },
  { key: 'dom', short: 'Dom', full: 'Domingo', jsDay: 0 }
];

export function getTodayWeekdayKey(date = new Date()) {
  const found = WEEKDAYS.find((d) => d.jsDay === date.getDay());
  return found ? found.key : 'lun';
}

export function getWeekdayInfo(key) {
  return WEEKDAYS.find((d) => d.key === key) || WEEKDAYS[0];
}

export function getLocalDateISO(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLocalTimeHMS(date = new Date()) {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  const s = String(date.getSeconds()).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

export function getRecommendedCategoryId(scheduleConfig = {}, date = new Date()) {
  const hour = date.getHours();
  const morningStart = Number(scheduleConfig.morning_start ?? 5);
  const morningEnd = Number(scheduleConfig.morning_end ?? 12);
  const strengthStart = Number(scheduleConfig.strength_start ?? 12);
  const strengthEnd = Number(scheduleConfig.strength_end ?? 20);

  if (hour >= morningStart && hour < morningEnd) return 'morning';
  if (hour >= strengthStart && hour < strengthEnd) return 'strength';
  return 'night';
}

export function isExerciseScheduledForDay(exercise, dayKey) {
  if (!dayKey || dayKey === 'all') return true;
  const days = exercise.days;
  if (!days || days === 'all' || (Array.isArray(days) && days.length === 0)) return true;
  if (Array.isArray(days)) {
    return days.includes('all') || days.includes(dayKey);
  }
  return true;
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatSpanishDateHeader(date = new Date()) {
  return new Intl.DateTimeFormat('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  }).format(date);
}

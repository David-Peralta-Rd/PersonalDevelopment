/**
 * Punto de entrada principal de AXION (cargado desde index.html en la raíz).
 * Carga src/data/manifest.json, src/config/app.toml y todos los .toml de cada categoría.
 */

import { parseToml } from './toml-parser.js';
import { state, setState, setDriveState, setBaseRoutines, subscribe } from './state.js';
import { getLocalTimeHMS, getTodayWeekdayKey } from './schedule.js';
import { soundEngine } from './audio.js';
import { initMathCanvas } from './math-canvas.js';
import { createRunner } from './runner.js';
import { createUI } from './ui.js';

const APP_ROOT_URL = new URL('../../', import.meta.url);

async function fetchText(relativePath) {
  const cleanRel = relativePath.replace(/^\.?\//, '');
  const url = new URL(cleanRel, APP_ROOT_URL);
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) {
    throw new Error(`Error ${res.status} al cargar ${cleanRel} (${url.pathname})`);
  }
  return res.text();
}

async function fetchJson(relativePath) {
  const text = await fetchText(relativePath);
  return JSON.parse(text);
}

async function loadAllRoutines() {
  const manifest = await fetchJson('./src/data/manifest.json');
  const configText = await fetchText(manifest.configFile || './src/config/app.toml');
  const config = parseToml(configText);

  const categories = await Promise.all(
    (manifest.categories || []).map(async (catEntry) => {
      const metaText = await fetchText(catEntry.metaFile);
      const meta = parseToml(metaText);

      const exercises = await Promise.all(
        (catEntry.exercises || []).map(async (exEntry) => {
          const tomlText = await fetchText(exEntry.file);
          const parsed = parseToml(tomlText);
          return {
            ...parsed,
            id: String(parsed.id || exEntry.id),
            order: Number.isFinite(Number(parsed.order)) ? Number(parsed.order) : exEntry.order,
            enabled: parsed.enabled !== false,
            _sourceFile: exEntry.file,
            _videoExists: Boolean(exEntry.videoExists),
            _videoPath: exEntry.videoPath || parsed.media?.video || ''
          };
        })
      );

      exercises.sort((a, b) => a.order - b.order);

      return {
        ...meta,
        id: String(meta.id || catEntry.id),
        folder: catEntry.folder,
        order: Number.isFinite(Number(meta.order)) ? Number(meta.order) : catEntry.order,
        exercises
      };
    })
  );

  categories.sort((a, b) => a.order - b.order);
  return { config, categories };
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register('./sw.js', { scope: './' });
  } catch (err) {
    console.warn('[PWA] Service Worker no registrado:', err.message);
  }
}

async function boot() {
  const rootEl = document.getElementById('app-root');
  const runnerEl = document.getElementById('runner-overlay');
  const bgCanvas = document.getElementById('math-bg-canvas');

  const mathCanvas = initMathCanvas(bgCanvas);
  let ui = null;

  const runner = createRunner({
    overlayEl: runnerEl,
    onToast: (msg, variant) => ui?.showToast(msg, variant)
  });

  ui = createUI({ rootEl, runner, mathCanvas });
  subscribe((_state, reason) => ui.render(reason));
  ui.render();

  try {
    const { config, categories } = await loadAllRoutines();

    const audioEnabled = config.audio?.enabled_by_default !== false;
    soundEngine.configure({ enabled: audioEnabled, volume: config.audio?.volume ?? 0.24 });

    setBaseRoutines(config, categories);

    setDriveState({
      clientId: config.google_drive?.client_id || '',
      folderName: config.google_drive?.folder_name || 'PersonalDevelopment_Rutinas',
      csvFilename: config.google_drive?.csv_filename || 'progreso_rutinas.csv',
      configFilename: config.google_drive?.config_filename || 'config_personal.json'
    });

    setState({
      loaded: true,
      error: null,
      activeCategoryId: state.recommendedCategoryId,
      todayWeekday: getTodayWeekdayKey(),
      audioEnabled
    });

    // Live clock update every second without re-rendering whole DOM
    setInterval(() => {
      const clockEl = document.getElementById('live-clock');
      if (clockEl) clockEl.textContent = getLocalTimeHMS();
    }, 1000);

    registerServiceWorker();
  } catch (err) {
    console.error('[AXION boot error]', err);
    setState({
      loaded: true,
      error: err.message || 'Error desconocido al cargar la configuración TOML.'
    });
  }
}

boot();

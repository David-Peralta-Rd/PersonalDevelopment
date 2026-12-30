/**
 * Renderizador reactivo de interfaz + delegación de eventos para AXION.
 */

import {
  state,
  setState,
  setDriveState,
  setPersonalConfig,
  updateCategoryPreference,
  saveExerciseCustomization,
  resetExerciseCustomization,
  addCustomExercise,
  deleteCustomExercise,
  getActiveCategory,
  findExercise,
  getEffectiveDayKey,
  getCompletedSetsToday,
  getProgressSummary,
  appendProgressLog,
  notify
} from './state.js';
import {
  WEEKDAYS,
  getWeekdayInfo,
  isExerciseScheduledForDay,
  formatSpanishDateHeader,
  getLocalTimeHMS
} from './schedule.js';
import { mountTempoDiagram } from './tempo-diagram.js';
import { soundEngine } from './audio.js';
import {
  connectDriveSession,
  syncLogsToDrive,
  syncPersonalConfigToDrive,
  disconnectDriveSession,
  downloadLocalCsv,
  importLocalCsvFile,
  scheduleAutoSync,
  scheduleConfigAutoSync,
  getCachedDriveVideoUrl,
  fetchDriveVideoObjectUrl,
  uploadDriveVideo,
  deleteDriveVideo,
  refreshDriveVideos
} from './drive-sync.js';
import {
  createEmptyPersonalConfig,
  downloadPersonalConfigJson,
  readPersonalConfigFile,
  getLocalSessionVideo,
  getLocalSessionVideoCount,
  setLocalSessionVideo,
  removeLocalSessionVideo,
  clearAllLocalSessionVideos,
  matchLocalVideoFiles,
  buildUniqueExerciseId,
  findDuplicateExerciseInCategory
} from './personal-config.js';
import { renderHelpModal } from './help-modal.js';
import { renderConfigModal } from './config-modal.js';

export function createUI({ rootEl, runner, mathCanvas }) {
  let stopActiveDiagram = null;

  // Persistent toast container
  const toastStack = document.createElement('div');
  toastStack.className = 'toast-stack';
  toastStack.setAttribute('aria-live', 'polite');
  document.body.appendChild(toastStack);

  function showToast(message, variant = 'info') {
    const el = document.createElement('div');
    el.className = `toast ${variant === 'ok' ? 'toast--ok' : variant === 'warn' ? 'toast--warn' : variant === 'err' ? 'toast--err' : ''}`;
    el.textContent = message;
    toastStack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(6px)';
      el.style.transition = 'opacity 220ms ease, transform 220ms ease';
      setTimeout(() => el.remove(), 240);
    }, 3900);
  }

  function closeAllModals(extra = {}) {
    setState({
      detailExerciseKey: null,
      driveModalOpen: false,
      historyModalOpen: false,
      helpModalOpen: false,
      configModalOpen: false,
      editingExerciseKey: null,
      ...extra
    });
  }

  function getFilteredExercises(category) {
    if (!category) return [];
    const activeOnly = category.exercises.filter((e) => e.enabled !== false);
    const dayKey = getEffectiveDayKey();
    if (dayKey === 'all') return activeOnly;
    return activeOnly.filter((e) => isExerciseScheduledForDay(e, dayKey));
  }

  function cleanupDiagram() {
    if (stopActiveDiagram) {
      stopActiveDiagram();
      stopActiveDiagram = null;
    }
  }

  function updateDrivePillInPlace() {
    const pill = rootEl.querySelector('#btn-open-drive');
    if (!pill) return;
    pill.classList.toggle('is-connected', Boolean(state.drive.connected));
    const labelSpan = pill.querySelector('span:last-child');
    if (labelSpan) {
      labelSpan.textContent = state.drive.syncing
        ? 'Drive · Guardando…'
        : state.drive.connected
          ? `Drive · Sesión${state.drive.dirty || state.drive.configDirty ? '*' : ''}`
          : 'Datos / CSV';
    }
  }

  function render(reason = 'state') {
    if (reason === 'drive-bg' && state.loaded) {
      const active = document.activeElement;
      const isTypingInForm =
        Boolean(active) &&
        rootEl.contains(active) &&
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName);
      if (state.configModalOpen || isTypingInForm) {
        updateDrivePillInPlace();
        return;
      }
    }

    if (!state.loaded) {
      rootEl.innerHTML = `
        <div class="app-shell">
          <div class="math-panel" style="padding:48px 24px;text-align:center;margin-top:60px;">
            <span class="math-vertex math-vertex--tl">BOOT · TOML</span>
            <p class="mono" style="color:var(--accent);margin:0 0 8px;">CARGANDO RUTINAS DESDE ARCHIVOS .TOML…</p>
            <p style="color:var(--text-secondary);margin:0;">Sincronizando configuración, bloques horarios y estructura de ejercicios.</p>
          </div>
        </div>
      `;
      return;
    }

    if (state.error) {
      rootEl.innerHTML = `
        <div class="app-shell">
          <div class="math-panel" style="padding:36px 24px;margin-top:48px;">
            <h1 style="margin-top:0;">No se pudieron cargar las rutinas</h1>
            <p style="color:var(--text-secondary);">${escapeHtml(state.error)}</p>
            <p class="mono" style="font-size:12px;color:var(--text-muted);">
              Si estás probando en local, sirve el proyecto con un servidor estático (ej. <code>npx serve .</code> o <code>python3 -m http.server</code>) en lugar de abrir <code>file://</code>.
            </p>
          </div>
        </div>
      `;
      return;
    }

    const activeCat = getActiveCategory();
    const themeId = activeCat?.id || 'strength';
    document.documentElement.setAttribute('data-theme', themeId);
    mathCanvas?.setTheme(themeId);

    const summary = getProgressSummary();
    const recommendedCat =
      state.categories.find((c) => c.id === state.recommendedCategoryId) || activeCat;
    const filteredExercises = getFilteredExercises(activeCat);
    const dayKey = getEffectiveDayKey();
    const todayInfo = getWeekdayInfo(state.todayWeekday);

    const catStats = summary.byCategory[activeCat.id] || { done: 0, total: 0 };
    const catPct = catStats.total > 0 ? Math.round((catStats.done / catStats.total) * 100) : 0;

    const activeSplits = [...new Set(filteredExercises.map((e) => e.split).filter(Boolean))];

    const appTitle = state.config?.app?.title || 'AXION · Rutina Personal';
    const appSubtitle = state.config?.app?.subtitle || 'Movimiento, fuerza y recuperación';

    rootEl.innerHTML = `
      <div class="app-shell">
        <!-- Sticky Translucent Topbar -->
        <header class="topbar">
          <div class="brand">
            <div class="brand-mark" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <polygon points="12 2 21 7 21 17 12 22 3 17 3 7" />
                <circle cx="12" cy="12" r="3" />
                <line x1="12" y1="2" x2="12" y2="9" />
                <line x1="12" y1="15" x2="12" y2="22" />
              </svg>
            </div>
            <div class="brand-text">
              <span class="brand-title">${escapeHtml(appTitle)}</span>
              <span class="brand-sub">${escapeHtml(appSubtitle)}</span>
            </div>
          </div>

          <div class="topbar-actions">
            <div class="clock-readout" title="Hora local y día actual">
              <span class="clock-dot"></span>
              <span>${escapeHtml(todayInfo.short.toUpperCase())}</span>
              <span id="live-clock">${getLocalTimeHMS()}</span>
            </div>

            <button
              type="button"
              id="btn-open-drive"
              class="status-pill ${state.drive.connected ? 'is-connected' : ''}"
              data-action="open-data"
              title="Importar/Exportar CSV, videos locales y Google Drive opcional"
            >
              <span class="status-dot"></span>
              <span>${
                state.drive.syncing
                  ? 'Drive · Guardando…'
                  : state.drive.connected
                    ? `Drive · Sesión${state.drive.dirty || state.drive.configDirty ? '*' : ''}`
                    : 'Datos / CSV'
              }</span>
            </button>

            <button
              type="button"
              id="btn-open-config"
              class="btn btn--sm btn--ghost"
              data-action="open-config"
              title="Personalizar bloques (Mañana/Tarde/Noche), horarios, tiempos y ejercicios propios"
            >
              ⚙ Configurar
            </button>

            <button
              type="button"
              id="btn-open-history"
              class="btn btn--sm btn--ghost"
              data-action="open-history"
              title="Ver historial y registros CSV"
            >
              Log (${summary.totalLogs})
            </button>

            <button
              type="button"
              id="btn-open-help"
              class="btn btn--sm btn--ghost"
              data-action="open-help"
              title="Guía paso a paso y preguntas frecuentes"
            >
              ? Ayuda
            </button>

            <button
              type="button"
              id="btn-toggle-audio"
              class="btn btn--icon btn--ghost"
              data-action="toggle-audio"
              aria-label="${state.audioEnabled ? 'Silenciar sonidos del temporizador' : 'Activar sonidos del temporizador'}"
              title="${state.audioEnabled ? 'Sonido activado' : 'Sonido silenciado'}"
            >
              ${state.audioEnabled ? '♪' : '✕'}
            </button>
          </div>
        </header>

        <!-- Smart Hero Panel -->
        <section class="hero-panel math-panel" aria-label="Resumen inteligente del bloque actual">
          <span class="math-crosshair math-crosshair--tl"></span>
          <span class="math-crosshair math-crosshair--tr"></span>
          <span class="math-crosshair math-crosshair--bl"></span>
          <span class="math-crosshair math-crosshair--br"></span>
          <span class="math-vertex math-vertex--tl">${escapeHtml(activeCat.axis_label || 'BLK')} · ${escapeHtml(activeCat.time_window || '')}</span>
          <span class="math-vertex math-vertex--tr">${escapeHtml(activeCat.formula || 'f(t)')}</span>

          <div>
            <div class="hero-kicker">
              <span>${escapeHtml(formatSpanishDateHeader())}</span>
              <span>·</span>
              <span>${activeCat.id === recommendedCat.id ? 'BLOQUE ACTIVO AHORA' : `RECOMENDADO AHORA: ${escapeHtml(recommendedCat.name.toUpperCase())}`}</span>
            </div>
            <h1 class="hero-heading">${escapeHtml(activeCat.title || activeCat.name)}</h1>
            <p class="hero-desc">${escapeHtml(activeCat.subtitle || '')}</p>
            <div class="hero-cta-row">
              <button
                type="button"
                id="btn-start-block"
                class="btn btn--primary"
                data-action="start-block"
                ${filteredExercises.length === 0 ? 'disabled' : ''}
              >
                ▶ Iniciar bloque (${filteredExercises.length} ${filteredExercises.length === 1 ? 'ejercicio' : 'ejercicios'})
              </button>
              <button
                type="button"
                class="btn btn--ghost"
                data-action="open-config-new"
                title="Añadir un ejercicio propio en este bloque"
              >
                + Ejercicio propio
              </button>
              ${
                activeCat.id !== recommendedCat.id
                  ? `<button type="button" class="btn btn--ghost" data-action="select-category" data-cat-id="${escapeAttr(recommendedCat.id)}">Ir a ${escapeHtml(recommendedCat.name)}</button>`
                  : ''
              }
            </div>
          </div>

          <div class="hero-telemetry">
            <div class="telemetry-row">
              <span class="telemetry-label">Progreso de este bloque hoy</span>
              <span class="telemetry-value">${catStats.done} / ${catStats.total} (${catPct}%)</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${catPct}%"></div>
            </div>
            <div class="math-ruler"></div>
            <div class="telemetry-row">
              <span class="telemetry-label">Enfoque (${dayKey === 'all' ? 'Todos los días' : getWeekdayInfo(dayKey).full})</span>
              <span class="telemetry-value">${escapeHtml(activeSplits.join(' · ') || 'Descanso / libre')}</span>
            </div>
            <div class="telemetry-row">
              <span class="telemetry-label">Sesión · Racha / Series hoy</span>
              <span class="telemetry-value">${summary.streak} d · ${summary.todayLogsCount} reg</span>
            </div>
          </div>
        </section>

        <!-- Category Switcher (Morning / Strength / Night) -->
        <nav class="category-nav" role="tablist" aria-label="Bloques del día">
          ${state.categories
            .map((cat) => {
              const isSelected = cat.id === activeCat.id;
              const isNow = cat.id === state.recommendedCategoryId;
              const st = summary.byCategory[cat.id] || { done: 0, total: 0 };
              return `
                <button
                  type="button"
                  role="tab"
                  id="tab-${escapeAttr(cat.id)}"
                  aria-selected="${isSelected}"
                  class="category-tab"
                  data-cat="${escapeAttr(cat.id)}"
                  data-action="select-category"
                  data-cat-id="${escapeAttr(cat.id)}"
                >
                  <div class="category-tab-top">
                    <span class="category-axis">${escapeHtml(cat.axis_label || cat.id.toUpperCase())}</span>
                    ${isNow ? `<span class="category-now-tag">Ahora</span>` : `<span class="mono" style="font-size:11px;color:var(--text-muted);">${escapeHtml(cat.time_window || '')}</span>`}
                  </div>
                  <div class="category-tab-title">${escapeHtml(cat.title || cat.name)}</div>
                  <div class="category-tab-meta">
                    <span>~${Number(cat.estimated_minutes) || 15} min</span>
                    <span>${st.done}/${st.total} hechos</span>
                  </div>
                </button>
              `;
            })
            .join('')}
        </nav>

        <!-- Weekday Split Filter Toolbar -->
        <div class="toolbar-row">
          <div class="day-strip" role="group" aria-label="Filtrar ejercicios por día de la semana">
            <button
              type="button"
              id="day-filter-today"
              class="day-btn ${state.selectedDay === 'today' ? 'is-active' : ''}"
              data-action="select-day"
              data-day="today"
            >Hoy (${todayInfo.short})</button>
            ${WEEKDAYS.map(
              (d) => `
                <button
                  type="button"
                  id="day-filter-${d.key}"
                  class="day-btn ${state.selectedDay === d.key ? 'is-active' : ''} ${d.key === state.todayWeekday ? 'is-today' : ''}"
                  data-action="select-day"
                  data-day="${d.key}"
                >${d.short}</button>
              `
            ).join('')}
            <button
              type="button"
              id="day-filter-all"
              class="day-btn ${state.selectedDay === 'all' ? 'is-active' : ''}"
              data-action="select-day"
              data-day="all"
            >Todos</button>
          </div>

          <div class="toolbar-meta">
            <span class="tag mono">Carpeta: src/routines/${escapeHtml(activeCat.folder)}/</span>
          </div>
        </div>

        <!-- Exercise Cards Grid -->
        <main class="exercise-grid" id="exercise-grid">
          ${
            filteredExercises.length === 0
              ? activeCat.exercises.filter((e) => e.enabled !== false).length === 0
                ? `
                  <div class="empty-state math-panel">
                    <span class="math-vertex math-vertex--tl">CATÁLOGO LIMPIO · ${escapeHtml(activeCat.name.toUpperCase())}</span>
                    <p style="font-size:17px;font-weight:600;color:var(--text-primary);margin:0 0 8px;">Tu bloque de ${escapeHtml(activeCat.name)} está listo para personalizarse</p>
                    <p style="margin:0 auto 18px;max-width:52ch;">
                      Agrega tus propios ejercicios (cada uno recibe automáticamente un ID único como <code>tarde_01_pesas_en_mancuerna.mp4</code>) o conecta tu Google Drive / importa tu archivo <code>config_personal.json</code>.
                    </p>
                    <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
                      <button type="button" class="btn btn--primary" data-action="open-config-new">+ Crear primer ejercicio</button>
                      ${
                        !state.drive.connected
                          ? `<button type="button" class="btn btn--ghost" data-action="open-drive-tab">☁ Conectar Google Drive</button>`
                          : ''
                      }
                      <button type="button" class="btn btn--ghost" data-action="open-data">↑ Importar config JSON</button>
                    </div>
                  </div>
                `
                : `
                  <div class="empty-state math-panel">
                    <p style="font-size:16px;color:var(--text-primary);margin:0 0 8px;">No hay ejercicios asignados a este día en ${escapeHtml(activeCat.name)}.</p>
                    <p style="margin:0 0 16px;">Día ideal para recuperación activa, cambia el filtro a <strong>Todos</strong> o crea un ejercicio propio en <strong>⚙ Configurar</strong>.</p>
                    <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
                      <button type="button" class="btn btn--primary" data-action="select-day" data-day="all">Ver todos</button>
                      <button type="button" class="btn btn--ghost" data-action="open-config-new">+ Crear ejercicio propio</button>
                    </div>
                  </div>
                `
              : filteredExercises
                  .map((ex, idx) => renderExerciseCard(activeCat, ex, idx, filteredExercises.length))
                  .join('')
          }
        </main>

        <footer class="app-footer">
          <span>AXION · Estático en GitHub Pages · Rutinas TOML + Personalización JSON</span>
          <span>CSV portable para Excel / Sheets · Videos locales y Google Drive opcional</span>
        </footer>
      </div>

      <!-- Exercise Detail Modal -->
      ${renderDetailModal()}

      <!-- Data, CSV, Local Videos & Optional Google Drive Modal -->
      ${renderDataDriveModal()}

      <!-- Routine & Schedule Customizer Modal -->
      ${renderConfigModal({
        isOpen: state.configModalOpen,
        activeTab: state.configTab,
        categories: state.categories,
        activeCategoryId: state.activeCategoryId,
        editingExerciseKey: state.editingExerciseKey,
        drive: state.drive
      })}

      <!-- History / CSV Modal -->
      ${renderHistoryModal(summary)}

      <!-- Help & FAQ Modal -->
      ${renderHelpModal({
        isOpen: state.helpModalOpen,
        activeTab: state.helpTab,
        driveConfig: state.drive
      })}
    `;

    // Mount live tempo diagram or auto-fetch private Drive video when Detail modal is open
    const detailMount = rootEl.querySelector('#tempo-diagram-mount');
    if (detailMount && state.detailExerciseKey) {
      const [cId, eId] = state.detailExerciseKey.split('::');
      const found = findExercise(cId, eId);
      if (found) {
        cleanupDiagram();
        stopActiveDiagram = mountTempoDiagram(detailMount, found.exercise);
      }
    } else if (!detailMount) {
      cleanupDiagram();
    }

    if (state.detailExerciseKey && state.drive.connected) {
      const [cId, eId] = state.detailExerciseKey.split('::');
      const hasLocalOverride = Boolean(getLocalSessionVideo(cId, eId));
      const driveEntry = state.drive.videos?.[state.detailExerciseKey];
      if (
        !hasLocalOverride &&
        driveEntry?.fileId &&
        !getCachedDriveVideoUrl(driveEntry.fileId) &&
        state.drive.videoLoadingKey !== state.detailExerciseKey
      ) {
        fetchDriveVideoObjectUrl(cId, eId).catch((err) => {
          showToast(`No se pudo cargar el video de Drive: ${err.message}`, 'err');
        });
      }
    }
  }

  function renderExerciseCard(category, ex, idx, total) {
    const setsTarget = Number(ex.sets) || 1;
    const setsDone = getCompletedSetsToday(category.id, ex.id);
    const isCompleted = setsDone >= setsTarget;

    const pipsHtml = Array.from({ length: setsTarget }, (_, i) => {
      return `<span class="set-pip ${i < setsDone ? 'is-done' : ''}"></span>`;
    }).join('');

    const volumeLabel = ex.mode === 'time' ? `${ex.duration_sec}s` : ex.reps || '10';
    const orderCode = `${String(idx + 1).padStart(2, '0')}/${String(total).padStart(2, '0')}`;
    const hasLocalSessionVideo = Boolean(getLocalSessionVideo(category.id, ex.id));
    const hasDriveVideo = Boolean(state.drive.videos?.[`${category.id}::${ex.id}`]);

    const mediaBadge = hasLocalSessionVideo
      ? `<span class="tag tag--ok">🎬 Video local</span>`
      : hasDriveVideo
        ? `<span class="tag tag--ok">☁ Video en Drive</span>`
        : ex._videoExists
          ? `<span class="tag tag--ok">▶ Video repo</span>`
          : `<span class="tag">∿ Guía + Tempo</span>`;

    return `
      <article class="exercise-card math-panel math-panel--interactive ${isCompleted ? 'math-panel--done' : ''}" data-exercise-id="${escapeAttr(ex.id)}">
        <span class="math-vertex math-vertex--tl">E·${orderCode}</span>
        <span class="math-vertex math-vertex--tr">${escapeHtml(ex.visual?.formula || `T=${ex.tempo || '—'}`)}</span>

        <div class="card-head">
          <div>
            <h2 class="card-title">${escapeHtml(ex.name)}</h2>
            <p class="card-subtitle">${escapeHtml(ex.subtitle || '')}</p>
          </div>
          ${isCompleted ? `<span class="tag tag--ok">✓ Hecho</span>` : ''}
        </div>

        <div class="card-badge-group">
          ${ex._isCustom ? `<span class="tag tag--accent">Propio</span>` : ''}
          ${ex.split ? `<span class="tag tag--accent">${escapeHtml(ex.split)}</span>` : ''}
          ${mediaBadge}
          ${(ex.muscles_primary || []).slice(0, 2).map((m) => `<span class="tag">${escapeHtml(m)}</span>`).join('')}
        </div>

        <div class="card-metrics">
          <div class="metric-cell">
            <span class="metric-label">Series</span>
            <span class="metric-val">${setsDone}/${setsTarget}</span>
          </div>
          <div class="metric-cell">
            <span class="metric-label">${ex.mode === 'time' ? 'Tiempo' : 'Reps'}</span>
            <span class="metric-val">${escapeHtml(volumeLabel)}</span>
          </div>
          <div class="metric-cell">
            <span class="metric-label">Descanso</span>
            <span class="metric-val">${Number(ex.rest_sec) > 0 ? `${ex.rest_sec}s` : '—'}</span>
          </div>
        </div>

        <div class="card-sets-dots" aria-label="${setsDone} de ${setsTarget} series completadas hoy">
          ${pipsHtml}
        </div>

        <div class="card-actions">
          <button
            type="button"
            class="btn btn--primary btn--sm"
            data-action="start-exercise"
            data-cat-id="${escapeAttr(category.id)}"
            data-ex-id="${escapeAttr(ex.id)}"
          >▶ Entrenar</button>

          <button
            type="button"
            class="btn btn--sm"
            data-action="open-detail"
            data-cat-id="${escapeAttr(category.id)}"
            data-ex-id="${escapeAttr(ex.id)}"
          >Detalles</button>

          <button
            type="button"
            class="btn btn--sm ${isCompleted ? 'btn--ok' : 'btn--ghost'}"
            data-action="quick-set"
            data-cat-id="${escapeAttr(category.id)}"
            data-ex-id="${escapeAttr(ex.id)}"
            title="Registrar +1 serie completada rápidamente"
          >+1</button>
        </div>
      </article>
    `;
  }

  function renderDetailModal() {
    if (!state.detailExerciseKey) {
      return `<div class="modal-backdrop" id="detail-modal-backdrop" aria-hidden="true"></div>`;
    }
    const [cId, eId] = state.detailExerciseKey.split('::');
    const found = findExercise(cId, eId);
    if (!found) {
      return `<div class="modal-backdrop" id="detail-modal-backdrop" aria-hidden="true"></div>`;
    }

    const { category, exercise: ex } = found;
    const setsDone = getCompletedSetsToday(category.id, ex.id);
    const exKey = `${category.id}::${ex.id}`;
    const localVid = getLocalSessionVideo(category.id, ex.id);
    const driveEntry = state.drive.videos?.[exKey] || null;
    const driveBlobUrl = driveEntry ? getCachedDriveVideoUrl(driveEntry.fileId) : null;
    const isLoadingDriveVideo = Boolean(!localVid && driveEntry && !driveBlobUrl);
    const activeUpload = state.drive.videoUpload?.key === exKey ? state.drive.videoUpload : null;

    // 4-tier cascade: 1. Local session video -> 2. Drive video -> 3. Repo video -> 4. Animated Tempo SVG
    let mediaBlock = '';
    if (localVid) {
      mediaBlock = renderVideoPlayerHtml({
        src: localVid.url,
        badge: `🎬 Local: ${localVid.name}`
      });
    } else if (driveEntry && driveBlobUrl) {
      mediaBlock = renderVideoPlayerHtml({
        src: driveBlobUrl,
        badge: '☁ Video en Google Drive'
      });
    } else if (isLoadingDriveVideo) {
      mediaBlock = `
        <div class="media-stage">
          <div class="video-loading-box">
            <span class="tag tag--ok">☁ Google Drive</span>
            <p class="mono" style="margin:0;font-size:12px;color:var(--accent);">Descargando ${escapeHtml(driveEntry.name)} en memoria…</p>
            <p style="margin:0;font-size:12px;color:var(--text-muted);">Solo ocurre una vez durante esta sesión.</p>
          </div>
        </div>
      `;
    } else if (ex._videoExists) {
      mediaBlock = renderVideoPlayerHtml({
        src: `./${ex._videoPath}`,
        badge: '▶ Video del proyecto'
      });
    } else {
      mediaBlock = `
        <div class="media-stage tempo-stage">
          <div class="tempo-svg-box" id="tempo-diagram-mount"></div>
          <div class="tempo-hint">
            <span>Diagrama matemático animado · id: <code>${escapeHtml(ex.id)}</code></span>
            <span>Sin video asignado aún</span>
          </div>
        </div>
      `;
    }

    // Video actions strip beneath media stage (Local session video + optional Google Drive upload)
    let mediaActionBar = '';
    if (activeUpload) {
      mediaActionBar = `
        <div class="drive-video-bar">
          <div class="upload-progress-wrap">
            <div class="drive-video-bar-row">
              <span class="drive-video-meta">Subiendo ${escapeHtml(activeUpload.fileName)} a Google Drive…</span>
              <span class="mono" style="font-size:12px;color:var(--accent);">${activeUpload.percent}%</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${activeUpload.percent}%"></div>
            </div>
          </div>
        </div>
      `;
    } else {
      const driveSizeText = driveEntry?.size ? ` · ${(driveEntry.size / (1024 * 1024)).toFixed(1)} MB` : '';
      mediaActionBar = `
        <div class="drive-video-bar">
          <div class="drive-video-bar-row">
            <span class="drive-video-meta">
              ID vínculo: <code>${escapeHtml(ex.id)}.mp4</code>${driveEntry ? ` · ☁ Drive${driveSizeText}` : ''}
            </span>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <label class="btn btn--sm btn--ghost" style="cursor:pointer;" title="Cargar un clip desde este dispositivo solo para esta sesión">
                🎬 ${localVid ? 'Cambiar local' : 'Video local'}
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                  id="input-local-exercise-video"
                  data-cat-id="${escapeAttr(category.id)}"
                  data-ex-id="${escapeAttr(ex.id)}"
                  style="display:none;"
                />
              </label>
              ${
                localVid
                  ? `<button type="button" class="btn btn--sm btn--ghost" data-action="remove-local-video" data-cat-id="${escapeAttr(category.id)}" data-ex-id="${escapeAttr(ex.id)}">Quitar local</button>`
                  : ''
              }
              ${
                state.drive.connected
                  ? `
                    <label class="btn btn--sm ${driveEntry ? 'btn--ghost' : 'btn--primary'}" style="cursor:pointer;">
                      ${driveEntry ? '↻ Reemplazar en Drive' : '☁ Subir a Drive'}
                      <input
                        type="file"
                        accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                        id="input-upload-drive-video"
                        data-cat-id="${escapeAttr(category.id)}"
                        data-ex-id="${escapeAttr(ex.id)}"
                        style="display:none;"
                      />
                    </label>
                    ${
                      driveEntry
                        ? `<button type="button" class="btn btn--sm btn--danger" data-action="delete-drive-video" data-cat-id="${escapeAttr(category.id)}" data-ex-id="${escapeAttr(ex.id)}">Quitar Drive</button>`
                        : ''
                    }
                  `
                  : `<button type="button" class="btn btn--sm btn--primary" data-action="open-drive-tab">☁ Conectar Drive</button>`
              }
            </div>
          </div>
        </div>
      `;
    }

    return `
      <div class="modal-backdrop is-open" id="detail-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="detail-modal-title" data-backdrop="detail">
        <div class="modal-window math-panel">
          <span class="math-vertex math-vertex--tl" title="${escapeAttr(ex._sourceFile || '')}">${ex._isCustom ? 'PERSONAL · JSON' : `TOML · ${escapeHtml((ex._sourceFile || '').split('/').pop())}`}</span>
          <span class="math-vertex math-vertex--tr">${escapeHtml(ex.difficulty || '')} · TEMPO ${escapeHtml(ex.tempo || '—')}</span>
          <div class="modal-scroll">
          <div class="modal-header">
            <div>
              <h2 class="modal-title" id="detail-modal-title">${escapeHtml(ex.name)}</h2>
              <p class="card-subtitle">${escapeHtml(ex.subtitle || '')}</p>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button
                type="button"
                class="btn btn--sm btn--ghost"
                data-action="open-edit-exercise-from-detail"
                data-cat-id="${escapeAttr(category.id)}"
                data-ex-id="${escapeAttr(ex.id)}"
              >⚙ Editar tiempos</button>
              <button type="button" class="btn btn--sm btn--ghost" data-action="close-modals" id="btn-close-detail">Cerrar ✕</button>
            </div>
          </div>

          <div class="detail-grid">
            <div>
              ${mediaBlock}
              ${mediaActionBar}

              <div class="card-metrics" style="margin-top:14px;">
                <div class="metric-cell">
                  <span class="metric-label">Series hoy</span>
                  <span class="metric-val">${setsDone} / ${ex.sets}</span>
                </div>
                <div class="metric-cell">
                  <span class="metric-label">${ex.mode === 'time' ? 'Duración' : 'Objetivo'}</span>
                  <span class="metric-val">${ex.mode === 'time' ? `${ex.duration_sec}s` : escapeHtml(ex.reps || '—')}</span>
                </div>
                <div class="metric-cell">
                  <span class="metric-label">Descanso</span>
                  <span class="metric-val">${ex.rest_sec ? `${ex.rest_sec}s` : 'Sin pausa'}</span>
                </div>
              </div>

              <div class="guide-section" style="margin-top:14px;">
                <h3 class="guide-heading">Músculos & Equipo</h3>
                <div class="card-badge-group">
                  ${(ex.muscles_primary || []).map((m) => `<span class="tag tag--accent">${escapeHtml(m)}</span>`).join('')}
                  ${(ex.muscles_secondary || []).map((m) => `<span class="tag">${escapeHtml(m)}</span>`).join('')}
                  ${(ex.equipment || []).map((eq) => `<span class="tag">⚙ ${escapeHtml(eq)}</span>`).join('')}
                </div>
              </div>

              <div style="display:flex;gap:10px;margin-top:16px;flex-wrap:wrap;">
                <button
                  type="button"
                  class="btn btn--primary"
                  style="flex:1;"
                  data-action="start-exercise"
                  data-cat-id="${escapeAttr(category.id)}"
                  data-ex-id="${escapeAttr(ex.id)}"
                >▶ Iniciar entrenamiento guiado</button>
                <button
                  type="button"
                  class="btn btn--ok"
                  data-action="quick-set"
                  data-cat-id="${escapeAttr(category.id)}"
                  data-ex-id="${escapeAttr(ex.id)}"
                >+1 Serie hecha</button>
              </div>
            </div>

            <div>
              ${
                ex.breathing
                  ? `
                    <div class="guide-section">
                      <h3 class="guide-heading">Patrón de Respiración</h3>
                      <div class="breathing-callout">${escapeHtml(ex.breathing)}</div>
                    </div>
                  `
                  : ''
              }

              <div class="guide-section">
                <h3 class="guide-heading">Ejecución Paso a Paso</h3>
                ${
                  (ex.cues || []).length > 0
                    ? `<ol class="guide-list">${ex.cues.map((cue) => `<li>${escapeHtml(cue)}</li>`).join('')}</ol>`
                    : `<p style="color:var(--text-muted);font-size:13.5px;margin:0;">Sin pasos escritos aún. Puedes añadirlos desde <strong>⚙ Editar tiempos</strong>.</p>`
                }
              </div>

              ${
                (ex.common_mistakes || []).length > 0
                  ? `
                    <div class="guide-section">
                      <h3 class="guide-heading" style="color:var(--warn);">Errores Comunes a Evitar</h3>
                      <ul class="guide-list guide-list--warn">
                        ${ex.common_mistakes.map((m) => `<li>${escapeHtml(m)}</li>`).join('')}
                      </ul>
                    </div>
                  `
                  : ''
              }
            </div>
          </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderVideoPlayerHtml({ src, badge }) {
    return `
      <div class="media-stage">
        <div class="media-video-wrap">
          <video id="detail-video-el" src="${escapeAttr(src)}" autoplay muted loop playsinline></video>
        </div>
        <div class="video-controls">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn--sm" data-video-action="toggle-play" id="video-play-btn">❚❚ Pausar</button>
            <button type="button" class="btn btn--sm btn--ghost" data-video-action="mirror" id="video-mirror-btn">⇄ Espejo</button>
            ${badge ? `<span class="tag tag--ok">${escapeHtml(badge)}</span>` : ''}
          </div>
          <div class="video-speed-group" aria-label="Velocidad de reproducción">
            ${[0.5, 0.75, 1, 1.25]
              .map(
                (spd) =>
                  `<button type="button" class="speed-btn ${spd === 1 ? 'is-active' : ''}" data-video-action="speed" data-speed="${spd}">${spd}×</button>`
              )
              .join('')}
          </div>
        </div>
      </div>
    `;
  }

  function renderDataDriveModal() {
    if (!state.driveModalOpen) {
      return `<div class="modal-backdrop" id="drive-modal-backdrop" aria-hidden="true"></div>`;
    }

    const d = state.drive;
    const driveVideoCount = Object.keys(d.videos || {}).length;
    const localVideoCount = getLocalSessionVideoCount();
    const activeTab = state.driveTab || 'local';

    return `
      <div class="modal-backdrop is-open" id="drive-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="drive-modal-title" data-backdrop="drive">
        <div class="modal-window math-panel" style="width:min(780px,100%);">
          <span class="math-vertex math-vertex--tl">DATOS · CSV · CONFIG · VIDEOS</span>
          <span class="math-vertex math-vertex--tr">${d.connected ? 'DRIVE CONECTADO' : 'MODO LOCAL PORTABLE'}</span>
          <div class="modal-scroll">
          <div class="modal-header">
            <div>
              <h2 class="modal-title" id="drive-modal-title">Datos, Respaldo y Google Drive</h2>
              <p class="card-subtitle">
                Usa <strong>Importar / Exportar</strong> al instante sin cuentas, o conecta tu propio Google Drive (opcional) para guardar progreso, configuración y videos en tu nube.
              </p>
            </div>
            <button type="button" class="btn btn--sm btn--ghost" data-action="close-modals">Cerrar ✕</button>
          </div>

          <div class="help-tabs" role="tablist" aria-label="Modo de almacenamiento">
            <button
              type="button"
              role="tab"
              id="data-tab-local"
              aria-selected="${activeTab === 'local'}"
              class="help-tab-btn ${activeTab === 'local' ? 'is-active' : ''}"
              data-action="select-data-tab"
              data-tab="local"
            >1. Archivos Locales (CSV, Config y Carpeta de Videos)</button>
            <button
              type="button"
              role="tab"
              id="data-tab-drive"
              aria-selected="${activeTab === 'drive'}"
              class="help-tab-btn ${activeTab === 'drive' ? 'is-active' : ''}"
              data-action="select-data-tab"
              data-tab="drive"
            >2. Google Drive Opcional ${d.connected ? '●' : ''}</button>
          </div>

          ${
            activeTab === 'local'
              ? `
                <div class="drive-grid">
                  <div class="info-box">
                    <div class="telemetry-label" style="margin-bottom:6px;">Progreso de Entrenamiento (CSV)</div>
                    <p style="margin:0 0 12px;font-size:13px;color:var(--text-secondary);">
                      Abre y edita tu progreso en Excel o Google Sheets. En esta sesión tienes <strong>${state.logs.length}</strong> registro(s).
                    </p>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;">
                      <button type="button" class="btn btn--sm btn--primary" data-action="download-csv" id="btn-download-csv">↓ Exportar CSV</button>
                      <label class="btn btn--sm btn--ghost" style="cursor:pointer;">
                        ↑ Importar CSV
                        <input type="file" accept=".csv,text/csv" id="input-import-csv" style="display:none;" />
                      </label>
                    </div>
                  </div>

                  <div class="info-box">
                    <div class="telemetry-label" style="margin-bottom:6px;">Configuración Personal (JSON)</div>
                    <p style="margin:0 0 12px;font-size:13px;color:var(--text-secondary);">
                      Guarda o carga tus horarios, títulos de bloques (Mañana/Tarde/Noche), tiempos y ejercicios propios.
                    </p>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;">
                      <button type="button" class="btn btn--sm" data-action="download-config-json">↓ Exportar JSON</button>
                      <label class="btn btn--sm btn--ghost" style="cursor:pointer;">
                        ↑ Importar JSON
                        <input type="file" accept=".json,application/json" id="input-import-config-json" style="display:none;" />
                      </label>
                      <button type="button" class="btn btn--sm btn--ghost" data-action="open-config">⚙ Configurar</button>
                    </div>
                  </div>
                </div>

                <div class="info-box" style="margin-bottom:14px;">
                  <div class="telemetry-label" style="margin-bottom:6px;">Carpeta Local de Videos (Emparejados por ID)</div>
                  <p style="margin:0 0 12px;font-size:13px;color:var(--text-secondary);">
                    Selecciona una carpeta de tu dispositivo con videos nombrados por su <code>id</code> (ej. <code>flexiones-tempo.mp4</code> o en subcarpetas <code>morning/</code>, <code>strength/</code>, <code>night/</code>). Se vinculan al instante solo en tu navegador, sin subir nada.
                  </p>
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                    <div style="display:flex;gap:8px;flex-wrap:wrap;">
                      <label class="btn btn--sm btn--primary" style="cursor:pointer;">
                        📂 Vincular carpeta local
                        <input type="file" id="input-local-video-folder" webkitdirectory multiple accept="video/*" style="display:none;" />
                      </label>
                      ${
                        localVideoCount > 0
                          ? `<button type="button" class="btn btn--sm btn--danger" data-action="clear-local-videos">Quitar (${localVideoCount})</button>`
                          : ''
                      }
                    </div>
                    <span class="mono" style="font-size:11.5px;color:${localVideoCount > 0 ? 'var(--ok)' : 'var(--text-muted)'};">
                      ${localVideoCount > 0 ? `${localVideoCount} video(s) local(es) vinculados en esta sesión` : 'Ningún video local cargado aún'}
                    </span>
                  </div>
                </div>

                <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                  <button type="button" class="btn btn--sm btn--ghost" data-action="open-help">? Ver guía completa y FAQ</button>
                  <button type="button" class="btn btn--sm btn--ghost" data-action="select-data-tab" data-tab="drive">¿Usar Google Drive opcional? →</button>
                </div>
              `
              : `
                <div class="drive-grid">
                  <div class="info-box">
                    <div class="telemetry-label" style="margin-bottom:6px;">Estado de sesión en Drive</div>
                    <div style="font-size:14px;font-weight:600;color:${d.connected ? 'var(--ok)' : 'var(--text-primary)'};margin-bottom:6px;">
                      ${escapeHtml(d.statusMessage)}
                    </div>
                    <div class="mono" style="font-size:11.5px;color:var(--text-muted);line-height:1.6;">
                      Carpeta: <strong>${escapeHtml(d.folderName)}/</strong><br />
                      Archivos: <strong>${escapeHtml(d.csvFilename)}</strong> · <strong>${escapeHtml(d.configFilename)}</strong><br />
                      Videos: <strong>videos/{morning, strength, night}/</strong> (${driveVideoCount})
                      ${d.lastSyncAt ? `<br />Última sync: ${escapeHtml(d.lastSyncAt)}` : ''}
                    </div>
                  </div>

                  <div class="info-box">
                    <div class="telemetry-label" style="margin-bottom:6px;">¿Qué sincroniza automáticamente?</div>
                    <ul class="guide-list" style="font-size:12.5px;margin-top:6px;">
                      <li>Tu historial de series (<code>${escapeHtml(d.csvFilename)}</code>).</li>
                      <li>Tus bloques, horarios, tiempos y ejercicios propios (<code>${escapeHtml(d.configFilename)}</code>).</li>
                      <li>Tus videos privados subidos desde la página en <code>videos/</code>.</li>
                    </ul>
                  </div>
                </div>

                <div class="field">
                  <label for="drive-client-id-input">Google OAuth 2.0 Web Client ID</label>
                  <input
                    id="drive-client-id-input"
                    class="input mono"
                    type="text"
                    placeholder="1234567890-xxxxxxxx.apps.googleusercontent.com"
                    value="${escapeAttr(d.clientId || '')}"
                  />
                  <span style="font-size:12px;color:var(--text-muted);">
                    Si el ID preconfigurado pertenece al propietario en modo privado y no estás autorizado, puedes usar la pestaña <strong>Archivos Locales (CSV/JSON)</strong> o reemplazar este campo con tu propio Client ID.
                  </span>
                </div>

                <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:16px;">
                  ${
                    !d.connected
                      ? `<button type="button" class="btn btn--primary" id="btn-drive-connect" data-action="drive-connect" ${d.connecting ? 'disabled' : ''}>
                          ${d.connecting ? 'Conectando…' : 'Conectar con Google Drive (esta sesión)'}
                        </button>`
                      : `
                        <button type="button" class="btn btn--primary" id="btn-drive-sync" data-action="drive-sync" ${d.syncing ? 'disabled' : ''}>
                          ${d.syncing ? 'Sincronizando…' : '↻ Sincronizar CSV y Config'}
                        </button>
                        <button type="button" class="btn btn--ghost" id="btn-drive-refresh-videos" data-action="drive-refresh-videos">
                          ☁ Re-escanear videos (${driveVideoCount})
                        </button>
                        <button type="button" class="btn btn--danger" id="btn-drive-disconnect" data-action="drive-disconnect">
                          Desconectar sesión
                        </button>
                      `
                  }
                </div>

                <div class="help-callout" style="margin-bottom:0;">
                  <strong>Privacidad & uso por sesión</strong>
                  <span>
                    El token vive solo en la memoria de esta pestaña y se libera al recargar. Cada usuario puede usar su propio Client ID o el modo local de CSV/JSON sin configurar nada.
                    <button type="button" class="btn btn--sm btn--ghost" style="margin-left:6px;padding:3px 8px;" data-action="open-help">Ver guía paso a paso →</button>
                  </span>
                </div>
              `
          }
          </div>
        </div>
      </div>
    `;
  }

  function renderHistoryModal(summary) {
    if (!state.historyModalOpen) {
      return `<div class="modal-backdrop" id="history-modal-backdrop" aria-hidden="true"></div>`;
    }

    const recentLogs = [...state.logs].reverse().slice(0, 40);

    return `
      <div class="modal-backdrop is-open" id="history-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="history-modal-title" data-backdrop="history">
        <div class="modal-window math-panel">
          <span class="math-vertex math-vertex--tl">LOG · PROGRESO CSV</span>
          <span class="math-vertex math-vertex--tr">${summary.totalLogs} FILAS EN MEMORIA</span>
          <div class="modal-scroll">
          <div class="modal-header">
            <div>
              <h2 class="modal-title" id="history-modal-title">Historial de Entrenamiento</h2>
              <p class="card-subtitle">Registros cargados de CSV / Google Drive o realizados durante esta sesión.</p>
            </div>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn btn--sm" data-action="download-csv">↓ Exportar CSV</button>
              <button type="button" class="btn btn--sm btn--ghost" data-action="close-modals">Cerrar ✕</button>
            </div>
          </div>

          <div class="card-metrics" style="margin-bottom:18px;">
            <div class="metric-cell">
              <span class="metric-label">Racha actual</span>
              <span class="metric-val">${summary.streak} días</span>
            </div>
            <div class="metric-cell">
              <span class="metric-label">Registros hoy</span>
              <span class="metric-val">${summary.todayLogsCount}</span>
            </div>
            <div class="metric-cell">
              <span class="metric-label">Total cargado</span>
              <span class="metric-val">${summary.totalLogs} filas</span>
            </div>
          </div>

          ${
            recentLogs.length === 0
              ? `<div class="info-box" style="text-align:center;color:var(--text-secondary);padding:28px;">
                  Aún no hay registros en esta sesión. Completa una serie con <strong>+1</strong> o desde el modo <strong>Entrenar</strong>, o importa tu archivo CSV desde <strong>Datos / CSV</strong>.
                </div>`
              : `
                <div class="log-table-wrap">
                  <table class="log-table">
                    <thead>
                      <tr>
                        <th>Fecha</th>
                        <th>Hora</th>
                        <th>Bloque</th>
                        <th>Ejercicio</th>
                        <th>Series</th>
                        <th>Reps / Seg</th>
                        <th>Peso (kg)</th>
                        <th>RPE</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${recentLogs
                        .map(
                          (row) => `
                            <tr>
                              <td class="mono">${escapeHtml(row.fecha)}</td>
                              <td class="mono">${escapeHtml(row.hora)}</td>
                              <td class="mono">${escapeHtml(row.bloque)}</td>
                              <td>${escapeHtml(row.ejercicio_nombre)}</td>
                              <td class="mono">${row.series_completadas}/${row.series_objetivo}</td>
                              <td class="mono">${escapeHtml(row.reps_o_seg)}</td>
                              <td class="mono">${Number(row.peso_kg) > 0 ? `${row.peso_kg} kg` : '—'}</td>
                              <td class="mono">${escapeHtml(row.rpe || '—')}</td>
                            </tr>
                          `
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>
              `
          }
          </div>
        </div>
      </div>
    `;
  }

  // Click delegation on rootEl
  rootEl.addEventListener('click', async (e) => {
    const backdrop = e.target.dataset?.backdrop;
    if (backdrop) {
      closeAllModals();
      return;
    }

    // Video player controls inside Detail Modal
    const videoBtn = e.target.closest('[data-video-action]');
    if (videoBtn) {
      const videoEl = rootEl.querySelector('#detail-video-el');
      if (!videoEl) return;
      const vAction = videoBtn.dataset.videoAction;
      if (vAction === 'toggle-play') {
        if (videoEl.paused) {
          videoEl.play().catch(() => {});
          videoBtn.textContent = '❚❚ Pausar';
        } else {
          videoEl.pause();
          videoBtn.textContent = '▶ Reproducir';
        }
      } else if (vAction === 'mirror') {
        videoEl.classList.toggle('is-mirrored');
      } else if (vAction === 'speed') {
        const spd = Number(videoBtn.dataset.speed) || 1;
        videoEl.playbackRate = spd;
        rootEl.querySelectorAll('.speed-btn').forEach((b) => b.classList.remove('is-active'));
        videoBtn.classList.add('is-active');
      }
      return;
    }

    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;

    if (action === 'select-category') {
      const catId = actionEl.dataset.catId;
      if (catId) setState({ activeCategoryId: catId, editingExerciseKey: null });
    } else if (action === 'select-day') {
      const day = actionEl.dataset.day;
      if (day) setState({ selectedDay: day });
    } else if (action === 'toggle-audio') {
      const next = !state.audioEnabled;
      soundEngine.configure({ enabled: next, volume: state.config?.audio?.volume });
      setState({ audioEnabled: next });
      if (next) soundEngine.tick();
    } else if (action === 'open-detail') {
      const { catId, exId } = actionEl.dataset;
      closeAllModals({ detailExerciseKey: `${catId}::${exId}` });
    } else if (action === 'open-data') {
      closeAllModals({ driveModalOpen: true, driveTab: state.drive.connected ? 'drive' : 'local' });
    } else if (action === 'open-drive' || action === 'open-drive-tab') {
      closeAllModals({ driveModalOpen: true, driveTab: 'drive' });
    } else if (action === 'select-data-tab') {
      const tab = actionEl.dataset.tab;
      if (tab === 'local' || tab === 'drive') setState({ driveTab: tab });
    } else if (action === 'open-history') {
      closeAllModals({ historyModalOpen: true });
    } else if (action === 'open-help') {
      closeAllModals({ helpModalOpen: true, helpTab: 'guide' });
    } else if (action === 'open-help-faq') {
      closeAllModals({ helpModalOpen: true, helpTab: 'faq' });
    } else if (action === 'select-help-tab') {
      const tab = actionEl.dataset.tab;
      if (tab === 'guide' || tab === 'faq') setState({ helpTab: tab });
    } else if (action === 'open-config') {
      closeAllModals({ configModalOpen: true, configTab: 'blocks' });
    } else if (action === 'open-config-new') {
      closeAllModals({ configModalOpen: true, configTab: 'new' });
    } else if (action === 'open-edit-exercise-from-detail') {
      const { catId, exId } = actionEl.dataset;
      closeAllModals({
        activeCategoryId: catId || state.activeCategoryId,
        configModalOpen: true,
        configTab: 'exercises',
        editingExerciseKey: `${catId}::${exId}`
      });
    } else if (action === 'select-config-tab') {
      const tab = actionEl.dataset.tab;
      if (tab === 'blocks' || tab === 'exercises' || tab === 'new') {
        setState({ configTab: tab, editingExerciseKey: null });
      }
    } else if (action === 'edit-exercise') {
      const { catId, exId } = actionEl.dataset;
      setState({ editingExerciseKey: `${catId}::${exId}` });
    } else if (action === 'cancel-edit-exercise') {
      setState({ editingExerciseKey: null });
    } else if (action === 'toggle-exercise-enabled') {
      const { catId, exId } = actionEl.dataset;
      const found = findExercise(catId, exId);
      if (!found) return;
      const nextEnabled = found.exercise.enabled === false;
      saveExerciseCustomization(catId, exId, { enabled: nextEnabled });
      scheduleConfigAutoSync((err) => showToast(`Sync config: ${err.message}`, 'warn'));
      showToast(nextEnabled ? `Mostrando ${found.exercise.name}` : `Ocultado ${found.exercise.name}`, 'info');
    } else if (action === 'reset-exercise-override') {
      const { catId, exId } = actionEl.dataset;
      resetExerciseCustomization(catId, exId);
      setState({ editingExerciseKey: null });
      scheduleConfigAutoSync((err) => showToast(`Sync config: ${err.message}`, 'warn'));
      showToast('Ejercicio restaurado a su archivo .toml original.', 'ok');
    } else if (action === 'delete-custom-exercise') {
      const { catId, exId } = actionEl.dataset;
      deleteCustomExercise(catId, exId);
      setState({ editingExerciseKey: null });
      scheduleConfigAutoSync((err) => showToast(`Sync config: ${err.message}`, 'warn'));
      showToast('Ejercicio personalizado eliminado.', 'info');
    } else if (action === 'reset-personal-config') {
      setPersonalConfig(createEmptyPersonalConfig(), { markDirty: true });
      setState({ editingExerciseKey: null });
      scheduleConfigAutoSync((err) => showToast(`Sync config: ${err.message}`, 'warn'));
      showToast('Configuración restaurada a los valores base de los archivos .toml.', 'info');
    } else if (action === 'download-config-json') {
      downloadPersonalConfigJson(state.personalConfig);
      showToast('Archivo config_personal.json descargado.', 'ok');
    } else if (action === 'drive-sync-config') {
      try {
        await syncPersonalConfigToDrive();
        showToast('Configuración personal guardada en Google Drive.', 'ok');
      } catch (err) {
        showToast(err.message, 'err');
      }
    } else if (action === 'close-modals') {
      closeAllModals();
    } else if (action === 'start-block') {
      const cat = getActiveCategory();
      const list = getFilteredExercises(cat);
      if (list.length > 0) {
        closeAllModals();
        runner.open({ catId: cat.id, exercises: list, startIndex: 0 });
      }
    } else if (action === 'start-exercise') {
      const { catId, exId } = actionEl.dataset;
      const cat = state.categories.find((c) => c.id === catId) || getActiveCategory();
      const list = getFilteredExercises(cat);
      const queue = list.some((i) => i.id === exId)
        ? list
        : cat.exercises.filter((item) => item.enabled !== false);
      const finalIdx = Math.max(0, queue.findIndex((item) => item.id === exId));
      closeAllModals();
      runner.open({ catId: cat.id, exercises: queue, startIndex: finalIdx });
    } else if (action === 'quick-set') {
      const { catId, exId } = actionEl.dataset;
      const found = findExercise(catId, exId);
      if (!found) return;
      appendProgressLog({
        categoryId: catId,
        exercise: found.exercise,
        setsDone: 1,
        weightKg: found.exercise.default_weight_kg || 0,
        notes: 'Registro rápido'
      });
      soundEngine.tick();
      scheduleAutoSync((err) => showToast(`Sync Drive: ${err.message}`, 'warn'));
      showToast(`+1 serie registrada en ${found.exercise.name}`, 'ok');
    } else if (action === 'remove-local-video') {
      const { catId, exId } = actionEl.dataset;
      removeLocalSessionVideo(catId, exId);
      notify();
      showToast('Video local quitado de esta sesión.', 'info');
    } else if (action === 'clear-local-videos') {
      clearAllLocalSessionVideos();
      notify();
      showToast('Videos locales de sesión liberados de memoria.', 'info');
    } else if (action === 'drive-connect') {
      const input = rootEl.querySelector('#drive-client-id-input');
      const clientId = input ? input.value.trim() : state.drive.clientId;
      try {
        const res = await connectDriveSession(clientId);
        showToast(
          `Drive listo · ${res.count} reg., configuración y ${res.videoCount || 0} video(s) cargados`,
          'ok'
        );
      } catch (err) {
        showToast(err.message, 'err');
      }
    } else if (action === 'drive-sync') {
      try {
        await syncLogsToDrive();
        if (state.drive.configFileId) {
          await syncPersonalConfigToDrive();
        }
        showToast('CSV y configuración personal sincronizados con Google Drive.', 'ok');
      } catch (err) {
        showToast(err.message, 'err');
      }
    } else if (action === 'drive-refresh-videos') {
      try {
        const map = await refreshDriveVideos();
        showToast(`Escaneo completo: ${Object.keys(map).length} video(s) detectados en Drive.`, 'ok');
      } catch (err) {
        showToast(err.message, 'err');
      }
    } else if (action === 'delete-drive-video') {
      const { catId, exId } = actionEl.dataset;
      if (!catId || !exId) return;
      try {
        await deleteDriveVideo(catId, exId);
        showToast('Video movido a la papelera de Google Drive.', 'info');
      } catch (err) {
        showToast(err.message, 'err');
      }
    } else if (action === 'drive-disconnect') {
      disconnectDriveSession();
      showToast('Sesión de Google Drive cerrada; token y videos temporales liberados de memoria.', 'info');
    } else if (action === 'download-csv') {
      downloadLocalCsv();
      showToast('CSV descargado (compatible con Excel y Google Sheets).', 'ok');
    }
  });

  // Form submit delegation (Config Modal: blocks, edit exercise, create exercise)
  rootEl.addEventListener('submit', async (e) => {
    const form = e.target.closest('[data-config-form]');
    if (!form) return;
    e.preventDefault();

    const kind = form.dataset.configForm;
    const fd = new FormData(form);

    if (kind === 'block') {
      const catId = form.dataset.catId;
      updateCategoryPreference(catId, {
        name: String(fd.get('name') || '').trim(),
        title: String(fd.get('title') || '').trim(),
        subtitle: String(fd.get('subtitle') || '').trim(),
        start_hour: Number(fd.get('start_hour')),
        end_hour: Number(fd.get('end_hour')),
        estimated_minutes: Math.max(1, Number(fd.get('estimated_minutes')) || 15)
      });
      scheduleConfigAutoSync((err) => showToast(`Sync config: ${err.message}`, 'warn'));
      showToast('Bloque y horario actualizados.', 'ok');
    } else if (kind === 'edit-exercise') {
      const catId = form.dataset.catId;
      const exId = form.dataset.exId;
      const days = fd.getAll('days').map(String);
      const mode = fd.get('mode') === 'time' ? 'time' : 'reps';
      try {
        saveExerciseCustomization(catId, exId, {
          name: String(fd.get('name') || '').trim(),
          subtitle: String(fd.get('subtitle') || '').trim(),
          mode,
          sets: Math.max(1, Number(fd.get('sets')) || 1),
          reps: mode === 'time' ? '' : String(fd.get('reps') || '10').trim(),
          duration_sec: mode === 'time' ? Math.max(5, Number(fd.get('duration_sec')) || 45) : 0,
          rest_sec: Math.max(0, Number(fd.get('rest_sec')) || 0),
          tempo: String(fd.get('tempo') || '2-1-2-0').trim(),
          split: String(fd.get('split') || '').trim(),
          order: Math.max(1, Number(fd.get('order')) || 1),
          days: days.length > 0 ? days : WEEKDAYS.map((d) => d.key)
        });
        setState({ editingExerciseKey: null });
        scheduleConfigAutoSync((err) => showToast(`Sync config: ${err.message}`, 'warn'));
        showToast('Tiempos y datos del ejercicio guardados.', 'ok');
      } catch (err) {
        showToast(err.message, 'err');
      }
    } else if (kind === 'create-exercise') {
      const categoryId = String(fd.get('categoryId') || 'strength');
      const mode = fd.get('mode') === 'time' ? 'time' : 'reps';
      const days = fd.getAll('days').map(String);
      const cuesRaw = String(fd.get('cues') || '')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);

      let created = null;
      try {
        created = addCustomExercise({
          categoryId,
          name: String(fd.get('name') || '').trim(),
          subtitle: String(fd.get('subtitle') || '').trim(),
          split: String(fd.get('split') || 'Personalizado').trim(),
          days: days.length > 0 ? days : WEEKDAYS.map((d) => d.key),
          mode,
          sets: Number(fd.get('sets')) || 3,
          reps: String(fd.get('reps') || '10-12').trim(),
          duration_sec: Number(fd.get('duration_sec')) || 45,
          rest_sec: Number(fd.get('rest_sec')) || 60,
          tempo: String(fd.get('tempo') || '2-1-2-0').trim(),
          track_weight: Boolean(fd.get('track_weight')),
          breathing: String(fd.get('breathing') || '').trim(),
          cues: cuesRaw
        });
      } catch (err) {
        showToast(err.message, 'err');
        return;
      }

      const fileInput = form.querySelector('#new-ex-video');
      const videoFile = fileInput?.files?.[0] || null;

      scheduleConfigAutoSync((err) => showToast(`Sync config: ${err.message}`, 'warn'));
      setState({
        activeCategoryId: categoryId,
        configTab: 'exercises',
        editingExerciseKey: null
      });
      showToast(`Ejercicio "${created.name}" creado (id: ${created.id}).`, 'ok');

      if (videoFile) {
        if (state.drive.connected) {
          try {
            await uploadDriveVideo({ categoryId, exerciseId: created.id, file: videoFile });
            showToast(`Video subido a Drive como ${created.id} en videos/${categoryId}/.`, 'ok');
          } catch (err) {
            showToast(`Ejercicio creado, pero el video falló: ${err.message}`, 'err');
          }
        } else {
          setLocalSessionVideo(categoryId, created.id, videoFile);
          notify();
          showToast('Video local vinculado a tu nuevo ejercicio para esta sesión.', 'ok');
        }
      }
    }
  });

  // Live preview of formatted unique ID & duplicate check in Create Exercise form
  function updateNewExercisePreview() {
    const form = rootEl.querySelector('#form-create-exercise');
    if (!form) return;
    const catSelect = form.querySelector('#new-ex-cat');
    const nameInput = form.querySelector('#new-ex-name');
    const previewEl = form.querySelector('#new-ex-id-preview');
    const dupEl = form.querySelector('#new-ex-dup-warning');
    const submitBtn = form.querySelector('#btn-submit-new-exercise');
    if (!catSelect || !nameInput || !previewEl) return;

    const catId = catSelect.value || 'strength';
    const cat = state.categories.find((c) => c.id === catId);
    const existingList = cat?.exercises || [];
    const rawName = nameInput.value.trim();

    const previewId = buildUniqueExerciseId(catId, rawName || 'Pesas en Mancuerna', existingList);
    previewEl.textContent = `${previewId}.mp4`;

    const dup = rawName ? findDuplicateExerciseInCategory(rawName, existingList) : null;
    if (dup && dupEl) {
      dupEl.textContent = `⚠ Nombre duplicado en ${cat?.name || catId}`;
      dupEl.style.display = 'inline';
      if (submitBtn) submitBtn.disabled = true;
    } else if (dupEl) {
      dupEl.textContent = '';
      dupEl.style.display = 'none';
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  rootEl.addEventListener('input', (e) => {
    if (e.target.id === 'new-ex-name') {
      updateNewExercisePreview();
    } else if (e.target.id === 'drive-client-id-input') {
      state.drive.clientId = e.target.value.trim();
    }
  });

  // Change listeners: CSV import, Config JSON import, Local video folder/file, Drive video upload
  rootEl.addEventListener('change', async (e) => {
    if (e.target.id === 'new-ex-cat') {
      updateNewExercisePreview();
    } else if (e.target.id === 'drive-client-id-input') {
      state.drive.clientId = e.target.value.trim();
    } else if (e.target.id === 'input-import-csv') {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const count = await importLocalCsvFile(file);
        showToast(`Importados ${count} registros desde ${file.name}.`, 'ok');
        scheduleAutoSync((err) => showToast(`Sync Drive: ${err.message}`, 'warn'));
      } catch (err) {
        showToast(`Error importando CSV: ${err.message}`, 'err');
      }
    } else if (e.target.id === 'input-import-config-json') {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const imported = await readPersonalConfigFile(file);
        setPersonalConfig(imported, { markDirty: true });
        scheduleConfigAutoSync((err) => showToast(`Sync config: ${err.message}`, 'warn'));
        showToast(`Configuración cargada desde ${file.name}.`, 'ok');
      } catch (err) {
        showToast(`Error leyendo configuración JSON: ${err.message}`, 'err');
      }
    } else if (e.target.id === 'input-local-video-folder') {
      const files = e.target.files;
      if (!files || files.length === 0) return;
      const result = matchLocalVideoFiles(files, state.categories);
      notify();
      if (result.matched > 0) {
        showToast(
          `Vinculados ${result.matched} de ${result.totalVideoFiles} video(s) locales por ID para esta sesión.`,
          'ok'
        );
      } else {
        showToast(
          'No se emparejó ningún video. Asegúrate de que el nombre coincida con el id del ejercicio (ej. gato-camello.mp4).',
          'warn'
        );
      }
    } else if (e.target.id === 'input-local-exercise-video') {
      const file = e.target.files?.[0];
      const catId = e.target.dataset.catId;
      const exId = e.target.dataset.exId;
      if (!file || !catId || !exId) return;
      setLocalSessionVideo(catId, exId, file);
      notify();
      showToast(`Video local "${file.name}" cargado para esta sesión.`, 'ok');
    } else if (e.target.id === 'input-upload-drive-video') {
      const file = e.target.files?.[0];
      const catId = e.target.dataset.catId;
      const exId = e.target.dataset.exId;
      if (!file || !catId || !exId) return;
      try {
        // Clear local session override so the newly uploaded Drive video displays immediately
        removeLocalSessionVideo(catId, exId);
        const res = await uploadDriveVideo({ categoryId: catId, exerciseId: exId, file });
        if (res.isHeavy) {
          showToast(
            `Video subido (${res.sizeMb.toFixed(1)} MB). Consejo: clips menores a 25 MB cargan más rápido en móvil.`,
            'warn'
          );
        } else {
          showToast('Video subido a tu Google Drive y listo para reproducir.', 'ok');
        }
      } catch (err) {
        showToast(err.message, 'err');
      }
    }
  });

  // Close standard modals on Escape
  window.addEventListener('keydown', (e) => {
    if (
      e.key === 'Escape' &&
      (state.detailExerciseKey ||
        state.driveModalOpen ||
        state.historyModalOpen ||
        state.helpModalOpen ||
        state.configModalOpen)
    ) {
      closeAllModals();
    }
  });

  return { render, showToast };
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/"/g, '&quot;');
}

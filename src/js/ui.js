/**
 * Renderizador reactivo de interfaz + delegación de eventos para AXION.
 */

import {
  state,
  setState,
  setDriveState,
  getActiveCategory,
  findExercise,
  getEffectiveDayKey,
  getCompletedSetsToday,
  getProgressSummary,
  appendProgressLog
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
  disconnectDriveSession,
  downloadLocalCsv,
  importLocalCsvFile,
  scheduleAutoSync,
  getCachedDriveVideoUrl,
  fetchDriveVideoObjectUrl,
  uploadDriveVideo,
  deleteDriveVideo,
  refreshDriveVideos
} from './drive-sync.js';
import { renderHelpModal } from './help-modal.js';

export function createUI({ rootEl, runner, mathCanvas }) {
  let stopActiveDiagram = null;
  let lastDetailKey = null;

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
    }, 3800);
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

  function render() {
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

    // Collect unique splits present today for active category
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
              data-action="open-drive"
              title="Conexión temporal por sesión con Google Drive (CSV y videos)"
            >
              <span class="status-dot"></span>
              <span>${
                state.drive.syncing
                  ? 'Drive · Guardando…'
                  : state.drive.connected
                    ? `Drive · Sesión${state.drive.dirty ? '*' : ''}`
                    : 'Drive · Conectar'
              }</span>
            </button>

            <button
              type="button"
              id="btn-open-history"
              class="btn btn--sm btn--ghost"
              data-action="open-history"
              title="Ver historial y registros CSV"
            >
              Registro (${summary.totalLogs})
            </button>

            <button
              type="button"
              id="btn-open-help"
              class="btn btn--sm btn--ghost"
              data-action="open-help"
              title="Guía paso a paso de Google Drive, videos y preguntas frecuentes"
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
              ${
                activeCat.id !== recommendedCat.id
                  ? `<button type="button" class="btn btn--ghost" data-action="select-category" data-cat-id="${escapeAttr(recommendedCat.id)}">Ir al bloque de esta hora (${escapeHtml(recommendedCat.name)})</button>`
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
              ? `
                <div class="empty-state math-panel">
                  <p style="font-size:16px;color:var(--text-primary);margin:0 0 8px;">No hay ejercicios asignados a este día en ${escapeHtml(activeCat.name)}.</p>
                  <p style="margin:0 0 16px;">Día ideal para recuperación activa, o cambia el filtro a <strong>Todos</strong> para ver la biblioteca completa de este bloque.</p>
                  <button type="button" class="btn btn--primary" data-action="select-day" data-day="all">Ver todos los ejercicios de ${escapeHtml(activeCat.name)}</button>
                </div>
              `
              : filteredExercises
                  .map((ex, idx) => renderExerciseCard(activeCat, ex, idx, filteredExercises.length))
                  .join('')
          }
        </main>

        <footer class="app-footer">
          <span>AXION · Estático sobre GitHub Pages · Rutinas modulares en archivos .toml</span>
          <span>Google Drive: sesión efímera en memoria · CSV abierto para Excel / Sheets</span>
        </footer>
      </div>

      <!-- Exercise Detail Modal -->
      ${renderDetailModal()}

      <!-- Google Drive Session Modal -->
      ${renderDriveModal()}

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
      const driveEntry = state.drive.videos?.[state.detailExerciseKey];
      if (
        driveEntry?.fileId &&
        !getCachedDriveVideoUrl(driveEntry.fileId) &&
        state.drive.videoLoadingKey !== state.detailExerciseKey
      ) {
        const [cId, eId] = state.detailExerciseKey.split('::');
        fetchDriveVideoObjectUrl(cId, eId).catch((err) => {
          showToast(`No se pudo cargar el video de Drive: ${err.message}`, 'err');
        });
      }
    }

    lastDetailKey = state.detailExerciseKey;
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
    const hasDriveVideo = Boolean(state.drive.videos?.[`${category.id}::${ex.id}`]);

    const mediaBadge = hasDriveVideo
      ? `<span class="tag tag--ok">☁ Video en Drive</span>`
      : ex._videoExists
        ? `<span class="tag tag--ok">▶ Video local</span>`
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
    const driveEntry = state.drive.videos?.[exKey] || null;
    const driveBlobUrl = driveEntry ? getCachedDriveVideoUrl(driveEntry.fileId) : null;
    const isLoadingDriveVideo = Boolean(driveEntry && !driveBlobUrl);
    const activeUpload = state.drive.videoUpload?.key === exKey ? state.drive.videoUpload : null;

    let mediaBlock = '';
    if (driveEntry && driveBlobUrl) {
      mediaBlock = renderVideoPlayerHtml({
        src: driveBlobUrl,
        badge: '☁ Video personal en Google Drive'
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
        badge: '▶ Video local del proyecto'
      });
    } else {
      mediaBlock = `
        <div class="media-stage tempo-stage">
          <div class="tempo-svg-box" id="tempo-diagram-mount"></div>
          <div class="tempo-hint">
            <span>Diagrama matemático animado de ritmo</span>
            <span>Sin video asignado aún</span>
          </div>
        </div>
      `;
    }

    // Drive Video upload / manage strip beneath the media stage
    let driveVideoBar = '';
    if (activeUpload) {
      driveVideoBar = `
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
    } else if (state.drive.connected) {
      const sizeText = driveEntry?.size ? `${(driveEntry.size / (1024 * 1024)).toFixed(1)} MB` : '';
      driveVideoBar = `
        <div class="drive-video-bar">
          <div class="drive-video-bar-row">
            <span class="drive-video-meta">
              ${
                driveEntry
                  ? `☁ <strong>${escapeHtml(driveEntry.name)}</strong>${sizeText ? ` · ${sizeText}` : ''}`
                  : `Carpeta Drive: <code>videos/${escapeHtml(category.id)}/${escapeHtml(ex.id)}.mp4</code>`
              }
            </span>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <label class="btn btn--sm ${driveEntry ? 'btn--ghost' : 'btn--primary'}" style="cursor:pointer;">
                ${driveEntry ? '↻ Reemplazar' : '☁ Subir mi video a Drive'}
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
                  ? `<button type="button" class="btn btn--sm btn--danger" data-action="delete-drive-video" data-cat-id="${escapeAttr(category.id)}" data-ex-id="${escapeAttr(ex.id)}">Quitar</button>`
                  : ''
              }
            </div>
          </div>
        </div>
      `;
    } else {
      driveVideoBar = `
        <div class="drive-video-bar">
          <div class="drive-video-bar-row">
            <span class="drive-video-meta">¿Tienes tu propio clip? Súbelo a tu Google Drive desde aquí.</span>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn btn--sm btn--primary" data-action="open-drive">Conectar Drive</button>
              <button type="button" class="btn btn--sm btn--ghost" data-action="open-help-faq">¿Cómo funciona?</button>
            </div>
          </div>
        </div>
      `;
    }

    return `
      <div class="modal-backdrop is-open" id="detail-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="detail-modal-title" data-backdrop="detail">
        <div class="modal-window math-panel">
          <span class="math-vertex math-vertex--tl">TOML · ${escapeHtml(ex._sourceFile || '')}</span>
          <span class="math-vertex math-vertex--tr">${escapeHtml(ex.difficulty || '')} · TEMPO ${escapeHtml(ex.tempo || '—')}</span>
          <div class="modal-scroll">
          <div class="modal-header">
            <div>
              <h2 class="modal-title" id="detail-modal-title">${escapeHtml(ex.name)}</h2>
              <p class="card-subtitle">${escapeHtml(ex.subtitle || '')}</p>
            </div>
            <button type="button" class="btn btn--sm btn--ghost" data-action="close-modals" id="btn-close-detail">Cerrar ✕</button>
          </div>

          <div class="detail-grid">
            <div>
              ${mediaBlock}
              ${driveVideoBar}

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
                <ol class="guide-list">
                  ${(ex.cues || []).map((cue) => `<li>${escapeHtml(cue)}</li>`).join('')}
                </ol>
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

  function renderDriveModal() {
    if (!state.driveModalOpen) {
      return `<div class="modal-backdrop" id="drive-modal-backdrop" aria-hidden="true"></div>`;
    }

    const d = state.drive;
    const videoCount = Object.keys(d.videos || {}).length;

    return `
      <div class="modal-backdrop is-open" id="drive-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="drive-modal-title" data-backdrop="drive">
        <div class="modal-window math-panel" style="width:min(760px,100%);">
          <span class="math-vertex math-vertex--tl">SYNC · OAUTH 2.0 EN MEMORIA</span>
          <span class="math-vertex math-vertex--tr">SCOPE: drive.file</span>
          <div class="modal-scroll">
          <div class="modal-header">
            <div>
              <h2 class="modal-title" id="drive-modal-title">Google Drive · Progreso y Videos</h2>
              <p class="card-subtitle">
                Guarda tu historial CSV y sube tus propios videos de ejercicios dentro de una carpeta propia en tu Drive.
                El token vive solo en la memoria de esta pestaña y se cierra al recargar.
              </p>
            </div>
            <button type="button" class="btn btn--sm btn--ghost" data-action="close-modals">Cerrar ✕</button>
          </div>

          <div class="drive-grid">
            <div class="info-box">
              <div class="telemetry-label" style="margin-bottom:6px;">Estado de conexión</div>
              <div style="font-size:14px;font-weight:600;color:${d.connected ? 'var(--ok)' : 'var(--text-primary)'};margin-bottom:6px;">
                ${escapeHtml(d.statusMessage)}
              </div>
              <div class="mono" style="font-size:11.5px;color:var(--text-muted);line-height:1.6;">
                Carpeta raíz: <strong>${escapeHtml(d.folderName)}/</strong><br />
                Progreso: <strong>${escapeHtml(d.csvFilename)}</strong><br />
                Videos: <strong>videos/{morning, strength, night}/</strong> (${videoCount})
                ${d.lastSyncAt ? `<br />Última sync: ${escapeHtml(d.lastSyncAt)}` : ''}
              </div>
            </div>

            <div class="info-box">
              <div class="telemetry-label" style="margin-bottom:6px;">Respaldo CSV Offline & Guías</div>
              <p style="margin:0 0 12px;font-size:12.5px;color:var(--text-secondary);">
                Descarga o importa tu historial CSV en cualquier momento, o consulta cómo subir y ver tus videos desde la app.
              </p>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button type="button" class="btn btn--sm" data-action="download-csv" id="btn-download-csv">↓ Descargar CSV</button>
                <label class="btn btn--sm btn--ghost" style="cursor:pointer;">
                  ↑ Importar CSV
                  <input type="file" accept=".csv,text/csv" id="input-import-csv" style="display:none;" />
                </label>
                <button type="button" class="btn btn--sm btn--ghost" data-action="open-help">? Guía y FAQ</button>
              </div>
            </div>
          </div>

          <div class="field">
            <label for="drive-client-id-input">Google OAuth 2.0 Web Client ID (puedes dejarlo fijo en src/config/app.toml)</label>
            <input
              id="drive-client-id-input"
              class="input mono"
              type="text"
              placeholder="1234567890-xxxxxxxx.apps.googleusercontent.com"
              value="${escapeAttr(d.clientId || '')}"
            />
          </div>

          <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:16px;">
            ${
              !d.connected
                ? `<button type="button" class="btn btn--primary" id="btn-drive-connect" data-action="drive-connect" ${d.connecting ? 'disabled' : ''}>
                    ${d.connecting ? 'Conectando…' : 'Conectar con Google Drive (esta sesión)'}
                  </button>`
                : `
                  <button type="button" class="btn btn--primary" id="btn-drive-sync" data-action="drive-sync" ${d.syncing ? 'disabled' : ''}>
                    ${d.syncing ? 'Sincronizando…' : '↻ Sincronizar CSV ahora'}
                  </button>
                  <button type="button" class="btn btn--ghost" id="btn-drive-refresh-videos" data-action="drive-refresh-videos">
                    ☁ Re-escanear videos (${videoCount})
                  </button>
                  <button type="button" class="btn btn--danger" id="btn-drive-disconnect" data-action="drive-disconnect">
                    Desconectar sesión
                  </button>
                `
            }
          </div>

          <div class="help-callout" style="margin-bottom:0;">
            <strong>Importante sobre tus videos personales</strong>
            <span>
              Para que la página pueda reproducir tus videos con el permiso seguro <code>drive.file</code>, súbelos siempre desde el botón
              <strong>☁ Subir mi video a Drive</strong> dentro de <strong>Detalles</strong> de cada ejercicio.
              <button type="button" class="btn btn--sm btn--ghost" style="margin-left:6px;padding:3px 8px;" data-action="open-help-faq">Leer por qué →</button>
            </span>
          </div>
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
              <p class="card-subtitle">Registros cargados de Google Drive o realizados durante esta sesión.</p>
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
                  Aún no hay registros en esta sesión. Completa una serie con <strong>+1</strong> o desde el modo <strong>Entrenar</strong>, o conecta tu Google Drive para cargar tu historial CSV.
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

  // Event delegation on rootEl
  rootEl.addEventListener('click', async (e) => {
    // Backdrop click closes modals
    const backdrop = e.target.dataset?.backdrop;
    if (backdrop) {
      setState({
        detailExerciseKey: null,
        driveModalOpen: false,
        historyModalOpen: false,
        helpModalOpen: false
      });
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
      if (catId) setState({ activeCategoryId: catId });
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
      setState({
        detailExerciseKey: `${catId}::${exId}`,
        driveModalOpen: false,
        historyModalOpen: false,
        helpModalOpen: false
      });
    } else if (action === 'open-drive') {
      setState({
        driveModalOpen: true,
        detailExerciseKey: null,
        historyModalOpen: false,
        helpModalOpen: false
      });
    } else if (action === 'open-history') {
      setState({
        historyModalOpen: true,
        detailExerciseKey: null,
        driveModalOpen: false,
        helpModalOpen: false
      });
    } else if (action === 'open-help') {
      setState({
        helpModalOpen: true,
        helpTab: 'guide',
        detailExerciseKey: null,
        driveModalOpen: false,
        historyModalOpen: false
      });
    } else if (action === 'open-help-faq') {
      setState({
        helpModalOpen: true,
        helpTab: 'faq',
        detailExerciseKey: null,
        driveModalOpen: false,
        historyModalOpen: false
      });
    } else if (action === 'select-help-tab') {
      const tab = actionEl.dataset.tab;
      if (tab === 'guide' || tab === 'faq') {
        setState({ helpTab: tab });
      }
    } else if (action === 'close-modals') {
      setState({
        detailExerciseKey: null,
        driveModalOpen: false,
        historyModalOpen: false,
        helpModalOpen: false
      });
    } else if (action === 'start-block') {
      const cat = getActiveCategory();
      const list = getFilteredExercises(cat);
      if (list.length > 0) {
        setState({ detailExerciseKey: null, helpModalOpen: false });
        runner.open({ catId: cat.id, exercises: list, startIndex: 0 });
      }
    } else if (action === 'start-exercise') {
      const { catId, exId } = actionEl.dataset;
      const cat = state.categories.find((c) => c.id === catId) || getActiveCategory();
      const list = getFilteredExercises(cat);
      const startIndex = Math.max(0, list.findIndex((item) => item.id === exId));
      const queue = startIndex >= 0 && list.some((i) => i.id === exId)
        ? list
        : cat.exercises.filter((item) => item.enabled !== false);
      const finalIdx = Math.max(0, queue.findIndex((item) => item.id === exId));
      setState({ detailExerciseKey: null, helpModalOpen: false });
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
    } else if (action === 'drive-connect') {
      const input = rootEl.querySelector('#drive-client-id-input');
      const clientId = input ? input.value.trim() : state.drive.clientId;
      try {
        const res = await connectDriveSession(clientId);
        showToast(
          `Conectado a Drive · ${res.count} reg. y ${res.videoCount || 0} video(s) listos en esta sesión`,
          'ok'
        );
      } catch (err) {
        showToast(err.message, 'err');
      }
    } else if (action === 'drive-sync') {
      try {
        await syncLogsToDrive();
        showToast('CSV sincronizado con Google Drive.', 'ok');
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

  // Handle Drive Client ID input typing, local CSV import, and Drive video upload
  rootEl.addEventListener('change', async (e) => {
    if (e.target.id === 'drive-client-id-input') {
      setDriveState({ clientId: e.target.value.trim() });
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
    } else if (e.target.id === 'input-upload-drive-video') {
      const file = e.target.files?.[0];
      const catId = e.target.dataset.catId;
      const exId = e.target.dataset.exId;
      if (!file || !catId || !exId) return;
      try {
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
      (state.detailExerciseKey || state.driveModalOpen || state.historyModalOpen || state.helpModalOpen)
    ) {
      setState({
        detailExerciseKey: null,
        driveModalOpen: false,
        historyModalOpen: false,
        helpModalOpen: false
      });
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

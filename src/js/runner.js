/**
 * Motor de Entrenamiento en Vivo (Live Runner):
 * - Cronómetro circular matemático SVG (cuenta regresiva para tiempo o descanso,
 *   o cronómetro de serie para ejercicios por repeticiones).
 * - Descanso automático entre series con sonidos Web Audio en últimos 3s.
 * - Registro instantáneo de serie, repeticiones/tiempo, peso (kg) y RPE.
 * - Screen Wake Lock API para evitar que el celular apague la pantalla.
 * - Atajos de teclado (Espacio, Enter, ←/→, Esc).
 */

import {
  state,
  appendProgressLog,
  getCompletedSetsToday,
  getLastWeightForExercise
} from './state.js';
import { formatDuration } from './schedule.js';
import { soundEngine } from './audio.js';
import { scheduleAutoSync } from './drive-sync.js';

const RING_RADIUS = 114;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function createRunner({ overlayEl, onToast }) {
  let queue = [];
  let categoryId = 'morning';
  let currentIdx = 0;
  let currentSet = 1;
  let phase = 'ready'; // 'ready' | 'work' | 'rest' | 'done'
  let running = false;
  let remainingSec = 0;
  let phaseTotalSec = 1;
  let elapsedWorkSec = 0;
  let intervalId = null;
  let wakeLock = null;
  let wakeLockEnabled = false;

  // Draft values for set logging
  let draftWeight = 0;
  let draftReps = '';
  let draftRpe = '';

  function currentExercise() {
    return queue[currentIdx] || null;
  }

  function clearTimer() {
    if (intervalId) {
      clearInterval(intervalId);
      intervalId = null;
    }
    running = false;
  }

  async function requestWakeLock() {
    if (!('wakeLock' in navigator)) {
      onToast?.('Tu navegador no soporta Wake Lock para pantalla siempre activa.', 'warn');
      return;
    }
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLockEnabled = true;
      wakeLock.addEventListener('release', () => {
        wakeLockEnabled = false;
        render();
      });
      onToast?.('Pantalla siempre activa activada.', 'ok');
    } catch {
      wakeLockEnabled = false;
    }
    render();
  }

  async function releaseWakeLock() {
    if (wakeLock) {
      try {
        await wakeLock.release();
      } catch {
        // ignore
      }
      wakeLock = null;
    }
    wakeLockEnabled = false;
    render();
  }

  function loadExercise(idx, resetSet = true) {
    clearTimer();
    currentIdx = Math.max(0, Math.min(queue.length - 1, idx));
    const ex = currentExercise();
    if (!ex) return;

    const alreadyDone = getCompletedSetsToday(categoryId, ex.id);
    const totalSets = Number(ex.sets) || 1;
    currentSet = resetSet ? Math.min(totalSets, alreadyDone + 1) : currentSet;

    phase = 'ready';
    elapsedWorkSec = 0;
    if (ex.mode === 'time') {
      remainingSec = Number(ex.duration_sec) || 45;
      phaseTotalSec = remainingSec;
    } else {
      remainingSec = 0;
      phaseTotalSec = 1;
    }

    draftWeight = getLastWeightForExercise(ex.id, ex.default_weight_kg || 0);
    draftReps = ex.mode === 'time' ? `${ex.duration_sec || 45}s` : String(ex.reps || '10');
    draftRpe = '';
    render();
  }

  function startWorkPhase() {
    const ex = currentExercise();
    if (!ex) return;
    clearTimer();

    phase = 'work';
    running = true;
    soundEngine.start();

    if (ex.mode === 'time') {
      if (remainingSec <= 0) {
        remainingSec = Number(ex.duration_sec) || 45;
        phaseTotalSec = remainingSec;
      }
      intervalId = setInterval(() => {
        remainingSec -= 1;
        if (remainingSec > 0 && remainingSec <= 3) {
          soundEngine.tick();
        }
        if (remainingSec <= 0) {
          remainingSec = 0;
          completeCurrentSet();
        } else {
          updateChronoOnly();
        }
      }, 1000);
    } else {
      // Stopwatch mode during reps set
      intervalId = setInterval(() => {
        elapsedWorkSec += 1;
        updateChronoOnly();
      }, 1000);
    }
    render();
  }

  function togglePause() {
    if (phase === 'ready') {
      startWorkPhase();
      return;
    }
    if (phase === 'done') return;

    if (running) {
      clearTimer();
      render();
    } else {
      running = true;
      if (phase === 'rest') {
        resumeRestTimer();
      } else {
        startWorkPhase();
      }
      render();
    }
  }

  function resumeRestTimer() {
    clearTimer();
    running = true;
    intervalId = setInterval(() => {
      remainingSec -= 1;
      if (remainingSec > 0 && remainingSec <= 3) {
        soundEngine.tick();
      }
      if (remainingSec <= 0) {
        clearTimer();
        soundEngine.start();
        phase = 'ready';
        const ex = currentExercise();
        if (ex && ex.mode === 'time') {
          remainingSec = Number(ex.duration_sec) || 45;
          phaseTotalSec = remainingSec;
        }
        elapsedWorkSec = 0;
        render();
      } else {
        updateChronoOnly();
      }
    }, 1000);
  }

  function completeCurrentSet() {
    const ex = currentExercise();
    if (!ex) return;
    clearTimer();

    appendProgressLog({
      categoryId,
      exercise: ex,
      setsDone: 1,
      repsOrSec: draftReps || (ex.mode === 'time' ? `${ex.duration_sec}s` : ex.reps),
      weightKg: ex.track_weight ? Number(draftWeight) || 0 : 0,
      rpe: draftRpe,
      notes: `Serie ${currentSet}/${ex.sets}`
    });

    scheduleAutoSync((err) => onToast?.(`Sync Drive pendiente: ${err.message}`, 'warn'));

    const totalSets = Number(ex.sets) || 1;
    const restSec = Number(ex.rest_sec) || 0;

    if (currentSet < totalSets) {
      currentSet += 1;
      if (restSec > 0) {
        phase = 'rest';
        remainingSec = restSec;
        phaseTotalSec = restSec;
        soundEngine.rest();
        resumeRestTimer();
      } else {
        phase = 'ready';
        elapsedWorkSec = 0;
        remainingSec = ex.mode === 'time' ? Number(ex.duration_sec) || 45 : 0;
        phaseTotalSec = Math.max(1, remainingSec);
        soundEngine.complete();
      }
      render();
      return;
    }

    // Finished all sets of this exercise
    soundEngine.complete();
    if (currentIdx < queue.length - 1) {
      onToast?.(`Completaste ${ex.name}. Siguiente ejercicio listo.`, 'ok');
      loadExercise(currentIdx + 1, true);
    } else {
      phase = 'done';
      onToast?.('Bloque completado. ¡Excelente consistencia!', 'ok');
      render();
    }
  }

  function skipRest() {
    if (phase !== 'rest') return;
    clearTimer();
    const ex = currentExercise();
    phase = 'ready';
    elapsedWorkSec = 0;
    if (ex && ex.mode === 'time') {
      remainingSec = Number(ex.duration_sec) || 45;
      phaseTotalSec = remainingSec;
    }
    render();
  }

  function open({ catId, exercises, startIndex = 0 }) {
    if (!exercises || exercises.length === 0) return;
    categoryId = catId;
    queue = exercises;
    overlayEl.classList.add('is-open');
    overlayEl.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    loadExercise(startIndex, true);
  }

  function close() {
    clearTimer();
    releaseWakeLock();
    overlayEl.classList.remove('is-open');
    overlayEl.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }

  function computeRingProgress() {
    const ex = currentExercise();
    if (!ex) return 0;
    if (phase === 'done') return 1;
    if (phase === 'rest') {
      return 1 - remainingSec / Math.max(1, phaseTotalSec);
    }
    if (ex.mode === 'time') {
      return phase === 'ready' ? 0 : 1 - remainingSec / Math.max(1, phaseTotalSec);
    }
    // Reps stopwatch subtle 60s orbit
    return (elapsedWorkSec % 60) / 60;
  }

  function getDisplayTime() {
    const ex = currentExercise();
    if (!ex) return '00:00';
    if (phase === 'done') return '100%';
    if (phase === 'rest') return formatDuration(remainingSec);
    if (ex.mode === 'time') return formatDuration(remainingSec);
    return formatDuration(elapsedWorkSec);
  }

  function updateChronoOnly() {
    const timeEl = overlayEl.querySelector('#runner-chrono-time');
    const arcEl = overlayEl.querySelector('#runner-progress-arc');
    const markerEl = overlayEl.querySelector('#runner-orbit-dot');
    if (timeEl) timeEl.textContent = getDisplayTime();

    const pct = Math.min(1, Math.max(0, computeRingProgress()));
    const offset = RING_CIRCUMFERENCE * (1 - pct);
    if (arcEl) arcEl.setAttribute('stroke-dashoffset', offset.toFixed(2));
    if (markerEl) {
      const angle = pct * Math.PI * 2 - Math.PI / 2;
      const mx = 140 + Math.cos(angle) * RING_RADIUS;
      const my = 140 + Math.sin(angle) * RING_RADIUS;
      markerEl.setAttribute('cx', mx.toFixed(1));
      markerEl.setAttribute('cy', my.toFixed(1));
    }
  }

  function buildPolarTicksSvg() {
    let ticks = '';
    for (let deg = 0; deg < 360; deg += 6) {
      const major = deg % 30 === 0;
      const rad = ((deg - 90) * Math.PI) / 180;
      const r1 = 124;
      const r2 = major ? 133 : 128;
      const x1 = 140 + Math.cos(rad) * r1;
      const y1 = 140 + Math.sin(rad) * r1;
      const x2 = 140 + Math.cos(rad) * r2;
      const y2 = 140 + Math.sin(rad) * r2;
      ticks += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${
        major ? 'rgba(196,218,245,0.34)' : 'rgba(196,218,245,0.12)'
      }" stroke-width="${major ? '1.3' : '1'}" />`;
    }
    return ticks;
  }

  function render() {
    const ex = currentExercise();
    if (!ex) return;

    const totalSets = Number(ex.sets) || 1;
    const pct = Math.min(1, Math.max(0, computeRingProgress()));
    const dashOffset = RING_CIRCUMFERENCE * (1 - pct);
    const angle = pct * Math.PI * 2 - Math.PI / 2;
    const mx = 140 + Math.cos(angle) * RING_RADIUS;
    const my = 140 + Math.sin(angle) * RING_RADIUS;

    const phaseLabel =
      phase === 'rest'
        ? 'DESCANSO'
        : phase === 'work'
          ? ex.mode === 'time'
            ? 'EN CURSO · TIEMPO'
            : 'EN CURSO · SERIES'
          : phase === 'done'
            ? 'BLOQUE COMPLETADO'
            : 'LISTO PARA INICIAR';

    const ringStroke = phase === 'rest' || phase === 'done' ? 'var(--ok)' : 'var(--accent)';

    const setChipsHtml = Array.from({ length: totalSets }, (_, idx) => {
      const sNum = idx + 1;
      const cls =
        phase === 'done' || sNum < currentSet
          ? 'is-done'
          : sNum === currentSet
            ? 'is-current'
            : '';
      return `<div class="runner-set-chip ${cls}">S${sNum}</div>`;
    }).join('');

    const cuesHtml = (ex.cues || [])
      .slice(0, 3)
      .map((c) => `<li>${escapeHtml(c)}</li>`)
      .join('');

    overlayEl.innerHTML = `
      <div class="runner-inner">
        <div class="runner-topbar">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <span class="runner-step-pill">EJERCICIO ${String(currentIdx + 1).padStart(2, '0')} / ${String(queue.length).padStart(2, '0')}</span>
            <span class="tag">${escapeHtml(ex.split || categoryId)}</span>
            ${ex.tempo ? `<span class="tag tag--accent">TEMPO ${escapeHtml(ex.tempo)}</span>` : ''}
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn--sm ${wakeLockEnabled ? 'btn--ok' : 'btn--ghost'}" data-runner-action="wakelock" id="runner-wakelock-btn">
              ${wakeLockEnabled ? '☀ Pantalla activa' : '☾ Wake Lock'}
            </button>
            <button type="button" class="btn btn--sm btn--ghost" data-runner-action="prev" ${currentIdx === 0 ? 'disabled' : ''}>← Anterior</button>
            <button type="button" class="btn btn--sm btn--ghost" data-runner-action="next" ${currentIdx >= queue.length - 1 ? 'disabled' : ''}>Siguiente →</button>
            <button type="button" class="btn btn--sm btn--danger" data-runner-action="close" id="runner-close-btn">Salir (Esc)</button>
          </div>
        </div>

        <div class="runner-stage math-panel">
          <span class="math-crosshair math-crosshair--tl"></span>
          <span class="math-crosshair math-crosshair--tr"></span>
          <span class="math-crosshair math-crosshair--bl"></span>
          <span class="math-crosshair math-crosshair--br"></span>
          <span class="math-vertex math-vertex--tl">θ · POLAR CHRONO</span>
          <span class="math-vertex math-vertex--tr">${escapeHtml(ex.visual?.formula || 'Δt · f(θ)')}</span>

          <div class="chrono-wrap">
            <svg class="chrono-svg" viewBox="0 0 280 280" aria-hidden="true">
              ${buildPolarTicksSvg()}
              <circle cx="140" cy="140" r="${RING_RADIUS}" fill="none" stroke="rgba(196,218,245,0.1)" stroke-width="5" />
              <circle cx="140" cy="140" r="96" fill="none" stroke="rgba(196,218,245,0.08)" stroke-width="1" stroke-dasharray="3 6" />
              <circle
                id="runner-progress-arc"
                cx="140"
                cy="140"
                r="${RING_RADIUS}"
                fill="none"
                stroke="${ringStroke}"
                stroke-width="5"
                stroke-linecap="round"
                stroke-dasharray="${RING_CIRCUMFERENCE.toFixed(2)}"
                stroke-dashoffset="${dashOffset.toFixed(2)}"
                transform="rotate(-90 140 140)"
              />
              <circle id="runner-orbit-dot" cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="5.5" fill="#ffffff" stroke="${ringStroke}" stroke-width="2.5" />
            </svg>
            <div class="chrono-center">
              <div class="chrono-phase ${phase === 'rest' || phase === 'done' ? 'is-rest' : ''}">${phaseLabel}</div>
              <div class="chrono-time" id="runner-chrono-time">${getDisplayTime()}</div>
              <div class="chrono-sub">
                ${
                  phase === 'rest'
                    ? `Siguiente: Serie ${currentSet} de ${totalSets}`
                    : `Serie ${currentSet} de ${totalSets} · ${ex.mode === 'time' ? `${ex.duration_sec}s` : `${ex.reps} reps`}`
                }
              </div>
            </div>
          </div>

          <div class="runner-info">
            <div>
              <h2 class="runner-title">${escapeHtml(ex.name)}</h2>
              <p class="card-subtitle">${escapeHtml(ex.subtitle || '')}</p>
            </div>

            <div class="runner-sets-bar">${setChipsHtml}</div>

            <div class="runner-log-inputs">
              <div class="mini-field">
                <label for="runner-input-reps">${ex.mode === 'time' ? 'Duración' : 'Reps hechas'}</label>
                <input id="runner-input-reps" type="text" value="${escapeAttr(draftReps)}" />
              </div>
              <div class="mini-field">
                <label for="runner-input-weight">Peso (kg)</label>
                <input id="runner-input-weight" type="number" step="0.5" min="0" value="${escapeAttr(draftWeight)}" ${ex.track_weight ? '' : 'placeholder="0"'} />
              </div>
              <div class="mini-field">
                <label for="runner-input-rpe">Esfuerzo (RPE)</label>
                <input id="runner-input-rpe" type="number" step="0.5" min="1" max="10" placeholder="7.5" value="${escapeAttr(draftRpe)}" />
              </div>
            </div>

            <div class="runner-controls">
              ${
                phase === 'done'
                  ? `<button type="button" class="btn btn--ok" data-runner-action="close" style="flex:1;padding:12px;">✓ Finalizar bloque</button>`
                  : phase === 'rest'
                    ? `
                      <button type="button" class="btn btn--primary" data-runner-action="skip-rest">Saltar descanso → Serie ${currentSet}</button>
                      <button type="button" class="btn" data-runner-action="toggle">${running ? 'Pausar' : 'Reanudar'}</button>
                    `
                    : `
                      <button type="button" class="btn btn--primary" data-runner-action="toggle" id="runner-toggle-btn">
                        ${phase === 'ready' ? '▶ Iniciar serie' : running ? '❚❚ Pausar' : '▶ Reanudar'}
                      </button>
                      <button type="button" class="btn btn--ok" data-runner-action="complete-set" id="runner-complete-set-btn">
                        ✓ Registrar Serie ${currentSet}
                      </button>
                    `
              }
            </div>

            <div class="runner-cues">
              <strong style="color:var(--accent);font-family:var(--font-mono);font-size:11px;letter-spacing:0.06em;">RESPIRACIÓN & CLAVES</strong>
              <p style="margin:6px 0 4px;color:var(--text-primary);">${escapeHtml(ex.breathing || '')}</p>
              ${cuesHtml ? `<ul>${cuesHtml}</ul>` : ''}
            </div>
          </div>
        </div>

        <div class="runner-shortcuts">
          <span><span class="kbd">Espacio</span> Iniciar / Pausar</span>
          <span><span class="kbd">Enter</span> Registrar serie</span>
          <span><span class="kbd">←</span> / <span class="kbd">→</span> Cambiar ejercicio</span>
          <span><span class="kbd">Esc</span> Salir</span>
        </div>
      </div>
    `;
  }

  // Delegated click & input handlers
  overlayEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-runner-action]');
    if (!btn) return;
    const action = btn.dataset.runnerAction;
    if (action === 'close') close();
    else if (action === 'toggle') togglePause();
    else if (action === 'complete-set') completeCurrentSet();
    else if (action === 'skip-rest') skipRest();
    else if (action === 'prev') loadExercise(currentIdx - 1, true);
    else if (action === 'next') loadExercise(currentIdx + 1, true);
    else if (action === 'wakelock') {
      if (wakeLockEnabled) releaseWakeLock();
      else requestWakeLock();
    }
  });

  overlayEl.addEventListener('input', (e) => {
    if (e.target.id === 'runner-input-reps') draftReps = e.target.value;
    else if (e.target.id === 'runner-input-weight') draftWeight = e.target.value;
    else if (e.target.id === 'runner-input-rpe') draftRpe = e.target.value;
  });

  // Keyboard shortcuts when runner is open
  window.addEventListener('keydown', (e) => {
    if (!overlayEl.classList.contains('is-open')) return;
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') {
      if (e.key === 'Escape') close();
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.code === 'Space') {
      e.preventDefault();
      togglePause();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (phase === 'rest') skipRest();
      else if (phase !== 'done') completeCurrentSet();
    } else if (e.key === 'ArrowRight' && currentIdx < queue.length - 1) {
      e.preventDefault();
      loadExercise(currentIdx + 1, true);
    } else if (e.key === 'ArrowLeft' && currentIdx > 0) {
      e.preventDefault();
      loadExercise(currentIdx - 1, true);
    }
  });

  return { open, close };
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

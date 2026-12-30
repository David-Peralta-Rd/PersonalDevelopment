/**
 * Modal de Personalización de Rutina (Bloques/Horarios, Tiempos de Ejercicios y Ejercicios Propios).
 * Todo se guarda en config_personal.json (exportable localmente y sincronizado en Google Drive).
 */

import { WEEKDAYS } from './schedule.js';
import { getLocalSessionVideo, buildUniqueExerciseId } from './personal-config.js';

export function renderConfigModal({
  isOpen,
  activeTab = 'blocks',
  categories = [],
  activeCategoryId = 'morning',
  editingExerciseKey = null,
  drive = {}
}) {
  if (!isOpen) {
    return `<div class="modal-backdrop" id="config-modal-backdrop" aria-hidden="true"></div>`;
  }

  return `
    <div class="modal-backdrop is-open" id="config-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="config-modal-title" data-backdrop="config">
      <div class="modal-window math-panel" style="width:min(880px,100%);">
        <span class="math-vertex math-vertex--tl">CONFIG · PERSONALIZACIÓN</span>
        <span class="math-vertex math-vertex--tr">${drive.connected ? 'SYNC AUTO: DRIVE' : 'EXPORTABLE: JSON'}</span>

        <div class="modal-scroll">
          <div class="modal-header">
            <div>
              <h2 class="modal-title" id="config-modal-title">Personalizar Rutina, Horarios y Videos</h2>
              <p class="card-subtitle">
                Ajusta títulos y horarios de Mañana / Tarde-Fuerza / Noche, edita tiempos de cualquier ejercicio o crea los tuyos propios.
                ${
                  drive.connected
                    ? 'Tus cambios se guardan automáticamente en <code>config_personal.json</code> dentro de tu Google Drive.'
                    : 'Exporta <code>config_personal.json</code> para conservar tus ajustes o conecta Google Drive para guardarlos en tu nube.'
                }
              </p>
            </div>
            <button type="button" class="btn btn--sm btn--ghost" data-action="close-modals" id="btn-close-config">Cerrar ✕</button>
          </div>

          <div class="help-tabs" role="tablist" aria-label="Secciones de personalización">
            <button
              type="button"
              role="tab"
              id="config-tab-blocks"
              aria-selected="${activeTab === 'blocks'}"
              class="help-tab-btn ${activeTab === 'blocks' ? 'is-active' : ''}"
              data-action="select-config-tab"
              data-tab="blocks"
            >1. Bloques y Horarios</button>
            <button
              type="button"
              role="tab"
              id="config-tab-exercises"
              aria-selected="${activeTab === 'exercises'}"
              class="help-tab-btn ${activeTab === 'exercises' ? 'is-active' : ''}"
              data-action="select-config-tab"
              data-tab="exercises"
            >2. Ejercicios y Tiempos</button>
            <button
              type="button"
              role="tab"
              id="config-tab-new"
              aria-selected="${activeTab === 'new'}"
              class="help-tab-btn ${activeTab === 'new' ? 'is-active' : ''}"
              data-action="select-config-tab"
              data-tab="new"
            >3. + Crear Ejercicio</button>
          </div>

          ${
            activeTab === 'blocks'
              ? renderBlocksTab(categories)
              : activeTab === 'exercises'
                ? renderExercisesTab(categories, activeCategoryId, editingExerciseKey, drive)
                : renderCreateExerciseTab(categories, activeCategoryId, drive)
          }

          <div class="config-footer-bar">
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
              <button type="button" class="btn btn--sm" data-action="download-config-json" id="btn-download-config">↓ Exportar config JSON</button>
              <label class="btn btn--sm btn--ghost" style="cursor:pointer;">
                ↑ Importar config JSON
                <input type="file" accept=".json,application/json" id="input-import-config-json" style="display:none;" />
              </label>
              ${
                drive.connected
                  ? `<button type="button" class="btn btn--sm btn--ok" data-action="drive-sync-config">☁ Guardar config en Drive</button>`
                  : `<button type="button" class="btn btn--sm btn--ghost" data-action="open-drive-tab">Conectar Drive →</button>`
              }
            </div>
            <button type="button" class="btn btn--sm btn--danger" data-action="reset-personal-config" title="Volver a los valores originales de los .toml">
              Restaurar valores base
            </button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderBlocksTab(categories) {
  return `
    <div class="config-blocks-list">
      ${categories
        .map(
          (cat) => `
            <form class="info-box config-block-form" data-config-form="block" data-cat-id="${escapeAttr(cat.id)}">
              <div class="drive-video-bar-row" style="margin-bottom:10px;">
                <span class="tag tag--accent">${escapeHtml(cat.axis_label || cat.id.toUpperCase())} · ID: ${escapeHtml(cat.id)}</span>
                <span class="mono" style="font-size:11.5px;color:var(--text-muted);">Ventana actual: ${escapeHtml(cat.time_window || '')}</span>
              </div>

              <div class="config-form-grid">
                <div class="field" style="margin-bottom:0;">
                  <label>Nombre corto (ej. Mañana / Tarde / Noche)</label>
                  <input class="input" name="name" type="text" required value="${escapeAttr(cat.name || '')}" />
                </div>
                <div class="field" style="margin-bottom:0;">
                  <label>Título del bloque</label>
                  <input class="input" name="title" type="text" required value="${escapeAttr(cat.title || '')}" />
                </div>
                <div class="field" style="margin-bottom:0;grid-column:1 / -1;">
                  <label>Subtítulo / objetivo</label>
                  <input class="input" name="subtitle" type="text" value="${escapeAttr(cat.subtitle || '')}" />
                </div>
                <div class="field" style="margin-bottom:0;">
                  <label>Hora inicio (0–23)</label>
                  <input class="input mono" name="start_hour" type="number" min="0" max="23" required value="${escapeAttr(cat.start_hour ?? 6)}" />
                </div>
                <div class="field" style="margin-bottom:0;">
                  <label>Hora fin (0–23)</label>
                  <input class="input mono" name="end_hour" type="number" min="0" max="23" required value="${escapeAttr(cat.end_hour ?? 12)}" />
                </div>
                <div class="field" style="margin-bottom:0;">
                  <label>Duración estimada (min)</label>
                  <input class="input mono" name="estimated_minutes" type="number" min="1" max="180" value="${escapeAttr(cat.estimated_minutes ?? 15)}" />
                </div>
              </div>

              <div style="display:flex;justify-content:flex-end;margin-top:12px;">
                <button type="submit" class="btn btn--sm btn--primary">Guardar bloque ${escapeHtml(cat.name)}</button>
              </div>
            </form>
          `
        )
        .join('')}
    </div>
  `;
}

function renderExercisesTab(categories, activeCategoryId, editingExerciseKey, drive) {
  const activeCat = categories.find((c) => c.id === activeCategoryId) || categories[0];
  if (!activeCat) return '';

  return `
    <div>
      <div class="drive-video-bar-row" style="margin-bottom:14px;">
        <div class="day-strip" role="group" aria-label="Elegir bloque a editar">
          ${categories
            .map(
              (c) => `
                <button
                  type="button"
                  class="day-btn ${c.id === activeCat.id ? 'is-active' : ''}"
                  data-action="select-category"
                  data-cat-id="${escapeAttr(c.id)}"
                >${escapeHtml(c.name)} (${c.exercises.length})</button>
              `
            )
            .join('')}
        </div>
        <button type="button" class="btn btn--sm btn--primary" data-action="select-config-tab" data-tab="new">+ Nuevo en ${escapeHtml(activeCat.name)}</button>
      </div>

      <div class="config-ex-list">
        ${
          activeCat.exercises.length === 0
            ? `
              <div class="info-box" style="text-align:center;padding:24px;">
                <p style="margin:0 0 8px;color:var(--text-primary);font-weight:600;">Aún no hay ejercicios en ${escapeHtml(activeCat.name)}.</p>
                <p style="margin:0 0 14px;font-size:13px;color:var(--text-secondary);">
                  Crea tu primer ejercicio personalizado o conecta tu Google Drive / importa tu archivo <code>config_personal.json</code>.
                </p>
                <button type="button" class="btn btn--sm btn--primary" data-action="select-config-tab" data-tab="new">+ Crear primer ejercicio en ${escapeHtml(activeCat.name)}</button>
              </div>
            `
            : activeCat.exercises
                .map((ex) => {
                  const key = `${activeCat.id}::${ex.id}`;
                  const isEditing = editingExerciseKey === key;
                  const hasLocalVid = Boolean(getLocalSessionVideo(activeCat.id, ex.id));
                  const hasDriveVid = Boolean(drive.videos?.[key]);
                  const vidTag = hasLocalVid
                    ? `<span class="tag tag--ok">🎬 Local</span>`
                    : hasDriveVid
                      ? `<span class="tag tag--ok">☁ Drive</span>`
                      : ex._videoExists
                        ? `<span class="tag">▶ Repo</span>`
                        : '';

                  if (isEditing) {
                    return renderInlineExerciseEditor(activeCat, ex);
                  }

                  return `
                    <div class="config-ex-row ${ex.enabled === false ? 'is-disabled' : ''}">
                      <div style="min-width:0;">
                        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                          <strong style="font-size:14px;">${escapeHtml(ex.name)}</strong>
                          ${ex._isCustom ? `<span class="tag tag--accent">Propio</span>` : ''}
                          ${ex.enabled === false ? `<span class="tag">Oculto</span>` : ''}
                          ${vidTag}
                        </div>
                        <div class="mono" style="font-size:11.5px;color:var(--text-muted);margin-top:3px;">
                          id: <code>${escapeHtml(ex.id)}</code> · ${ex.sets}×${ex.mode === 'time' ? `${ex.duration_sec}s` : escapeHtml(ex.reps || '10')} · desc ${ex.rest_sec || 0}s · tempo ${escapeHtml(ex.tempo || '—')}
                        </div>
                      </div>
                      <div style="display:flex;gap:6px;flex-wrap:wrap;flex-shrink:0;">
                        <button
                          type="button"
                          class="btn btn--sm btn--ghost"
                          data-action="toggle-exercise-enabled"
                          data-cat-id="${escapeAttr(activeCat.id)}"
                          data-ex-id="${escapeAttr(ex.id)}"
                        >${ex.enabled === false ? 'Mostrar' : 'Ocultar'}</button>
                        <button
                          type="button"
                          class="btn btn--sm btn--primary"
                          data-action="edit-exercise"
                          data-cat-id="${escapeAttr(activeCat.id)}"
                          data-ex-id="${escapeAttr(ex.id)}"
                        >Editar</button>
                      </div>
                    </div>
                  `;
                })
                .join('')
        }
      </div>
    </div>
  `;
}

function renderInlineExerciseEditor(cat, ex) {
  const activeDays = Array.isArray(ex.days) ? ex.days : WEEKDAYS.map((d) => d.key);

  return `
    <form class="info-box config-ex-editor" data-config-form="edit-exercise" data-cat-id="${escapeAttr(cat.id)}" data-ex-id="${escapeAttr(ex.id)}">
      <div class="drive-video-bar-row" style="margin-bottom:10px;">
        <span class="tag tag--accent">Editando · id: ${escapeHtml(ex.id)}</span>
        <button type="button" class="btn btn--sm btn--ghost" data-action="cancel-edit-exercise">Cancelar</button>
      </div>

      <div class="config-form-grid">
        <div class="field" style="margin-bottom:0;">
          <label>Título del ejercicio (único en este bloque)</label>
          <input class="input" name="name" type="text" required value="${escapeAttr(ex.name)}" />
        </div>
        <div class="field" style="margin-bottom:0;">
          <label>Subtítulo</label>
          <input class="input" name="subtitle" type="text" value="${escapeAttr(ex.subtitle || '')}" />
        </div>
        <div class="field" style="margin-bottom:0;">
          <label>Tipo de ejecución</label>
          <select class="input" name="mode">
            <option value="reps" ${ex.mode !== 'time' ? 'selected' : ''}>Por repeticiones</option>
            <option value="time" ${ex.mode === 'time' ? 'selected' : ''}>Por tiempo (segundos)</option>
          </select>
        </div>
        <div class="field" style="margin-bottom:0;">
          <label>Series</label>
          <input class="input mono" name="sets" type="number" min="1" max="20" required value="${escapeAttr(ex.sets || 3)}" />
        </div>
        <div class="field" style="margin-bottom:0;">
          <label>Repeticiones (si es por reps)</label>
          <input class="input mono" name="reps" type="text" value="${escapeAttr(ex.reps || '10-12')}" />
        </div>
        <div class="field" style="margin-bottom:0;">
          <label>Duración en segundos (si es por tiempo)</label>
          <input class="input mono" name="duration_sec" type="number" min="0" max="3600" value="${escapeAttr(ex.duration_sec || 45)}" />
        </div>
        <div class="field" style="margin-bottom:0;">
          <label>Descanso entre series (seg)</label>
          <input class="input mono" name="rest_sec" type="number" min="0" max="600" value="${escapeAttr(ex.rest_sec ?? 60)}" />
        </div>
        <div class="field" style="margin-bottom:0;">
          <label>Tempo (ej. 3-1-1-0 o 4-7-8-0)</label>
          <input class="input mono" name="tempo" type="text" value="${escapeAttr(ex.tempo || '2-1-2-0')}" />
        </div>
        <div class="field" style="margin-bottom:0;">
          <label>Etiqueta / Split</label>
          <input class="input" name="split" type="text" value="${escapeAttr(ex.split || '')}" />
        </div>
        <div class="field" style="margin-bottom:0;">
          <label>Orden</label>
          <input class="input mono" name="order" type="number" min="1" max="999" value="${escapeAttr(ex.order || 1)}" />
        </div>
      </div>

      <div class="field" style="margin-top:10px;margin-bottom:10px;">
        <label>Días programados</label>
        <div class="day-checkboxes">
          ${WEEKDAYS.map(
            (d) => `
              <label class="day-check-pill">
                <input type="checkbox" name="days" value="${d.key}" ${activeDays.includes(d.key) ? 'checked' : ''} />
                <span>${d.short}</span>
              </label>
            `
          ).join('')}
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:12px;">
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${
            ex._isCustom
              ? `<button type="button" class="btn btn--sm btn--danger" data-action="delete-custom-exercise" data-cat-id="${escapeAttr(cat.id)}" data-ex-id="${escapeAttr(ex.id)}">Eliminar ejercicio</button>`
              : ex._hasOverride
                ? `<button type="button" class="btn btn--sm btn--ghost" data-action="reset-exercise-override" data-cat-id="${escapeAttr(cat.id)}" data-ex-id="${escapeAttr(ex.id)}">Restaurar original</button>`
                : ''
          }
        </div>
        <button type="submit" class="btn btn--sm btn--primary">Guardar cambios</button>
      </div>
    </form>
  `;
}

function renderCreateExerciseTab(categories, activeCategoryId, drive) {
  const initialCat = categories.find((c) => c.id === activeCategoryId) || categories[0];
  const sampleId = buildUniqueExerciseId(
    initialCat?.id || 'strength',
    'Pesas en Mancuerna',
    initialCat?.exercises || []
  );

  return `
    <form class="info-box" data-config-form="create-exercise" id="form-create-exercise">
      <div class="config-form-grid">
        <div class="field" style="margin-bottom:0;">
          <label for="new-ex-cat">Bloque del día</label>
          <select class="input" id="new-ex-cat" name="categoryId">
            ${categories
              .map(
                (c) =>
                  `<option value="${escapeAttr(c.id)}" ${c.id === activeCategoryId ? 'selected' : ''}>${escapeHtml(c.name)} — ${escapeHtml(c.title)}</option>`
              )
              .join('')}
          </select>
        </div>

        <div class="field" style="margin-bottom:0;">
          <label for="new-ex-name">Nombre del ejercicio * (único en esta carpeta)</label>
          <input class="input" id="new-ex-name" name="name" type="text" autocomplete="off" required placeholder="Ej. Pesas en Mancuerna" />
        </div>

        <div class="field" style="margin-bottom:0;grid-column:1 / -1;">
          <label>ID único y archivo de video en Drive (automático)</label>
          <div class="drive-video-bar" style="margin-top:0;">
            <div class="drive-video-bar-row">
              <span class="drive-video-meta">Archivo: <code id="new-ex-id-preview">${escapeHtml(sampleId)}.mp4</code></span>
              <span id="new-ex-dup-warning" class="mono" style="font-size:11.5px;color:var(--danger);display:none;"></span>
            </div>
          </div>
        </div>

        <div class="field" style="margin-bottom:0;">
          <label for="new-ex-sub">Subtítulo / enfoque</label>
          <input class="input" id="new-ex-sub" name="subtitle" type="text" autocomplete="off" placeholder="Ej. Fuerza controlada de tren superior" />
        </div>

        <div class="field" style="margin-bottom:0;">
          <label for="new-ex-mode">Tipo</label>
          <select class="input" id="new-ex-mode" name="mode">
            <option value="reps">Por repeticiones</option>
            <option value="time">Por tiempo (segundos)</option>
          </select>
        </div>

        <div class="field" style="margin-bottom:0;">
          <label for="new-ex-sets">Series</label>
          <input class="input mono" id="new-ex-sets" name="sets" type="number" min="1" max="20" value="3" />
        </div>

        <div class="field" style="margin-bottom:0;">
          <label for="new-ex-reps">Reps objetivo (si es por reps)</label>
          <input class="input mono" id="new-ex-reps" name="reps" type="text" value="10-12" />
        </div>

        <div class="field" style="margin-bottom:0;">
          <label for="new-ex-dur">Duración en segundos (si es por tiempo)</label>
          <input class="input mono" id="new-ex-dur" name="duration_sec" type="number" min="5" max="3600" value="45" />
        </div>

        <div class="field" style="margin-bottom:0;">
          <label for="new-ex-rest">Descanso (segundos)</label>
          <input class="input mono" id="new-ex-rest" name="rest_sec" type="number" min="0" max="600" value="60" />
        </div>

        <div class="field" style="margin-bottom:0;">
          <label for="new-ex-tempo">Tempo (ej. 3-1-1-0)</label>
          <input class="input mono" id="new-ex-tempo" name="tempo" type="text" value="2-1-2-0" />
        </div>

        <div class="field" style="margin-bottom:0;">
          <label for="new-ex-split">Etiqueta / Split</label>
          <input class="input" id="new-ex-split" name="split" type="text" placeholder="Ej. Empuje, Tirón, Movilidad" value="Personalizado" />
        </div>

        <div class="field" style="margin-bottom:0;justify-content:flex-end;">
          <label class="day-check-pill" style="padding:10px 12px;">
            <input type="checkbox" name="track_weight" value="1" />
            <span>Registrar peso (kg)</span>
          </label>
        </div>
      </div>

      <div class="field" style="margin-top:12px;">
        <label>Días de la semana</label>
        <div class="day-checkboxes">
          ${WEEKDAYS.map(
            (d) => `
              <label class="day-check-pill">
                <input type="checkbox" name="days" value="${d.key}" checked />
                <span>${d.short}</span>
              </label>
            `
          ).join('')}
        </div>
      </div>

      <div class="field">
        <label for="new-ex-breathing">Respiración (opcional)</label>
        <input class="input" id="new-ex-breathing" name="breathing" type="text" placeholder="Ej. Inhala al bajar, exhala al subir." />
      </div>

      <div class="field">
        <label for="new-ex-cues">Pasos técnicos (uno por línea, opcional)</label>
        <textarea class="input" id="new-ex-cues" name="cues" rows="3" placeholder="Espalda neutra y abdomen firme.&#10;Controla la bajada en 2 segundos."></textarea>
      </div>

      <div class="field">
        <label for="new-ex-video">
          Video opcional (${drive.connected ? 'se subirá automáticamente a tu Google Drive en este bloque' : 'se vinculará localmente para esta sesión'})
        </label>
        <input class="input" id="new-ex-video" name="videoFile" type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" />
      </div>

      <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px;">
        <button type="submit" class="btn btn--primary" id="btn-submit-new-exercise">✓ Crear ejercicio</button>
      </div>
    </form>
  `;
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

/**
 * Sincronización efímera por sesión con Google Drive (sin backend ni base de datos).
 *
 * Seguridad y ciclo de vida:
 * - Usa Google Identity Services (OAuth 2.0 Token Client) con el alcance mínimo
 *   `https://www.googleapis.com/auth/drive.file` (solo accede a la carpeta y CSV
 *   creados por esta misma app).
 * - El access_token vive EXCLUSIVAMENTE en memoria RAM (variable local del módulo).
 *   Nunca se guarda en localStorage, sessionStorage ni cookies: al recargar la página
 *   la conexión se libera automáticamente.
 * - Incluye también exportación e importación local de CSV compatible con Excel/Sheets.
 */

import { state, setDriveState, notify } from './state.js';

export const CSV_HEADERS = [
  'fecha',
  'hora',
  'bloque',
  'ejercicio_id',
  'ejercicio_nombre',
  'series_objetivo',
  'series_completadas',
  'reps_o_seg',
  'peso_kg',
  'rpe',
  'notas'
];

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

// Token efímero estrictamente en memoria (se pierde al recargar la pestaña)
let ephemeralAccessToken = null;
let tokenExpiresAt = 0;
let gisLoadPromise = null;
let autoSyncTimer = null;

export function hasActiveToken() {
  return Boolean(ephemeralAccessToken) && Date.now() < tokenExpiresAt - 15_000;
}

/**
 * Serializa registros a CSV UTF-8 con BOM (compatible directo con Excel y Google Sheets).
 */
export function logsToCsv(logs) {
  const lines = [CSV_HEADERS.join(',')];
  for (const row of logs) {
    const cells = CSV_HEADERS.map((key) => escapeCsvCell(row[key] ?? ''));
    lines.push(cells.join(','));
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

/**
 * Parsea un CSV (con o sin BOM, comillas y comas escapadas) a filas de registro.
 */
export function parseCsvToLogs(csvText) {
  if (!csvText || !csvText.trim()) return [];
  const clean = csvText.replace(/^\uFEFF/, '');
  const rows = parseCsvMatrix(clean);
  if (rows.length < 2) return [];

  const headerRow = rows[0].map((h) => h.trim().toLowerCase());
  const parsed = [];

  for (let i = 1; i < rows.length; i += 1) {
    const cells = rows[i];
    if (!cells || cells.every((c) => !String(c).trim())) continue;
    const obj = {};
    for (let c = 0; c < CSV_HEADERS.length; c += 1) {
      const key = CSV_HEADERS[c];
      const colIdx = headerRow.indexOf(key);
      obj[key] = colIdx !== -1 ? (cells[colIdx] ?? '') : (cells[c] ?? '');
    }
    obj.series_objetivo = Number(obj.series_objetivo) || 1;
    obj.series_completadas = Number(obj.series_completadas) || 1;
    obj.peso_kg = Number(obj.peso_kg) || 0;
    parsed.push(obj);
  }
  return parsed;
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function parseCsvMatrix(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

/**
 * Fusiona registros locales de esta sesión con registros descargados de Drive sin duplicados.
 */
function mergeLogs(remoteLogs, localLogs) {
  const seen = new Set();
  const merged = [];
  const makeKey = (r) => `${r.fecha}|${r.hora}|${r.bloque}|${r.ejercicio_id}|${r.series_completadas}|${r.peso_kg}`;

  for (const row of [...remoteLogs, ...localLogs]) {
    const key = makeKey(row);
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(row);
    }
  }

  merged.sort((a, b) => `${a.fecha} ${a.hora}`.localeCompare(`${b.fecha} ${b.hora}`));
  return merged;
}

/**
 * Carga bajo demanda el SDK de Google Identity Services.
 */
function loadGisScript() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('No se pudo cargar Google Identity Services. Verifica tu conexión a internet.'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

/**
 * Inicia sesión temporal con Google Drive (solo para esta pestaña/carga).
 */
export async function connectDriveSession(clientIdOverride = '') {
  const clientId = (clientIdOverride || state.drive.clientId || '').trim();
  if (!clientId) {
    throw new Error('Ingresa primero tu Google OAuth Client ID (en src/config/app.toml o en este panel).');
  }

  setDriveState({
    clientId,
    connecting: true,
    statusMessage: 'Abriendo autorización segura de Google…'
  });

  try {
    await loadGisScript();

    const tokenResp = await new Promise((resolve, reject) => {
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: DRIVE_SCOPE,
        callback: (response) => {
          if (response.error) {
            reject(new Error(response.error_description || response.error));
            return;
          }
          resolve(response);
        },
        error_callback: (err) => {
          reject(new Error(err?.message || 'Autorización cancelada o bloqueada por el navegador.'));
        }
      });

      client.requestAccessToken({ prompt: 'consent' });
    });

    ephemeralAccessToken = tokenResp.access_token;
    const expiresIn = Number(tokenResp.expires_in) || 3500;
    tokenExpiresAt = Date.now() + expiresIn * 1000;

    setDriveState({
      connected: true,
      connecting: false,
      syncing: true,
      statusMessage: 'Conectado · Buscando carpeta y CSV en Drive…'
    });

    // Ensure dedicated folder & CSV file exist, then load & merge
    const folderId = await ensureAppFolder(state.drive.folderName);
    const { fileId, remoteLogs, created } = await ensureCsvFile(folderId, state.drive.csvFilename);

    const merged = mergeLogs(remoteLogs, state.logs);
    state.logs = merged;

    setDriveState({
      folderId,
      fileId,
      connected: true,
      syncing: false,
      dirty: state.logs.length > remoteLogs.length,
      lastSyncAt: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }),
      statusMessage: created
        ? `Carpeta "${state.drive.folderName}" y CSV creados en Drive`
        : `Sincronizado · ${merged.length} registro(s) cargados en esta sesión`
    });

    // If user already logged sets before connecting, push merged CSV right away
    if (state.drive.dirty) {
      await syncLogsToDrive();
    }

    notify();
    return { folderId, fileId, count: merged.length };
  } catch (err) {
    setDriveState({
      connecting: false,
      syncing: false,
      connected: hasActiveToken(),
      statusMessage: `Error: ${err.message}`
    });
    throw err;
  }
}

/**
 * Sube el CSV actualizado al archivo existente en Google Drive.
 */
export async function syncLogsToDrive() {
  if (!hasActiveToken() || !state.drive.fileId) {
    throw new Error('Sesión de Drive no activa. Conéctate primero.');
  }

  setDriveState({ syncing: true, statusMessage: 'Guardando CSV en Google Drive…' });

  try {
    const csvBody = logsToCsv(state.logs);
    const res = await driveFetch(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(state.drive.fileId)}?uploadType=media`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'text/csv; charset=utf-8'
        },
        body: csvBody
      }
    );

    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Drive rechazó el guardado (${res.status}): ${txt.slice(0, 120)}`);
    }

    setDriveState({
      syncing: false,
      dirty: false,
      lastSyncAt: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }),
      statusMessage: `Guardado en Drive (${state.logs.length} filas)`
    });
  } catch (err) {
    setDriveState({
      syncing: false,
      statusMessage: `No se pudo sincronizar: ${err.message}`
    });
    throw err;
  }
}

/**
 * Programa una sincronización suave tras registrar series si Drive está conectado.
 */
export function scheduleAutoSync(onError) {
  if (!hasActiveToken() || !state.drive.fileId) return;
  if (autoSyncTimer) clearTimeout(autoSyncTimer);
  autoSyncTimer = setTimeout(() => {
    syncLogsToDrive().catch((err) => {
      if (onError) onError(err);
    });
  }, 900);
}

/**
 * Desconecta y revoca el token temporal de memoria.
 */
export function disconnectDriveSession() {
  const tokenToRevoke = ephemeralAccessToken;
  ephemeralAccessToken = null;
  tokenExpiresAt = 0;

  if (tokenToRevoke && window.google?.accounts?.oauth2?.revoke) {
    try {
      window.google.accounts.oauth2.revoke(tokenToRevoke, () => {});
    } catch {
      // ignore revoke errors on offline
    }
  }

  setDriveState({
    connected: false,
    connecting: false,
    syncing: false,
    folderId: null,
    fileId: null,
    statusMessage: 'Desconectado · Sesión cerrada en memoria'
  });
}

/**
 * Descarga local del CSV (respaldo offline / Excel en cualquier momento).
 */
export function downloadLocalCsv() {
  const csv = logsToCsv(state.logs);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = state.drive.csvFilename || 'progreso_rutinas.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Importa un CSV local al estado de sesión actual.
 */
export async function importLocalCsvFile(file) {
  const text = await file.text();
  const imported = parseCsvToLogs(text);
  state.logs = mergeLogs(imported, state.logs);
  state.drive.dirty = true;
  notify();
  return imported.length;
}

/* ---------- Google Drive REST v3 helpers ---------- */

async function driveFetch(url, options = {}) {
  if (!hasActiveToken()) {
    throw new Error('El token de sesión expiró. Vuelve a conectar Google Drive.');
  }
  return fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${ephemeralAccessToken}`,
      ...(options.headers || {})
    }
  });
}

async function ensureAppFolder(folderName) {
  const safeName = folderName.replace(/'/g, "\\'");
  const q = `mimeType='application/vnd.google-apps.folder' and name='${safeName}' and trashed=false`;
  const listRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=5`
  );
  if (!listRes.ok) throw new Error(`Error buscando carpeta en Drive (${listRes.status})`);
  const data = await listRes.json();

  if (data.files && data.files.length > 0) {
    return data.files[0].id;
  }

  const createRes = await driveFetch('https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder'
    })
  });
  if (!createRes.ok) throw new Error(`Error creando carpeta en Drive (${createRes.status})`);
  const created = await createRes.json();
  return created.id;
}

async function ensureCsvFile(folderId, filename) {
  const safeName = filename.replace(/'/g, "\\'");
  const q = `name='${safeName}' and '${folderId}' in parents and trashed=false`;
  const listRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=5`
  );
  if (!listRes.ok) throw new Error(`Error buscando archivo CSV en Drive (${listRes.status})`);
  const data = await listRes.json();

  if (data.files && data.files.length > 0) {
    const fileId = data.files[0].id;
    const dlRes = await driveFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`
    );
    const text = dlRes.ok ? await dlRes.text() : '';
    return { fileId, remoteLogs: parseCsvToLogs(text), created: false };
  }

  // Create new CSV inside folder using multipart upload
  const boundary = 'axion_csv_boundary_' + Date.now();
  const metadata = JSON.stringify({
    name: filename,
    mimeType: 'text/csv',
    parents: [folderId]
  });
  const initialCsv = logsToCsv([]);

  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: text/csv; charset=UTF-8\r\n\r\n` +
    `${initialCsv}\r\n` +
    `--${boundary}--`;

  const createRes = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`
      },
      body
    }
  );
  if (!createRes.ok) throw new Error(`Error creando CSV en Drive (${createRes.status})`);
  const created = await createRes.json();
  return { fileId: created.id, remoteLogs: [], created: true };
}

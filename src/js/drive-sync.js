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

import { state, setDriveState, setPersonalConfig, notify } from './state.js';
import { normalizePersonalConfig } from './personal-config.js';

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

// Caché en memoria de Blob URLs para reproducir videos privados de Drive sin re-descargar
const videoBlobUrlCache = new Map(); // fileId -> objectUrl
const videoLoadPromises = new Map(); // fileId -> Promise<objectUrl>

export const MAX_VIDEO_MB = 100;
export const RECOMMENDED_VIDEO_MB = 25;
const ALLOWED_VIDEO_EXTS = ['mp4', 'webm', 'mov', 'm4v'];

export function hasActiveToken() {
  return Boolean(ephemeralAccessToken) && Date.now() < tokenExpiresAt - 15_000;
}

export function getCachedDriveVideoUrl(fileId) {
  return fileId ? videoBlobUrlCache.get(fileId) || null : null;
}

function revokeAllCachedVideos() {
  for (const url of videoBlobUrlCache.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
  videoBlobUrlCache.clear();
  videoLoadPromises.clear();
}

function revokeCachedVideo(fileId) {
  if (!fileId) return;
  const existing = videoBlobUrlCache.get(fileId);
  if (existing) {
    try {
      URL.revokeObjectURL(existing);
    } catch {
      // ignore
    }
    videoBlobUrlCache.delete(fileId);
  }
  videoLoadPromises.delete(fileId);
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
 * Crea automáticamente la carpeta principal, el CSV y las subcarpetas videos/{categoria}.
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
      statusMessage: 'Conectado · Preparando carpeta, CSV y subcarpetas de videos…'
    });

    // 1. Ensure main folder, CSV progress & personal config JSON exist
    const folderId = await ensureFolder(state.drive.folderName, null);
    const { fileId, remoteLogs, created } = await ensureCsvFile(folderId, state.drive.csvFilename);
    const {
      configFileId,
      remoteConfig,
      created: configCreated
    } = await ensureConfigFile(folderId, state.drive.configFilename || 'config_personal.json');

    // Apply Drive personal config if present and no unsaved local config overrides exist
    const hasLocalConfigChanges = Boolean(state.drive.configDirty);
    if (remoteConfig && !configCreated && !hasLocalConfigChanges) {
      setPersonalConfig(remoteConfig, { markDirty: false });
    }

    // 2. Ensure videos/<categoryId> subfolders exist and index app-uploaded videos
    const categoryIds = (state.categories || []).map((c) => c.id);
    const { videosFolderId, videoFoldersByCategory } = await ensureVideoFolders(
      folderId,
      categoryIds.length > 0 ? categoryIds : ['morning', 'strength', 'night']
    );
    const videosMap = await listDriveVideosMap(videoFoldersByCategory);
    const videoCount = Object.keys(videosMap).length;

    const merged = mergeLogs(remoteLogs, state.logs);
    state.logs = merged;

    setDriveState({
      folderId,
      videosFolderId,
      videoFoldersByCategory,
      videos: videosMap,
      fileId,
      configFileId,
      connected: true,
      syncing: false,
      dirty: state.logs.length > remoteLogs.length,
      configDirty: hasLocalConfigChanges,
      lastSyncAt: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }),
      statusMessage: created
        ? `Carpeta "${state.drive.folderName}", CSV, configuración y carpetas de videos listos`
        : `Sincronizado · ${merged.length} reg. · ${videoCount} video(s) en Drive`
    });

    // Push pending local logs or config changes right away
    if (state.drive.dirty) {
      await syncLogsToDrive();
    }
    if (state.drive.configDirty) {
      await syncPersonalConfigToDrive();
    }

    notify();
    return { folderId, fileId, configFileId, count: merged.length, videoCount };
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
export async function syncLogsToDrive({ background = false } = {}) {
  if (!hasActiveToken() || !state.drive.fileId) {
    throw new Error('Sesión de Drive no activa. Conéctate primero.');
  }

  const reason = background ? 'drive-bg' : 'drive';
  setDriveState({ syncing: true, statusMessage: 'Guardando CSV en Google Drive…' }, reason);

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

    const videoCount = Object.keys(state.drive.videos || {}).length;
    setDriveState(
      {
        syncing: false,
        dirty: false,
        lastSyncAt: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }),
        statusMessage: `Guardado en Drive (${state.logs.length} filas · ${videoCount} video(s))`
      },
      reason
    );
  } catch (err) {
    setDriveState(
      {
        syncing: false,
        statusMessage: `No se pudo sincronizar: ${err.message}`
      },
      reason
    );
    throw err;
  }
}

/**
 * Guarda config_personal.json (títulos, horarios, tiempos y ejercicios propios) en Google Drive.
 */
export async function syncPersonalConfigToDrive({ background = false } = {}) {
  if (!hasActiveToken() || !state.drive.configFileId) {
    throw new Error('Sesión de Drive no activa. Conéctate primero.');
  }

  const reason = background ? 'drive-bg' : 'drive';
  setDriveState({ syncing: true, statusMessage: 'Guardando configuración personal en Drive…' }, reason);

  try {
    const jsonBody = JSON.stringify(
      {
        ...normalizePersonalConfig(state.personalConfig),
        updatedAt: new Date().toISOString()
      },
      null,
      2
    );

    const res = await driveFetch(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(state.drive.configFileId)}?uploadType=media`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: jsonBody
      }
    );

    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Drive rechazó el guardado de configuración (${res.status}): ${txt.slice(0, 120)}`);
    }

    setDriveState(
      {
        syncing: false,
        configDirty: false,
        lastSyncAt: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }),
        statusMessage: 'Configuración personal sincronizada con Drive'
      },
      reason
    );
  } catch (err) {
    setDriveState(
      {
        syncing: false,
        statusMessage: `No se pudo guardar config: ${err.message}`
      },
      reason
    );
    throw err;
  }
}

let configAutoSyncTimer = null;

export function scheduleConfigAutoSync(onError) {
  if (!hasActiveToken() || !state.drive.configFileId) return;
  if (configAutoSyncTimer) clearTimeout(configAutoSyncTimer);
  configAutoSyncTimer = setTimeout(() => {
    syncPersonalConfigToDrive({ background: true }).catch((err) => {
      if (onError) onError(err);
    });
  }, 700);
}

/**
 * Programa una sincronización suave tras registrar series si Drive está conectado.
 */
export function scheduleAutoSync(onError) {
  if (!hasActiveToken() || !state.drive.fileId) return;
  if (autoSyncTimer) clearTimeout(autoSyncTimer);
  autoSyncTimer = setTimeout(() => {
    syncLogsToDrive({ background: true }).catch((err) => {
      if (onError) onError(err);
    });
  }, 900);
}

/**
 * Re-escanea los videos de Drive en las subcarpetas videos/<categoria>.
 */
export async function refreshDriveVideos() {
  if (!hasActiveToken() || !state.drive.videoFoldersByCategory) return {};
  const videosMap = await listDriveVideosMap(state.drive.videoFoldersByCategory);
  setDriveState({ videos: videosMap });
  return videosMap;
}

/**
 * Descarga de forma autenticada un video privado de Drive y devuelve un Blob URL en memoria.
 */
export async function fetchDriveVideoObjectUrl(categoryId, exerciseId) {
  const key = `${categoryId}::${exerciseId}`;
  const entry = state.drive.videos?.[key];
  if (!entry || !entry.fileId) return null;

  if (videoBlobUrlCache.has(entry.fileId)) {
    return videoBlobUrlCache.get(entry.fileId);
  }
  if (videoLoadPromises.has(entry.fileId)) {
    return videoLoadPromises.get(entry.fileId);
  }

  setDriveState({ videoLoadingKey: key });

  const promise = (async () => {
    try {
      const res = await driveFetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(entry.fileId)}?alt=media`
      );
      if (!res.ok) {
        throw new Error(`No se pudo descargar el video desde Drive (${res.status}).`);
      }
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      videoBlobUrlCache.set(entry.fileId, objectUrl);
      return objectUrl;
    } finally {
      videoLoadPromises.delete(entry.fileId);
      if (state.drive.videoLoadingKey === key) {
        setDriveState({ videoLoadingKey: null });
      }
    }
  })();

  videoLoadPromises.set(entry.fileId, promise);
  return promise;
}

/**
 * Sube o reemplaza un video para un ejercicio en PersonalDevelopment_Rutinas/videos/<categoria>/
 * usando Google Drive Resumable Upload (con barra de progreso real).
 */
export async function uploadDriveVideo({ categoryId, exerciseId, file }) {
  if (!hasActiveToken() || !state.drive.connected) {
    throw new Error('Conecta primero tu sesión de Google Drive para subir videos.');
  }
  if (!file) {
    throw new Error('No se seleccionó ningún archivo de video.');
  }

  const ext = extractVideoExtension(file);
  if (!ALLOWED_VIDEO_EXTS.includes(ext)) {
    throw new Error('Formato no soportado. Usa .mp4, .webm o .mov.');
  }

  const sizeMb = file.size / (1024 * 1024);
  if (sizeMb > MAX_VIDEO_MB) {
    throw new Error(`El video pesa ${sizeMb.toFixed(1)} MB (máximo permitido: ${MAX_VIDEO_MB} MB).`);
  }

  const key = `${categoryId}::${exerciseId}`;
  const existing = state.drive.videos?.[key];
  let parentFolderId = state.drive.videoFoldersByCategory?.[categoryId];
  if (!parentFolderId) {
    const videosFolderId =
      state.drive.videosFolderId || (await ensureFolder('videos', state.drive.folderId));
    parentFolderId = await ensureFolder(categoryId, videosFolderId);
    setDriveState({
      videosFolderId,
      videoFoldersByCategory: {
        ...state.drive.videoFoldersByCategory,
        [categoryId]: parentFolderId
      }
    });
  }

  const targetName = `${exerciseId}.${ext}`;
  const targetNormalized = targetName.toLowerCase();
  const mimeType = file.type || (ext === 'webm' ? 'video/webm' : ext === 'mov' ? 'video/quicktime' : 'video/mp4');

  // Verify no OTHER exercise already owns this exact video filename inside the same category folder
  const collisionEntry = Object.entries(state.drive.videos || {}).find(([entryKey, meta]) => {
    if (entryKey === key) return false;
    const [entryCat] = entryKey.split('::');
    if (entryCat !== categoryId) return false;
    const existingBase = String(meta.name || '').toLowerCase().replace(/\.[^.]+$/, '');
    return (
      String(meta.name || '').toLowerCase() === targetNormalized ||
      existingBase === String(exerciseId).toLowerCase()
    );
  });
  if (collisionEntry) {
    throw new Error(
      `Ya existe un video llamado "${collisionEntry[1].name}" en esta carpeta de Drive. Usa un nombre diferente para evitar duplicados.`
    );
  }

  setDriveState({
    videoUpload: { key, percent: 2, fileName: targetName }
  });

  try {
    // Step 1: Start resumable upload session (PATCH if replacing existing file, POST if creating new)
    const initUrl = existing?.fileId
      ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existing.fileId)}?uploadType=resumable&fields=id,name,mimeType,size,modifiedTime`
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size,modifiedTime';

    const initMethod = existing?.fileId ? 'PATCH' : 'POST';
    const metadata = existing?.fileId
      ? { name: targetName, mimeType }
      : { name: targetName, mimeType, parents: [parentFolderId] };

    const initRes = await driveFetch(initUrl, {
      method: initMethod,
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType,
        'X-Upload-Content-Length': String(file.size)
      },
      body: JSON.stringify(metadata)
    });

    if (!initRes.ok) {
      const txt = await initRes.text();
      throw new Error(`Drive no inició la subida (${initRes.status}): ${txt.slice(0, 120)}`);
    }

    const uploadUrl = initRes.headers.get('Location');
    if (!uploadUrl) {
      throw new Error('Drive no devolvió la URL de subida resumable.');
    }

    // Step 2: Upload binary file with XHR for real upload progress events
    const uploadedMeta = await uploadBinaryWithProgress(uploadUrl, file, mimeType, (percent) => {
      setDriveState({
        videoUpload: { key, percent, fileName: targetName }
      });
    });

    // Revoke previous Blob URL if replacing and cache the newly uploaded file directly in RAM
    if (existing?.fileId) {
      revokeCachedVideo(existing.fileId);
    }
    const localBlobUrl = URL.createObjectURL(file);
    videoBlobUrlCache.set(uploadedMeta.id, localBlobUrl);

    const updatedVideos = {
      ...(state.drive.videos || {}),
      [key]: {
        fileId: uploadedMeta.id,
        name: uploadedMeta.name || targetName,
        mimeType: uploadedMeta.mimeType || mimeType,
        size: Number(uploadedMeta.size) || file.size,
        modifiedTime: uploadedMeta.modifiedTime || new Date().toISOString()
      }
    };

    setDriveState({
      videos: updatedVideos,
      videoUpload: null,
      statusMessage: `Video "${targetName}" guardado en Drive (${Object.keys(updatedVideos).length} total)`
    });

    return {
      fileId: uploadedMeta.id,
      sizeMb,
      isHeavy: sizeMb > RECOMMENDED_VIDEO_MB
    };
  } catch (err) {
    setDriveState({ videoUpload: null });
    throw err;
  }
}

/**
 * Envía a la papelera de Drive el video de un ejercicio (reversible desde Drive).
 */
export async function deleteDriveVideo(categoryId, exerciseId) {
  if (!hasActiveToken() || !state.drive.connected) {
    throw new Error('Conecta primero tu sesión de Google Drive.');
  }
  const key = `${categoryId}::${exerciseId}`;
  const entry = state.drive.videos?.[key];
  if (!entry?.fileId) return;

  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(entry.fileId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed: true })
    }
  );
  if (!res.ok) {
    throw new Error(`No se pudo eliminar el video en Drive (${res.status}).`);
  }

  revokeCachedVideo(entry.fileId);
  const nextVideos = { ...(state.drive.videos || {}) };
  delete nextVideos[key];

  setDriveState({
    videos: nextVideos,
    statusMessage: `Video enviado a la papelera de Drive (${Object.keys(nextVideos).length} activo(s))`
  });
}

/**
 * Desconecta y revoca el token temporal y todos los Blob URLs en memoria.
 */
export function disconnectDriveSession() {
  const tokenToRevoke = ephemeralAccessToken;
  ephemeralAccessToken = null;
  tokenExpiresAt = 0;

  revokeAllCachedVideos();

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
    videosFolderId: null,
    videoFoldersByCategory: {},
    videos: {},
    videoLoadingKey: null,
    videoUpload: null,
    fileId: null,
    configFileId: null,
    configDirty: false,
    statusMessage: 'Desconectado · Modo local (CSV y archivos)'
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

async function ensureFolder(folderName, parentId = null) {
  const safeName = folderName.replace(/'/g, "\\'");
  const parentFilter = parentId ? ` and '${parentId}' in parents` : '';
  const q = `mimeType='application/vnd.google-apps.folder' and name='${safeName}'${parentFilter} and trashed=false`;
  const listRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=5`
  );
  if (!listRes.ok) throw new Error(`Error buscando carpeta "${folderName}" en Drive (${listRes.status})`);
  const data = await listRes.json();

  if (data.files && data.files.length > 0) {
    return data.files[0].id;
  }

  const body = {
    name: folderName,
    mimeType: 'application/vnd.google-apps.folder'
  };
  if (parentId) body.parents = [parentId];

  const createRes = await driveFetch('https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!createRes.ok) throw new Error(`Error creando carpeta "${folderName}" en Drive (${createRes.status})`);
  const created = await createRes.json();
  return created.id;
}

async function ensureVideoFolders(rootFolderId, categoryIds) {
  const videosFolderId = await ensureFolder('videos', rootFolderId);
  const videoFoldersByCategory = {};
  for (const catId of categoryIds) {
    videoFoldersByCategory[catId] = await ensureFolder(catId, videosFolderId);
  }
  return { videosFolderId, videoFoldersByCategory };
}

async function listDriveVideosMap(videoFoldersByCategory) {
  const map = {};
  const entries = Object.entries(videoFoldersByCategory || {});

  await Promise.all(
    entries.map(async ([categoryId, folderId]) => {
      const q = `'${folderId}' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'`;
      const res = await driveFetch(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,mimeType,size,modifiedTime)&pageSize=100`
      );
      if (!res.ok) return;
      const data = await res.json();
      for (const file of data.files || []) {
        const baseId = String(file.name || '').replace(/\.[^.]+$/, '');
        if (!baseId) continue;
        map[`${categoryId}::${baseId}`] = {
          fileId: file.id,
          name: file.name,
          mimeType: file.mimeType || 'video/mp4',
          size: Number(file.size) || 0,
          modifiedTime: file.modifiedTime || ''
        };
      }
    })
  );

  return map;
}

function extractVideoExtension(file) {
  const nameMatch = String(file.name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  if (nameMatch) return nameMatch[1];
  if (file.type === 'video/webm') return 'webm';
  if (file.type === 'video/quicktime') return 'mov';
  return 'mp4';
}

function uploadBinaryWithProgress(uploadUrl, file, mimeType, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Type', mimeType);

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        const pct = Math.min(99, Math.max(3, Math.round((evt.loaded / evt.total) * 100)));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch {
          reject(new Error('Drive completó la subida pero devolvió una respuesta inesperada.'));
        }
      } else {
        reject(new Error(`Error subiendo el video (${xhr.status}).`));
      }
    };

    xhr.onerror = () => reject(new Error('Error de red durante la subida del video a Drive.'));
    xhr.onabort = () => reject(new Error('Subida cancelada.'));
    xhr.send(file);
  });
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

async function ensureConfigFile(folderId, filename) {
  const safeName = filename.replace(/'/g, "\\'");
  const q = `name='${safeName}' and '${folderId}' in parents and trashed=false`;
  const listRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=5`
  );
  if (!listRes.ok) throw new Error(`Error buscando configuración en Drive (${listRes.status})`);
  const data = await listRes.json();

  if (data.files && data.files.length > 0) {
    const configFileId = data.files[0].id;
    const dlRes = await driveFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(configFileId)}?alt=media`
    );
    let remoteConfig = null;
    if (dlRes.ok) {
      try {
        remoteConfig = normalizePersonalConfig(await dlRes.json());
      } catch {
        remoteConfig = null;
      }
    }
    return { configFileId, remoteConfig, created: false };
  }

  const boundary = 'axion_cfg_boundary_' + Date.now();
  const metadata = JSON.stringify({
    name: filename,
    mimeType: 'application/json',
    parents: [folderId]
  });
  const initialJson = JSON.stringify(
    {
      ...normalizePersonalConfig(state.personalConfig),
      updatedAt: new Date().toISOString()
    },
    null,
    2
  );

  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${initialJson}\r\n` +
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
  if (!createRes.ok) throw new Error(`Error creando config_personal.json en Drive (${createRes.status})`);
  const created = await createRes.json();
  return { configFileId: created.id, remoteConfig: null, created: true };
}

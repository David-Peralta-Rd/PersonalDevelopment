#!/usr/bin/env node
/**
 * Escanea src/routines/<categoria>/*.toml y src/media/videos/ para generar
 * src/data/manifest.json automáticamente (localmente o en GitHub Actions).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseToml } from '../js/toml-parser.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const ROUTINES_DIR = path.join(ROOT_DIR, 'src/routines');
const VIDEOS_DIR = path.join(ROOT_DIR, 'src/media/videos');
const OUTPUT_FILE = path.join(ROOT_DIR, 'src/data/manifest.json');

const VIDEO_EXTS = ['.mp4', '.webm', '.mov'];

function toPosixRelative(absPath) {
  return path.relative(ROOT_DIR, absPath).split(path.sep).join('/');
}

function detectVideoForExercise(categoryId, exerciseId, declaredVideoPath) {
  // 1. Check declared path from [media].video
  if (declaredVideoPath) {
    const cleanRel = declaredVideoPath.replace(/^\.?\//, '');
    const candidate = path.join(ROOT_DIR, cleanRel);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return { exists: true, path: cleanRel };
    }
  }

  // 2. Fallback: auto-discover by exercise id in src/media/videos/<categoryId>/<exerciseId>.(mp4|webm)
  for (const ext of VIDEO_EXTS) {
    const candidate = path.join(VIDEOS_DIR, categoryId, `${exerciseId}${ext}`);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return { exists: true, path: toPosixRelative(candidate) };
    }
  }

  return {
    exists: false,
    path: declaredVideoPath ? declaredVideoPath.replace(/^\.?\//, '') : `src/media/videos/${categoryId}/${exerciseId}.mp4`
  };
}

function buildManifest() {
  if (!fs.existsSync(ROUTINES_DIR)) {
    throw new Error(`No se encontró el directorio de rutinas: ${ROUTINES_DIR}`);
  }

  const categoryDirs = fs
    .readdirSync(ROUTINES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  const categories = [];

  for (const dirName of categoryDirs) {
    const dirAbs = path.join(ROUTINES_DIR, dirName);
    const metaAbs = fs.existsSync(path.join(dirAbs, 'category.toml'))
      ? path.join(dirAbs, 'category.toml')
      : path.join(dirAbs, '_category.toml');
    if (!fs.existsSync(metaAbs)) continue;

    const metaData = parseToml(fs.readFileSync(metaAbs, 'utf8'));
    const categoryId = String(metaData.id || dirName);

    const exerciseFiles = fs
      .readdirSync(dirAbs, { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isFile() &&
          entry.name.endsWith('.toml') &&
          !entry.name.startsWith('_') &&
          entry.name !== 'category.toml'
      )
      .map((entry) => entry.name)
      .sort();

    const exercises = [];

    for (const fileName of exerciseFiles) {
      const fileAbs = path.join(dirAbs, fileName);
      const parsed = parseToml(fs.readFileSync(fileAbs, 'utf8'));
      const enabled = parsed.enabled !== false;
      const exerciseId = String(parsed.id || fileName.replace(/\.toml$/, ''));
      const declaredVideo = parsed.media?.video || '';
      const videoCheck = detectVideoForExercise(categoryId, exerciseId, declaredVideo);

      exercises.push({
        id: exerciseId,
        file: toPosixRelative(fileAbs),
        order: Number.isFinite(Number(parsed.order)) ? Number(parsed.order) : 999,
        enabled,
        videoExists: videoCheck.exists,
        videoPath: videoCheck.path
      });
    }

    exercises.sort((a, b) => a.order - b.order || a.file.localeCompare(b.file));

    categories.push({
      id: categoryId,
      folder: dirName,
      order: Number.isFinite(Number(metaData.order)) ? Number(metaData.order) : 999,
      metaFile: toPosixRelative(metaAbs),
      exercises
    });
  }

  categories.sort((a, b) => a.order - b.order || a.folder.localeCompare(b.folder));

  const manifest = {
    version: 1,
    generatedAt: new Date().toISOString(),
    configFile: 'src/config/app.toml',
    categories
  };

  fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  const totalExercises = categories.reduce((sum, c) => sum + c.exercises.filter((e) => e.enabled).length, 0);
  const totalVideos = categories.reduce((sum, c) => sum + c.exercises.filter((e) => e.videoExists).length, 0);
  console.log(
    `[manifest] Generado ${toPosixRelative(OUTPUT_FILE)} · ${categories.length} categorías · ${totalExercises} ejercicios activos · ${totalVideos} videos locales detectados.`
  );
}

buildManifest();

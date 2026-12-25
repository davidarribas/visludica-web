#!/usr/bin/env node
// Actualiza el contenido del podcast (snapshot last-known-good) y su
// identidad pública (registro GUID→slug).
//
// Es la única forma en que cambian: `npm run podcast:refresh`.
// El build normal nunca escribe en el repositorio.
//
// Flujo: fetch → parse → validación → resolución de identidades →
// escritura atómica (primero el registro, después el snapshot), solo cuando
// todo ha validado. Los GUID ya conocidos conservan su slug aunque cambie el
// título o el orden; los GUID nuevos reciben un slug derivado del título y
// quedan reservados; los GUID ausentes del feed NO se eliminan del registro.
//
// Si el remoto falla o es inválido, el script falla con exit 1 SIN tocar el
// snapshot ni el registro existentes. Tras actualizar, revisa el diff y haz
// commit si los cambios son correctos.
//
// `--pr <carpeta>` lo usa .github/workflows/podcast.yml: si hay episodios
// nuevos, deja en esa carpeta el título y el cuerpo del pull request.

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  DEFAULT_FEED_URL,
  DEFAULT_REGISTRY_PATH,
  DEFAULT_SNAPSHOT_PATH,
  FEED_TIMEOUT_MS,
  describeNewEpisodes,
  refreshFeed,
} from '../src/lib/podcast-feed.mjs';

const prDir = process.argv[2] === '--pr' ? process.argv[3] : null;
const before = prDir ? JSON.parse(await readFile(DEFAULT_SNAPSHOT_PATH, 'utf8')).episodes : [];

let result;
try {
  result = await refreshFeed({
    feedUrl: DEFAULT_FEED_URL,
    snapshotPath: DEFAULT_SNAPSHOT_PATH,
    registryPath: DEFAULT_REGISTRY_PATH,
    timeoutMs: FEED_TIMEOUT_MS,
  });
} catch (error) {
  console.error(`No se pudo actualizar el podcast: ${error.message}`);
  console.error('El snapshot y el registro existentes no se han modificado.');
  process.exit(1);
}

console.log(`Episodios en el feed: ${result.total}`);
if (prDir) {
  const pr = describeNewEpisodes({ assigned: result.assigned, before, after: result.episodes });
  if (pr) {
    await writeFile(join(prDir, 'pr-title.txt'), pr.title);
    await writeFile(join(prDir, 'pr-body.md'), pr.body);
  }
} else if (result.assigned.length) {
  console.log('Recuerda hacer commit del registro y del snapshot actualizados.');
}

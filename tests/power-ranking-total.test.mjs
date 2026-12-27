import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { loadPublicResultsV1, validatePublicResultsV1 } from '../src/lib/public-results-v1.mjs';

const root = new URL('../', import.meta.url);
const november = JSON.parse(await readFile(new URL('src/data/power-ranking/2026-11/public-results.json', root), 'utf8'));

// Enero de 2027 todavía no existe: se simula alargando noviembre dos meses. Los
// números no importan, sólo que la serie cruce el año.
function january() {
  const data = structuredClone(november);
  data.period_id = '2027-01';
  data.edition = { year: 2027, month: 1, cycle_start_period: '2027-01', cycle_end_period: '2027-12' };
  for (const project of Object.values(data.projects)) {
    const last = project.voter_history.at(-1);
    const rows = project.history.filter((row) => row.period_id === '2026-11');
    for (const period_id of ['2026-12', '2027-01']) {
      project.voter_history.push({ ...last, period_id });
      project.history.push(...rows.map((row) => ({ ...row, period_id, normalized: period_id === '2026-12' ? '0.012' : '0.001' })));
    }
    project.total_ranking = project.annual_ranking.map(({ annual, ...row }) => ({ ...row, total: annual }));
  }
  return data;
}

test('el Acumulado total llega del contrato sin recalcular ni reordenar', () => {
  const data = january();
  const edition = loadPublicResultsV1(data);
  for (const [projectId, project] of Object.entries(edition.projects)) {
    assert.deepEqual(
      project.rankings.total.map(({ rank, id, score, months }) => [rank, id, score, months]),
      data.projects[projectId].total_ranking.map((row) => [row.position, row.game_id, row.total, row.months_present]),
    );
  }
});

test('el total acompaña a la serie de varios años, y sólo a ella', () => {
  const missing = january();
  delete missing.projects['vis-belica'].total_ranking;
  assert.throws(() => validatePublicResultsV1(missing), /total_ranking/);

  const early = structuredClone(november);
  early.projects['vis-ludica'].total_ranking = january().projects['vis-ludica'].total_ranking;
  assert.throws(() => validatePublicResultsV1(early), /total_ranking/);

  const wrongField = january();
  wrongField.projects['vis-ludica'].total_ranking[0].annual = '1.000';
  assert.throws(() => validatePublicResultsV1(wrongField), /campo no permitido: annual/);
});

test('los meses de 2026 no se cuelan en el año 2027', () => {
  const project = loadPublicResultsV1(january()).projects['vis-ludica'];
  const game = project.games[project.rankings.monthly[0].id];
  assert.deepEqual(game.history, ['0.001', ...Array(11).fill(null)]);
  assert.deepEqual(project.periods.map(({ id }) => id).slice(-3), ['2026-11', '2026-12', '2027-01']);
  assert.deepEqual(game.series.slice(-2), ['0.012', '0.001']);
  assert.equal(project.voterHistory.length, 12);
  assert.equal(new Set(project.voterHistory.map(({ label }) => label)).size, 12);
});

test('las ediciones de 2026 no enseñan la pestaña ni la envían en datos.json', async () => {
  const html = await readFile(new URL('dist/power-ranking/2026/11/index.html', root), 'utf8');
  assert.doesNotMatch(html, /data-view-button="total"|Acumulado total/);
  const datos = JSON.parse(await readFile(new URL('dist/power-ranking/2026/11/datos.json', root), 'utf8'));
  assert.deepEqual(Object.keys(datos['vis-ludica']), ['power', 'monthly', 'annual']);
});

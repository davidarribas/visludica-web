import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ParticipationApiError,
  ParticipationClient,
} from '../src/lib/power-ranking/participation-client.mjs';
import {
  defineParticipationConfig,
  PART_075C_FORMS_URL,
  participationConfig,
} from '../src/data/power-ranking/participation.mjs';

const root = dirname(fileURLToPath(new URL('../package.json', import.meta.url)));
const response = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('la configuración editorial admite native, forms y closed, pero Forms exige su URL aprobada', () => {
  assert.deepEqual(participationConfig, { mode: 'native', formsUrl: null, formsCutover: null });
  assert.equal(defineParticipationConfig({ mode: 'native' }).mode, 'native');
  assert.deepEqual(
    defineParticipationConfig({ mode: 'forms', formsUrl: PART_075C_FORMS_URL, formsCutover: '2026-09-15T12:00:00+02:00' }),
    { mode: 'forms', formsUrl: PART_075C_FORMS_URL, formsCutover: '2026-09-15T12:00:00+02:00' },
  );
  assert.equal(defineParticipationConfig({ mode: 'closed' }).mode, 'closed');
  assert.throws(() => defineParticipationConfig({ mode: 'forms' }), /URL HTTPS aprobada/);
  assert.throws(() => defineParticipationConfig({ mode: 'forms', formsUrl: 'https://forms.gle/otra-url' }), /URL HTTPS aprobada/);
  assert.throws(() => defineParticipationConfig({ mode: 'forms', formsUrl: `${PART_075C_FORMS_URL}?duplicated=true` }), /URL HTTPS aprobada/);
  assert.throws(() => defineParticipationConfig({ mode: 'native', formsUrl: 'https://forms.gle/not-active' }), /solo se declara/);
});

test('el cliente conserva WRITES_DISABLED al crear sesión y al guardar, sin convertirlo en fallback', async () => {
  const client = new ParticipationClient({
    fetchImpl: async () => response({ error: { code: 'WRITES_DISABLED', message: 'Public writes are temporarily disabled.' } }, 503),
  });
  await assert.rejects(client.createSession(), (error) => error instanceof ParticipationApiError && error.code === 'WRITES_DISABLED' && error.status === 503);
  await assert.rejects(
    client.saveBallot('campaign_001', { votes: [] }, { csrfToken: 'csrf', operationKey: 'operation' }),
    (error) => error instanceof ParticipationApiError && error.code === 'WRITES_DISABLED' && error.status === 503,
  );
});

test('la página conserva la papeleta ante pausas y no activa Forms ante ningún fallo de API', async () => {
  const source = await readFile(join(root, 'src/pages/power-ranking/votar.astro'), 'utf8');
  const script = source.slice(source.indexOf('<script>'));
  assert.match(script, /error\.code === 'WRITES_DISABLED'/);
  assert.match(script, /error\.code === 'NETWORK_UNCERTAIN'/);
  assert.match(script, /showPanel\('unavailable'\)/);
  assert.match(script, /state\.writesPaused = true/);
  assert.match(script, /!state\.writesPaused/);
  assert.match(script, /Conservamos los datos que has escrito/);
  assert.doesNotMatch(script, /formsUrl|location\.href|window\.location/);
  assert.match(source, /Privacidad de esta participación/);
  assert.match(source, /role="status" aria-live="polite"/);
});

test('la presentación separa formulario nativo, CTA Forms, cierre y contador web', async () => {
  const [page, card, builtVote] = await Promise.all([
    readFile(join(root, 'src/pages/power-ranking/votar.astro'), 'utf8'),
    readFile(join(root, 'src/components/PowerRankingParticipation.astro'), 'utf8'),
    readFile(join(root, 'dist/power-ranking/votar/index.html'), 'utf8'),
  ]);
  for (const source of [page, card]) {
    assert.match(source, /participationConfig\.mode === 'native'/);
    assert.match(source, /participationConfig\.mode === 'forms'/);
    assert.match(source, /participationConfig\.mode === 'closed'/);
  }
  assert.match(page, /Participar con Google Forms/);
  assert.match(page, /contador de papeletas de la web no se muestra/);
  assert.match(card, /papeletas recibidas en la web/);
  assert.match(builtVote, /data-ballot-form/);
  assert.doesNotMatch(builtVote, /La votación no está abierta en este momento/);
  assert.match(builtVote, /Privacidad de esta participación/);
});

test('el formulario nativo mantiene visibles y ordenados sus campos, y deja los avisos tras el CTA', async () => {
  const page = await readFile(join(root, 'src/pages/power-ranking/votar.astro'), 'utf8');
  const formStart = page.indexOf('<form data-ballot-form');
  const formEnd = page.indexOf('</form>', formStart);
  assert.ok(formStart >= 0 && formEnd > formStart, 'el formulario nativo debe existir completo');

  const form = page.slice(formStart, formEnd);
  const orderedFields = ['data-nickname', 'data-positions', 'data-comment', 'data-save'];
  let previousIndex = -1;
  for (const field of orderedFields) {
    const index = form.indexOf(field);
    assert.ok(index > previousIndex, `${field} debe aparecer después del campo anterior`);
    previousIndex = index;
  }
  assert.doesNotMatch(form, /<\/?(?:details|summary)\b/);

  const statusIndex = page.indexOf('data-status', formEnd);
  assert.ok(statusIndex > formEnd, 'los avisos deben permanecer fuera y después del formulario/CTA');
});

test('el CSS compilado aplica layout y separación a los nodos creados dinámicamente', async () => {
  const assets = await readdir(join(root, 'dist/_astro'));
  const voteStylesheet = assets.find((asset) => /^votar\.[\w-]+\.css$/.test(asset));
  assert.ok(voteStylesheet, 'el build debe incluir la hoja de estilos de votar');
  const css = await readFile(join(root, 'dist/_astro', voteStylesheet), 'utf8');

  // El minificador de CSS reordena las declaraciones dentro de cada regla, así que
  // comprobamos que estén presentes en lugar de fijar el orden exacto del build.
  const declarations = (selectorClass) => {
    const rule = new RegExp(`\\.${selectorClass}\\{([^}]*)\\}`).exec(css);
    assert.ok(rule, `el CSS debe declarar .${selectorClass}`);
    return rule[1].split(';').map((declaration) => declaration.trim());
  };
  const assertDeclares = (selectorClass, expected) => {
    const found = declarations(selectorClass);
    for (const declaration of expected) {
      assert.ok(
        found.some((candidate) => candidate === declaration || candidate.startsWith(`${declaration}:`)),
        `.${selectorClass} debe declarar ${declaration}`,
      );
    }
  };

  assertDeclares('ballot-position', ['display:grid', 'grid-template-columns', 'column-gap']);
  assertDeclares('position-heading', ['display:flex', 'gap']);
  assertDeclares('position-actions', ['display:flex', 'flex-wrap:wrap', 'grid-column:2', 'gap']);
  assertDeclares('position-edit-actions', ['display:flex', 'flex-wrap:wrap', 'gap']);
  for (const dynamicClass of ['ballot-position', 'position-heading', 'position-actions', 'position-edit-actions', 'game-search']) {
    assert.doesNotMatch(css, new RegExp(`\\.${dynamicClass}\\[data-astro-cid-`));
  }
});

test('el runbook documenta Static Assets, la API independiente y el preflight de producción', async () => {
  const source = await readFile(join(root, 'docs/power-ranking.md'), 'utf8');
  assert.match(source, /Worker visludica-web → Static Assets/);
  assert.match(source, /npm run deploy:production/);
  assert.match(source, /son independientes del Worker web/);
  assert.match(source, /bloquea `mode: 'closed'` si la campaña está `open`/);
  assert.match(source, /PENDIENTE DE\n+RATIFICACIÓN de David/);
  assert.doesNotMatch(source, /Cloudflare Pages despliega solo/);
});

test('el atributo hidden oculta también los botones: sin campaña, el CTA de votar no queda visible', async () => {
  const globalCss = await readFile(join(root, 'src/styles/global.css'), 'utf8');
  assert.match(globalCss, /^\[hidden\] \{ display: none !important; \}$/m);
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { formatEpisodeHtml, sanitizeRssHtml } from "../src/lib/rss-html.mjs";

const root = dirname(fileURLToPath(new URL("../package.json", import.meta.url)));

test("elimina los scripts por completo, incluido su contenido", () => {
  const out = sanitizeRssHtml('<p>antes</p><script>alert(1)</script><p>después</p>');
  assert.doesNotMatch(out, /<script/i);
  assert.doesNotMatch(out, /alert/i);
  assert.match(out, /<p>antes<\/p>/);
  assert.match(out, /<p>después<\/p>/);
});

test("elimina atributos on* de las etiquetas", () => {
  const out = sanitizeRssHtml('<img src="x" onerror="alert(1)"><p onclick="alert(2)">hola</p>');
  assert.doesNotMatch(out, /onerror/i);
  assert.doesNotMatch(out, /onclick/i);
  assert.match(out, /<img src="x" \/>/);
  assert.match(out, /hola/);
});

test("rechaza URLs javascript: y data: en enlaces e imágenes", () => {
  const out = sanitizeRssHtml(
    '<a href="javascript:alert(1)">texto</a><a href="DATA:text/plain,algo">otro</a>',
  );
  assert.doesNotMatch(out, /javascript:/i);
  assert.doesNotMatch(out, /data:/i);
  assert.match(out, /<a>texto<\/a>/);
  assert.match(out, /otro/);
});

test("descarta iframes, objetos y estilos, con o sin contenido ejecutable", () => {
  const out = sanitizeRssHtml(
    '<iframe src="https://evil.example"></iframe><object data="x"></object>' +
    '<style>body{background:url(javascript:alert(1))}</style><p>visible</p>',
  );
  assert.doesNotMatch(out, /<iframe/i);
  assert.doesNotMatch(out, /<object/i);
  assert.doesNotMatch(out, /<style/i);
  assert.doesNotMatch(out, /evil\.example/);
  assert.match(out, /visible/);
});

test("elimina atributos style y class", () => {
  const out = sanitizeRssHtml('<p style="position:fixed" class="x">texto</p>');
  assert.doesNotMatch(out, /style=/i);
  assert.doesNotMatch(out, /class=/i);
  assert.match(out, /<p>texto<\/p>/);
});

test("rechaza URLs de protocolo relativo", () => {
  const out = sanitizeRssHtml('<a href="//evil.example/x">enlace</a>');
  assert.doesNotMatch(out, /evil\.example/);
});

test("conserva el HTML editorial de las shownotes", () => {
  const out = sanitizeRssHtml(
    "<h2>Sección</h2><p>Texto con <strong>negrita</strong>, <em>cursiva</em> y <br>salto.</p>" +
    "<ul><li>uno</li><li>dos</li></ul><blockquote>cita</blockquote>" +
    '<a href="https://visludica.com/notas">notas</a>' +
    '<img src="https://visludica.com/portada.jpg" alt="Portada" width="300" height="200">',
  );
  assert.match(out, /<h2>Sección<\/h2>/);
  assert.match(out, /<strong>negrita<\/strong>/);
  assert.match(out, /<em>cursiva<\/em>/);
  assert.match(out, /<br \/>/);
  assert.match(out, /<ul><li>uno<\/li><li>dos<\/li><\/ul>/);
  assert.match(out, /<blockquote>cita<\/blockquote>/);
  assert.match(out, /<img src="https:\/\/visludica\.com\/portada\.jpg" alt="Portada" width="300" height="200" \/>/);
});

test("los enlaces externos http(s) reciben target y rel de seguridad", () => {
  const out = sanitizeRssHtml(
    '<a href="https://ejemplo.com/a">https</a><a href="http://ejemplo.com/b">http</a><a href="/relativo">interno</a>',
  );
  assert.match(out, /<a href="https:\/\/ejemplo\.com\/a" target="_blank" rel="noopener noreferrer">https<\/a>/);
  assert.match(out, /<a href="http:\/\/ejemplo\.com\/b" target="_blank" rel="noopener noreferrer">http<\/a>/);
  assert.match(out, /<a href="\/relativo">interno<\/a>/);
});

test("formatEpisodeHtml compacta los saltos sobre HTML ya sanitizado", () => {
  const collapsed = formatEpisodeHtml(sanitizeRssHtml("<p>a</p><br><br><br><br><p>b</p>"));
  assert.equal(collapsed, "<p>a</p></p><p><p>b</p>");
  const single = formatEpisodeHtml(sanitizeRssHtml("<p>a</p><br><br><p>b</p>"));
  assert.equal(single, "<p>a</p><br><p>b</p>");
});

test("ningún episodio del snapshot deja residuos peligrosos tras sanitizar", async () => {
  const { reviveSnapshot } = await import("../src/lib/podcast-feed.mjs");
  const snapshot = reviveSnapshot(await readFile(join(root, "src/data/podcast/feed-snapshot.json"), "utf8"));
  assert.ok(snapshot.episodes.length > 0, "el snapshot debe contener episodios");

  for (const episode of snapshot.episodes) {
    const out = formatEpisodeHtml(sanitizeRssHtml(episode.content)).toLowerCase();
    assert.doesNotMatch(out, /<script/, `residuo <script> en ${episode.slug}`);
    assert.doesNotMatch(out, /\son[a-z]+=/, `atributo on* en ${episode.slug}`);
    assert.doesNotMatch(out, /javascript:/, `javascript: en ${episode.slug}`);
    assert.doesNotMatch(out, /<iframe/, `iframe en ${episode.slug}`);
  }
});

test("los píxeles de seguimiento de 1×1 no llegan a la web, pero las imágenes normales sí", () => {
  const out = sanitizeRssHtml(
    '<p>hola<img src="http://ir-es.amazon-adsystem.com/e/ir?t=x" alt="" width="1" height="1" /></p><img src="https://ejemplo.com/foto.jpg" alt="foto" />',
  );
  assert.doesNotMatch(out, /amazon-adsystem/);
  assert.match(out, /<p>hola<\/p>/);
  assert.match(out, /foto\.jpg/);
});

test("las direcciones escritas como texto se enlazan sin arrastrar la puntuación", () => {
  const out = formatEpisodeHtml(sanitizeRssHtml(
    '<p>Leaders: https://boardgamearena.com/gamepanel?game=leaders&amp;x=1 (y https://ejemplo.com/a).</p>' +
    '<p><a href="https://ejemplo.com/b">https://ejemplo.com/b</a></p>',
  ));
  assert.match(out, /<a href="https:\/\/boardgamearena\.com\/gamepanel\?game=leaders&amp;x=1" target="_blank" rel="noopener noreferrer">/);
  assert.match(out, /<a href="https:\/\/ejemplo\.com\/a"[^>]*>https:\/\/ejemplo\.com\/a<\/a>\)\.<\/p>/);
  assert.equal(out.match(/<a /g).length, 3, "un enlace existente no se anida");
});

test("los enlaces a la web anterior quedan como texto y los actuales se conservan", () => {
  const out = formatEpisodeHtml(sanitizeRssHtml(
    '<a href="http://visludica.com/foro/">foro</a> <a href="http://visludica.com/2014/10/078/">ep. 78</a> ' +
    'http://visludica.com/podcast/118 <a href="https://visludica.com/podcast/medici/">Medici</a>',
  ));
  assert.equal(out.match(/<a /g).length, 1);
  assert.match(out, /foro ep\. 78 http:\/\/visludica\.com\/podcast\/118/);
  assert.match(out, /href="https:\/\/visludica\.com\/podcast\/medici\/"/);
});

test("quitar un enlace antiguo no descuadra las etiquetas que lo rodean, en ningún episodio", async () => {
  const unbalanced = (html) => {
    const open = [];
    for (const [, close, tag] of html.matchAll(/<(\/?)(a|li|ul|ol|span)\b[^>]*>/g)) {
      if (!close) open.push(tag);
      else if (open.pop() !== tag) return `</${tag}> sin abrir`;
    }
    return open.length ? `<${open.pop()}> sin cerrar` : null;
  };
  assert.equal(
    sanitizeRssHtml('<ul><li><a href="http://visludica.com/foro/">foro</a> y <a href="https://ejemplo.com/">otro</a></li></ul>'),
    '<ul><li>foro y <a href="https://ejemplo.com/" target="_blank" rel="noopener noreferrer">otro</a></li></ul>',
  );
  const { reviveSnapshot } = await import("../src/lib/podcast-feed.mjs");
  const { episodes } = reviveSnapshot(await readFile(join(root, "src/data/podcast/feed-snapshot.json"), "utf8"));
  for (const episode of episodes) {
    assert.equal(unbalanced(formatEpisodeHtml(sanitizeRssHtml(episode.content))), null, episode.slug);
  }
});

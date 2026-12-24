import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = dirname(fileURLToPath(new URL("../package.json", import.meta.url)));
const SITEMAP_URL = "https://visludica.com/sitemap-index.xml";

// Extensiones que son ficheros servidos directamente: un href hacia ellas no
// lleva barra final.
const FILE_EXTENSIONS = /\.(astro|css|js|mjs|json|xml|txt|webmanifest|ico|png|jpe?g|webp|gif|svg|woff2?|mp3|pdf|xlsx)$/i;

async function* htmlFiles(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* htmlFiles(path);
    else if (entry.name.endsWith(".html")) yield path;
  }
}

test("ningún enlace interno de página genera una ruta sin barra final", async () => {
  const distDir = join(root, "dist");
  const offenders = [];
  for await (const file of htmlFiles(distDir)) {
    const html = await readFile(file, "utf8");
    for (const match of html.matchAll(/<a\s[^>]*href="(\/[^"#]*)"/g)) {
      const href = match[1].split("?")[0];
      if (href.startsWith("//")) continue; // protocolo relativo/externo
      if (href.startsWith("/api/")) continue; // servida por el Worker
      if (FILE_EXTENSIONS.test(href)) continue; // fichero, no página
      if (!href.endsWith("/")) offenders.push(`${file}: ${href}`);
    }
  }
  assert.deepEqual(offenders, [], "enlaces internos que provocarían redirect por trailing slash");
});

test("/listen redirige a la URL canónica con barra final, sin cadenas", async () => {
  const redirects = (await readFile(join(root, "public/_redirects"), "utf8")).trim().split("\n");
  const listenRules = redirects.filter((line) => line.startsWith("/listen")).sort();
  assert.deepEqual(listenRules, ["/listen /escuchar/ 301", "/listen/ /escuchar/ 301"]);
  // Ninguna regla de /listen apunta a un destino sin slash (cadena).
  for (const rule of listenRules) assert.match(rule, /\/escuchar\/ 301$/);
});

test("/barton redirige al sitio oficial y la página ya no se construye", async () => {
  const redirects = (await readFile(join(root, "public/_redirects"), "utf8")).trim().split("\n");
  const bartonRules = redirects.filter((line) => line.startsWith("/barton")).sort();
  assert.deepEqual(bartonRules, [
    "/barton https://campamentobarton.com/ 301",
    "/barton/ https://campamentobarton.com/ 301",
  ]);
  // La ruta dejó de existir: si alguien recrea la página, el 301 quedaría muerto.
  await assert.rejects(() => readFile(join(root, "dist/barton/index.html"), "utf8"));
  // Y ningún enlace interno debe seguir apuntando a la ruta retirada.
  const offenders = [];
  for await (const file of htmlFiles(join(root, "dist"))) {
    const html = await readFile(file, "utf8");
    if (/href="\/barton\/?"/.test(html)) offenders.push(file);
  }
  assert.deepEqual(offenders, [], "enlaces internos a la ruta /barton/ retirada");
});

test("robots.txt existe, referencia el sitemap real y no bloquea producción", async () => {
  const robots = await readFile(join(root, "public/robots.txt"), "utf8");
  assert.match(robots, /^User-agent: \*\nAllow: \/$/m);
  assert.match(robots, new RegExp(`^Sitemap: ${SITEMAP_URL}$`, "m"));
  assert.doesNotMatch(robots, /Disallow: \//);
  // El sitemap referenciado es el que genera el build.
  const sitemapFile = SITEMAP_URL.replace("https://visludica.com/", "");
  await readFile(join(root, "dist", sitemapFile), "utf8");
});

test("el staging sirve un robots.txt que prohíbe el rastreo sin tocar el de producción", async () => {
  const staging = await readFile(join(root, "scripts/prepare-staging-dist.mjs"), "utf8");
  assert.match(staging, /Disallow: \//);
  const production = await readFile(join(root, "public/robots.txt"), "utf8");
  assert.doesNotMatch(production, /Disallow/);
});

test("el build genera dist/404.html propia, con navegación y sin canonical", async () => {
  const notFound = await readFile(join(root, "dist/404.html"), "utf8");
  assert.match(notFound, /<title>Página no encontrada \(404\)/);
  assert.match(notFound, /Página no encontrada/);
  for (const href of ["/", "/noticias/", "/podcast/"]) {
    assert.match(notFound, new RegExp(`href="${href}"`), `la 404 debe enlazar ${href}`);
  }
  assert.doesNotMatch(notFound, /rel="canonical"/);
  // La 404 no forma parte del sitemap.
  const sitemaps = ["dist/sitemap-0.xml", "dist/sitemap-index.xml"];
  for (const file of sitemaps) {
    const xml = await readFile(join(root, file), "utf8");
    assert.doesNotMatch(xml, /404/);
  }
});

const jsonLd = async (path) => {
  const html = await readFile(join(root, "dist", path, "index.html"), "utf8");
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)];
  return { html, data: blocks.map((block) => JSON.parse(block[1])) };
};

test("cada noticia y cada episodio declara sus datos estructurados y su fecha en el sitemap", async () => {
  const sitemap = await readFile(join(root, "dist/sitemap-0.xml"), "utf8");
  const lastmod = new Map([...sitemap.matchAll(/<url><loc>([^<]+)<\/loc>(?:<lastmod>([^<]+)<\/lastmod>)?/g)]
    .map(([, url, date]) => [new URL(url).pathname, date]));
  const seen = { NewsArticle: 0, PodcastEpisode: 0 };

  for (const [path, date] of lastmod) {
    const { html, data } = await jsonLd(path);
    const isNews = /^\/noticias\/(?!pagina\/)[^/]+\/$/.test(path);
    const isEpisode = /^\/podcast\/(?!pagina\/)[^/]+\/$/.test(path) && html.includes("player.captivate.fm");
    if (!isNews && !isEpisode) {
      assert.equal(date, undefined, `${path} no tiene fecha propia: no debe llevar lastmod`);
      continue;
    }
    assert.equal(data.length, 1, path);
    const [item] = data;
    seen[item["@type"]] += 1;
    assert.equal(item["@type"], isNews ? "NewsArticle" : "PodcastEpisode", path);
    assert.equal(item.mainEntityOfPage ?? item.url, `https://visludica.com${path}`);
    assert.ok(item.headline ?? item.name, path);
    assert.equal(new Date(item.datePublished).getTime(), new Date(date).getTime(), path);
    assert.ok(html.includes(`datetime="${item.datePublished}"`), `${path}: la fecha es la que se ve en la página`);
    if (isEpisode) assert.match(item.timeRequired, /^PT(\d+H)?\d+M$/, path);
  }
  assert.ok(seen.NewsArticle > 100 && seen.PodcastEpisode > 280, JSON.stringify(seen));
});

test("el archivo del podcast se declara como PodcastSeries", async () => {
  const { data } = await jsonLd("podcast");
  assert.equal(data[0]["@type"], "PodcastSeries");
  assert.equal(data[0].webFeed, "https://feeds.captivate.fm/visludica/");
});

test("los buscadores enlazan a la URL final, con barra, y los estáticos con hash se cachean", async () => {
  for (const section of ["noticias", "podcast"]) {
    const items = JSON.parse(await readFile(join(root, "dist", section, "indice.json"), "utf8"));
    assert.ok(items.every((item) => item.href.endsWith("/")), section);
  }
  const headers = await readFile(join(root, "dist/_headers"), "utf8");
  assert.match(headers, /^\/_astro\/\*\n {2}Cache-Control: public, max-age=31536000, immutable$/m);
});

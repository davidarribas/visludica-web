import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { XMLParser } from "fast-xml-parser";

const dist = new URL("../dist/", import.meta.url);
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "" });

test("el build publica /noticias/rss.xml con las noticias más recientes primero", async () => {
  const feed = parser.parse(await readFile(new URL("noticias/rss.xml", dist), "utf8"));
  const items = [feed.rss.channel.item].flat();
  const total = (await readdir(new URL("../src/content/news/", import.meta.url))).filter((f) => f.endsWith(".md")).length;

  assert.equal(feed.rss.channel.title, "Vis Ludica — Noticias");
  assert.equal(items.length, Math.min(50, total));
  const dates = items.map((item) => Date.parse(item.pubDate));
  assert.deepEqual(dates, [...dates].sort((a, b) => b - a));
  for (const item of items) {
    assert.match(item.link, /^https:\/\/visludica\.com\/noticias\/[a-z0-9-]+\/$/);
    assert.equal(item.guid["#text"] ?? item.guid, item.link);
    assert.ok(item.description);
    if (item.enclosure) {
      assert.match(item.enclosure.url, /^https:\/\/visludica\.com\/images\/news\//);
      assert.ok(Number(item.enclosure.length) > 0);
      assert.match(item.enclosure.type, /^image\//);
    }
  }
});

test("todas las páginas anuncian el feed de noticias", async () => {
  const home = await readFile(new URL("index.html", dist), "utf8");
  assert.match(home, /<link rel="alternate" type="application\/rss\+xml" title="Vis Ludica — Noticias" href="\/noticias\/rss.xml">/);
});

test("el feed de noticias tiene un enlace visible en Noticias y en el pie de todas las páginas", async () => {
  const news = await readFile(new URL("noticias/index.html", dist), "utf8");
  const header = news.match(/<header class="news-header"[\s\S]*?<\/header>/)?.[0] ?? "";
  assert.match(header, /<a href="\/noticias\/rss\.xml"[\s\S]*?RSS/);

  const home = await readFile(new URL("index.html", dist), "utf8");
  const footer = home.match(/<footer class="site-footer"[\s\S]*?<\/footer>/)?.[0] ?? "";
  assert.match(footer, /<a href="\/noticias\/rss\.xml"[^>]*>RSS de noticias<\/a>/);
  // El pie enlaza dos feeds: el del podcast no puede quedarse como «Feed RSS» a secas.
  assert.match(footer, />RSS del podcast<\/a>/);
});

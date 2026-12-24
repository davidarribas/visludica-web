import { readFileSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// lastmod del sitemap: la fecha de publicación que la propia página declara en
// sus datos estructurados. Las páginas sin fecha (portada, listados) no lo
// llevan: Google solo lo usa si es fiable.
let outDir;
const readOutDir = {
  name: 'sitemap-lastmod',
  hooks: { 'astro:config:done': ({ config }) => { outDir = config.outDir; } },
};
function withLastmod(item) {
  const page = new URL(`.${new URL(item.url).pathname}index.html`, outDir);
  const published = readFileSync(page, 'utf8').match(/"datePublished":"([^"]+)"/);
  return published ? { ...item, lastmod: published[1] } : item;
}

export default defineConfig({
  site: 'https://visludica.com',
  publicDir: process.env.ASTRO_NEWS_PUBLIC_DIR ?? './public',
  // Caché propia opcional: permite validar contenido en paralelo (tests,
  // materialización de noticias) sin pisar el data store del build normal.
  ...(process.env.ASTRO_CACHE_DIR ? { cacheDir: process.env.ASTRO_CACHE_DIR } : {}),
  // La convención pública efectiva es URL con barra final (build en
  // directorios, canonical y sitemap ya la usan y Cloudflare normaliza
  // redirigiendo). Declararla alinea el dev server y detecta enlaces
  // internos incorrectos; no cambia el build estático.
  trailingSlash: 'always',
  integrations: [readOutDir, sitemap({ serialize: withLastmod })],
});

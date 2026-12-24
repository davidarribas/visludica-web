import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { MAX_NEWS_IMAGE_BYTES, newsImageWeightErrors } from "../scripts/validate-news-content.mjs";

const root = dirname(fileURLToPath(new URL("../package.json", import.meta.url)));

test("Header, Footer y Escuchar no descargan el logo grande para su representación pequeña", async () => {
  for (const component of ["src/components/Header.astro", "src/components/Footer.astro", "src/pages/escuchar.astro"]) {
    const source = await readFile(join(root, component), "utf8");
    assert.match(source, /src="\/logo-small\.png"/, `${component} debe usar la variante pequeña`);
    assert.doesNotMatch(source, /src="\/logo\.png"/, `${component} no debe referenciar el logo original`);
    assert.match(source, /width="(40|48|96)" height="(40|48|96)"/, `${component} reserva sus dimensiones`);
  }
});

test("la variante pequeña y el logo de og:image existen y son ligeros", async () => {
  const small = await stat(join(root, "public/logo-small.png"));
  assert.ok(small.size < 60 * 1024, `logo-small.png pesa ${small.size} B; debe ser una variante ligera`);

  const header = await readFile(join(root, "src/layouts/BaseLayout.astro"), "utf8");
  assert.match(header, /image = '\/logo\.png'/, "logo.png es la og:image por defecto");

  const social = await stat(join(root, "public/logo.png"));
  assert.ok(social.size < 200 * 1024, `logo.png pesa ${social.size} B; debe ser ligero para compartir`);
});

test("el validador rechaza una imagen de noticia por encima del límite de peso", () => {
  const errors = newsImageWeightErrors([
    { id: "2026-09-15-ejemplo", src: "/images/news/foto-enorme.jpg", bytes: 600 * 1024 },
  ]);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /news\/2026-09-15-ejemplo\.image\.src/);
  assert.match(errors[0], /foto-enorme\.jpg/);
  assert.match(errors[0], /máximo permitido es 500 KB/);
});

test("imágenes dentro del límite pasan y el umbral cubre el corpus actual", () => {
  assert.deepEqual(newsImageWeightErrors([{ id: "x", src: "/images/news/foto.jpg", bytes: 439 * 1024 }]), []);
  // El límite admite exactamente su valor (se rechaza solo por encima).
  assert.deepEqual(newsImageWeightErrors([{ id: "x", src: "/images/news/foto.jpg", bytes: MAX_NEWS_IMAGE_BYTES }]), []);
  // El máximo del corpus optimizado (429 KiB) queda dentro.
  assert.ok(MAX_NEWS_IMAGE_BYTES > 439 * 1024, "el umbral debe dejar margen sobre el corpus actual");
});

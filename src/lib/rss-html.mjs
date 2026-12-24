// Sanitización y formato del HTML que Captivate sirve en el RSS.
//
// `sanitizeRssHtml` es una sanitización real por allowlist (sanitize-html):
// solo sobrevive el subconjunto de HTML con valor editorial en las shownotes.
// `formatEpisodeHtml` es presentación pura y opera SIEMPRE sobre HTML ya
// sanitizado; el orden del pipeline es sanitize → format.

import sanitizeHtml from 'sanitize-html';

// Direcciones de la web anterior (WordPress) que ya no existen y darían 404.
const LEGACY_URL =
  /^https?:\/\/(?:www\.)?visludica\.com\/(?:\d{4}\/|wp-content\/|foro\b|feudalia\b|audios\/|producto\/|podcast\/\d+\b)/i;

const EXTERNAL_LINK = { target: '_blank', rel: 'noopener noreferrer' };

const SANITIZE_OPTIONS = {
  allowedTags: [
    'p', 'br', 'a',
    'ul', 'ol', 'li',
    'strong', 'b', 'em', 'i',
    'blockquote',
    'h2', 'h3', 'h4',
    'img',
  ],
  allowedAttributes: {
    a: ['href', 'title', 'target', 'rel'],
    img: ['src', 'alt', 'width', 'height'],
  },
  allowedSchemes: ['http', 'https'],
  allowProtocolRelative: false,
  // Píxeles de seguimiento de 1×1 (afiliación de Amazon en episodios antiguos):
  // no aportan nada, contradicen la política de privacidad y bloquean la carga.
  exclusiveFilter: ({ tag, attribs }) =>
    tag === 'img' && attribs.width === '1' && attribs.height === '1',
  transformTags: {
    // Conserva el comportamiento de presentación previo: los enlaces externos
    // se abren en pestaña nueva sin darles acceso a window.opener. Los
    // target/rel que traiga la entrada se descartan: solo existen los
    // valores canónicos que fija este transform.
    a: (tagName, attribs) => {
      const { target, rel, ...rest } = attribs;
      // `span` no está en la allowlist: queda el texto, sin el enlace roto.
      if (LEGACY_URL.test(rest.href ?? '')) return { tagName: 'span', attribs: {} };
      if (/^https?:\/\//i.test(rest.href ?? '')) {
        return {
          tagName: 'a',
          attribs: { ...rest, ...EXTERNAL_LINK },
        };
      }
      return { tagName: 'a', attribs: rest };
    },
  },
};

export function sanitizeRssHtml(raw) {
  if (!raw) return '';
  return sanitizeHtml(raw, SANITIZE_OPTIONS);
}

// Enlaza las direcciones escritas como texto. Las etiquetas y los enlaces que ya
// existen se consumen enteros y se devuelven intactos.
function linkifyUrls(html) {
  return html.replace(/(<a\b[\s\S]*?<\/a>|<[^>]+>)|https?:\/\/[^\s<]+/gi, (match, markup) => {
    if (markup) return match;
    const url = match.replace(/(?:&(?:quot|gt|lt);|[).,;:!?»”"'\]])+$/, '');
    if (LEGACY_URL.test(url)) return match;
    return `<a href="${url}" target="${EXTERNAL_LINK.target}" rel="${EXTERNAL_LINK.rel}">${url}</a>${match.slice(url.length)}`;
  });
}

export function formatEpisodeHtml(sanitized) {
  if (!sanitized) return '';
  return linkifyUrls(sanitized)
    // Tres o más <br> seguidos → salto de párrafo
    .replace(/(\s*<br\s*\/?>\s*){3,}/gi, '</p><p>')
    // Dos <br> seguidos → uno solo
    .replace(/(<br\s*\/?>\s*){2}/gi, '<br>')
    .trim();
}

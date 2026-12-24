// Datos estructurados (schema.org) que BaseLayout publica como JSON-LD.
// Solo repiten lo que la página ya muestra: no añaden datos propios.
import { LISTEN_PLATFORMS, SITE } from '../config';
import type { Episode, FeedMeta } from './rss';

const abs = (path: string) => new URL(path, SITE.url).href;

const organization = {
  '@type': 'Organization',
  name: SITE.name,
  url: abs('/'),
  logo: abs('/logo.png'),
};

const series = {
  '@type': 'PodcastSeries',
  name: SITE.name,
  url: abs('/podcast/'),
  webFeed: SITE.rss,
};

interface NewsInput {
  id: string;
  data: { title: string; summary: string; published_at: Date; image?: { src: string } };
}

export function newsArticle({ id, data }: NewsInput) {
  return {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: data.title,
    description: data.summary,
    ...(data.image && { image: [abs(data.image.src)] }),
    datePublished: data.published_at.toISOString(),
    inLanguage: 'es',
    mainEntityOfPage: abs(`/noticias/${id}/`),
    author: organization,
    publisher: organization,
  };
}

export function podcastSeries(meta: FeedMeta) {
  return {
    '@context': 'https://schema.org',
    ...series,
    description: SITE.description,
    ...(meta.imageUrl && { image: meta.imageUrl }),
    inLanguage: 'es',
    publisher: organization,
    sameAs: LISTEN_PLATFORMS.filter((p) => p.icon !== 'rss').map((p) => p.href),
  };
}

export function podcastEpisode(episode: Episode) {
  // «1h 57m» → «PT1H57M»
  const duration = episode.duration.replace(/\s/g, '').toUpperCase();
  return {
    '@context': 'https://schema.org',
    '@type': 'PodcastEpisode',
    name: episode.title,
    url: abs(`/podcast/${episode.slug}/`),
    description: episode.description,
    ...(episode.imageUrl && { image: episode.imageUrl }),
    datePublished: episode.pubDate.toISOString(),
    ...(duration && { timeRequired: `PT${duration}` }),
    inLanguage: 'es',
    ...(episode.audioUrl && {
      associatedMedia: { '@type': 'AudioObject', contentUrl: episode.audioUrl },
    }),
    partOfSeries: series,
  };
}

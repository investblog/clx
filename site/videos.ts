// The guide videos (ADR 0050): on YouTube, and on the site as a poster of our own that links there —
// no player, no frame and no request to YouTube until a visitor clicks; the CSP stays as it is. The
// posters are the videos' intro cards, in public/video/. A video without its YouTube id yet shows
// nothing: its page reads complete without it.
import { escapeHtml } from './layout.ts';

export interface Video {
  /** The YouTube id; empty until it is uploaded. */
  id: string;
  /** The poster, 1280×720, a hand-made file in public/ (STATIC_FILES). */
  poster: string;
  /** m:ss */
  length: string;
}

export const VIDEOS = {
  /** SVG QR Code Generator, the extension's demo (docs/demo-video.md). */
  extension: { id: 'JGAe7W49Cgo', poster: '/video/qr-extension.jpg', length: '0:58' },
  /** Connecting a Cloudflare account to clx (docs/demo-video.md, the Cloudflare connect guide). */
  connect: { id: '5TCT6uNrzKc', poster: '/video/connect-cloudflare.jpg', length: '1:27' },
} satisfies Record<string, Video>;

/** The words around a poster, in the page's language. */
export interface VideoText {
  /** What the poster shows, for a screen reader: "Video: …". */
  alt: string;
  /** Under the poster: the language of the voice and the length. */
  note: string;
}

/** The poster as a link to the video on YouTube; '' while the video has no id. `cls` places it. */
export function videoLink(v: Video, x: VideoText, cls: string): string {
  if (!v.id) return '';
  return `<figure class="video ${cls}"><a class="video__link" href="https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}" target="_blank" rel="noopener"><img class="video__poster" src="${v.poster}" width="1280" height="720" alt="${escapeHtml(x.alt)}" loading="lazy" decoding="async" /><span class="video__play" aria-hidden="true"></span><span class="video__length">${escapeHtml(v.length)}</span></a><figcaption class="video__note">${escapeHtml(x.note)}</figcaption></figure>`;
}

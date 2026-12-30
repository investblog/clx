// IndexNow (docs/decisions/0053): each page's fingerprint, by which scripts/indexnow.mjs tells the
// pages a deploy changed. No network here; the key is in site/pages.ts.
import { createHash } from 'node:crypto';

/** Each host's file of fingerprints, address → fingerprint: the live copy is the previous deploy. */
export const HASHES_FILE = 'indexnow-hashes.json';

/**
 * What a reader and a search engine get from a page: its title, description, languages, JSON-LD, and
 * the text, links and pictures of <main>. Markup, styles, the header and the footer stay out: a change
 * of design does not make every page new. So does the example report (site/demo.ts, `data-dated`),
 * whose dates move every day.
 */
export function fingerprint(html: string): string {
  const main = html.match(/<main[^>]*>([\s\S]*)<\/main>/u)?.[1]?.replace(/<figure\b[^>]* data-dated>[\s\S]*?<\/figure>/gu, '');
  if (main === undefined) throw new Error('a page without <main>');
  // Not the whole page: the charts' SVG has <title>s of its own.
  const head = html.slice(0, html.indexOf('<main'));
  const all = (text: string, re: RegExp) => [...text.matchAll(re)].map((m) => m.slice(1).join(' '));
  const parts = [
    ...all(head, /<title>([^<]*)<\/title>/gu),
    ...all(head, /<meta name="description" content="([^"]*)"/gu),
    ...all(head, /<link rel="alternate" hreflang="([^"]*)" href="([^"]*)"/gu),
    ...all(html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/gu),
    ...all(main, /<a\s([^>]*)>/gu).map((a) => all(a, /\b(href|rel)="([^"]*)"/gu).join(' ')),
    ...all(main, /<img\s([^>]*)>/gu).map((a) => all(a, /\b(src|alt)="([^"]*)"/gu).join(' ')),
    // Whitespace counts in code only.
    ...all(main, /<pre[^>]*>([\s\S]*?)<\/pre>/gu),
    main.replace(/<[^>]*>/gu, '').replace(/\s+/gu, ' ').trim(),
  ];
  return createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 16);
}

/** New, changed and gone addresses — a gone one too, so the engine comes and sees the 404. All of
 *  them when nothing is live to compare with: the first announcement. */
export function changedUrls(live: Record<string, string> | null, built: Record<string, string>): string[] {
  return [...new Set([...Object.keys(built), ...Object.keys(live ?? {})])].filter((u) => live?.[u] !== built[u]).sort();
}

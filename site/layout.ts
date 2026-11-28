// The frame of a site page: <head> with canonical and hreflang, the header (brand, language,
// theme, sign-in), the footer. No inline script or style (the CSP allows neither): the theme is set
// by /theme.js before the first paint and switched by /site.js.
import { ALL_LOCALES, COMPANY_URL, LOCALES, ORIGIN, REPO, comparePages, footPages, navPages, contentLocaleOf, siteLocaleOf, type PageDef, type PageLocale } from './pages.ts';
import { chrome } from './i18n.ts';
import { alternatesFor, appPathFor, authPathFor, linkLocale, ogImagePath, pagePathFor, pathFor, renderingHost, urlFor } from './urls.ts';

export function escapeHtml(v: string): string {
  return v.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

/** A row of links to related pages of the same language, each "name →": the site's internal links
 *  in the text, beside the menu and the footer. `slug` may carry a `#fragment`. */
export function seeAlso(links: readonly (readonly [string, string])[], locale: PageLocale): string {
  if (!links.length) return '';
  const href = (slug: string) => {
    const [path, hash] = slug.split('#');
    return `${pagePathFor(path!, locale)}${hash ? `#${hash}` : ''}`;
  };
  return `<p class="see-also">${links.map(([name, slug]) => `<a href="${href(slug)}">${escapeHtml(name)} →</a>`).join('')}</p>`;
}

export interface LayoutInput {
  page: PageDef;
  locale: PageLocale;
  title: string;
  description?: string;
  /** Markup inside <main>. */
  body: string;
  /** schema.org nodes for the page's JSON-LD (site/build.ts `structuredData`). */
  jsonLd?: Record<string, unknown>[];
  /** A script of this page alone, loaded after /site.js: `/qr.js` (the QR code generator). */
  script?: string;
  /** A copy kept on clx.cx for its sign-in card while the page itself is on the Russian host
   *  (ADR 0030): never indexed, its canonical the real page. */
  stub?: boolean;
}

/** The CSP of the Russian host's pages: GitHub Pages sends none of our headers (public/_headers is
 *  clx.cx's). The same policy, without `frame-ancestors`, which a <meta> cannot set. */
const RU_CSP = "default-src 'self'; script-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'";

/** Open Graph and the Twitter card of an indexed page; its image is drawn by scripts/build-og.mjs. */
function social(page: PageDef, locale: PageLocale, title: string, description: string | undefined): string[] {
  const others = page.locales.filter((l) => l !== locale);
  return [
    '<meta property="og:type" content="website" />',
    '<meta property="og:site_name" content="clx" />',
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    description ? `<meta property="og:description" content="${escapeHtml(description)}" />` : '',
    `<meta property="og:url" content="${urlFor(page.slug, locale)}" />`,
    `<meta property="og:locale" content="${LOCALES[locale].ogLocale}" />`,
    ...others.map((l) => `<meta property="og:locale:alternate" content="${LOCALES[l].ogLocale}" />`),
    `<meta property="og:image" content="${ORIGIN}${ogImagePath(page.slug, locale)}" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    // The card shows the page's heading and description: its title is a fair description of it.
    `<meta property="og:image:alt" content="${escapeHtml(title)}" />`,
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:image:alt" content="${escapeHtml(title)}" />`,
  ].filter(Boolean);
}

/** JSON-LD is data, not script: the CSP does not run it, search engines read it. `<` is escaped so
 *  no text in it can close the element. */
const jsonLdBlock = (nodes: Record<string, unknown>[]): string =>
  `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': nodes }).replaceAll('<', '\\u003c')}</script>`;

const icon = (name: string, cls = 'icon') => `<svg class="${cls}" aria-hidden="true"><use href="/icons.svg#i-mono-${name}"></use></svg>`;

/** A language's flag, as on spintax.net: country-flag-icons (3x2) in /icons.svg as `i-flag-<country>`,
 *  English by the British one. */
export const FLAG: Record<PageLocale, string> = { en: 'GB', ru: 'RU', sr: 'RS', de: 'DE', es: 'ES', fr: 'FR', 'pt-br': 'BR', tr: 'TR' };
const flag = (l: PageLocale) => `<span class="lang-dd__flag" aria-hidden="true"><svg><use href="/icons.svg#i-flag-${FLAG[l].toLowerCase()}"></use></svg></span>`;

/** The language switch, after spintax.net's: the current language's flag and code, a menu of every
 *  language. A page of the site links its own languages (the list of its `<link rel="alternate">`);
 *  the app (`page` null) links its address in each, and ui/main.ts keeps the page and, signed in,
 *  saves the account's language (ADR 0021). A `<details>`: it opens without scripts; /theme.js
 *  closes it on a click elsewhere. */
function langSwitch(page: PageDef | null, locale: PageLocale): string {
  const links: [PageLocale, string][] = page
    ? page.indexed && page.locales.length > 1
      ? page.locales.map((l) => [l, pathFor(page.slug, l)])
      : []
    : ALL_LOCALES.map((l) => [l, appPathFor(l)]);
  if (!links.length) return '';
  // The code without a script subtag: SR, not SR-LATN; PT-BR keeps its region. The button's name
  // holds it too (Lighthouse, label-content-name-mismatch: TR is not in «Türkçe», RU not in «Русский»).
  const code = (l: PageLocale) => LOCALES[l].htmlLang.replace(/-[A-Z][a-z]{3}$/u, '').toUpperCase();
  const items = links.map(
    ([l, href]) =>
      `<a class="lang-dd__item" href="${href}" hreflang="${LOCALES[l].htmlLang}" lang="${LOCALES[l].htmlLang}" data-locale="${l}"${l === locale ? ' aria-current="true"' : ''}>${flag(l)}${escapeHtml(LOCALES[l].label)}</a>`,
  );
  return `<details class="lang-dd" id="lang-dd"><summary class="lang-dd__btn" aria-label="${escapeHtml(chrome(locale).language)}: ${escapeHtml(LOCALES[locale].label)} (${code(locale)})">${flag(locale)}${code(locale)}</summary><div class="lang-dd__menu">${items.join('')}</div></details>`;
}

/** The menu: the table's `nav` pages, printed in the page, beside the brand. On a phone it folds behind
 *  the menu button — last in the header, where it shows — only once /theme.js has marked the page `js`
 *  (that file also opens it and moves focus into it); without scripts it stays a row of links.
 *  A QR-only language (ADR 0046) has the English menu in its own words: each link leads to the English
 *  page and carries an EN mark, as spintax.net's menu marks the guides a language lacks. */
function nav(page: PageDef | null, locale: PageLocale): { menu: string; button: string } {
  const s = chrome(locale);
  const items = navPages(siteLocaleOf(locale)).map((p) => {
    const to = linkLocale(p.slug, locale);
    const other = to !== locale;
    // The mark shows EN with the language's words in its tooltip; a screen reader and a phone, which
    // get no tooltip, have the words in the link's name.
    const mark = other ? `<span class="nav-badge" aria-hidden="true" title="${escapeHtml(s.inEnglish)}">EN</span><span class="visually-hidden"> (${escapeHtml(s.inEnglish)})</span>` : '';
    return `<a href="${pathFor(p.slug, to)}"${other ? ` hreflang="${LOCALES[to].htmlLang}"` : ''}${p.slug === page?.slug ? ' aria-current="page"' : ''}>${escapeHtml(s.nav[p.nav!])}${mark}</a>`;
  });
  if (!items.length) return { menu: '', button: '' };
  return {
    menu: `<nav class="site-nav" id="site-nav" aria-label="${escapeHtml(s.nav.menu)}">${items.join('')}</nav>`,
    button: `<button type="button" class="btn-close site-nav__toggle" id="site-nav-toggle" aria-controls="site-nav" aria-expanded="false" aria-label="${escapeHtml(s.nav.menu)}">${icon('menu')}</button>`,
  };
}

/** The site's header. The app's page (site/build.ts) prints the same one with `page` null: its
 *  language switch leads to the app in each language, and there is no link to the app; ui/main.ts
 *  draws the app's sections in a row under it. On the site the header has "Sign in" (the home page's card, ADR 0026), or "Dashboard" (the app) once
 *  the app has marked this browser signed in (/theme.js shows one of the two before the first paint). */
export function header(page: PageDef | null, locale: PageLocale): string {
  const s = chrome(locale);
  const { menu, button } = nav(page, locale);
  // The sign-in and the app are in the site's languages: a marketing or QR-only page leads to English;
  // the home page is in the marketing ones too.
  const site = siteLocaleOf(locale);
  const app = page
    ? `<a class="btn btn--ghost btn--sm when-signed-out" href="${authPathFor(site, 'login')}">${escapeHtml(s.signIn)}</a><a class="btn btn--ghost btn--sm when-signed-in" href="${appPathFor(site)}">${escapeHtml(s.dashboard)}</a>`
    : '';
  return `<header class="topbar">
  <div class="topbar__inner">
    <p class="brand"><a href="${pathFor('/', contentLocaleOf(locale))}">${icon('clx', 'icon brand__mark')}<span>clx</span></a></p>
    ${menu}
    ${langSwitch(page, locale)}
    <button type="button" class="btn-close" id="theme" aria-label="${escapeHtml(s.theme)}" title="${escapeHtml(s.theme)}">${icon('theme-light-dark')}</button>
    ${app}
    ${button}
  </div>
</header>`;
}

export function footer(locale: PageLocale): string {
  const s = chrome(locale);
  const links = footPages(locale).map((p) => {
    if (p.locales.includes(locale)) return `<a href="${pathFor(p.slug, locale)}">${escapeHtml(s.foot[p.foot!])}</a>`;
    const other = p.locales.includes('en') ? 'en' : p.locales[0]!;
    return `<a href="${pathFor(p.slug, other)}" hreflang="${LOCALES[other].htmlLang}">${escapeHtml(s.foot[p.foot!])}</a>`;
  });
  links.push(`<a href="${REPO}" rel="noopener">${escapeHtml(s.foot.source)}</a>`);
  // clx has no contact page of its own: questions go through 301.st's form, clx's parent service.
  links.push(`<a href="${COMPANY_URL[locale]}/contact" rel="noopener">${escapeHtml(s.foot.contact)}</a>`);
  const compare = comparePages(locale).map((p) => `<a href="${pathFor(p.slug, locale)}">${escapeHtml(p.compare![siteLocaleOf(locale)]!)}</a>`);
  // The 301.st glyph leads to 301.st, as on catchall.in; its name is in aria-label and title.
  const company = `<a class="site-foot__brand" href="${COMPANY_URL[locale]}" rel="noopener" aria-label="${escapeHtml(s.foot.company)}" title="${escapeHtml(s.foot.company)}"><svg class="icon" aria-hidden="true"><use href="/icons.svg#i-brand-301"></use></svg></a>`;
  // The glyph opens the first line, the comparisons are the second.
  return `<footer class="site-foot"><p>${company}${links.join(' · ')}</p>${compare.length ? `<p>${compare.join(' · ')}</p>` : ''}</footer>`;
}

export function layout(input: LayoutInput): string {
  const { page, locale, title, description, body, jsonLd, stub, script } = input;
  const indexed = page.indexed && !stub;
  const head = [
    '<meta charset="UTF-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    renderingHost() === 'ru' ? `<meta http-equiv="Content-Security-Policy" content="${RU_CSP}" />` : '',
    `<title>${escapeHtml(title)}</title>`,
    // Search Console ownership (URL-prefix property); harmless on both hosts.
    '<meta name="google-site-verification" content="nnNTBc0aJDgV3xTwDc5bSiOmDh_I5edqGmbY_PqYSdM" />',
    // Trybit ownership check for the crypto payments project.
    '<meta name="trybit-verification" content="8sozdynn68phavi7bk8iry3vqvgu6vqj" />',
    description ? `<meta name="description" content="${escapeHtml(description)}" />` : '',
    indexed
      ? [`<link rel="canonical" href="${urlFor(page.slug, locale)}" />`, ...alternatesFor(page.slug, page.locales).map((a) => `<link rel="alternate" hreflang="${a.hreflang}" href="${a.href}" />`)].join('\n    ')
      : stub
        ? `<meta name="robots" content="noindex" />\n    <link rel="canonical" href="${urlFor(page.slug, locale)}" />`
        : '<meta name="robots" content="noindex" />',
    ...(indexed ? social(page, locale, title, description) : []),
    indexed && jsonLd?.length ? jsonLdBlock(jsonLd) : '',
    '<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48" />',
    '<link rel="icon" href="/favicon.svg" type="image/svg+xml" />',
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png" />',
    '<link rel="stylesheet" href="/app.css" />',
    '<script src="/theme.js"></script>',
    '<script src="/site.js" defer></script>',
    script ? `<script src="${script}" defer></script>` : '',
  ].filter(Boolean);
  return `<!doctype html>
<html lang="${LOCALES[locale].htmlLang}" data-theme="dark">
  <head>
    ${head.join('\n    ')}
  </head>
  <body>
${header(page, locale)}
<main class="site-main">
${body}
</main>
${footer(locale)}
  </body>
</html>
`;
}

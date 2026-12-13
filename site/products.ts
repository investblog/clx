// The pages of the two tools (docs/spec.md §16): /analytics — the visit counter, /short-links — the
// links. One template: a hero, an illustration drawn at build time (site/demo.ts), sections, a code
// example, questions, a call to sign up. Every claim follows docs/spec.md (§5 the counter, §6 links,
// §7 totals, §8 limits); the words are here, one object per language of one shape.
import Rank from 'affiliate-charts/charts-rank.js';
import Sankey from 'affiliate-charts/charts-sankey.js';
import QR from '@spintax/qr-svg';
import { flowChart } from '../ui/flows.ts';
import { chartOptions, demoReport, realReport, themed } from './demo.ts';
import { STRINGS } from './i18n.ts';
import { escapeHtml, seeAlso } from './layout.ts';
import { byLocale } from './lang/index.ts';
import { siteLocaleOf, type ContentLocale, type Locale } from './pages.ts';
import { finalBlock } from './promo.ts';
import { authPathFor } from './urls.ts';
import { VIDEOS, videoLink, type VideoText } from './videos.ts';

export interface ProductText {
  title: string;
  description: string;
  h1: string;
  lead: string;
  start: string;
  /** How to begin, shown under the call to sign up as the 301.st step flow. */
  steps?: string[];
  /** `link`: one page under the section's points, named as in `more` (`[name, slug]`). */
  sections: { h: string; p: string; points?: string[]; link?: [string, string] }[];
  setup?: { h: string; p: string; code: string };
  /** The page's questions; /faq gathers them (site/faq.ts). */
  faq?: { h: string; items: [string, string][] };
  /** The page's group on /faq (site/faq.ts): "All questions →" leads there. */
  faqKey?: string;
  /** Related pages of the same language, under the sections. */
  more?: [string, string][];
  final: string;
}

export interface LinkCard {
  short: string;
  target: string;
  qr: string;
  rulesTitle: string;
  rules: [string, string][];
  clicksTitle: string;
  countries: [string, string, string, string];
  note: string;
  /** The same link's report: from its sources to where its rules sent the clicks. */
  flows: { h: string; p: string; title: string; sources: [string, string, string, string]; to: [string, string, string]; note: string };
}

const ANALYTICS: Record<Locale, ProductText> = {
  en: {
    title: 'Cookieless website analytics on Cloudflare — clx',
    description: 'A visit counter without cookies that runs in your own Cloudflare account: pages, sources, countries, devices and bots, with the details in your D1. Free.',
    h1: 'Cookieless website analytics in your own Cloudflare account',
    lead: 'A one-line snippet counts the views and visitors of your site. The counter is a worker in your Cloudflare account, the data sits in your D1 database, and clx.cx keeps only the totals.',
    start: 'Start free',
    steps: ['Connect Cloudflare', 'Add your site', 'Put in the snippet'],
    sections: [
      {
        h: 'No cookies, nothing third-party',
        p: 'The snippet is served from your own domain, under a path of your site (a site not on Cloudflare, on Pro: of a host of your zone), and sets no cookies. A visitor is counted once a day by a hash of a random daily salt, the site, the IP address and the browser string; the hash and the salt are deleted when the day closes, and the IP address and the browser string are never written down.',
      },
      {
        h: 'What the report shows',
        p: 'Views and visitors by hour today and by day for 7 or 30 days, with the breakdowns:',
        points: ['Pages and sources', 'Countries and devices', 'Browsers and operating systems', 'Bots apart from people: search engines, AI crawlers, monitoring, ad review, link previews, headless browsers'],
      },
      {
        h: 'Your data, your quotas',
        p: 'The breakdowns are read from the D1 database in your account when you open a report. clx.cx keeps only totals: hours for two days, days for 400. The worker runs on your Cloudflare quotas — Workers Free is usually enough, and clx warns you when the account nears it.',
      },
    ],
    setup: {
      h: 'One line in your pages',
      p: 'Add your site in the app or through the API and put its snippet into your template — a script tag or an inline script (under 600 bytes on a site on Cloudflare). A site generator does it at build time.',
      code: '<!-- the snippet of your site; the path is its own -->\n<script defer src="/lumora/k3.js"></script>',
    },
    faq: {
      h: 'Questions',
      items: [
        ['Which sites can clx count?', 'Sites served by Cloudflare in the account you connect: a zone there or a subdomain of one. On Pro, also sites hosted elsewhere: their visits go to a host of a zone in that account, counted by the same worker, and their pages name that host. Ten sites on the free plan, 500 on Pro.'],
        ['How are bots told apart?', 'By known signatures in the browser string, headless browsers included: they are counted in their own report by kind and never mixed into views or visitors.'],
        ['Can I get raw visits?', 'No: clx keeps no visit log, only counters. Reports come from the app and from the API.'],
        ['What if I disconnect?', 'clx removes its worker, database and routes from your account and lists anything it could not; the totals on clx.cx go with your clx account when you delete it.'],
      ],
    },
    faqKey: 'analytics',
    more: [['Short links on the same worker', '/short-links'], ['clx vs Plausible', '/plausible-alternative'], ['How it works', '/how-it-works']],
    final: 'Count your visits on your own Cloudflare account',
  },
  ru: {
    title: 'Статистика сайта без cookie на Cloudflare — clx',
    description: 'Счётчик посещений без cookie, который работает в вашем аккаунте Cloudflare: страницы, источники, страны, устройства, боты; подробности — в вашей D1. Бесплатно.',
    h1: 'Статистика сайта без cookie — в вашем аккаунте Cloudflare',
    lead: 'Сниппет в одну строку считает просмотры и посетителей сайта. Счётчик — воркер в вашем аккаунте Cloudflare, данные лежат в вашей базе D1, а на clx.cx хранятся только итоги.',
    start: 'Начать бесплатно',
    steps: ['Подключите Cloudflare', 'Добавьте сайт', 'Вставьте сниппет'],
    sections: [
      {
        h: 'Без cookie и без чужих скриптов',
        p: 'Сниппет грузится с вашего домена, по пути вашего же сайта (у сайта не на Cloudflare, на Pro, — по пути хоста вашей зоны) и не ставит cookie. Посетитель считается раз в сутки по хешу из случайной суточной соли, сайта, IP-адреса и строки браузера; хеш и соль удаляются, когда сутки закрываются, а IP-адрес и строка браузера не записываются вовсе.',
      },
      {
        h: 'Что в отчёте',
        p: 'Просмотры и посетители по часам за сегодня и по дням за 7 или 30 дней, с разбивками:',
        points: ['Страницы и источники', 'Страны и устройства', 'Браузеры и системы', 'Боты отдельно от людей: поисковики, ИИ-краулеры, мониторинг, проверка рекламы, превью ссылок, headless-браузеры'],
      },
      {
        h: 'Ваши данные, ваши квоты',
        p: 'Разбивки читаются из базы D1 в вашем аккаунте, когда вы открываете отчёт. На clx.cx хранятся только итоги: по часам — двое суток, по дням — 400 дней. Воркер работает в ваших квотах Cloudflare: обычно хватает Workers Free, а когда аккаунт подойдёт к квоте, clx предупредит.',
      },
    ],
    setup: {
      h: 'Одна строка на страницах',
      p: 'Добавьте сайт в кабинете или через API и вставьте его сниппет в шаблон — тегом script или встроенным скриптом (до 600 байт у сайта на Cloudflare). Генератор сайтов делает это при сборке.',
      code: '<!-- сниппет вашего сайта; путь у каждого свой -->\n<script defer src="/lumora/k3.js"></script>',
    },
    faq: {
      h: 'Вопросы',
      items: [
        ['Какие сайты clx может считать?', 'Сайты, которые обслуживает Cloudflare в подключённом аккаунте: зону или её поддомен. На Pro — и сайты на другом хостинге: их посещения идут на хост зоны этого аккаунта, считает их тот же воркер, а адрес этого хоста виден в их страницах. На бесплатном тарифе — 10 сайтов, на Pro — 500.'],
        ['Как отделяются боты?', 'По известным сигнатурам в строке браузера, включая headless-браузеры: они считаются в своём отчёте по видам и не попадают ни в просмотры, ни в посетителей.'],
        ['Можно получить сырые посещения?', 'Нет: clx не ведёт журнал посещений, только счётчики. Отчёты — в кабинете и через API.'],
        ['Что будет, если отключиться?', 'clx удалит из вашего аккаунта свой воркер, базу и маршруты и перечислит, что удалить не смог; итоги на clx.cx удаляются вместе с учётной записью clx.'],
        ['Работает ли счётчик на сайтах для России?', 'Да. Российские провайдеры обрывают соединения с Cloudflare после первых ~16 КБ, а счётчик clx — это скрипт меньше 600 байт и пустой ответ на каждый просмотр: каждый его ответ во много раз меньше лимита. Сами страницы сайта, раз он на Cloudflare, должны укладываться в тот же лимит — clx к ним почти ничего не добавляет.'],
      ],
    },
    faqKey: 'analytics',
    more: [['Короткие ссылки на том же воркере', '/short-links'], ['Вместо LiveInternet и Метрики', '/liveinternet-alternative'], ['Как это работает', '/how-it-works']],
    final: 'Считайте посещения в своём аккаунте Cloudflare',
  },
};

const LINKS: Record<Locale, ProductText & { card: LinkCard }> = {
  en: {
    title: 'URL shortener on your own domain, on Cloudflare — clx',
    description: 'Short links on your own domain with QR codes, country and device rules and click tracking, served by a worker in your Cloudflare account. Free, with an API.',
    h1: 'A URL shortener on your own domain',
    lead: 'Short links on your own domains, a host for each site such as k7q.example.com, served by a worker in your Cloudflare account — with a QR code for every link, rules by country and device, and click tracking.',
    start: 'Start free',
    steps: ['Connect Cloudflare', 'Choose a link host', 'Make a link'],
    sections: [
      {
        h: 'Your domain, not ours',
        p: 'Each site can have a link host of its own — a random three-character name under its address, such as k7q.example.com — so the links of one site share nothing with another’s. clx makes the host itself: Cloudflare creates its DNS record and certificate, and never over a record you already have. A link answers with a plain 302 redirect and no caching, so every click reaches the worker; anything else on the host is a bare 404.',
      },
      {
        h: 'A QR code for every link',
        p: 'Download it as SVG from the app or the API. A scan is reported as its own source, and the code never changes — change the target or the rules, and printed codes keep working.',
      },
      {
        h: 'Rules by country, device and bot',
        p: 'Up to ten rules a link: send Germany to the German page, phones to the app, and link previews or search engines to a page of their own. The first rule that matches wins; otherwise the main target.',
      },
      {
        h: 'Link tracking',
        p: 'Clicks and visitors of every link, by day, with sources, countries, devices, browsers and systems — and for a link with rules, which rule took which clicks. Bots are redirected too, but counted apart by kind — AI assistants opening a link on a person’s request among them, counted from the request itself, with no script to run.',
      },
    ],
    setup: {
      h: 'A link is one API call',
      p: 'Make links in the app, or let your site generator or agent make them:',
      code: 'curl https://clx.cx/v1/links \\\n  -H "Authorization: Bearer clx_…" \\\n  -H "Idempotency-Key: $(uuidgen)" \\\n  -H "Content-Type: application/json" \\\n  -d \'{"link_host_id":"…","url":"https://example.com/spring-sale","code":"spring",\n       "rules":[{"countries":["DE","AT"],"url":"https://example.de/fruehling"}]}\'\n\n# → 201 { "link": { "short_url": "https://k7q.example.com/spring", … } }',
    },
    faq: {
      h: 'Questions',
      items: [
        ['Can I use clx without a domain of my own?', 'No. Links live on your host in your Cloudflare account: clx.cx carries none of your traffic.'],
        ['What happens to a printed QR code if the page moves?', 'Change the link’s target: the code and the QR code stay the same.'],
        ['How many links can I have?', '200 on the free plan, 10,000 on Pro.'],
        ['How is a link chosen by country?', 'By the country Cloudflare sees the click from; a device is a phone or a computer.'],
      ],
    },
    faqKey: 'links',
    more: [['The visit counter on the same worker', '/analytics'], ['clx vs Bitly', '/bitly-alternative'], ['A free QR code generator', '/qr-code-generator'], ['How it works', '/how-it-works']],
    final: 'Shorten links on your own domain',
    card: {
      short: 'k7q.example.com/spring',
      target: 'example.com/spring-sale',
      qr: 'QR code',
      rulesTitle: 'Rules',
      rules: [['Germany, Austria', 'example.de/fruehling'], ['Phone', 'example.com/app']],
      clicksTitle: 'Clicks by country',
      countries: ['United States', 'Germany', 'Austria', 'Other'],
      note: 'An example link.',
      flows: {
        h: 'Which rule took which clicks',
        p: 'With rules, one link sends people different ways. The report draws it in one picture: from every source to the address each click was sent to, so you see what each rule actually does.',
        title: 'Where the clicks went',
        sources: ['QR code', 'Direct', 'news.example.net', 'blog.example.org'],
        to: ['Main address', 'Rule 1 (DE, AT)', 'Rule 2 (phone)'],
        note: 'The example link’s report, 30 days: its printed QR code went out in Germany, and its blog is read on phones.',
      },
    },
  },
  ru: {
    title: 'Сокращатель ссылок на своём домене, на Cloudflare — clx',
    description: 'Короткие ссылки на вашем домене с QR-кодами, правилами по стране и устройству и статистикой кликов — работают воркером в вашем аккаунте Cloudflare. Бесплатно.',
    h1: 'Сокращатель ссылок на вашем домене',
    lead: 'Короткие ссылки на ваших доменах, свой хост у каждого сайта, например k7q.example.com, — их обслуживает воркер в вашем аккаунте Cloudflare: с QR-кодом для каждой ссылки, правилами по стране и устройству и статистикой кликов.',
    start: 'Начать бесплатно',
    steps: ['Подключите Cloudflare', 'Выберите хост ссылок', 'Создайте ссылку'],
    sections: [
      {
        h: 'Ваш домен, а не наш',
        p: 'У каждого сайта может быть свой хост ссылок — случайное имя из трёх символов под его адресом, например k7q.example.com, — так что ссылки одного сайта ничем не связаны с другим. Хост clx создаёт сам: DNS-запись и сертификат делает Cloudflare, и никогда поверх вашей записи. Ссылка отвечает обычным редиректом 302 без кеширования, так что каждый клик доходит до воркера; всё остальное на хосте — пустой 404.',
      },
      {
        h: 'QR-код для каждой ссылки',
        p: 'Скачайте его в SVG в кабинете или через API. Сканирование учитывается отдельным источником, а код ссылки не меняется: смените цель или правила — напечатанные коды продолжат работать.',
      },
      {
        h: 'Правила по стране, устройству и боту',
        p: 'До десяти правил на ссылку: Германию — на немецкую страницу, телефоны — в приложение, превью соцсетей или поисковики — на свою страницу. Срабатывает первое подходящее правило, иначе — основная цель.',
      },
      {
        h: 'Статистика кликов',
        p: 'Клики и посетители каждой ссылки по дням — с источниками, странами, устройствами, браузерами и системами, а у ссылки с правилами — какое правило забрало какие клики. Боты тоже переадресуются, но считаются отдельно, по видам — в том числе ИИ-ассистенты, открывшие ссылку по просьбе человека: их считает сам запрос, никакой скрипт им запускать не нужно.',
      },
    ],
    setup: {
      h: 'Ссылка — один вызов API',
      p: 'Создавайте ссылки в кабинете или поручите это генератору сайтов или агенту:',
      code: 'curl https://clx.cx/v1/links \\\n  -H "Authorization: Bearer clx_…" \\\n  -H "Idempotency-Key: $(uuidgen)" \\\n  -H "Content-Type: application/json" \\\n  -d \'{"link_host_id":"…","url":"https://example.com/spring-sale","code":"spring",\n       "rules":[{"countries":["DE","AT"],"url":"https://example.de/fruehling"}]}\'\n\n# → 201 { "link": { "short_url": "https://k7q.example.com/spring", … } }',
    },
    faq: {
      h: 'Вопросы',
      items: [
        ['Можно без своего домена?', 'Нет. Ссылки живут на вашем хосте в вашем аккаунте Cloudflare: через clx.cx ваш трафик не идёт.'],
        ['Что будет с напечатанным QR-кодом, если страница переедет?', 'Поменяйте цель ссылки: код ссылки и QR-код останутся прежними.'],
        ['Сколько ссылок можно сделать?', '200 на бесплатном тарифе, 10 000 на Pro.'],
        ['Как выбирается страна?', 'По стране, из которой Cloudflare видит клик; устройство — телефон или компьютер.'],
        ['Работают ли ссылки для посетителей из России?', 'Да. Российские провайдеры обрывают соединения с Cloudflare после первых ~16 КБ, а переход по ссылке — это редирект 302 без тела: вместе с TLS-рукопожатием меньше 5 КБ. Дальше посетитель уходит на целевой адрес — как тот открывается в России, зависит уже от его хостинга.'],
      ],
    },
    faqKey: 'links',
    more: [['Счётчик посещений на том же воркере', '/analytics'], ['Вместо Яндекс Кликера', '/clck-alternative'], ['Бесплатный генератор QR-кодов', '/qr-code-generator'], ['Как это работает', '/how-it-works']],
    final: 'Сокращайте ссылки на своём домене',
    card: {
      short: 'k7q.example.com/spring',
      target: 'example.com/spring-sale',
      qr: 'QR-код',
      rulesTitle: 'Правила',
      rules: [['Германия, Австрия', 'example.de/fruehling'], ['Телефон', 'example.com/app']],
      clicksTitle: 'Клики по странам',
      countries: ['Россия', 'Германия', 'Австрия', 'Прочие'],
      note: 'Пример ссылки.',
      flows: {
        h: 'Какое правило забрало какие клики',
        p: 'С правилами одна ссылка ведёт людей разными путями. Отчёт рисует это одной картинкой: от каждого источника — к адресу, куда ушёл клик. Сразу видно, что на деле делает каждое правило.',
        title: 'Куда ушли клики',
        sources: ['QR-код', 'Прямые заходы', 'news.example.net', 'blog.example.org'],
        to: ['Основной адрес', 'Правило 1 (DE, AT)', 'Правило 2 (телефон)'],
        note: 'Отчёт этой ссылки за 30 дней: напечатанный QR-код раздавали в Германии, а блог читают с телефонов.',
      },
    },
  },
};

/** A QR code as SVG: the matrix from @spintax/qr-svg (the app's QR, ADR 0033), one subpath per dark module with a
 *  quiet zone of 4. Drawn here, not by the package's renderSvg, so the page's markup stays as it was
 *  (site.test.ts compares it module by module). */
function qrSvg(text: string): string {
  const { data, size } = QR.generateMatrix(text, { ecc: 'M' });
  const q = 4;
  const d = data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x + q} ${y + q}h1v1h-1z`] : []))).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size + 2 * q} ${size + 2 * q}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path fill="#111" d="${d}"/></svg>`;
}

/** The example link: its address, the QR code, its rules and clicks by country. */
function linkCard(locale: ContentLocale, c: LinkCard): string {
  const { num, o } = chartOptions(locale);
  const counts = [1840, 960, 410, 230];
  const total = counts.reduce((a, n) => a + n, 0);
  const qr = qrSvg(`https://${c.short}?q`);
  return `<figure class="demo" aria-hidden="true">
  <div class="demo__bar"><span class="demo__dots"><i></i><i></i><i></i></span><span class="demo__site">${escapeHtml(c.short)}</span><span class="demo__period">→ ${escapeHtml(c.target)}</span></div>
  <div class="link-card__body">
    <div class="link-card__qr">${qr}</div>
    <div class="demo__panel"><p class="demo__h">${escapeHtml(c.rulesTitle)}</p><ul class="link-card__rules">${c.rules.map(([when, to]) => `<li><span>${escapeHtml(when)}</span><span>→ ${escapeHtml(to)}</span></li>`).join('')}</ul></div>
    <div class="demo__panel"><p class="demo__h">${escapeHtml(c.clicksTitle)}</p>${themed('demo__chart', (theme) => Rank.rank(counts.map((n, i) => ({ label: c.countries[i]!, value: n, display: `${num(n)} · ${Math.round((n / total) * 100)}%` })), o(theme)))}</div>
  </div>
</figure>
<p class="demo__note">${escapeHtml(c.note)}</p>`;
}

/** The example link's flows (source → destination, ui/flows.ts as the app draws them): the same 3,440
 *  clicks as its countries above, rule 1 taking Germany and Austria (960 + 410). Each source tells its
 *  own story: the printed QR code went out in Germany, the blog is read on phones, the news site on
 *  computers elsewhere. */
const FLOWS = [
  [80, 820, 80],
  [260, 300, 500],
  [480, 150, 210],
  [100, 100, 360],
];

/** Which rule took which clicks: the example link's sankey, in both themes. */
function flowsBlock(locale: ContentLocale, f: LinkCard['flows']): string {
  const { num, o } = chartOptions(locale);
  const total = FLOWS.flat().reduce((a, n) => a + n, 0);
  const rows = FLOWS.flatMap((row, s) => row.map((n, d) => ({ source: f.sources[s]!, to: f.to[d]!, n })));
  const { nodes, links } = flowChart(rows, { source: (k) => k, destination: (k) => k, rest: '', display: (n) => `${num(n)} · ${Math.round((n / total) * 100)}%` });
  // A screen reader gets every flow as text, as in the app (ui/report.ts).
  const desc = links.map((l) => `${nodes.find((x) => x.id === l.from)!.label} → ${nodes.find((x) => x.id === l.to)!.label}: ${l.display}`).join('; ');
  // The library names its title by a hash of the chart; both themes' copies are in the page.
  const chart = themed('demo__chart', (theme) => Sankey.sankey(nodes, links, { ...o(theme), title: f.title, desc }).replace(/\bcx-([0-9a-z]{12,})/gu, `cx-$1-${theme}`));
  return `<section class="home-section narrow-section">
  <h2>${escapeHtml(f.h)}</h2>
  <p>${escapeHtml(f.p)}</p>
  <figure class="demo flows-demo">${chart}</figure>
  <p class="demo__note">${escapeHtml(f.note)}</p>
</section>
`;
}

const GENERATORS: Record<Locale, ProductText & { flow: [string, string][] }> = {
  en: {
    title: 'Visit counter and links API for site generators — clx',
    description: 'Add a site through the API, embed a counter with no shared footprint at build time and read the totals back. clx runs in your customers’ Cloudflare accounts.',
    h1: 'Analytics and short links for the sites you generate',
    lead: 'A site generator adds a site through the API, puts its counter into the pages it builds and reads the totals back. Each counter runs in the customer’s own Cloudflare account.',
    start: 'Start free',
    flow: [
      ['Your generator', 'adds the site and gets its snippet'],
      ['clx API', 'installs the route in the customer’s account'],
      ['The built pages', 'count their visits on the customer’s domain'],
    ],
    sections: [
      {
        h: 'No shared footprint',
        p: 'Every site gets its own path, file names and snippet code, generated from a random seed, and no third-party host appears: no signature in the page, the URLs or the answers is shared by clx sites or names clx. What stays visible, plainly: a same-origin POST on each page view, answered with an empty 204, and the browser’s own API names. That is a site on Cloudflare; a site counted from elsewhere (Pro) posts to a host of the customer’s zone, which every site counted on that host shares.',
      },
      {
        h: 'Made for build pipelines',
        p: 'Every write takes an idempotency key: a write that went through, sent again with the same key within 24 hours, does not make its change twice. A key gets only the scopes it needs — a pipeline needs sites and reports.',
      },
      {
        h: 'Many customers, one integration',
        p: 'Pro covers 50 Cloudflare accounts, 500 sites and 10,000 links with five keys; a key can be limited to some accounts and client IPs, so one customer’s key cannot reach another’s.',
      },
      {
        h: 'Works with Cloudflare Pages',
        p: 'The counter’s route sits on the site’s own host, beside a Pages site, and passes everything else through. The account’s use is measured daily, and the API tells you when a customer should move to Workers Paid.',
      },
    ],
    setup: {
      h: 'Three steps in a build',
      p: 'Once the customer’s Cloudflare account is connected: add the site once, embed its snippet in every page, read the report when you need it. The full contract is in the API reference.',
      code: '# 1. add the site (scope: sites)\ncurl https://clx.cx/v1/sites \\\n  -H "Authorization: Bearer clx_…" \\\n  -H "Idempotency-Key: build-42-example.com" \\\n  -H "Content-Type: application/json" \\\n  -d \'{"account_id":"…","host":"example.com"}\'\n# → 202 { "site": { "id": "…", "snippet": { "inline": "<script>…</script>", … } } }\n\n# 2. put snippet.inline into the <head> of every page you build\n\n# 3. read the totals (scope: reports)\ncurl "https://clx.cx/v1/sites/{id}/report?period=7d" -H "Authorization: Bearer clx_…"',
    },
    faq: {
      h: 'Questions',
      items: [
        ['Do my customers need their own Cloudflare accounts?', 'Yes: a counter runs in the account the site is served from — or, for a site hosted elsewhere (Pro), the account of its collector host. A customer connects it once with a bootstrap token, by hand or through your integration.'],
        ['Can footprint scanners or ad blockers spot clx?', 'No signature in the page, the URLs or the answers is shared by clx sites or names clx, beyond the browser’s own API names. Someone watching can still see the behaviour — a same-origin POST answered with an empty 204, or, on a site hosted elsewhere, a POST to the collector host.'],
        ['Is there an SDK?', 'No: the API is plain HTTP with an OpenAPI contract, and AI agents have a walkthrough of their own.'],
        ['What does it cost?', 'Pro is $9 per 30 days, paid from a prepaid balance by the day; the free plan has one key, one Cloudflare account and 10 sites. Workers Paid is never required.'],
      ],
    },
    faqKey: 'generators',
    more: [['Pricing', '/pricing'], ['How it works', '/how-it-works'], ['Open source', '/open-source']],
    final: 'Give every site you build its own counter',
  },
  ru: {
    title: 'API счётчика и ссылок для генераторов сайтов — clx',
    description: 'Добавьте сайт через API, вставьте при сборке счётчик без общего следа и читайте итоги. clx работает в аккаунтах Cloudflare ваших клиентов. Открытый API.',
    h1: 'Статистика и короткие ссылки для сайтов, которые вы генерируете',
    lead: 'Генератор сайтов добавляет сайт через API, вставляет его счётчик в собираемые страницы и читает итоги. Каждый счётчик работает в собственном аккаунте Cloudflare клиента.',
    start: 'Начать бесплатно',
    flow: [
      ['Ваш генератор', 'добавляет сайт и получает сниппет'],
      ['API clx', 'ставит маршрут в аккаунт клиента'],
      ['Собранные страницы', 'считают посещения на домене клиента'],
    ],
    sections: [
      {
        h: 'Без общего следа',
        p: 'У каждого сайта свой путь, свои имена файлов и свой код сниппета — из случайного зерна, и нет чужого хоста: ни в странице, ни в адресах, ни в ответах нет сигнатуры, общей для сайтов clx или похожей на clx. Что остаётся видно, честно: POST на свой же сайт при каждом просмотре с пустым ответом 204 и имена API самого браузера. Это про сайт на Cloudflare; сайт на другом хостинге (Pro) шлёт POST на хост зоны клиента — общий для всех сайтов, которые на нём считаются.',
      },
      {
        h: 'Для конвейеров сборки',
        p: 'Каждая запись идёт с ключом идемпотентности: прошедшая запись, повторённая с тем же ключом в течение суток, не вносит изменение второй раз. Ключу даются только нужные права — конвейеру хватает сайтов и отчётов.',
      },
      {
        h: 'Много клиентов, одна интеграция',
        p: 'Pro — 50 аккаунтов Cloudflare, 500 сайтов и 10 000 ссылок, пять ключей; ключ можно ограничить аккаунтами и IP клиента, чтобы ключ одного клиента не дотянулся до другого.',
      },
      {
        h: 'Работает с Cloudflare Pages',
        p: 'Маршрут счётчика стоит на хосте самого сайта, рядом с сайтом на Pages, и пропускает всё остальное. Расход аккаунта измеряется ежедневно, и API подскажет, когда клиенту пора на Workers Paid.',
      },
    ],
    setup: {
      h: 'Три шага в сборке',
      p: 'Когда аккаунт Cloudflare клиента подключён: добавьте сайт один раз, вставьте его сниппет в каждую страницу, читайте отчёт, когда нужно. Весь контракт — в справочнике API.',
      code: '# 1. добавить сайт (права: sites)\ncurl https://clx.cx/v1/sites \\\n  -H "Authorization: Bearer clx_…" \\\n  -H "Idempotency-Key: build-42-example.com" \\\n  -H "Content-Type: application/json" \\\n  -d \'{"account_id":"…","host":"example.com"}\'\n# → 202 { "site": { "id": "…", "snippet": { "inline": "<script>…</script>", … } } }\n\n# 2. вставить snippet.inline в <head> каждой собранной страницы\n\n# 3. прочитать итоги (права: reports)\ncurl "https://clx.cx/v1/sites/{id}/report?period=7d" -H "Authorization: Bearer clx_…"',
    },
    faq: {
      h: 'Вопросы',
      items: [
        ['Нужны ли клиентам свои аккаунты Cloudflare?', 'Да: счётчик работает в том аккаунте, где обслуживается сайт, а у сайта на другом хостинге (Pro) — в аккаунте его хоста-сборщика. Клиент подключает его один раз bootstrap-токеном — сам или через вашу интеграцию.'],
        ['Найдут ли clx сканеры футпринтов или блокировщики рекламы?', 'В странице, адресах и ответах нет сигнатуры, общей для сайтов clx или похожей на clx, кроме имён API самого браузера. Наблюдатель всё же может заметить поведение — POST на свой сайт с пустым ответом 204, а у сайта на другом хостинге — POST на хост-сборщик.'],
        ['Есть ли SDK?', 'Нет: API — обычный HTTP с контрактом OpenAPI, а для ИИ-агентов есть отдельная пошаговая инструкция.'],
        ['Сколько это стоит?', 'Pro — $9 за 30 дней, с предоплаченного баланса по дням; на бесплатном тарифе — один ключ, один аккаунт Cloudflare и 10 сайтов. Workers Paid не нужен.'],
      ],
    },
    faqKey: 'generators',
    more: [['Тарифы', '/pricing'], ['Как это работает', '/how-it-works'], ['Открытый код', '/open-source']],
    final: 'Дайте каждому собранному сайту свой счётчик',
  },
};

export interface PricingText extends ProductText {
  plans: { name: string; price: string; points: string[] }[];
  note: string;
}

const PRICING: Record<Locale, PricingText> = {
  en: {
    title: 'clx pricing — a free plan, and Pro for $9 per 30 days',
    description: 'clx is free for one Cloudflare account, 10 sites and 200 links. Pro is $9 per 30 days: 500 sites, sites not on Cloudflare too, 10,000 links.',
    h1: 'A free plan, and Pro for $9 per 30 days',
    lead: 'The worker runs in your Cloudflare account, on its quotas, so clx never charges for traffic. The plans differ in their limits, and Pro also counts sites that are not on Cloudflare.',
    start: 'Start free',
    plans: [
      { name: 'Free', price: '$0', points: ['1 Cloudflare account', '10 sites', '200 links, 10 rules each', '1 API key'] },
      { name: 'Pro', price: '$9 per 30 days', points: ['50 Cloudflare accounts', '500 sites, including sites not on Cloudflare', '10,000 links, 10 rules each', '5 API keys, limited by account and IP'] },
    ],
    note: 'Pro is paid from a prepaid balance: $0.30 a day, charged day by day while it is on. No card and no subscription.',
    sections: [
      {
        h: 'How Pro is paid',
        p: 'Top up the balance on the app’s Balance page with USDT (TRON, BNB Smart Chain, Ethereum) or USDC (Ethereum), $9 to $1,000, or with 750 or 2,500 Telegram Stars in the bot (/pay). Switching Pro on takes the first day; then each next day (UTC) is charged in its turn. Switched off, Pro ends after the day already paid, and the rest stays on the balance.',
      },
      {
        h: 'If the balance runs out',
        p: 'Pro keeps working for 3 more days, and clx tells you by e-mail and in Telegram. Without a top-up the account returns to the free plan: what is beyond its limits is paused — not counted, not deleted — and works again once Pro is on.',
      },
      {
        h: 'Refunds',
        p: 'Money not spent can be asked back from the Balance page within 90 days of the top-up that brought it: crypto less the network fee, to an address you give; Stars whole, back to Telegram. The details are in the terms.',
      },
      {
        h: 'What Cloudflare gives for free',
        p: 'Workers Free allows 100,000 requests and 100,000 D1 writes a day per account, shared by all its workers. For a typical account that is about 11,000 counted events a day at worst, usually several times that.',
      },
      {
        h: 'When to move to Workers Paid',
        p: 'clx measures the account’s use once a day, forecasts it and warns you before a quota runs out. clx itself never requires Workers Paid.',
      },
      {
        h: 'If a quota runs out',
        p: 'Out of worker requests (100,000 a day), the counter’s path answers with an error and short links stop working; your pages themselves are not affected. Out of D1 writes, the counter stops counting and links keep redirecting. Out of D1 reads (5 million a day), links answer “try again later” (503). Each lasts until the quota resets.',
      },
    ],
    faq: {
      h: 'Questions',
      items: [
        ['Do I need a card?', 'No: signing up and the free plan need none, and Pro is paid in crypto or Telegram Stars.'],
        ['What does Pro add besides limits?', 'Sites that are not on Cloudflare: their visits go to a host of a zone in your Cloudflare account and are counted by the same worker there. The free plan counts only sites served by Cloudflare.'],
        ['Does clx charge for traffic?', 'No: your visits and clicks go through your own Cloudflare account and its quotas, not through clx.cx.'],
        ['Does Pro keep my visitors’ data on clx.cx?', 'No: on either plan the details stay in the D1 database in your Cloudflare account, and clx.cx keeps your settings and the totals. Pro pays for what clx.cx manages: more accounts, sites, links and keys, and sites not on Cloudflare.'],
        ['What counts towards the limits?', 'Connected Cloudflare accounts, sites, links and API keys; visits and clicks are limited only by your Cloudflare quotas.'],
        ['Is there a partner program?', 'Every account has a partner link on the app’s Partners page: 30% of every top-up by the people who sign up through it, for as long as they pay. After 30 days you can move it to your balance or ask for a payout in USDT (TRON), from $20.'],
      ],
    },
    faqKey: 'pricing',
    more: [['For site generators', '/for-site-generators'], ['How it works', '/how-it-works']],
    final: 'Start on the free plan',
  },
  ru: {
    title: 'Тарифы clx — бесплатный и Pro за $9 в 30 дней',
    description: 'clx бесплатен для одного аккаунта Cloudflare, 10 сайтов и 200 ссылок. Pro — $9 за 30 дней: 500 сайтов, в том числе не на Cloudflare, 10 000 ссылок.',
    h1: 'Бесплатный тариф и Pro за $9 в 30 дней',
    lead: 'Воркер работает в вашем аккаунте Cloudflare, в его квотах, поэтому clx никогда не берёт денег за трафик. Тарифы различаются лимитами, а Pro считает ещё и сайты не на Cloudflare.',
    start: 'Начать бесплатно',
    plans: [
      { name: 'Free', price: 'Бесплатно', points: ['1 аккаунт Cloudflare', '10 сайтов', '200 ссылок, по 10 правил', '1 ключ API'] },
      { name: 'Pro', price: '$9 за 30 дней', points: ['50 аккаунтов Cloudflare', '500 сайтов, в том числе не на Cloudflare', '10 000 ссылок, по 10 правил', '5 ключей API с ограничением по аккаунтам и IP'] },
    ],
    note: 'Pro оплачивается с предоплаченного баланса: $0,30 в день, списывается по дням, пока включён. Без карты и без подписки.',
    sections: [
      {
        h: 'Как платить за Pro',
        p: 'Пополните баланс на странице «Баланс» в кабинете — USDT (TRON, BNB Smart Chain, Ethereum) или USDC (Ethereum), от $9 до $1000, — или звёздами Telegram в боте (/pay): 750 или 2500. При включении Pro списывается первый день, дальше по очереди — каждый следующий день (по UTC). Выключенный Pro заканчивается после уже оплаченного дня, остаток остаётся на балансе.',
      },
      {
        h: 'Если баланс кончился',
        p: 'Pro работает ещё 3 дня, а clx пишет на почту и в Telegram. Без пополнения аккаунт вернётся на бесплатный тариф: что сверх его лимитов, встанет на паузу — не считается, но и не удаляется — и заработает снова, когда Pro включат.',
      },
      {
        h: 'Возвраты',
        p: 'Неизрасходованные деньги можно запросить назад со страницы «Баланс» в течение 90 дней после пополнения, которое их принесло: крипту — за вычетом комиссии сети, на указанный вами адрес; звёзды — целиком, обратно в Telegram. Подробно — в условиях.',
      },
      {
        h: 'Что Cloudflare даёт бесплатно',
        p: 'Workers Free даёт аккаунту 100 000 запросов и 100 000 записей D1 в сутки — на все его воркеры. Типичному аккаунту это ~11 000 учтённых событий в сутки в худшем случае, обычно в несколько раз больше.',
      },
      {
        h: 'Когда переходить на Workers Paid',
        p: 'clx раз в сутки измеряет расход аккаунта, строит прогноз и предупреждает, пока квота не кончилась. Сам clx Workers Paid не требует никогда.',
      },
      {
        h: 'Если квота кончилась',
        p: 'Кончились запросы к воркерам (100 000 в сутки) — путь счётчика отвечает ошибкой, а короткие ссылки перестают работать; сами страницы сайта не затронуты. Кончились записи D1 — счётчик перестаёт считать, ссылки переадресуют. Кончились чтения D1 (5 млн в сутки) — ссылки отвечают «попробуйте позже» (503). Всё это — до сброса квоты.',
      },
    ],
    faq: {
      h: 'Вопросы',
      items: [
        ['Нужна ли карта?', 'Нет: для регистрации и бесплатного тарифа она не нужна, а Pro оплачивается криптой или звёздами Telegram.'],
        ['Что даёт Pro, кроме лимитов?', 'Сайты не на Cloudflare: их посещения идут на хост зоны в вашем аккаунте Cloudflare, и считает их тот же воркер. Бесплатный тариф считает только сайты, которые обслуживает Cloudflare.'],
        ['Берёт ли clx деньги за трафик?', 'Нет: посещения и клики идут через ваш аккаунт Cloudflare и его квоты, а не через clx.cx.'],
        ['Хранит ли Pro данные о посетителях на clx.cx?', 'Нет: на любом тарифе подробности остаются в базе D1 в вашем аккаунте Cloudflare, а на clx.cx — ваши настройки и итоги. Pro оплачивает то, чем управляет clx.cx: больше аккаунтов, сайтов, ссылок и ключей и сайты не на Cloudflare.'],
        ['Что входит в лимиты?', 'Подключённые аккаунты Cloudflare, сайты, ссылки и ключи API; посещения и клики ограничены только квотами вашего Cloudflare.'],
        ['Есть ли партнёрская программа?', 'У каждого аккаунта есть партнёрская ссылка на странице «Партнёрам» в кабинете: 30% с каждого пополнения тех, кто зарегистрировался по ней, пока они платят. Через 30 дней их можно перевести на свой баланс или запросить выплату в USDT (TRON) от $20.'],
      ],
    },
    faqKey: 'pricing',
    more: [['Для генераторов сайтов', '/for-site-generators'], ['Как это работает', '/how-it-works']],
    final: 'Начните с бесплатного тарифа',
  },
};

/** /how-it-works: the path of a visit and of a click, and what clx creates, keeps and removes (§2–§4). */
const HOW: Record<Locale, ProductText & { flow: [string, string][] }> = {
  en: {
    title: 'How clx works: a worker in your Cloudflare account — clx',
    description: 'clx installs one worker and one D1 database in your Cloudflare account, on a token with only the rights it needs. What runs where, what is kept, how to leave.',
    h1: 'How clx works',
    lead: 'clx puts one worker into your Cloudflare account. It counts visits and serves short links on your own domains, keeps the details in your D1 database and sends clx.cx only the totals.',
    start: 'Start free',
    steps: ['Connect Cloudflare', 'Add a site or a link host', 'Read the report'],
    flow: [
      ['A visitor', 'opens a page of your site or a short link on your domain'],
      ['clx-edge, in your account', 'counts the view or redirects the click, writes the details to your D1'],
      ['clx.cx', 'gets the totals every hour and reads your D1 when you open a report'],
    ],
    sections: [
      {
        h: 'A token with only the rights it needs',
        p: 'You make a bootstrap token in your Cloudflare account with two rights, Account API Tokens — Edit and Account Settings — Read, valid until tomorrow. clx turns it into a working token for that one account, valid for a year, and deletes the bootstrap token — or tells you to revoke it, if Cloudflare would not let it. You can paste your Global API Key with its login’s e-mail instead: clx makes the working token with it while connecting and does not keep the key — though the bootstrap token is the safer way. The working token is stored encrypted and holds only these rights:',
        points: ['Workers scripts and routes: install the worker and its routes', 'D1: the worker’s database', 'Zone read: which domains you can pick', 'Account settings and analytics read: the account’s name, and a warning before a quota runs out'],
        link: ['Making the token, step by step', '/getting-started'],
      },
      {
        h: 'What clx creates, and only that',
        p: 'One worker and one database, both named clx-edge, and a route for each site and a custom domain for each link host. clx records what it made. If a clx-edge it did not make is already there, it stops and touches nothing; before replacing or removing the worker, it checks that the code there is one it released.',
      },
      {
        h: 'Where your data lives',
        p: 'The details — pages, sources, countries, devices, browsers, systems — stay in the D1 database in your account: by hour for 31 days, by day for 400. clx.cx keeps your settings and the totals. A visitor is counted by a hash of a daily salt; the hash and the salt are deleted when the day closes and never leave your account.',
      },
      {
        h: 'Updates, and how to leave',
        p: 'clx updates the worker with one checked release for every account, migrating its database first. Disconnecting removes the worker, the database and the routes and lists anything it could not; the working token you revoke in Cloudflare from the link clx gives, and the totals on clx.cx are deleted after 30 days, or at once. Revoking the token alone stops clx from changing anything; deleting clx-edge yourself stops the counting and the links at once.',
      },
    ],
    more: [['How to start', '/getting-started'], ['Open source', '/open-source'], ['Pricing', '/pricing'], ['Questions', '/faq']],
    final: 'See it in your own Cloudflare account',
  },
  ru: {
    title: 'Как работает clx: воркер в вашем аккаунте Cloudflare — clx',
    description: 'clx ставит в ваш аккаунт Cloudflare один воркер и одну базу D1 — токеном только с нужными правами. Что где работает, что хранится и как отключиться.',
    h1: 'Как работает clx',
    lead: 'clx ставит в ваш аккаунт Cloudflare один воркер. Он считает посещения и обслуживает короткие ссылки на ваших доменах, хранит подробности в вашей базе D1, а на clx.cx отправляет только итоги.',
    start: 'Начать бесплатно',
    steps: ['Подключите Cloudflare', 'Добавьте сайт или хост ссылок', 'Смотрите отчёт'],
    flow: [
      ['Посетитель', 'открывает страницу вашего сайта или короткую ссылку на вашем домене'],
      ['clx-edge в вашем аккаунте', 'считает просмотр или переадресует клик, пишет подробности в вашу D1'],
      ['clx.cx', 'раз в час получает итоги и читает вашу D1, когда вы открываете отчёт'],
    ],
    sections: [
      {
        h: 'Токен только с нужными правами',
        p: 'Вы создаёте в своём аккаунте Cloudflare bootstrap-токен с двумя правами, Account API Tokens — Edit и Account Settings — Read, до завтра. clx делает из него рабочий токен для одного этого аккаунта на год и удаляет bootstrap-токен — или просит отозвать его вручную, если Cloudflare не дал. Вместо токена можно вставить Global API Key с почтой его входа: clx выпустит им рабочий токен, пока подключает аккаунт, и не сохранит ключ — но bootstrap-токен надёжнее. Рабочий токен хранится зашифрованным, и в нём только эти права:',
        points: ['Скрипты и маршруты Workers — поставить воркер и его маршруты', 'D1 — база воркера', 'Чтение зон — из каких доменов выбирать', 'Чтение настроек и аналитики аккаунта — его название и предупреждение, пока квота не кончилась'],
        link: ['Как создать токен, по шагам', '/getting-started'],
      },
      {
        h: 'clx создаёт только своё',
        p: 'Один воркер и одну базу, обе с именем clx-edge, маршрут для каждого сайта и собственный домен для каждого хоста ссылок. clx записывает, что создал. Если clx-edge, созданный не им, уже есть — он останавливается и ничего не трогает; прежде чем заменить или удалить воркер, проверяет, что там код его же выпуска.',
      },
      {
        h: 'Где лежат ваши данные',
        p: 'Подробности — страницы, источники, страны, устройства, браузеры, системы — остаются в базе D1 вашего аккаунта: по часам 31 день, по дням 400 дней. На clx.cx хранятся ваши настройки и итоги. Посетитель считается по хешу с суточной солью; хеш и соль удаляются, когда сутки закрываются, и не покидают ваш аккаунт.',
      },
      {
        h: 'Обновления и как уйти',
        p: 'clx обновляет воркер одним проверенным выпуском для всех аккаунтов, сначала обновляя схему его базы. Отключение удаляет воркер, базу и маршруты и перечисляет, что удалить не удалось; рабочий токен вы отзываете в Cloudflare по ссылке от clx, а итоги на clx.cx удаляются через 30 дней или сразу. Один отзыв токена не даёт clx ничего менять; удалите clx-edge сами — и подсчёт и ссылки остановятся сразу.',
      },
    ],
    more: [['Как начать работу', '/getting-started'], ['Открытый код', '/open-source'], ['Тарифы', '/pricing'], ['Вопросы', '/faq']],
    final: 'Посмотрите, как это работает, в своём аккаунте',
  },
};

/** /getting-started: sign up, connect Cloudflare, add a site or a link (ADR 0050). The token's steps
 *  are not repeated here — the app's connect page lists them (ui/i18n) — only the two rights and the
 *  expiry; the video shows them, once it has its YouTube id (site/videos.ts). */
/** Three screenshots of the token in Cloudflare: a heading and one caption each. */
export interface TokenShots {
  h: string;
  items: [string, string, string];
}

const START: Record<Locale, ProductText & { video: VideoText; shots: TokenShots }> = {
  en: {
    title: 'How to start with clx: connect Cloudflare — clx',
    description: 'Sign up free, connect your Cloudflare account with one short-lived token, then add your first site or short link: the whole path, step by step.',
    h1: 'How to start with clx',
    lead: 'Three steps and a few minutes: an account on clx.cx, your Cloudflare account connected with one short-lived token, and your first site or short link.',
    start: 'Start free',
    steps: ['Sign up', 'Connect Cloudflare', 'Add a site or a link'],
    sections: [
      {
        h: '1. Sign up',
        p: 'An email and a password, then the link clx e-mails you: an account connects once the address is confirmed. The free plan needs no card: one Cloudflare account, 10 sites, 200 links and an API key.',
      },
      {
        h: '2. Connect Cloudflare',
        p: 'In the app open Cloudflare accounts → Connect an account: the page lists every step and has a copy button for each name. In your Cloudflare account you make a token under Settings → Account API tokens and paste it with your Account ID. clx issues its own working token from it, deletes yours — or asks you to revoke it, if Cloudflare would not let it — and installs its worker. Or paste your Global API Key (My Profile → API Tokens) with the e-mail of its login instead: there is no token to make, and clx does not keep the key — the token is still the safer way. The token needs:',
        points: ['Account API Tokens — Edit', 'Account Settings — Read', 'Expiration: Custom, today to tomorrow'],
      },
      {
        h: '3. Add a site or a link',
        p: 'No need to wait for the worker’s first report. Add a site and put its one-line snippet into your pages, or pick a domain of yours for short links and make the first one, with its QR code. The report fills as visits come in.',
      },
    ],
    more: [['How it works', '/how-it-works'], ['Pricing', '/pricing'], ['Questions', '/faq']],
    final: 'Your own Cloudflare account, counting in minutes',
    video: { alt: 'Video: connecting a Cloudflare account to clx, step by step', note: 'Connecting Cloudflare, step by step · on YouTube, in English' },
    shots: {
      h: 'The token in Cloudflare, in three screens',
      items: [
        'Settings → Account API tokens, under Account settings → Create token → Start from scratch',
        'Account API Tokens — Edit and Account Settings — Read on the entire account; expiration today to tomorrow',
        'Review the token: only these two rights, then create it, copy it and paste it into clx with your Account ID',
      ],
    },
  },
  ru: {
    title: 'Как начать работу с clx: подключение Cloudflare — clx',
    description: 'Зарегистрируйтесь бесплатно, подключите аккаунт Cloudflare одним короткоживущим токеном и добавьте первый сайт или короткую ссылку — весь путь по шагам.',
    h1: 'Как начать работу с clx',
    lead: 'Три шага и несколько минут: аккаунт на clx.cx, ваш аккаунт Cloudflare, подключённый одним короткоживущим токеном, и первый сайт или короткая ссылка.',
    start: 'Начать бесплатно',
    steps: ['Регистрация', 'Подключите Cloudflare', 'Добавьте сайт или ссылку'],
    sections: [
      {
        h: '1. Регистрация',
        p: 'Почта и пароль, затем ссылка из письма clx: аккаунт Cloudflare подключается, когда адрес подтверждён. Бесплатному тарифу карта не нужна: один аккаунт Cloudflare, 10 сайтов, 200 ссылок и API-ключ.',
      },
      {
        h: '2. Подключите Cloudflare',
        p: 'В кабинете откройте «Аккаунты Cloudflare» → «Подключить аккаунт»: там перечислены все шаги, у каждого названия — кнопка копирования. В своём аккаунте Cloudflare вы создаёте токен в Settings → Account API tokens и вставляете его вместе с Account ID. clx выпускает из него свой рабочий токен, удаляет ваш — или просит отозвать его вручную, если Cloudflare не дал его удалить, — и ставит свой воркер. Или вставьте вместо токена Global API Key (My Profile → API Tokens) с почтой его входа: токен создавать не нужно, а clx не хранит ключ — но токен надёжнее. Токену нужны:',
        points: ['Account API Tokens — Edit', 'Account Settings — Read', 'Срок: Custom, в календаре сегодня и завтра'],
      },
      {
        h: '3. Добавьте сайт или ссылку',
        p: 'Ждать первого отчёта воркера не нужно. Добавьте сайт и вставьте его однострочный сниппет в страницы — или выберите свой домен для коротких ссылок и создайте первую, с QR-кодом. Отчёт наполняется по мере посещений.',
      },
    ],
    more: [['Как это работает', '/how-it-works'], ['Тарифы', '/pricing'], ['Вопросы', '/faq']],
    final: 'Ваш аккаунт Cloudflare начнёт считать через несколько минут',
    video: { alt: 'Видео: подключение аккаунта Cloudflare к clx по шагам', note: 'Подключение Cloudflare по шагам · на YouTube, на английском, с русскими субтитрами' },
    shots: {
      h: 'Токен в Cloudflare — три экрана',
      items: [
        'Settings → Account API tokens в разделе Account settings → Create token → Start from scratch',
        'Account API Tokens — Edit и Account Settings — Read на весь аккаунт; срок — сегодня и завтра',
        'Проверка токена: только эти два права; создайте его, скопируйте и вставьте в clx вместе с Account ID',
      ],
    },
  },
};

/** /open-source: the licence, the code that runs in a user's account, running one's own copy (§11). */
const OPEN: Record<Locale, ProductText> = {
  en: {
    title: 'Open-source analytics and link shortener, AGPL — clx',
    description: 'clx is open source under AGPL-3.0: the service, the worker it installs in your Cloudflare account and the site. Read what runs in your account, or run your own.',
    h1: 'clx is open source',
    lead: 'The service at clx.cx, the worker it installs into your Cloudflare account and this site are one public repository under AGPL-3.0. Read what runs in your account, or run a clx of your own.',
    start: 'Start free',
    sections: [
      {
        h: 'AGPL-3.0',
        p: 'You may read, change and run the code. If you offer a changed copy to others as a service, its users get its source too.',
      },
      {
        h: 'What runs in your account',
        p: 'The worker is built from the repository’s edge/ folder; the built bundle is committed with its sha256, and every release ever made is listed beside it. clx replaces or removes a worker in your account only when its code is one of those.',
      },
      {
        h: 'Your own clx',
        p: 'clx.cx itself is a Worker with a D1 database and a KV namespace: one Cloudflare account runs a copy of it, with the same app, API and worker for your users’ accounts.',
      },
      {
        h: 'The QR code library',
        p: 'The QR codes are drawn by @spintax/qr-svg, a separate library on npm under the MIT licence, with no dependencies of its own.',
      },
    ],
    setup: {
      h: 'Run your own copy',
      p: 'Node.js 22 and pnpm. The README has every step, the secrets included.',
      code: 'git clone https://github.com/investblog/clx && cd clx\npnpm install\nnode scripts/wrangler.mjs login\nnode scripts/wrangler.mjs d1 create clx\nnode scripts/wrangler.mjs kv namespace create SESSIONS\ncp wrangler.example.jsonc wrangler.jsonc   # your route, ids, HOOK_URL\nnode scripts/wrangler.mjs d1 migrations apply clx --remote\nnode scripts/secrets.mjs JWT_SECRET\nnode scripts/secrets.mjs MASTER_KEYS\npnpm run deploy\nnode scripts/user.mjs add you@example.com',
    },
    more: [['How it works', '/how-it-works'], ['For site generators', '/for-site-generators']],
    final: 'Or use clx.cx, free',
  },
  ru: {
    title: 'Открытый код clx: счётчик и сокращатель ссылок — clx',
    description: 'clx — открытый код под AGPL-3.0: сервис, воркер, который он ставит в ваш аккаунт Cloudflare, и сайт. Проверьте, что работает у вас, или запустите свой clx.',
    h1: 'Открытый код clx',
    lead: 'Сервис clx.cx, воркер, который он ставит в ваш аккаунт Cloudflare, и этот сайт — один публичный репозиторий под AGPL-3.0. Проверьте, что работает в вашем аккаунте, или запустите свой clx.',
    start: 'Начать бесплатно',
    sections: [
      {
        h: 'AGPL-3.0',
        p: 'Код можно читать, менять и запускать. Если вы даёте изменённую копию другим как сервис, её пользователи тоже получают исходный код.',
      },
      {
        h: 'Что работает в вашем аккаунте',
        p: 'Воркер собирается из папки edge/ репозитория; собранный бандл коммитится со своим sha256, а рядом — список всех когда-либо выпущенных. clx заменяет или удаляет воркер в вашем аккаунте, только если его код — один из них.',
      },
      {
        h: 'Свой clx',
        p: 'Сам clx.cx — это Worker с базой D1 и пространством KV: копию запускает один аккаунт Cloudflare, с тем же кабинетом, API и воркером для аккаунтов ваших пользователей.',
      },
      {
        h: 'Библиотека QR-кодов',
        p: 'QR-коды рисует @spintax/qr-svg — отдельная библиотека в npm под лицензией MIT, без собственных зависимостей.',
      },
    ],
    setup: {
      h: 'Запустить свою копию',
      p: 'Нужны Node.js 22 и pnpm. Все шаги, включая секреты, — в README.',
      code: 'git clone https://github.com/investblog/clx && cd clx\npnpm install\nnode scripts/wrangler.mjs login\nnode scripts/wrangler.mjs d1 create clx\nnode scripts/wrangler.mjs kv namespace create SESSIONS\ncp wrangler.example.jsonc wrangler.jsonc   # ваш маршрут, id, HOOK_URL\nnode scripts/wrangler.mjs d1 migrations apply clx --remote\nnode scripts/secrets.mjs JWT_SECRET\nnode scripts/secrets.mjs MASTER_KEYS\npnpm run deploy\nnode scripts/user.mjs add you@example.com',
    },
    more: [['Как это работает', '/how-it-works'], ['Для генераторов сайтов', '/for-site-generators']],
    final: 'Или пользуйтесь clx.cx бесплатно',
  },
};

/** Who does what in a site generator's build: three boxes in a row. */
function flow(steps: [string, string][]): string {
  // The steps are read out; only the arrows between them are hidden.
  return `<figure class="flow">${steps.map(([h, p]) => `<div class="flow__step"><p class="flow__h">${escapeHtml(h)}</p><p>${escapeHtml(p)}</p></div>`).join('<span class="flow__arrow" aria-hidden="true">→</span>')}</figure>`;
}

function plansBlock(t: PricingText): string {
  return `<div class="plans">${t.plans.map((p) => `<div class="card plan"><h2 class="h3">${escapeHtml(p.name)}</h2><p class="plan__price">${escapeHtml(p.price)}</p><ul class="ticks">${p.points.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul></div>`).join('')}</div>
<p class="demo__note">${escapeHtml(t.note)}</p>`;
}

/** The 301.st step flow (ui/css/components.css): numbered pills with arrows between them. A list, so
 *  a screen reader hears steps; the arrows are hidden from it. */
function stepFlow(steps: string[] | undefined): string {
  if (!steps?.length) return '';
  const items = steps.map((s, i) => `<li class="step-pill"><span class="step-number">${i + 1}</span><span class="step-text">${escapeHtml(s)}</span></li>`);
  return `  <ol class="step-flow hero__steps">${items.join('<li class="step-separator" aria-hidden="true">→</li>')}</ol>\n`;
}

function page(locale: ContentLocale, t: ProductText, illustration: string, after = ''): { title: string; description: string; body: string } {
  // Sign-up is in the site's languages: a marketing language's page leads to the English one.
  const start = `<a class="btn btn--primary btn--lg" href="${authPathFor(siteLocaleOf(locale), 'register')}">${escapeHtml(t.start)}</a>`;
  const features = t.sections.length === 3 ? 'features features--3' : 'features';
  const setup = t.setup
    ? `<section class="home-section home-api">
  <div>
    <h2>${escapeHtml(t.setup.h)}</h2>
    <p>${escapeHtml(t.setup.p)}</p>
  </div>
  <pre class="code"><code>${escapeHtml(t.setup.code)}</code></pre>
</section>
`
    : '';
  const faq = t.faq
    ? `<section class="home-section">
  <h2>${escapeHtml(t.faq.h)}</h2>
  <div class="faq">${t.faq.items.map(([q, a]) => `<details><summary>${escapeHtml(q)}</summary><p>${escapeHtml(a)}</p></details>`).join('')}</div>
  ${seeAlso(t.faqKey ? [[STRINGS[locale].home.faq.more, `/faq#${t.faqKey}`]] : [], locale)}
</section>
`
    : '';
  const demo = illustration ? `<section class="home-demo">\n${illustration}\n</section>\n` : '';
  const body = `<section class="hero hero--home">
  <h1>${escapeHtml(t.h1)}</h1>
  <p class="lead">${escapeHtml(t.lead)}</p>
  <p class="actions">${start}</p>
${stepFlow(t.steps)}</section>
${demo}<section class="home-section">
  <div class="${features}">${t.sections.map((x) => `<div class="card feature"><h2 class="h3">${escapeHtml(x.h)}</h2><p>${escapeHtml(x.p)}</p>${x.points ? `<ul class="ticks">${x.points.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}</ul>` : ''}${x.link ? seeAlso([x.link], locale) : ''}</div>`).join('')}</div>
  ${seeAlso(t.more ?? [], locale)}
</section>
${after}${setup}${faq}${finalBlock(locale, t.final, t.start)}`;
  return { title: t.title, description: t.description, body };
}

// The pages in every language: English and Russian above, a marketing language from its folder (ADR 0047).
export const PRODUCTS = {
  analytics: byLocale(ANALYTICS, (t) => t.products.analytics),
  links: byLocale(LINKS, (t) => t.products.links),
  generators: byLocale(GENERATORS, (t) => t.products.generators),
  pricing: byLocale(PRICING, (t) => t.products.pricing),
  how: byLocale(HOW, (t) => t.products.how),
  open: byLocale(OPEN, (t) => t.products.open),
  start: byLocale(START, (t) => t.products.start),
};

export const analyticsPage = (locale: ContentLocale) => page(locale, PRODUCTS.analytics[locale], demoReport(locale, 'pages'), `<section class="home-section">${realReport(locale)}</section>\n`);
export const linksPage = (locale: ContentLocale) => page(locale, PRODUCTS.links[locale], linkCard(locale, PRODUCTS.links[locale].card), flowsBlock(locale, PRODUCTS.links[locale].card.flows));
export const generatorsPage = (locale: ContentLocale) => page(locale, PRODUCTS.generators[locale], flow(PRODUCTS.generators[locale].flow));
export const pricingPage = (locale: ContentLocale) => page(locale, PRODUCTS.pricing[locale], plansBlock(PRODUCTS.pricing[locale]));
export const howPage = (locale: ContentLocale) => page(locale, PRODUCTS.how[locale], flow(PRODUCTS.how[locale].flow));
export const openSourcePage = (locale: ContentLocale) => page(locale, PRODUCTS.open[locale], '');
export const startPage = (locale: ContentLocale) => page(locale, PRODUCTS.start[locale], videoLink(VIDEOS.connect, PRODUCTS.start[locale].video, 'video--hero'), tokenShots(PRODUCTS.start[locale].shots));

/** The token in Cloudflare, three stills of the connect video (public/shots/, made from its stills 13.12).
 *  The caption says all a still shows, so the image's alt is empty: a screen reader reads it once. */
const TOKEN_SHOTS = ['/shots/token-1-create.webp', '/shots/token-2-rights.webp', '/shots/token-3-review.webp'] as const;
function tokenShots(t: TokenShots): string {
  const shots = TOKEN_SHOTS.map((src, i) => `<figure class="shot"><img src="${src}" width="1280" height="640" alt="" loading="lazy" decoding="async" /><figcaption class="shot__note">${i + 1}. ${escapeHtml(t.items[i]!)}</figcaption></figure>`);
  return `<section class="home-section">
  <h2>${escapeHtml(t.h)}</h2>
  <div class="shots">${shots.join('')}</div>
</section>
`;
}

/** The questions of each page, for /faq (site/faq.ts): one source, so a page and /faq cannot differ. */
export const pageQuestions = (locale: ContentLocale) => ({
  analytics: PRODUCTS.analytics[locale].faq!.items,
  links: PRODUCTS.links[locale].faq!.items,
  generators: PRODUCTS.generators[locale].faq!.items,
  pricing: PRODUCTS.pricing[locale].faq!.items,
});

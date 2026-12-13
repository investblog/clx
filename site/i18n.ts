// The site's words, one object per language with the same shape: a key missing in one language
// fails `tsc`, never falls back to English silently. The app's words live in ui/ (part 3 of the
// product plan moves them into dictionaries too).
import { byLocale } from './lang/index.ts';
import { isContentLocale, type ContentLocale, type PageLocale } from './pages.ts';
import { QR_TEXT } from './qr-i18n/index.ts';
import type { Chrome } from './qr-text.ts';

export interface Strings {
  /** `<title>` suffix and the brand's accessible name. */
  brand: string;
  signIn: string;
  /** The same link once this browser has signed in to the app. */
  dashboard: string;
  theme: string;
  /** The language switch's name, before the current language. */
  language: string;
  /** The tooltip of the EN mark on a menu link that leads to a page this language lacks. */
  inEnglish: string;
  home: {
    title: string;
    description: string;
    h1: string;
    lead: string;
    start: string;
    source: string;
    /** On the Russian host (ADR 0030): the bot first, then the sign-in on clx.cx. */
    bot: string;
    signIn: string;
    note: string;
    how: { h2: string; steps: [string, string][]; more: string };
    tools: { h2: string; items: { h: string; p: string; points: string[]; link: [string, string] }[] };
    why: { h2: string; items: [string, string][]; links: [string, string][] };
    api: { h2: string; p: string; agents: string; reference: string; generators: string };
    plans: { h2: string; items: { name: string; price: string; points: string[] }[]; note: string; more: string };
    faq: { h2: string; items: [string, string][]; more: string };
    final: string;
  };
  /** The example report (site/demo.ts). */
  demo: {
    period: string;
    tiles: [string, string, string, string];
    views: string;
    visitors: string;
    sourcesTitle: string;
    sources: [string, string, string, string, string];
    devicesTitle: string;
    devices: [string, string];
    pagesTitle: string;
    pages: [string, string, string, string, string];
    countriesTitle: string;
    countries: [string, string, string, string, string];
    note: string;
    /** A real report's screenshot on /analytics (site/demo.ts `realReport`); `link` leads there from the note. */
    real: { link: string; alt: string; caption: string };
  };
  /** The header's menu: a page's `nav` key → its name; `menu` names the phone's menu button. */
  nav: { analytics: string; links: string; generators: string; pricing: string; faq: string; menu: string };
  notFound: { title: string; text: string; back: string };
  foot: { start: string; how: string; openSource: string; qr: string; ext: string; company: string; agents: string; api: string; privacy: string; terms: string; source: string; contact: string };
}

const en: Strings = {
  brand: 'clx',
  signIn: 'Sign in',
  dashboard: 'Dashboard',
  theme: 'Switch theme',
  language: 'Language',
  inEnglish: 'In English',
  home: {
    title: 'clx — cookieless analytics and short links on Cloudflare',
    description: 'A visit counter without cookies and short links with QR codes that run in your own Cloudflare account. Free, open source, with an API for site generators.',
    h1: 'Analytics and short links that live in your Cloudflare account',
    lead: 'clx installs a small worker and a D1 database in your Cloudflare account. Your sites count their visits there, your short links redirect from there, and clx.cx keeps only the totals.',
    start: 'Start free',
    source: 'Source code',
    bot: 'Open the Telegram bot',
    signIn: 'Sign in on clx.cx',
    note: 'Free plan, no card. Open source under AGPL-3.0.',
    how: {
      h2: 'How it works',
      more: 'How clx works, in detail',
      steps: [
        ['Connect Cloudflare', 'Paste a one-time bootstrap token. clx issues its own working token from it, then deletes the bootstrap token — or tells you to, if Cloudflare would not let it.'],
        ['clx installs its worker', 'A worker and a D1 database appear in your account and run on your quotas — the free ones are enough for most sites.'],
        ['Add a site or a link', 'Put a one-line snippet on your site, or make a short link on your own domain with a QR code and rules.'],
      ],
    },
    tools: {
      h2: 'Two tools, one worker',
      items: [
        {
          h: 'Visit counter',
          link: ['Cookieless website analytics', '/analytics'],
          p: 'Views and visitors of every site: by hour today, by day for 7 and 30 days; daily totals are kept for 400 days.',
          points: ['No cookies, no third-party address in your pages', 'Pages, sources, countries, devices, browsers, systems', 'Bots counted apart: search engines, AI crawlers, monitoring'],
        },
        {
          h: 'Short links',
          link: ['Short links on your own domain', '/short-links'],
          p: 'Links on a domain of yours, served by the worker in your account.',
          points: ['A QR code for every link, as SVG', 'Rules by country and device', 'Clicks by source, country and device'],
        },
      ],
    },
    why: {
      h2: 'Why clx',
      links: [['Where your data lives', '/how-it-works'], ['No shared footprint, in detail', '/for-site-generators'], ['Open source', '/open-source'], ['clx and 301.st', '/vs-301']],
      items: [
        ['Your data stays with you', 'Visits, clicks and their breakdowns live in a D1 database in your Cloudflare account. clx.cx stores only totals by hour and by day.'],
        ['No shared footprint across your sites', 'Every site gets its own path, script and collector names and snippet code, generated from a random seed. The counter loads from your own domain and reports to it, with no cookie and no third-party host: nothing in the pages ties your sites to each other or to clx. A site not on Cloudflare (Pro) reports to a host of your own zone instead, and its pages name that host.'],
        ['Cloudflare’s free plan is often enough', 'Workers Free allows 100,000 requests and 100,000 D1 writes a day per account, shared with your other workers: for a typical account about 11,000 counted events a day at worst, usually several times that. clx warns you when the account nears its quota.'],
        ['Open source', 'The worker, clx.cx and these pages are open under AGPL-3.0: read what runs in your account.'],
      ],
    },
    api: {
      h2: 'Made for site generators and agents',
      p: 'Everything the app does is an API call. A site generator adds a site and puts the snippet into the page it builds; an AI agent sets clx up for a person from one page of docs.',
      agents: 'Docs for AI agents',
      reference: 'API reference',
      generators: 'For site generators',
    },
    plans: {
      h2: 'Plans',
      items: [
        { name: 'Free', price: '$0', points: ['1 Cloudflare account', '10 sites, 200 links', '1 API key'] },
        { name: 'Pro', price: '$9 per 30 days', points: ['50 Cloudflare accounts', '500 sites, including sites not on Cloudflare', '10,000 links, 5 API keys'] },
      ],
      note: 'Pro is paid from a prepaid balance, by the day. Cloudflare’s Workers Paid plan is never required on any plan.',
      more: 'Plans in detail',
    },
    faq: {
      h2: 'Questions',
      items: [
        ['Do I need a Cloudflare account?', 'Yes, with a domain of yours on it: clx.cx carries none of your traffic. clx counts sites served by Cloudflare; on Pro, also sites hosted elsewhere, through a host of that domain. Short links need a domain there too.'],
        ['What does clx create in my account?', 'One worker, one D1 database, the routes of your sites and the custom domains of your link hosts, with a working token of its own. Disconnecting removes what clx created and lists anything it could not; the working token you revoke yourself in Cloudflare — clx gives you the link.'],
        ['Does it cost anything?', 'The free plan costs nothing and needs no card. Pro is $9 per 30 days from a balance you top up with crypto or Telegram Stars. Either way the worker runs on your Cloudflare quotas.'],
        ['Can I read the code?', 'All of it, on GitHub, under AGPL-3.0.'],
      ],
      more: 'All questions',
    },
    final: 'Count visits and shorten links — the details stay in your account',
  },
  demo: {
    period: 'Last 14 days',
    tiles: ['Visitors', 'Views', 'Per visitor', 'Bot share'],
    views: 'Views',
    visitors: 'Visitors',
    sourcesTitle: 'Sources',
    sources: ['Direct', 'google.com', 't.me', 'github.com', 'Other'],
    devicesTitle: 'Devices',
    devices: ['Phone', 'Computer'],
    pagesTitle: 'Pages',
    pages: ['/', '/pricing', '/blog/cloudflare-d1-limits', '/docs/install', 'Other'],
    countriesTitle: 'Countries',
    countries: ['United States', 'Germany', 'United Kingdom', 'Brazil', 'Other'],
    note: 'Example data, drawn by the same charts as the report in the app.',
    real: {
      link: 'A real report',
      alt: 'The clx report of otp.pink for 30 days: 94 visitors (the sum of daily uniques), 127 views, 1.4 views per visitor, 13% bots; a chart by day, then pages (the home page 81%), sources (direct 66%, google.com 25%) and countries (the United States 38%, Indonesia 31%)',
      caption: 'A real report: otp.pink, a small site, the 30 days to 13 December 2026.',
    },
  },
  nav: { analytics: 'Analytics', links: 'Short links', generators: 'For site generators', pricing: 'Pricing', faq: 'Questions', menu: 'Menu' },
  notFound: { title: 'Page not found', text: 'There is no such page on clx.cx.', back: 'To the home page' },
  foot: { start: 'How to start', how: 'How it works', openSource: 'Open source', qr: 'QR code generator', ext: 'Browser extension', company: '301.st', agents: 'For AI agents', api: 'API', privacy: 'Privacy', terms: 'Terms', source: 'Source code', contact: 'Contact' },
};

const ru: Strings = {
  brand: 'clx',
  signIn: 'Войти',
  dashboard: 'Кабинет',
  theme: 'Сменить тему',
  language: 'Язык',
  inEnglish: 'На английском',
  home: {
    title: 'clx — счётчик посещений и короткие ссылки на Cloudflare',
    description: 'Счётчик посещений без cookie и короткие ссылки с QR-кодами, которые работают в вашем аккаунте Cloudflare. Бесплатно, открытый код, API для генераторов сайтов.',
    h1: 'Статистика сайта и короткие ссылки в вашем аккаунте Cloudflare',
    lead: 'clx ставит в ваш аккаунт Cloudflare небольшой воркер и базу D1. Сайты считают посещения там же, короткие ссылки переадресуют оттуда же, а на clx.cx хранятся только итоги.',
    start: 'Начать бесплатно',
    source: 'Исходный код',
    bot: 'Открыть бота в Telegram',
    signIn: 'Войти на clx.cx',
    note: 'Бесплатный тариф, без карты. Открытый код под AGPL-3.0.',
    how: {
      h2: 'Как это работает',
      more: 'Подробнее о том, как работает clx',
      steps: [
        ['Подключите Cloudflare', 'Вставьте разовый bootstrap-токен. clx выпустит по нему свой рабочий токен, а bootstrap-токен удалит — или попросит удалить вас, если Cloudflare не даст.'],
        ['clx ставит свой воркер', 'В вашем аккаунте появляются воркер и база D1 и работают в ваших квотах — бесплатных хватает большинству сайтов.'],
        ['Добавьте сайт или ссылку', 'Поставьте на сайт сниппет в одну строку или сделайте короткую ссылку на своём домене — с QR-кодом и правилами.'],
      ],
    },
    tools: {
      h2: 'Два инструмента, один воркер',
      items: [
        {
          h: 'Счётчик посещений',
          link: ['Статистика сайта без cookie', '/analytics'],
          p: 'Просмотры и посетители каждого сайта: по часам за сегодня, по дням за 7 и 30 дней; итоги по дням хранятся 400 дней.',
          points: ['Без cookie и без чужих адресов на ваших страницах', 'Страницы, источники, страны, устройства, браузеры, системы', 'Боты отдельно: поисковики, ИИ-краулеры, мониторинг'],
        },
        {
          h: 'Короткие ссылки',
          link: ['Сокращатель ссылок на своём домене', '/short-links'],
          p: 'Ссылки на вашем домене, их обслуживает воркер в вашем аккаунте.',
          points: ['QR-код для каждой ссылки, в SVG', 'Правила по стране и устройству', 'Клики по источникам, странам и устройствам'],
        },
      ],
    },
    why: {
      h2: 'Почему clx',
      links: [['Где лежат ваши данные', '/how-it-works'], ['Подробнее о следе', '/for-site-generators'], ['Открытый код', '/open-source'], ['clx и 301.ru', '/vs-301']],
      items: [
        ['Данные остаются у вас', 'Посещения, клики и их разбивки лежат в базе D1 в вашем аккаунте Cloudflare. На clx.cx хранятся только итоги по часам и дням.'],
        ['Без общего следа между сайтами', 'У каждого сайта свой путь, свои имена скрипта и сборщика и свой код сниппета — из случайного зерна. Счётчик грузится с вашего же домена и шлёт отметки туда же, без cookie и стороннего хоста: по страницам не связать ваши сайты ни между собой, ни с clx. Сайт не на Cloudflare (Pro) шлёт отметки на хост вашей же зоны, и этот адрес виден в его страницах.'],
        ['Часто хватает бесплатного Cloudflare', 'Workers Free даёт аккаунту 100 000 запросов и 100 000 записей D1 в сутки — на все его воркеры: типичному аккаунту это ~11 000 событий в сутки в худшем случае, обычно в несколько раз больше. clx предупредит, когда аккаунт подойдёт к квоте.'],
        ['Открытый код', 'Воркер, clx.cx и эти страницы открыты под AGPL-3.0: видно, что работает в вашем аккаунте.'],
      ],
    },
    api: {
      h2: 'Для генераторов сайтов и агентов',
      p: 'Всё, что делает кабинет, — вызовы API. Генератор сайтов добавляет сайт и вставляет сниппет в страницу, которую собирает; ИИ-агент настраивает clx для человека по одной странице документации.',
      agents: 'Документация для ИИ-агентов',
      reference: 'Справочник API',
      generators: 'Для генераторов сайтов',
    },
    plans: {
      h2: 'Тарифы',
      items: [
        { name: 'Free', price: 'Бесплатно', points: ['1 аккаунт Cloudflare', '10 сайтов, 200 ссылок', '1 ключ API'] },
        { name: 'Pro', price: '$9 за 30 дней', points: ['50 аккаунтов Cloudflare', '500 сайтов, в том числе не на Cloudflare', '10 000 ссылок, 5 ключей API'] },
      ],
      note: 'Pro оплачивается с предоплаченного баланса, по дням. Тариф Workers Paid у Cloudflare не нужен ни на одном тарифе.',
      more: 'Тарифы подробно',
    },
    faq: {
      h2: 'Вопросы',
      items: [
        ['Нужен ли аккаунт Cloudflare?', 'Да, и ваш домен в нём: через clx.cx ваш трафик не идёт. clx считает сайты, которые обслуживает Cloudflare, а на Pro — и сайты на другом хостинге, через хост этого домена. Коротким ссылкам тоже нужен домен там.'],
        ['Что clx создаёт в моём аккаунте?', 'Один воркер, одну базу D1, маршруты ваших сайтов и собственные домены хостов ссылок — со своим рабочим токеном. При отключении clx удаляет созданное и перечисляет, что удалить не смог; рабочий токен вы отзываете сами в Cloudflare — clx даёт ссылку.'],
        ['Это платно?', 'Бесплатный тариф ничего не стоит и не требует карты. Pro — $9 за 30 дней с баланса, который пополняется криптой или звёздами Telegram. В обоих случаях воркер работает в ваших квотах Cloudflare.'],
        ['Можно посмотреть код?', 'Весь, на GitHub, под AGPL-3.0.'],
      ],
      more: 'Все вопросы',
    },
    final: 'Считайте посещения и сокращайте ссылки — подробности остаются в вашем аккаунте',
  },
  demo: {
    period: 'Последние 14 дней',
    tiles: ['Посетители', 'Просмотры', 'На посетителя', 'Доля ботов'],
    views: 'Просмотры',
    visitors: 'Посетители',
    sourcesTitle: 'Источники',
    sources: ['Прямые заходы', 'google.com', 't.me', 'github.com', 'Прочее'],
    devicesTitle: 'Устройства',
    devices: ['Телефон', 'Компьютер'],
    pagesTitle: 'Страницы',
    pages: ['/', '/pricing', '/blog/cloudflare-d1-limits', '/docs/install', 'Прочее'],
    countriesTitle: 'Страны',
    countries: ['Россия', 'Казахстан', 'Германия', 'Беларусь', 'Прочие'],
    note: 'Пример данных — нарисован теми же графиками, что и отчёт в кабинете.',
    real: {
      link: 'Настоящий отчёт',
      alt: 'Отчёт clx по otp.pink за 30 дней: 94 посетителя (сумма уникальных по дням), 127 просмотров, 1,4 просмотра на посетителя, 13% ботов; график по дням, затем страницы (главная — 81%), источники (прямые — 66%, google.com — 25%) и страны (США — 38%, Индонезия — 31%)',
      caption: 'Настоящий отчёт: otp.pink, небольшой сайт, 30 дней по 13 декабря 2026 года (снимок английской версии кабинета).',
    },
  },
  nav: { analytics: 'Аналитика', links: 'Короткие ссылки', generators: 'Для генераторов сайтов', pricing: 'Тарифы', faq: 'Вопросы', menu: 'Меню' },
  notFound: { title: 'Страница не найдена', text: 'Такой страницы на clx.cx нет.', back: 'На главную' },
  foot: { start: 'Как начать', how: 'Как это работает', openSource: 'Открытый код', qr: 'Генератор QR-кодов', ext: 'Расширение для браузера', company: '301.ru', agents: 'Для ИИ-агентов', api: 'API', privacy: 'Конфиденциальность', terms: 'Условия', source: 'Исходный код', contact: 'Связаться' },
};

/** The site's languages and the marketing ones (ADR 0047, site/lang/). */
export const STRINGS: Record<ContentLocale, Strings> = byLocale({ en, ru }, (t) => t.strings);

/** The header's and the footer's words of a page's language: a QR-only one (ADR 0046) has these alone. */
export const chrome = (l: PageLocale): Chrome => (isContentLocale(l) ? STRINGS[l] : QR_TEXT[l].chrome);

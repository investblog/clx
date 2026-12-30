# Decisions

Choices made while building clx v2 that reject a real alternative or depart from the first draft
of [`spec.md`](../spec.md). The spec states what is; these say why, and what was tried instead. A
decision is changed by a new record that supersedes the old one, not by editing it.

| # | Decision | Date | Spec |
|---|---|---|---|
| [0001](./0001-sync-check-in-heartbeat.md) | The worker-side sync check rides on the heartbeat, not on `GET /hook/sync` | 06.10.2026 | §6 |
| [0002](./0002-final-days-table.md) | A closed day's totals wait in `final_days`, not in new columns of `totals` | 06.10.2026 | §5, §7 |
| [0003](./0003-install-without-cron.md) | An install is ready without its first cron; `setup_ok` only confirms | 05.10.2026 | §4 |
| [0004](./0004-report-as-of.md) | The report is "as of" the last hour sent, breakdowns included | 06.10.2026 | §7 |
| [0005](./0005-upgrade-advice.md) | Upgrade advice: once a UTC day, backpressure read from size, 401 left to the token check | 06.10.2026 | §8 |
| [0006](./0006-backups-after-release.md) | Backups of the clx.cx database to R2 — after the release (superseded by 0040) | 06.10.2026 | §13 |
| [0007](./0007-both-crons-at-upload.md) | The working cron is set at upload, next to the self-check | 06.10.2026 | §4, §5 |
| [0008](./0008-link-host-and-codes.md) | One link host per account, links keyed by code alone (superseded by 0024) | 06.10.2026 | §6 |
| [0009](./0009-qr-copy-in-repo.md) | The QR library is copied into the repository until it is on npm (superseded by 0033) | 06.10.2026 | §6, §11, §14 |
| [0010](./0010-session-version-starts-at-sign-up.md) | A new user's session version starts at the sign-up time | 07.10.2026 | §9 |
| [0011](./0011-zone-picker.md) | The host fields suggest the account's zones | 10.10.2026 | §10, §15 |
| [0012](./0012-site-and-app.md) | A site at the root, the app at /app; English and Russian | 10.10.2026 | §9, §10, §16 |
| [0013](./0013-docs-for-agents.md) | Docs for agents, with the API reference generated from the contract | 10.10.2026 | §15, §16 |
| [0014](./0014-a-key-on-free.md) | The free plan has one API key; the api plan on request, unpaid for now (pricing superseded by 0034) | 10.10.2026 | §1, §8, §10, §15 |
| [0015](./0015-app-language.md) | The app's language comes from the address until sign-in, then from the account | 10.10.2026 | §9, §15, §16 |
| [0016](./0016-brand-and-report-charts.md) | A violet brand with its own mark; the report is drawn by affiliate-charts | 10.10.2026 | §10, §16 |
| [0017](./0017-app-in-the-site-frame.md) | The app sits in the site's frame; the sitemap has a view for people (its form superseded by 0020) | 11.10.2026 | §10, §16 |
| [0018](./0018-comparison-pages.md) | Comparison pages name the other service, one market each, facts with sources | 11.10.2026 | §16 |
| [0019](./0019-link-flows.md) | A click records where it was sent; a link with rules shows its flows as a sankey | 11.10.2026 | §6, §7, §10, §16 |
| [0020](./0020-sitemap-view-xslt.md) | The sitemap's view for people is an XSLT stylesheet, not a script in a `<url>` | 11.10.2026 | §16 |
| [0021](./0021-language-switch-in-the-header.md) | The language switch is in the header, the app's too; the profile has none | 11.10.2026 | §10, §16 |
| [0022](./0022-og-card-flows.md) | The Open Graph card's picture is a sankey of made-up flows, one per page | 11.10.2026 | §16 |
| [0023](./0023-mcp-server.md) | An MCP server at /mcp over the same /v1, signed in with the API key | 11.10.2026 | §15 |
| [0024](./0024-link-host-per-site.md) | Link hosts per site, random labels, made as Workers Custom Domains | 11.10.2026 | §3, §6, §13, §15 |
| [0025](./0025-anchor-map.md) | An anchor map at /keywords.json, built with the pages | 11.10.2026 | §16 |
| [0026](./0026-sign-in-on-the-home-page.md) | Sign-in, sign-up and the reset request are a card on the home page | 12.10.2026 | §16 |
| [0027](./0027-workers-subdomain-for-crons.md) | clx gives an account without one its workers.dev subdomain | 12.10.2026 | §4 |
| [0028](./0028-taking-back-a-clx-edge-left-behind.md) | A clx-edge that clx made and lost track of is taken back | 13.10.2026 | §4 |
| [0029](./0029-workers-paid-from-entitlements.md) | The upgrade advice reads Workers Paid from the account's entitlements | 15.10.2026 | §8 |
| [0030](./0030-telegram-bot-and-russian-host.md) | A Telegram bot as a full client; the Russian pages on ru.clx.cx (GitHub Pages) | 16.10.2026 | §16, §17 |
| [0031](./0031-bot-support-group.md) | The bot's support group: answers by reply, operator commands, the start parameter | 19.10.2026 | §15, §17 |
| [0032](./0032-edge-rollout-order.md) | A clx-edge rollout reaches one account first, then the rest, each update confirmed | 19.10.2026 | §4 |
| [0033](./0033-qr-from-npm.md) | The QR code comes from `@spintax/qr-svg` on npm; the copy in the repository goes | 22.10.2026 | §6, §11, §14 |
| [0034](./0034-pro-for-a-balance.md) | Pro is $9 for 30 days, paid from a prepaid balance charged by the day; what is beyond free is paused without it (supersedes 0014's pricing) | 23.10.2026 | §1, §8, §9, §15, §18 |
| [0035](./0035-crypto-on-the-site-stars-in-the-bot.md) | Top-ups by crypto on the site (Trybit) and by Telegram Stars in the bot | 23.10.2026 | §15, §17, §18 |
| [0036](./0036-partners.md) | Partners get 30% of their referrals' top-ups, for life, one level | 23.10.2026 | §9, §15, §17, §19 |
| [0037](./0037-external-sites.md) | External sites: a site not on Cloudflare counted by the user's own clx-edge on a host of their zone, Pro only | 30.10.2026 | §1, §5, §6, §8, §14, §15, §16, §18 |
| [0038](./0038-master-keys-rotation.md) | MASTER_KEYS rotation through a second secret, MASTER_KEYS_NEXT, re-sealed by the cron | 01.11.2026 | §3 |
| [0039](./0039-back-forward-cache.md) | A page restored from the back-forward cache is counted; every snippet changes once, the served scripts follow by SNIPPET_REV | 01.11.2026 | §5, §15 |
| [0040](./0040-nightly-backup.md) | The nightly backup of D1 clx to R2: bucket clx-backups, 30 days, resumable a slice a minute, gzipped NDJSON chunks and a manifest | 01.11.2026 | §13 |
| [0041](./0041-bot-rules.md) | Link rules by bot category: a redirect for bots of the listed categories (all seven), a rule without it takes bots too, refused on a clx-edge before BOTS_SINCE | 06.11.2026 | §1, §6, §10, §15 |
| [0042](./0042-unreachable-rules.md) | A link rule that one rule above it takes every visitor of is refused: 409 rule_unreachable, pairs only, one function for the API and the editor | 08.11.2026 | §6 |
| [0043](./0043-link-editor-screen.md) | The link editor is a screen: #/links/new and #/links/<id>/edit, unsaved edits ask first, a summary from the API's own unreachable(), both devices kept | 09.11.2026 | §10 |
| [0044](./0044-qr-api-on-qr-clx-cx.md) | The free QR API lives on qr.clx.cx as a worker of its own, `clx-qr`, deployed from qr-generator at a pinned commit; no bindings, no logs | 12.11.2026 | §1, §6, §8, §11, §16 |
| [0045](./0045-qr-tools-pages.md) | The QR code tools' pages: the generator drawn in the browser by its own `/qr.js` (nothing sent), the API and extension documented, a privacy policy of their own, no sign-up call | 12.11.2026 | §16 |
| [0046](./0046-qr-pages-in-the-extensions-languages.md) | The QR code tools' pages (generator, extension, policy) in the extension's seven languages: de, es, fr, pt-BR, tr on clx.cx under their prefix, those pages only, the rest of the site in English | 12.11.2026 | §16 |
| [0047](./0047-serbian-marketing-pages.md) | Marketing languages: the pages about clx in a language the product does not speak; Serbian first, Latin and ekavian, on clx.cx/sr; the app, sign-up and the legal texts in English (supersedes 0046 in part) | 18.11.2026 | §16 |
| [0048](./0048-partner-code-on-static-pages.md) | A partner's `?ref=` on a static page (product, QR, Serbian pages): the page's script keeps it for the tab and adds it to the links to `/` and `/ru/signin`, where the Worker sets the cookie | 18.11.2026 | §19 |
| [0049](./0049-cloudflare-new-token-screen.md) | Cloudflare's new token screen: links open *Settings → Account API tokens*, the hints warn off user tokens and ask for *Custom, today to tomorrow*; the long-lived warning starts above 49 h | 27.11.2026 | §3 |
| [0050](./0050-guide-videos-and-getting-started.md) | Guide videos as our own posters linking to YouTube (no player, CSP unchanged; nothing shown without an id); `/getting-started` in en/ru/sr — sign up, connect Cloudflare, first site or link — from every footer, `/how-it-works` and the app's connect page | 28.11.2026 | §16 |
| [0051](./0051-ai-agents-apart.md) | AI agents in three bot categories: `ai_training`, `ai_search` (OAI-SearchBot, Claude-SearchBot, PerplexityBot…) and `ai_user` (ChatGPT-User, Claude-User, Perplexity-User…), the last two matched first; rules naming them `update_required` on an older worker; no saved rule to migrate | 13.12.2026 | §5, §6 |
| [0052](./0052-global-key-connect.md) | A Global API Key may take the bootstrap token's place, from a signed-in page only (never an API key or MCP): it makes the working token in the request and is kept nowhere; several accounts behind it → `409 account_choice`; the token stays the recommended way | 13.12.2026 | §3, §6 |
| [0053](./0053-indexnow.md) | IndexNow after each deploy of clx.cx and ru.clx.cx: only pages whose fingerprint (text, links, title, JSON-LD — not design, not the example's dates) differs from the live `/indexnow-hashes.json`; never fails a deploy | 30.12.2026 | §16 |

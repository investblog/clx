---
title: clx — Cloudflare behaviour checked live
updated: 2026-11-27
---

# Cloudflare behaviour checked live

What clx relies on and found out by trying it — on a Free account unless a section says otherwise —
not by reading. Each entry says
when it was checked, what was used and where clx depends on it. **Look here before designing
against Cloudflare, and add to it whenever a probe finds something new** — a fact goes in once,
with its date; when Cloudflare changes, the entry is corrected, not duplicated.

Probes run with the rights of the working token (`src/cf/connect.ts`: `ACCOUNT_RIGHTS`,
`ZONE_RIGHTS`) unless stated otherwise: a call that works with a Global API Key may still be refused
to the token clx actually holds.

## Tokens (stage 2)

| Fact | Checked | Used in |
|---|---|---|
| A bootstrap token with Account Settings Read + Account API Tokens Write can verify itself, read the permission-group catalog, list, create and delete the account's tokens. | 05.10.2026 | `src/cf/connect.ts` |
| A token just created may answer `401`/`403` for a moment; a few short retries settle it. | 05.10.2026 | `settled()` in `src/cf/connect.ts` |
| …but the moment can outlast them, and differ by service: once a new working token read `GET /accounts/{id}` and then answered `…/d1/database` with `401` (code `10000`) through all five retries of `settled()` (~7.5 s, 18:33:19 → 18:33:28 UTC); the connect failed `token_check_failed`. The next run, minutes later, passed. | 08.11.2026, `scripts/probe-install.mjs`, two runs | `settled()`: `401` retried up to 30 s (all checks together) since 08.11.2026 |
| The creation answer carries the token's `policies`, so its rights can be compared with what was asked. | 05.10.2026 | `rightsMatch()` |
| `401` = the token is gone; `403` = a right or a plan is missing on one resource. They are never mixed. | 05.10.2026 | `CfError.tokenState` |
| The dashboard's new settings screen: *Settings* (the sidebar's foot) opens a dialog with **User settings** (its *API credentials → API tokens* are user tokens, not what clx takes) and **Account settings → Account API tokens**. `dash.cloudflare.com/?to=/:account/settings/api-tokens` opens the latter in the dialog; the old `?to=/:account/api-tokens` still answers with the old page. The create form: a name filled in at random, *Start from scratch* with *Entire Account* preset, the rights found by search and ticked *Read*/*Edit* (the review shows Edit as *Write*); searching `Account Settings` lists *Magic Network Monitoring Config* too. | 27.11.2026, dashboard in a browser, a Free account | the connect hints (`ui/i18n`, `site/agents.ts`, the bot) |
| The token form has no expiry shorter than 7 days: *Custom* is a two-month calendar where today → tomorrow ends at 23:59 tomorrow in the chosen time zone — 24 to 48 h away. | 27.11.2026, same | `BOOTSTRAP_LONG_AFTER` = 49 h in `src/cf/connect.ts` |
| The account's home page no longer shows the Account ID; a domain's Overview does, on the right, and the dashboard's address always has it (`dash.cloudflare.com/<id>/…`). | 27.11.2026, same | the connect form's Account ID hint |
| The *Token created successfully* dialog of an account token shows the token (once), the **Account ID** with its own copy button, and a `curl …/accounts/<id>/tokens/verify` example. | 27.11.2026, same | the connect video (not yet the hints) |
| Disconnecting clx removed the worker and the database but left the working token `clx-…` in *Account API tokens*: it cannot delete itself; the user deletes it by hand (*Token actions → Delete*). | 27.11.2026, clx.cx, a Free account | `disconnect()` in `src/cf/deploy.ts` (by design; the disconnect notice in `ui/accounts.ts` names the token and links to the page) |
| A login's Global API Key (`X-Auth-Email` + `X-Auth-Key`) does the bootstrap token's whole part: `GET /accounts` lists the login's accounts (two on the test login), it reads the account and the permission-group catalog, and `POST /accounts/{id}/tokens` makes an **account token** that passes every check of `ACCOUNT_RIGHTS`/`ZONE_RIGHTS` and installs the worker, just as one made by a bootstrap token. The same key with another e-mail is refused (clx's `invalid_global_key`); connect, replay, disconnect left nothing. | 14.12.2026, `scripts/probe-connect.mjs --global-key`, two runs (clx on `wrangler dev`, the real test account) | ADR 0052, `credError()` in `src/cf/connect.ts` |

## D1 (stage 3)

| Fact | Checked | Used in |
|---|---|---|
| `PRAGMA user_version` (read or write) is refused through the REST API: `7500 not authorized: SQLITE_AUTH`. The schema number lives in a table (`meta`). | 05.10.2026 | `edge/migrations.ts`, `migrate()` |
| `POST …/d1/database/{id}/query` takes several statements separated by `;` and answers one result per statement. A call whose second of three statements failed left nothing of the first — observed once, not promised: migrations stay re-runnable. | 05.10.2026 | `migrate()` |
| `GET …/d1/database?name=` filters by name (treat it as a filter, compare the exact name). | 05.10.2026 | `databaseNamed()` |
| A new database already holds an internal table `_cf_KV`. | 05.10.2026 | — |
| Deleting a database twice: the second answers `7404` "could not be found" — treat as done. | 05.10.2026 | `undo()`, `disconnect()` |
| `/query` takes a `CREATE TRIGGER … BEGIN …; …; END` among other statements in one call; an `UPSERT` inside a trigger body works. | 05.10.2026 | migration 3 (`rows_hourly`) |
| `meta.rows_written` counts index entries too: a new row in a table with a `TEXT PRIMARY KEY` or a composite key = 2, in a `WITHOUT ROWID` table = 1; an update of an existing row = 1 either way; an `UPDATE` matching nothing = 0. | 05.10.2026 | the collector's tables are `WITHOUT ROWID` (§8) |
| An ignored `INSERT OR IGNORE` (or `ON CONFLICT DO NOTHING`) writes 0 rows; a trigger on it does not fire. | 05.10.2026 | repeat visitors (§8), the cap counters (§5) |
| Window functions (`row_number()`/`count()` `OVER (PARTITION BY …)`), row-value comparison and `(a, b) IN (SELECT …)`, `json_group_array(json_object(…))`, `json_each(?)` over a bound string, a CTE with windows inside an `INSERT`, and `INSERT … SELECT * FROM (… UNION ALL …) WHERE true ON CONFLICT DO UPDATE` all work. `ALTER TABLE … ADD COLUMN` works on a `WITHOUT ROWID` table, but it cannot be repeated — a migration that must be re-runnable adds a table instead. | 06.10.2026 | the day close and the queue (§5, §7) |
| `/query` with `params` takes one statement only: `7400 params with multiple statements is not supported`. | 06.10.2026 | clx.cx's REST calls inline literals (`lit()`) |
| The 5-term limit is per compound SELECT, not per statement: the breakdowns query (three 2-term compounds in its CTEs) with one more `UNION ALL` at the top, `json_object`/`json_array`/`json_group_object` and `json_each(?)` in it, runs as one statement with params. | 07.10.2026, live clx-edge database | a link's report reads its live days and breakdowns in one read |
| A compound SELECT takes at most **5 terms**: 6 `UNION ALL` terms fail with `7500 too many terms in compound SELECT` (stock SQLite allows 500, so local tests do not see it). A multi-row `VALUES` and `json_each` do not count. | 06.10.2026, live clx-edge database | the report's breakdowns: one pass joined with `json_each`, not a `UNION ALL` per dimension; the fake D1 refuses more than 4 `UNION`s |
| `INSERT … SELECT … WHERE … ON CONFLICT DO NOTHING / DO UPDATE` works as SQLite documents (the `WHERE` must be there). Every answer carries `meta.size_after`, the database size in bytes. | 05.10.2026 | the collector batch, backpressure (§5, §8) |

## Workers scripts (stage 3)

| Fact | Checked | Used in |
|---|---|---|
| A secret can be sent as a `secret_text` binding inside the upload's metadata — no separate secrets call. | 05.10.2026 | the `uploading` step |
| A re-upload with `keep_bindings: ["secret_text"]` and no secret keeps the existing secret. | 05.10.2026 | update |
| The upload answer's `deployment_id` is the new version's id **without dashes**; `GET …/deployments` gives it with dashes — read it from there. | 05.10.2026 | `liveVersion()` |
| `GET …/workers/scripts/{name}` answers `multipart/form-data` with a new boundary every time; the part named `worker.js` is byte for byte what was uploaded. Hash that part, never the whole answer. | 05.10.2026 | `scriptDigest()` |
| The script list's `etag` depends only on the code (same code with other bindings → same etag), but it is not the code's sha256. | 05.10.2026 | — (clx hashes the code itself) |
| `POST …/workers/scripts/{name}/deployments` `{strategy: "percentage", versions: [{version_id, percentage: 100}]}` returns to an earlier version, with its bindings and secrets. Crons are not part of a version — restore them separately. | 05.10.2026 | `undo()` |
| After such a rollback the code endpoint and the list's `etag` still show the **latest uploaded** version, not the one serving. | 05.10.2026 | drift check (§4) |
| The `workers.dev` address of a script uploaded through the API is off by default. | 05.10.2026 | `edge/worker.ts` (404 there anyway) |
| The script list carries `handlers`; only scripts with `scheduled` can hold cron triggers, so only they need `GET …/schedules`. | 05.10.2026 | the `cron_limit` check |
| A missing script answers `404` with code `10007` ("This Worker does not exist"). | 05.10.2026 | `scriptDigest()`, `undo()` |
| Every call above — D1 create/query/delete, upload, versions, deployments, schedules, delete — works with the working token's rights. | 05.10.2026 | §3 table |

## Cron triggers of a new script (stage 3) — the one that bit

| Fact | Checked | Used in |
|---|---|---|
| Replacing the cron of a **new** script (`PUT …/schedules`, `* * * * *` → `5 * * * *`, at 11:22, ~5 min after the upload) takes effect late: the schedules API showed only the new cron at once, but the old one kept firing every minute until 12:56 (~94 min), and the new one did not fire at 12:05 — first at 13:05 (`workersInvocationsAdaptive` by minute; the script counted as `__unknown__` for the first hour). The day before, a replacement 15 min after the upload fired at the next :05, ~46 min later. | 06.10.2026, one install each | both crons are set at upload, not swapped after the self-check (ADR 0007) |
| Both crons set at upload (`* * * * *` + `5 * * * *`, ADR 0007): in one install (14:45) the self-check confirmed at 14:53 and the working cron pushed at the first `:05` (15:05, 21 min after the install). In the next install (15:22 — re-created **one minute after the same script name was deleted** by the previous probe's disconnect) neither cron fired at all for 65 minutes, until the script was deleted (no invocation of any kind in the analytics; only the beacons, as `__unknown__`). clx.cx's operations log of the test installs that ran to the self-check (05–06.10) points the same way: installs made 0.5–4.5 min after the previous disconnect deleted `clx-edge` got no `setup_ok` in 4 of 4; those 6+ min after it got one in 6 of 7 (the exception, 80 min after, ran on an older clx). A pattern, not a controlled test. | 06.10.2026, two installs + the log | the heartbeat (26 h) stays the backstop; a reinstall right after a disconnect may wait for its cron |
| …but a quick reinstall is not the only case. Install at 01:52 UTC on the test account, whose `clx-edge` had last been deleted **three days** before (07.10): neither cron fired for 80 minutes, until the probe disconnected (`workersInvocationsAdaptive` by minute: only the 4 beacons at 01:53, as `__unknown__`; the install ended `not_confirmed`). The same night an install on another account (00:28) got its `setup_ok` within 5 min. | 10.10.2026, one install | a new user's first totals may wait an hour or more; the heartbeat (26 h) stays the backstop |
| The cron of a **new** script fires late and unevenly: first run after ~4.5, ~5.5 and ~6.5 min in three installs; in a fourth it fired at once and then not for 14 minutes; in a fifth it did not run at all within 15 minutes (no invocation of any kind in the analytics). The cron of an **existing** script that is updated fired after 40–49 s. | 05.10.2026, five live installs | an install does not wait for its first cron (§4); an update does |
| …the 40–49 s of an **updated** script does not hold at scale. In the rollout of 06.11 (`scripts/rollout.mjs`, 48 accounts, users' own) the self-check cron of the updated `clx-edge` brought its `setup_ok` 225–679 s after the upload reached the self-check: 3.7–11.3 minutes, 23 of 48 past 7 minutes, all within the update's 15. They came in waves, many accounts within the same minute (09:41, 09:48 UTC), not each on its own schedule. The uploads themselves spread over 18 minutes with 4–5 attempts each, while `cf_calls` shows one `503` in that time: the retries were clx.cx's own (`docs/TODO.md`). | 06.11.2026, live rollout (operations log + `cf_calls`) | §4 update; a rollout takes tens of minutes |
| An account with **no workers.dev subdomain** (its Workers pages never opened in the dashboard) takes the script upload and the database, but refuses cron triggers: `PUT …/schedules` → `403`, code `10063` ("You need a workers.dev subdomain in order to proceed"). A `403` that is not a missing right. Seen on a user's first install; the test account has had a subdomain all along, so the probes never met it. | 12.10.2026, a user's account (operations log) | `claimSubdomain()` in `src/cf/deploy.ts` |
| With the working token's rights (Workers Scripts Write), `GET /accounts/{id}/workers/subdomain` reads the subdomain and `PUT` with `{subdomain}` is authorised: on an account that has one it answers `409`, code `10036` ("Account already has an associated subdomain"), not `403`. Scripts uploaded through the API are not served on it (`GET …/scripts/{name}/subdomain` → `enabled: false`), so giving an account a subdomain does not expose `clx-edge`. Creating one where there is none works with the same token: a user's account that had none got one and its crons on 13.10.2026. | 12.10.2026, test account, a token with `ACCOUNT_RIGHTS`; 13.10.2026, a user's account (operations log) | `claimSubdomain()` |
| A **script just created** can read as absent for a moment: right after `PUT …/workers/scripts/clx-edge` answered `200`, `GET …/clx-edge/deployments` answered `404`, code `10007`, and the undo's `GET …/clx-edge` found nothing either — so it deleted nothing and dropped the mark, while the script was there all along and the next install found it in the list. Not seen on the test account. | 13.10.2026, a user's account (operations log and `cf_calls`) | `uploading` step and `undo()` in `src/cf/deploy.ts` |
| A controlled stand (`scripts/probe-cron.mjs`, minimal scripts uploaded like `clx-edge`, each run written to D1), test account, Global API Key. **Five new scripts with unique names**, uploaded within one minute: all five fired first at the same minute, 10 min after the upload, then every minute for 17 h — no scheduled minute missed by any of them (1003 distinct scheduled times of 1003, counted by `scheduledTime`; the watching run was cut by a lost connection at 20:20, the scripts went on, and their rows were read the next day). Runs came 1–2.5 min late 1–5 times per script and three times ~15 min late, all between 07:00 and 12:00 UTC; one run was delivered **twice** (83 s and 934 s after its time). | 22–23.10.2026, five scripts | the hourly run and the push are repeat-safe (`edge/push.ts`, `src/push.ts`) |
| **The same name re-created** 1 min after its delete (two scripts) fired first after 9 min; 10 min after its delete (two scripts), after 7.5 min — and from then on every minute without a gap. No hour-long silence. (That run told the new script's rows from the deleted one's by arrival time only; a late run of the deleted script could have posed as the first, but none stood alone before the unbroken series. The stand now tags each upload.) | 23.10.2026, four scripts + one untouched control | — |
| **clx's own pattern** (both crons at upload, replaced by `5 * * * *` alone at the first self-check run, as `confirmSetup()` does), two scripts: the first `* * * * *` run came after 4.4 min; the stand then replaced the crons at its next one-minute poll (+5.1 min — later than production, which replaces within seconds), after which the old cron ran 6 more times and stopped by +11 min; the working cron fired at the next `:05` and the one after. | 23.10.2026, two scripts | ADR 0007 holds |
| So the hour-long silences of 05–10.10 (rows above) did not come back in three controlled rounds, and on 23.10 all 13 users' accounts pushed at `:05`, including the two whose installs had ended `not_confirmed`. What caused them stays unknown; the heartbeat (26 h) remains the backstop, and `probe-cron.mjs` re-runs the check. | 23.10.2026 | — |
| So a self-check must succeed from **one** cron run: clx.cx answers `503` while it is not ready, the worker asks again every 5 s for up to 50 s. | 05.10.2026 | `confirmSetup()`, `edge/worker.ts` |

## Routes and Pages (stages 2, 4)

| Fact | Checked | Used in |
|---|---|---|
| `GET /zones?account.id=&name=` matches the zone name exactly: `sub.example.com` finds nothing — try the host's suffixes. | 05.10.2026 | `zoneFor()` |
| `POST /zones/{zone}/workers/routes {pattern, script}` with the working token creates a route; the same pattern again → `409` code `10020`, the message names the worker that holds it; a route to a script that does not exist → `400` code `10019`; deleting a route twice → `404` code `10009`. | 05.10.2026 | `src/cf/sites.ts` |
| A worker route `<host>/<path>/*` runs on a host served by a Pages custom domain; `fetch(request)` from the worker reaches the Pages project (its own 404 / 405, same headers). No Pages right needed. | 05.10.2026 (`scripts/probe-pages.mjs`) | §5, §13 item 9 |
| A link host with no origin: a proxied `AAAA <host> 100::` record (made seconds before) plus the route `<host>/*` → the worker, made with the working token — the worker answers every request there at once (302 / 404 within a second of the sync); Universal SSL covers a new one-level subdomain right away. The answer carries only Cloudflare's own headers besides the worker's (`cf-ray`, `server`, `alt-svc`, `nel`, `report-to`). | 06.10.2026 (`scripts/probe-links.mjs`) | §6, §13 item 2 |
| **Workers Custom Domains with the working token's rights alone** (no DNS right): `PUT /accounts/{id}/workers/domains {zone_id, hostname, service, environment: "production"}` attaches a fresh host to a script; Cloudflare makes a proxied `AAAA 100::` and the certificate itself, and the host answers with the worker over HTTPS within 0–6 s. `GET …/workers/domains?hostname=` lists it, `DELETE …/workers/domains/{id}` (answer `200` with an empty body, not JSON) removes it **and its record**. A host that already has a record → `409` code `100117` ("already has externally managed DNS records") — someone's record is never taken over. No route is needed. Two runs agree. | 11.10.2026 (`scripts/probe-link-hosts.mjs`) | §6 link hosts, ADR 0024 |
| `wrangler deploy` with a route `{pattern: "<host>", custom_domain: true}` attaches a Workers Custom Domain with the `clx-deploy` token (no DNS right): `qr.clx.cx` → `clx-qr`, served over HTTPS at once (`scripts/probe-qr.mjs` passed seconds after the upload). | 12.11.2026 (`scripts/deploy-qr.mjs`) | ADR 0044 |
| A Worker on a Custom Domain gets URLs of 18.5 KB (an 18,543-character request answered by the worker itself, `500` from its QR encoder). Cloudflare's URL size does not bind the QR API: the QR's capacity (2,953 bytes, about 9 KB encoded) does. `wrangler secret list --name <absent>` → exit 1, `Worker "<name>" not found`. | 12.11.2026 (`scripts/probe-qr.mjs`, two runs) | ADR 0044 |
| The other way, a proxied `AAAA 100::` made by clx plus a route, needs **DNS Write** on the zone (with clx's rights alone `POST …/dns_records` → `403` code `10000`); served within 0–25 s. | 11.10.2026 (`scripts/probe-link-hosts.mjs`) | ADR 0024 (rejected) |
| **An external site, end to end** (§5, ADR 0037): a site `httpbin.org` (not on Cloudflare, no CSP) with its collector on `clx-probe.<test zone>` (a Pages custom domain), the account's clx-edge at the current bundle. In desktop Chrome the snippet — the tag on one page, inline on another — sends a CORS `POST` (`text/plain`, no preflight) and gets `204` with type `cors`; no console error. The browser's `Origin` is the page's; the body carries the path and `document.referrer` (`https://example.com/` after a navigation from there, empty when typed). Counted in the account's D1: `/html` from `example.com`, `/` direct, an SPA `pushState` to `/spa-page` as its own view; Chrome, desktop, the visitor's country. Beacons with no `Origin`, a foreign one or one with a port: `204` without `access-control-allow-origin`, nothing counted. Deleting the site removes its route on the collector host. Two runs agree. The Claude in Chrome network log showed these requests as `503` while the page's own `fetch` saw `204` and they were counted — trust the page. | 31.10.2026 (`scripts/probe-external.mjs`) | §5 external sites |
| `https://<host>/cdn-cgi/trace` shows `loc=` — the country `request.cf.country` gives that client — a way for a probe to know which country rule must match. | 06.10.2026 | `scripts/probe-links.mjs` |
| Through the worker on HTTP/1.1 header names change case and order (`CF-Cache-Status` → `cf-cache-status`); on HTTP/2 all are lower case anyway. | 05.10.2026 | §5 footprint notes |

## Analytics (stage 2–3)

| Fact | Checked | Used in |
|---|---|---|
| GraphQL Analytics on Free answers `workersInvocationsAdaptive`, `d1AnalyticsAdaptiveGroups`, `d1StorageAdaptiveGroups` with Account Analytics Read. | 05.10.2026 | upgrade advice (§8) |
| On Free the three datasets keep **90 days** (`settings { … notOlderThan }` = 7,776,000 s) and one query spans at most **32 days** (`maxDuration` = 2,764,800 s; a wider range is refused: "cannot request a time range wider than 4w4d"); `maxPageSize` 10,000. | 06.10.2026, the dataset `settings` node | §8: 7 days of history are always there |
| D1 rows appear ~15 minutes after the writes; a script made minutes earlier is counted under `__unknown__`. | 05.10.2026 | §8: account-wide sums only |
| `workersInvocationsAdaptive` by `datetimeMinute` and `scriptName` shows when a script ran and how many subrequests it made — the way to see whether a user-side worker ran at all when there are no logs. | 05.10.2026 | diagnosing the self-check |
| **Telling Workers Paid from Free with the working token's rights:** `GET /accounts/{id}/entitlements` answers `200`. The Paid account (clx.cx) lists 70 entries, among them `d1.max_storage_per_db_mb` = 10000 and `workers.enabled` = true; the Free test account lists 9, none about Workers or D1. `…/subscriptions` and `…/billing/profile` answer `403` (they need a billing right); `GET /accounts/{id}`, `…/workers/account-settings` (`default_usage_model: standard` on both), the scripts' `usage_model` and the GraphQL dataset `settings` look the same on both. | 15.10.2026, `scripts/probe-plan.mjs`, a Paid and a Free account, two runs | upgrade advice: `onPaid()` (ADR 0029) |
| Workers Observability (`…/workers/observability/telemetry/query`) is refused (`403`) to the clx.cx deploy token — it holds no Observability right. | 05.10.2026 | — |
| Browser Integrity Check (zone setting `browser_check`, on by default) answers `403` `error code: 1010` to User-Agent `Python-urllib/…` on every path of clx.cx — the site, `/robots.txt` and `/v1/*` — before the worker; curl, an empty UA, python-requests, Go and node pass. Turned off with `PATCH /zones/{id}/settings/browser_check {value: "off"}`, effective within 20 s. Bot Fight Mode and AI-bot blocking were already off; security level medium. | 10.10.2026, the clx.cx zone (Global key) | clx.cx: an agent on the Python standard library reaches the docs and the API. On a user's zone BIC is theirs: it may refuse a script's clicks on short links, not browsers |
| Web Analytics (RUM) with automatic setup injects `static.cloudflareinsights.com/beacon.min.js` into proxied HTML; a strict CSP blocks it (a console error on every page). It is turned off per site with `PUT /accounts/{id}/rum/site_info/{site_tag}` `{auto_install: true, enabled: false, zone_tag}` (sites: `GET …/rum/site_info/list`; right: Account Settings Write) — the beacon was gone from clx.cx pages within a minute. | 10.10.2026, the clx.cx zone (Global key) | clx.cx has no Web Analytics. On users' zones clx does not touch it: `clx-edge` answers with no HTML (script, 204, 302, empty 404/503), so the injection never lands on clx's answers, and the working token holds only Account Settings Read |

## Email Sending and Email Routing (stage 6, the clx.cx zone)

Checked on the clx.cx account (Workers Paid) with the owner's Global API Key — a one-off setup, not
something clx does with its token. The zone's own mail stays on an outside server (apex MX and SPF).

| Fact | Checked | Used in |
|---|---|---|
| `POST /zones/{zone}/email/sending/subdomains {"name": "<zone apex>"}` onboards the domain and **creates its DNS records itself**: three MX and an SPF TXT on `cf-bounce.<zone>`, a DKIM TXT on `cf-bounce._domainkey.<zone>`. Its `…/dns` also lists `_dmarc` `p=reject`, but an existing DMARC record is left as it is (none added). Apex MX and SPF untouched. | 07.10.2026 | §9 e-mail |
| After onboarding, `POST /accounts/{account}/email/sending/send` delivers to any address at once; to an outside server it arrives from `bounces@cf-bounce.<zone>` with SPF, DKIM (`s=cf-bounce; d=<zone>`) and DMARC passing (the receiving MailCow's log). A text body comes quoted-printable. | 07.10.2026 | §9 e-mail |
| A send the receiver refuses (550) shows only in GraphQL `emailSendingAdaptive` (`status: deliveryFailed`, `errorCause`); the send call answers 200 `queued`, and no suppression is added. | 07.10.2026 | diagnosing e-mail |
| Email Routing works on a subdomain while the apex MX points elsewhere: `POST /zones/{zone}/email/routing/dns {"name": "t.<zone>"}` adds MX and SPF on that name only (plus `cf2024-1._domainkey.<zone>`). The zone then reports `enabled: true, status: misconfigured` (`mx.foreign` for the apex) — a report only; the apex records stay. The docs do not say what the call does without `name` — never send it so on a zone with outside mail. | 07.10.2026 | the probes' inbox |
| A routing rule and `support_subaddress` (`PATCH /zones/{zone}/email/routing`) take effect after a delay: mail sent seconds after was refused `550 5.1.1 Address does not exist`, a minute or two later it went through. | 07.10.2026 | the probes' inbox |
| Plus-addressing works on a subdomain: one literal rule `probe@t.<zone>` → a Worker gets `probe+<tag>@t.<zone>`, and the Worker's `message.to` is the full address, tag included. | 07.10.2026 | the probes' inbox (`mailbox/`) |

## R2 (the nightly backup, the clx.cx account)

| Fact | Checked | Used in |
|---|---|---|
| `GET /accounts/{id}/subscriptions` lists `r2_paid` when R2 is on; then `POST /accounts/{id}/r2/buckets {name}` makes a bucket at once (Global API Key). `PUT …/r2/buckets/{name}/lifecycle {rules: [{id, enabled: true, conditions: {prefix: ""}, deleteObjectsTransition: {condition: {type: "Age", maxAge: <seconds>}}}]}` sets expiry, and `GET` of it returns the rule as sent. | 01.11.2026 | ADR 0040 |
| `wrangler deploy` binds an existing R2 bucket with a token that has no R2 right: it warns that it skips provisioning because it cannot check the bucket exists, and deploys; the Worker then writes to the bucket (the first backup run finished with no error). | 01.11.2026 | ADR 0040, `scripts/make-token.mjs` |

## Limits of clx.cx's own worker (Workers Paid)

The first four rows are **read in the documentation, not tried** (the limits and context pages,
dated 29–30.10.2026); the last one is what the live D1 showed.

| Fact | Checked | Used in |
|---|---|---|
| `waitUntil()` of an HTTP request runs at most **30 s after the response**; "this time limit is shared across all `waitUntil()` calls within the same request", and what has not settled by then is cancelled — a run cut there reaches no `catch`, its lease stays. The scheduled-handler page states no such limit: the promise `scheduled()` returns is waited for up to 15 minutes. | 08.11.2026 (docs) | `POST /admin/edge/rollout` runs nothing itself (§4) |
| D1: **1000 queries per Worker invocation** on Paid (50 on Free); the page says a `batch()` counts as one (not tried; clx's test model of D1, `test/d1.ts`, counts each statement of it, the safer reading — the ~32 of an update run count every statement); past it a query fails with `Too many API requests by single Worker invocation`. | 08.11.2026 (docs) | `RUNS_PER_CRON` in `src/cf/deploy.ts` |
| Subrequests per invocation: **10,000** on Paid (50 on Free); fetches and calls to D1, KV, R2 count. | 08.11.2026 (docs) | the same |
| A Cron Trigger: **15 minutes** of wall time; CPU **30 s** for a trigger more often than hourly (Paid). | 08.11.2026 (docs) | the per-minute cron |
| **The rollout of 06.11 in `cf_calls`** (47 accounts, ~340 changes): each update's migration, upload and two schedule writes were sent once, none was left unanswered (status 0), one schedule write got `503`. So its 4–5 failed runs per update threw on what `cf_calls` does not log — a read (`GET`), D1, or clx.cx's own code. The cron's changes went on across whole minutes, so its work in `waitUntil` was not cut at 30 s. | 08.11.2026 (live D1) | `last_error` of an operation |

## Reaching visitors in Russia (the site's Russian questions)

| Fact | Checked | Used in |
|---|---|---|
| Russian ISPs cut connections to Cloudflare after about the first 16 KB (Cloudflare's own report, June 2025; not measured from inside Russia by clx). What clx serves stays far below: the TLS handshake with a Cloudflare edge reads 3,860 bytes (TLS 1.3, `openssl s_client` to clx.cx), a link's 302 is headers only — under 1 KB with Cloudflare's own — and the counter is a script under 600 bytes (`test/snippet.test.ts`) and an empty `204` per view. | 11.10.2026 | /ru/analytics, /ru/short-links questions |

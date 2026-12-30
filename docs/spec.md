---
title: clx — spec of the open visit counter and short links
updated: 2026-11-28
---

# clx v2 spec: an open visit counter and short links on users' own workers

clx v1 was a private visit counter for one network of sites. v2 is an open product: anyone with a
site on Cloudflare can sign up. The spec was reviewed in three rounds (Codex, 04–05.10.2026); the
management API (§15), the low-footprint snippet (§5) and the upgrade advice (§8) were added on
05.10.2026 and reviewed in three more rounds; the fixes from the last one have not been re-reviewed.
What Cloudflare was found to do on a live account — and what this spec relies on — is collected in
[`cloudflare-facts.md`](./cloudflare-facts.md).

## 1. Product and scope

clx is a free, open service for site owners on Cloudflare:
- a **visit counter** with no cookies and no third-party address in the page;
- **short links** on the user's own domain, with a QR code for every link and rules by country,
  device and bot category;
- **reports** on clx.cx: views, visitors, clicks, pages, sources, countries, devices, browsers, OS,
  bots;
- a free **QR code API** at `qr.clx.cx`: SVG images drawn from the address alone, with no account,
  no storage and no logs — the API of the owner's QR generator, served by a worker of its own
  ([ADR 0044](./decisions/0044-qr-api-on-qr-clx-cx.md), §16).

In scope: signing up on clx.cx, connecting one's own Cloudflare account, deploying a worker into that
account, summary totals on clx.cx, details read from the user's database on demand. On Pro, also
**external sites** — sites not on Cloudflare, counted by the same worker on a host of the user's
zone (§5, [ADR 0037](./decisions/0037-external-sites.md)), so all of one's sites share one dashboard.

Out of scope:
- a Cloudflare account with no zone, and links without one's own domain (clx.cx carries no user's
  links; the only other people's traffic it serves is the QR API's images on `qr.clx.cx`);
- events, goals, funnels, raw visit logs, per-visitor exports;
- subscriptions renewed by a processor, cards, taxes: the paid plan is paid from a prepaid balance
  topped up by crypto or Telegram Stars (§18, [ADR 0034](./decisions/0034-pro-for-a-balance.md)).

Integrators — for example a site generator — work through the **management API** (§15): connect a
customer's Cloudflare account, add a site, get a counter snippet that works on the site's own domain
and shares nothing visible with the integrator's other sites (§5; zone sites only — an external
site's snippet names its collector host), embed it at build time.

The code is AGPL-3.0 in a public repository; anyone can run their own clx.

## 2. Architecture

The platform's worker is installed into the user's Cloudflare account; the user's worker sends totals
back.

```
 visitor ──► example.com/<path>/<c> ┐                        ┌─ clx.cx (our account, Workers Paid)
 visitor ──► k7q.example.com/<code> ┤  user's Cloudflare      │  • sign-in, sign-up
                                   ▼  account (Free)         │  • connecting a Cloudflare account
                           worker clx-edge ── D1 clx-edge ◄──┼─ • report breakdowns: reading D1
                                   │  ▲                      │    through the D1 REST API on demand
                     totals hourly │  │ links and rules      │  • receiving totals, reports
                                   ▼  │                      │  D1 clx, KV
                           POST clx.cx/hook/push ◄───────────┘
```

Where data lives:

| Data | User's account (D1 `clx-edge`) | clx.cx (D1 `clx`) |
|---|---|---|
| Views with breakdowns (page, source, country, device, browser, OS) | hours — 31 days, days — 400 days (capped, §5) | none |
| Totals: views, bots, visitors | exact, computed here: one row per target and day (sites with hourly columns), kept until clx.cx has the final day | copy: site hours — 2 days ("today" chart), days of sites and links — 400 days |
| Visitor hashes, the day's salt | until the day is closed | never |
| Sites, links and rules | working copy (versions + commit log, §6) | source of truth |

Why:
- traffic and writes run on the user's quotas; clx.cx pays about 110 D1 writes a day per site and
  3 per link with traffic (§8);
- a report with breakdowns reads the user's database only when it is opened — reads also run on
  the user's quota, nothing piles up on our side;
- a custom domain is an ordinary worker route on the user's zone, no Cloudflare for SaaS;
- a link lives on its owner's domain, so clx.cx does not become a phishing host.

## 3. Connecting a Cloudflare account

1. The user creates a **bootstrap token** by hand: Account Settings Read + Account API
   Tokens Edit, valid until tomorrow (the dashboard's Custom expiry, today to tomorrow), and pastes the account ID and the token.
2. clx.cx checks it with `GET /accounts/{id}/tokens/verify`, creates a `pending` record (so two
   connections cannot run at once), and gets permission group IDs by name from
   `GET /accounts/{id}/tokens/permission_groups` (this is the catalog of groups, not the rights of
   the token sent — the rights are checked by probe calls in step 4).
3. The bootstrap token creates the **working token**: one account, all its zones, valid for 1 year.
4. The working token is checked: the `policies` in the creation answer are compared with the
   required permission groups and resources (account, zones); read rights — by probe GETs from the
   table below; write rights are proven by the install itself (§4), and a 403 there is shown to the
   user. Then the bootstrap token is deleted, retrying until confirmed; if that fails, the user gets
   a mandatory "revoke the token by hand" instruction. The bootstrap token is never stored or
   logged; if its `expires_on` is more than 49 hours away — a warning (ADR 0049).

| Operation | Endpoint | Right |
|---|---|---|
| verify the token | `GET /accounts/{id}/tokens/verify` | (any account token) |
| account name | `GET /accounts/{id}` | Account Settings Read |
| D1: create, delete, schema, totals, breakdowns | `/accounts/{id}/d1/database[/{db}/query]` | D1 Read, D1 Write |
| worker: upload, read, delete, secrets, cron | `/accounts/{id}/workers/scripts/{name}[/secrets\|/schedules]` | Workers Scripts Read, Write |
| the user's zones | `GET /zones?account.id=` | Zone Read |
| routes: list, create, delete | `/zones/{zone}/workers/routes` | Workers Routes Read, Write |
| account usage for upgrade advice (§8) | `POST /client/v4/graphql` | Account Analytics Read |
| link hosts: custom domains of `clx-edge` (Cloudflare makes their DNS records) | `/accounts/{id}/workers/domains` | Workers Scripts Write, Zone Read, Workers Routes Write — no DNS right (checked live, §13 item 2) |

   Not taken: KV, Pages, Transform/Redirect Rules, SSL, WAF, Firewall, Cache, zone Analytics, API Tokens
   Edit. No Pages right is needed: a route on a Pages host runs without one (§13 item 9, checked
   05.10.2026).
5. Storage: AES-GCM-256, random IV, AAD = record ID + Cloudflare account ID (a ciphertext cannot be
   moved to another account). The key comes from the `MASTER_KEYS` keyring (`key_id → secret`):
   encrypt with the current key, decrypt by the record's `key_id`; rotation — a new key in a second
   secret `MASTER_KEYS_NEXT` goes in front of the ring, the cron re-encrypts, then the new key becomes
   `MASTER_KEYS` (`scripts/rekey.mjs`, [ADR 0038](./decisions/0038-master-keys-rotation.md): a secret cannot be read back). The ciphertext sits in the account's own row of D1
   `clx`, next to its metadata (token ID, expiry, account ID, `key_id`): a renewal swaps secret and
   metadata in one statement, and D1 reads are consistent where KV's are not (stage 2 review).
6. Token state:
   - `401` or `verify` ≠ active → `revoked`, calls stop, the user gets an e-mail;
   - `403` → `permission_error` with the endpoint and Cloudflare's error code; the token is left
     alone — this may be a missing right or plan on one resource. An install stopped by a missing
     workers.dev subdomain (`10063`) may be tried again without a new token; any other
     `permission_error` waits for one ([ADR 0027](./decisions/0027-workers-subdomain-for-crons.md));
   - an hourly cron runs `verify` on the tokens checked longest ago (200 a run, so each about daily for up to ~4,800 accounts); 30 days before expiry — a "renew the connection"
     e-mail (a new bootstrap).
7. Limit: one Cloudflare account per clx user on the `free` plan, up to 50 on the `api` plan (§15);
   one Cloudflare account belongs to one clx user. Through the API the bootstrap token arrives in
   the request body (`POST /v1/accounts`) and is handled exactly as above, **within that request**:
   the answer comes only after the working token is stored and the bootstrap deletion attempted, so
   the bootstrap token never has to outlive the request; only the install (§4) continues in the
   background, with the working token.
8. **Who owns a connection made through the API.** The clx user that connected the account — for
   an integrator, the integrator, acting for its customer. The customer's control is the working
   token and the resources in their own Cloudflare account. Revoking the token stops clx.cx from
   changing or reading anything there (§3 item 6), but the installed worker keeps counting,
   redirecting and pushing until it is removed: deleting the `clx-edge` worker (or its routes) stops
   everything at once, and the recorded resources (§4) carry fixed names so the customer can find
   them. Moving an account to
   another clx user = disconnect, then connect again. A customer-facing audit view is not in v2.
9. **A Global API Key instead of the bootstrap token** ([ADR 0052](./decisions/0052-global-key-connect.md)),
   from a signed-in page only — an API key gets `403 session_required` and MCP does not offer the field, so
   an agent never asks a user for it (an agent that holds one makes the bootstrap token with it
   itself, `/agents#mint`). The login's key and e-mail (`global_key: {email, key}`) take
   the bootstrap token's place in steps 2–4: the account is read with them (there is no token to
   verify), they make the working token, and an orphan or a token that fails its check is deleted
   with them. They are used within the request and kept nowhere as a credential — not in
   `operations`, `cf_calls`, the answer or the logs (an error's text has both cut out); the
   idempotency record holds only the body's hash. (The account's name, which Cloudflare makes from
   the owner's e-mail by default, is kept as with any connect.) Nothing is deleted at the end: the
   key is the user's own; an operation begun with a bootstrap token and resumed with a key warns
   `bootstrap_not_deleted`. A key sent as `bootstrap_token` is refused before any call (40 hex, an
   old token's shape too, excepted); both fields at once are `400`. Without `cf_account_id` (absent,
   not empty) the login's accounts are listed (`GET /accounts`): one is connected, several answer
   `409 account_choice` (`connected` — past the connect, not `pending` or `bootstrap_lost`) for the
   user to tick, one request per account, each on its own. Cloudflare refusing the pair (9103,
   9106, 9107, a malformed key 6003/6103, any `400`/`401`) is `invalid_global_key`; another `403`
   (no Super Administrator role there) is `global_key_permission_error`. The bootstrap token stays the recommended way: the key is a
   root credential over every account of the login, and Cloudflare has been refusing such keys
   account by account since 28.10.2026 (`9103`).

## 4. Deploy and updates

- **One bundle** `clx-edge` — the same code for everyone; the deployment's own settings are in
  bindings (`HOOK_URL`, `BUNDLE`, `DEPLOYMENT_ID`) and the secret `EDGE_KEY`, the sites and links in
  the synced config (§6). The bundle is built from `edge/worker.ts` into the committed
  `edge/bundle.gen.ts` (code, sha256, `compatibility_date`); a test rebuilds it and compares, and
  `edge/released.json` lists the sha256 of every bundle ever committed — the code clx may call its
  own. Before a rollout it is checked with `GET /admin/edge/bundle-info` (a broken bundle must never
  reach all accounts at once).
- **Resource ownership.** clx.cx records what it creates: the database UUID, route IDs, custom domain IDs (link hosts, §6), and a mark
  that the `clx-edge` script is ours — set just before the upload, cleared only when clx has deleted
  it. If `clx-edge` (worker or database) already exists and is not in our records, the install stops
  with `name_taken` and touches nothing — except a `clx-edge` worker whose code is a clx bundle in an
  account where the operations log shows an earlier clx install had its upload of a new script
  accepted (`script_put`): an undo or a disconnect that could not delete it left it there, and the
  install takes it back (ADR 0028). An undo right after its own accepted upload does not take "no
  such script" for an answer — a new script may not read yet — and keeps the mark; a disconnect
  within 15 minutes of an accepted upload names such a script as left rather than deleting it
  unread. Rollback and disconnect delete only what is recorded.
  Before replacing or deleting the script, clx.cx reads its code (`GET …/workers/scripts/clx-edge`,
  the `worker.js` part of the multipart answer — byte for byte what was uploaded, checked
  05.10.2026): if its sha256 is not in `edge/released.json` — `resource_drift`, and the script is
  left alone. The check is repeated right before every upload and every rollback, but it and the
  upload are two calls — Cloudflare has no conditional create — so a `clx-edge` made by someone
  else in the moment between them would still be overwritten; the window is one API call, not a
  step. A failed return to the previous version leaves the account `connected` with no bundle
  claimed (`serving_unknown`), so a reinstall sets it right.
- **Schema migrations** — one ordered list `edge/migrations.ts`. D1 refuses `PRAGMA user_version`
  (`SQLITE_AUTH`, checked 05.10.2026), so the number of the last migration applied is kept in the
  table `meta` under the key `schema`. clx.cx applies them through the D1 REST API **before**
  uploading new code, each in one call with its number; every migration is re-runnable
  (`IF NOT EXISTS`) and compatible with the previous code version (additive only: new tables and
  columns with defaults). The worker reports its `schema` in `setup_ok` and the heartbeat.
- **Operations.** An install or an update is an operation of recorded steps (§15). The request that
  starts it answers `202` and runs the first steps after the answer; the clx.cx cron runs **every
  minute** (the hourly jobs at `:20`) and resumes an operation that stalled from its last recorded
  step, and ends a self-check that is overdue. A passing failure (Cloudflare `5xx`, `429`, network)
  is retried by the cron, at most 10 runs; any other failure undoes the operation at once.
- **Install** (every step is checked):
  1. what is there: the account's scripts and their cron triggers (only scripts with a `scheduled`
     handler can hold one; 5 in use → `cron_limit`; 4 in use → only the self-check cron at step 4),
     and `clx-edge` by name → `name_taken` (a clx bundle an earlier clx install made here is taken back);
  2. D1 `clx-edge` (or the recorded one, if it is still there) + migrations; the step is recorded
     before the create call, so a resumed step adopts a database it finds by name;
  3. the worker key: 32 random bytes, we keep only its SHA-256; on reinstall the previous hash is
     accepted for one more day;
  4. upload the script (`PUT …/workers/scripts/clx-edge`, `compatibility_date` fixed in the bundle)
     with the key as a `secret_text` binding in the same upload — one call, no separate secrets
     step — then the cron triggers: the **every-minute** self-check and the working `5 * * * *`
     together. Changing a new script's crons takes effect up to ~1.5 hours late (measured
     06.10.2026), so the working cron is not left for after the self-check —
     [ADR 0007](./decisions/0007-both-crons-at-upload.md). An account whose Workers pages were
     never opened has no workers.dev subdomain and refuses crons (`403`, `10063`): clx gives it one
     (`PUT /accounts/{id}/workers/subdomain`, a random name that says nothing of clx, recorded in
     the operation) and sets the crons again — the dashboard does the same on a first visit, and
     API-uploaded scripts are not served there ([ADR 0027](./decisions/0027-workers-subdomain-for-crons.md));
  5. self-check: within the next minute the worker sends `setup_ok {deployment_id, bundle, schema}`
     to `HOOK_URL/setup` with `Bearer EDGE_KEY`; `deployment_id` is single-use and passed as a
     binding of this deployment, so an old or delayed `setup_ok` cannot count for another
     deployment. When all three fields match, clx.cx drops the self-check and keeps the working
     cron `5 * * * *` alone. One
     cron run must be enough: while clx.cx answers `503` (the run has not recorded its step yet,
     or holds the lease) or fails, the worker asks again every 5 s for up to 50 s; `401` or `409`
     ends the run.
  **An install is in service from step 4** — `ready` as soon as the script, its database and the
  cron are in place: serving the script and the collector needs no cron. The `setup_ok` of step 5
  only confirms it. The cron of a *new* script is unreliable at first (measured 05.10.2026 on five
  installs: first run after ~4.5, ~5.5 and ~6.5 minutes; once at once and then not for 14 minutes;
  once not at all within 15 minutes), so an install with no `setup_ok` within 15 minutes is **not**
  undone: clx.cx drops the self-check cron anyway and marks the account `not_confirmed`; whether the
  cron runs is then shown by the heartbeat of the pushes (§7, "no connection" after 26 hours) —
  [ADR 0003](./decisions/0003-install-without-cron.md).
  A failure in steps 1–4 deletes what this run created (but a workers.dev subdomain it gave the account, ADR 0027). A reinstall (`POST /v1/accounts/{id}/install`) over our
  own script is the same install: it keeps the database, and on failure returns to the script's
  previous version as an update does.
- **Update** — still undone without its `setup_ok` within 15 minutes (the cron of an existing
  script fired after 40–49 s on 05.10, but after 3.7–11.3 minutes in the 06.11 rollout to 47
  accounts — `docs/cloudflare-facts.md`): drift check → migrations → upload the new script with a new `deployment_id`, keeping
  the key (`keep_bindings: ["secret_text"]`) → the self-check and working crons (as step 4) →
  self-check (as step 5) → the working cron alone. Before the upload clx.cx records the version serving now (`GET …/deployments`); if
  the cron or the self-check fail, that version is deployed again at 100%
  (`POST …/workers/scripts/clx-edge/deployments`) and the `5 * * * *` cron restored — no old bundle
  has to be kept. Checked on a Free account 05.10.2026 with the working token's rights: versions,
  deployments and the rollback work; after a rollback the script's code endpoint still shows the
  latest *uploaded* version, which is a clx bundle too, so the drift check holds. Rollout — by an
  admin command (`POST /admin/edge/rollout`, an admin's page session), to every installed account or
  a list, with `dry_run`; the operations table holds each account's result. The command only starts
  the updates: the per-minute cron runs them, ten a run, and a run's passing failure is kept in its
  operation (`last_error`: step, message, time). It is run by
  `scripts/rollout.mjs`: one account first, the rest only once its update is confirmed
  ([ADR 0032](./decisions/0032-edge-rollout-order.md)). Compatibility: the
  receiver accepts body version `v` of the current and the previous release.
- **Liveness:** a heartbeat in every push (§7): bundle sha256, `schema`, last error, queue
  depth, the latest config commit, the counters of dropped items. Every hourly run pushes at least
  once — with nothing to send, an empty push — so silence means the worker is not running. 26
  hours of silence — "no connection" in the UI and one e-mail to the user when it begins. A push
  ends it; an account with no connection still takes new sites, but a rollout skips it (its update
  would wait for a `setup_ok` that will not come).
- **Disconnecting clx** by the user: the working token removes the recorded routes and custom domains, deletes the
  recorded worker (if its code is a clx bundle) and database; we delete the ciphertext. What could
  not be deleted — the token is revoked or lacks a right, the worker was changed — is listed in the
  answer for the user to remove by hand. The working token cannot delete itself (it has no API
  Tokens Edit right and never will) — the user revokes it in Cloudflare from a link, or pastes a new
  bootstrap token and clx deletes the working one with it. Totals on clx.cx are deleted after 30
  days (or at once, by a button).
- **Worker cron:** one, `5 * * * *` (Free allows 5 crons per account); while an install or update
  is checked, the every-minute self-check runs next to it. The `workers.dev` address
  of a script uploaded through the API is off by default (checked 05.10.2026); the worker answers
  `404` there anyway, so a pass-through never loops.

## 5. Counter

- **Route** `example.com/<path>/*` → `clx-edge`. clx issues `<path>` when a site is added, different
  for every site. The worker does not touch the rest of the site. If the pattern already has someone
  else's route — refuse (`route_conflict`), never overwrite. Sites served by Cloudflare Pages on the
  same host are the main case for integrators — see §13 item 9.
- **Site config in the worker.** The bundle is the same for everyone, so each site's settings reach
  the worker the way links do — in the versioned config synced from clx.cx (§6): host, target `s<id>`, the
  current `<path>`, `<c>` and `<s>`, the generated script, excluded paths, and the retiring paths of
  past rotations with their expiry. A request whose host and path are not in the active config
  is passed through to the origin.
- **Rotation** (`rotate`, §15): a new seed gives a new `<path>` and names; clx.cx records the new
  seed as the rotation under way, creates the new route, records its ID, syncs a config with both
  paths, and after 30 days (cached pages) syncs one without the old path and deletes the old route
  by its recorded ID. A rotation that dies after Cloudflare made the route is finished by a retry
  with the recorded seed, the route adopted by its pattern; not retried, it is undone by the cron
  (the route deleted by its pattern, the seed forgotten): the call that died answered no rotation,
  so a retry after that rotates once, afresh. Deleting a site deletes every recorded route of it;
  a route still in the making (a new site's or a rotation's, recorded by pattern only) is looked for
  under the account's lease that call holds, and a disconnect finds it by its pattern too.
- **Low footprint.** The goal is that the counter adds **no static signature** shared by sites —
  nothing in the page source, the URLs or the answers that a footprint scan, a crawler or an ad
  blocker list could match across sites or to clx:
  - per site, from a random seed kept on clx.cx: `<path>` (one or two segments of 4–12 characters
    that read like an ordinary site path, never `clx`, `stat`, `track`, `count`, `beacon`,
    `analytics`), the collector name `<c>` and the script name `<s>.js` — all different per site;
  - the snippet code is **generated per site** from the seed: its own identifier names, its own
    order of statements and one of two equivalent forms (`navigator.sendBeacon`, `fetch` with
    `keepalive`), no comments, no literal shared by all snippets except the browser's own API names;
  - the snippet is stable for a seed — rebuilding a site gives the same bytes — and changes only on
    `rotate`, or when clx changes every snippet's code (once so far: 01.11.2026, a page restored from
    the back-forward cache is counted — [ADR 0039](./decisions/0039-back-forward-cache.md)). An
    embedded snippet keeps working as it was; the served script's worker copy follows within minutes,
    browsers and caches holding the old one for up to a day (`max-age=86400`);
  - the answers add no clx header and no clx text: the collector answers `204` with
    `cache-control: no-store`; the script is served as `text/javascript` with the cache headers of an
    ordinary static file; **every other request under `<path>/`** — another method, a probe, a typo —
    is passed through to the origin, so it gets the site's own answer (its own 404);
  - the beacon goes to the site's own host — no third-party host in the page (an external site,
    below, is the exception);
  - what remains, stated plainly: an active observer can still see the *behaviour* — a same-origin
    POST of the referrer on every page view answered with an empty `204` — and Cloudflare's own
    headers and timing are the same as on any Cloudflare site. Hiding from Cloudflare or from whoever
    has access to the account is out of scope.
- **Snippet** — an inline script under 600 bytes (a zone site's; an external site's names its collector host, §5 below) that sends `document.referrer` to `/<path>/<c>` on
  load, and an empty body on SPA address changes (`pushState`/`popstate`) and when the page comes back
  from the back-forward cache (`pageshow` with `persisted`). Alternative — `<script defer
  src="/<path>/<s>.js">` (the same code, served by the worker, cached for a day). Both forms come from
  the API (§15) for embedding at build time.
- **Collector** `POST /<path>/<c>`. The counter is **not fraud-resistant**: the path is visible in
  the HTML, and `Origin`, `Referer`, UA and body can be forged by any client. The checks below drop
  browser noise and cap quota use, but do not prove authenticity.
  - body — `text/plain`, up to 2 KB (the stream is cancelled once 2 KB are in; nothing beyond is
    kept or parsed), UA — up to 512 characters;
  - site — by `Host` and `<path>` from the active config (+ matched against `Origin` when
    present);
  - page — the path from a same-host `Referer`, up to 200 characters, **without query and
    fragment**; segments that look like an e-mail, a UUID or a long number/hex (≥ 16 characters) are
    replaced with `:id`; plus the site's list of excluded path prefixes;
  - source — the host from the body (the first absolute URL), own host → empty;
  - country — `request.cf.country`; IP — `cf-connecting-ip`; browser and OS — from the UA; device —
    by UA (`Mobile|Android|iPhone`);
  - **exact totals and capped detail are separate.** Every counted event adds 1 to the target's
    totals row — `totals(target, day, views, bots, …)`, one row per target and day; for sites it
    also has 24 hourly columns — so totals are always exact, whatever the caps below drop. A totals
    row is the source of the target's hour and day items for clx.cx (§7); when the day closes,
    its totals and visitor count are copied into `final_days`, which holds the final day item until
    clx.cx accepts it (a new table, not new columns: `ALTER TABLE ADD COLUMN` cannot be re-run —
    [ADR 0002](./decisions/0002-final-days-table.md)). A
    totals row is deleted once its day is closed, its final item gone and the day 2 days old (or
    after 31 days, when clx.cx would refuse it anyway); clx.cx keeps the 400-day history;
  - **detail caps** — what bounds the breakdown tables (sizes in §8): per hour, at most 299
    `views_hourly` combination rows per target and 1,500 per Cloudflare account (all targets
    together, every `(other)` row included). A view whose combination row does not exist and cannot
    be created goes to:
    - the target's own `(other)` row when the target has reached 299 and the account is under
      1,500 (that row is the target's 300th and counts towards the account);
    - the single account-wide `(other)` row (target `*`) when the account has reached 1,500.
    So the account holds at most 1,500 + 1 rows an hour. A target's report shows the views it lost to
    the account-wide row as "not broken down" (= its exact total − its retained detail);
  - **how D1 enforces the caps** (not isolate memory): `rows_hourly(scope, hour, n)` counters for
    each target and for the account are kept by an `AFTER INSERT` trigger on `views_hourly`, so a
    counter moves only when a row was really inserted — a conflict or a retry adds nothing. The view
    is one `batch` of four statements, each with its own predicate, none relying on `changes()`:
    (1) `UPDATE` the combination row if it exists; (2) `INSERT` it `WHERE NOT EXISTS` (the row) `AND`
    the target counter < 299 `AND` the account counter < 1,500, `ON CONFLICT DO NOTHING`; (3) upsert
    the target's `(other)` `WHERE NOT EXISTS` (the combination row) `AND` the target counter ≥ 299
    `AND` the account counter < 1,500 (or the target's `(other)` row already exists); (4) upsert the
    account-wide `(other)` `WHERE NOT EXISTS` (the combination row) `AND NOT EXISTS` (the target's
    `(other)` row) `AND` the account counter ≥ 1,500. Exactly one of them writes;
  - the daily rollup keeps the same shape: at most 299 rows per target and 1,500 per account per
    day (all `(other)` rows included), the busiest combinations first;
  - **storage backpressure** (§8): at 400 MB the collector stops creating combination rows (views
    go to `(other)`; totals stay exact);
  - IP, UA and body are written neither to the database nor to the log (`console.*`);
  - the answer to a `POST` is always `204 no-store`, whether the beacon was counted or dropped.
- **External sites** (Pro, [ADR 0037](./decisions/0037-external-sites.md)) — a site added with a
  `collector_host`, whose own host is in no zone of the account (`kind: external`; the others are
  `zone`; a host that is in one must be added without `collector_host`, as a zone site):
  - its beacons go to the **collector host**: a host in a zone of the same account that already
    answers through Cloudflare (proxied) — clx makes no DNS record; the page suggests the host of an
    active site in that account. Never a link host, and a link host is never a collector (a link
    host passes nothing through). Its own seed gives a route `<collector host>/<path>/*`, made and
    removed as any site's, on the collector host's zone;
  - **one path for life**: it is not rotated (`400 invalid_request`) — its config key is its path,
    and a rotation would leave retired keys an incremental sync cannot withdraw. A site on a blocker
    list is deleted and added again;
  - its path never meets another on the collector host (two paths meet when one is the other or lies
    under it), checked **under the account's lease** against every path the account's sites hold on
    that host (external sites' and the zone site's current, rotating and retiring ones), so
    `ensureRoute` never adopts another site's route as its own. An external site's seed is drawn and
    recorded under the lease when it is added (another operation holding it → `409
    operation_in_progress`) and never drawn again; a zone site's is checked under the lease before
    its route is made and drawn again on a match while it is still `route_pending` (its config is
    keyed by its host, so the worker simply gets the new path); a rotation draws under the lease;
  - its config is the key `ext:<collector host><path>` — target, names, script, excluded paths and
    `origins`: the host names allowed, its host with and without `www.` (§6); one key for the site's life, so a delete or a
    pause withdraws exactly it. The worker looks there when the request's host has no site path
    that matches, by the first two segments of the path, then by the first;
  - its collector answers CORS: the snippet sends a simple `POST` (`fetch`, `keepalive`,
    `text/plain`, mode `cors`), for which the browser always sends the page's real `Origin` (a
    no-cors one may carry `null` under a strict `Referrer-Policy`). `Origin` must parse as
    `http://` or `https://` with no port other than the scheme's own, its host name (lower case) in
    `origins`: then `204 no-store` with `access-control-allow-origin` set to the `Origin` exactly as
    sent; without one, `null`
    (a sandboxed document) or another, the beacon is dropped and the `204` has no such header. A
    cross-site `Referer` carries only the origin, so the body says the page: the first line is
    `location.pathname`, the second `document.referrer` (an SPA change sends the path alone). The
    page and the source are cut as above; the rest is the common count. IP and country are the
    visitor's — the browser reaches Cloudflare directly;
  - its snippet comes from the same generator with the absolute address `https://<collector
    host><path>/<c>`, or as `<script src="https://<collector host><path>/<s>.js">`; no `<img>`
    pixel. A page whose CSP limits `connect-src` (and `script-src`, for the tag) must allow the
    collector host — the page says so;
  - **the footprint promise does not hold**: the page carries the address of another host — the
    user's own, not the page's — and an integrator's external sites on one collector share it. Said
    so on the page and on the site;
  - hosts: a live zone site's host stays unique across clx; a user holds a host once, as a zone or
    an external site; an external site reserves its host for no one else (owning a host off
    Cloudflare cannot be shown, and counts come only from pages that carry the snippet);
  - it needs a bundle that serves `ext:` — at or after the first such in `edge/released.json`; an
    account on an older one is refused `409 update_required` until its update (ADR 0032).
- **Bots** — the classifier `edge/bots.ts` (UA signatures, `headless`). `request.cf.botManagement`
  is empty without paid Bot Management (docs `workers/runtime-apis/request`, 04.10.2026) — not
  used. Bots are counted separately. AI agents are three categories, as their vendors describe
  them: `ai_training` (crawlers collecting for training), `ai_search` (indexing for an AI's search
  answers) and `ai_user` (a fetch on a person's request: ChatGPT-User, Claude-User,
  Perplexity-User and the like); the last two are matched first ([ADR 0051](./decisions/0051-ai-agents-apart.md)).
  A site's report sees a bot only if it runs the snippet, which these fetchers mostly do not; a link
  counts them from the request itself.
- **Visitors** — `sha256(day salt | target | IP | UA)` (target — a site or a link, so hashes of
  different links cannot be matched), PK `(target, day, vhash)`; the salt is random and kept in the
  user's D1; hashes and salt are deleted when the day is closed. The metric over a period is the
  **sum of daily uniques** (and labelled so in the UI): one person on two different days counts as
  two.
- **Storage on the user's side** — every table carries a `target` dimension (`s<id>` for a site,
  `l<id>` for a link): `totals` (exact, one row per target and day), `views_hourly`/`views_daily`
  (target, hour or day, page, source, country, device, browser, OS → views; capped), `visitors_daily`
  (hashes of the open day) / `visitors` (daily counts), `bots_hourly`/`bots_daily` (category →
  hits), `salts`, `closed_days`, `final_days` (closed days' totals with visitors, until clx.cx
  accepts them); plus `cfg`/`commits` (§6), `outbox` and `sync_status` (§7).
- **Worker cron** (hourly). On Free one invocation may make at most 50 D1 queries, and every
  statement of a `batch` counts. Each run works to a fixed **query ledger** and leaves the rest for
  the next hour:

  | Step | Queries at most |
  |---|---|
  | read `meta` (cursors, counters) and the latest config commit (§6) | 1 |
  | find the days to close | 1 |
  | close past days, at most 3 — set-based `INSERT … SELECT … GROUP BY` with window functions for the caps, one `batch` per day: hours → days with the caps above, the day's totals with its visitor count into `final_days` (pending for clx.cx), deleting hashes, salt and the day's `rows_hourly` counters, a mark in `closed_days` (a failure leaves the day open as a whole) | 3 × 7 = 21 |
  | queue the closed hours after the `outboxed_through` cursor and the running day snapshot; the cursor moves in the same `batch` | 3 |
  | delete expired data, one table per run in turn | 3 |
  | send: at most 6 pushes (§7) — `outbox` parts first, then pages of `final_days`; each a read, then one `batch` of the delete or rewrite, the attempt counts and the `sync_status` drop counters — as many as fit in what the steps above left | ≤ 6 × 4 = 24 |
  | record or clear the last error | 1 |
  | **total** | **≤ 49** — the run counts its queries and stops sending first |

  An ordinary run queues two parts (the hour's items and the running snapshot) and sends them.
  Catching up after 3 days down: one part per account-hour (72), plus pages of final days; the
  first run closes the 3 days and has room for 4 pushes, every later run sends 6 while 2 new parts
  arrive, so the backlog drains by 4 a run — about 18 runs, within a day. The ledger is a test: a
  fake D1 counts statements per run.
- **Cron triggers.** Free allows 5 per account. Before the install (§4) clx.cx counts the cron
  triggers of the account's scripts; with 5 in use the install stops with `cron_limit` and says
  which scripts hold them. clx needs one, and a second one while an install or update is checked;
  with only one free the self-check goes alone and the working cron follows its confirmation.

## 6. Short links, QR, rules

- **Link hosts** ([ADR 0024](./decisions/0024-link-host-per-site.md)) — **as many per Cloudflare
  account as the plan has sites** (counted per user, deleted ones not), so that each site of a
  network can have its own and its links share nothing with another site's
  (`POST /v1/link-hosts`):
  - `{site_id}` — a host under the site's host (`www.` dropped) with a **random label of 3 characters**
    `[a-z0-9]`: `k7q.example.com`; `{account_id, host}` — a host the user names, in one of the
    account's zones;
  - clx makes it a **Workers Custom Domain** of `clx-edge` with the working token's own rights
    (`PUT /accounts/{id}/workers/domains`): Cloudflare creates the proxied DNS record and the
    certificate, and the host answers within seconds; no route. A host that already has a DNS record
    is refused by Cloudflare (`409`, code `100117`) — someone's record is never taken over: a random
    label is tried again with another (up to 5 times), a named host ends `conflict` with
    `error.code` `dns_record_exists`. Checked live — `docs/cloudflare-facts.md`;
  - states: `pending` (being made; the minute cron retries), `active`, `conflict`, `deleted`; a host
    enters the worker's config and takes links (`409 link_host_not_ready` before) only once `active`,
    so a random label may still change while it is pending; a deleted host's name stays taken until
    its custom domain is removed;
    `config` `pending` → `synced` as for a site. `DELETE /v1/link-hosts/{id}` is refused while live
    links are on it (`409 link_host_in_use`); deleting removes the custom domain and with it its
    DNS record. Deleting a site leaves its link hosts (their links may be printed);
  - clx deletes only a custom domain it recorded and whose service is `clx-edge` (§4 ownership);
    disconnecting removes them all before the worker;
  - a site's host cannot be a link host nor the reverse, and a link host cannot be a link's target
    (no loops). The whole host is the worker's and has no origin: nothing on it passes through — a
    path that is not a code, an unknown code or a method other than `GET`/`HEAD` gets a plain `404`
    with no clx text.
- **Link:** a code (3–32 characters `[A-Za-z0-9_-]`, chosen or a random 6) → target; `302`,
  `cache-control: no-store` (every click must reach the worker), no other headers and no body. A
  click (`GET`; a `HEAD` is redirected, not counted) is written as a view of target `l<id>` (page —
  where it was sent, see Rules below; source — the `Referer` host, or `qr`), with its daily visitor hash like a site's; a bot is
  redirected too and counted as a bot. The code never changes (printed QR codes carry it): a new
  code is a new link; a deleted link frees its code and keeps its totals. A link belongs to one link
  host and its code is unique on that host; the worker looks a link up by the host and the code.
  Config keys: `linkhost:<host>` and `link:<host>/<code>` (ADR 0024; ADR 0008 had one host and
  `link:<code>`).
- **QR** — SVG via `@spintax/qr-svg` (§11), built on clx.cx (download as SVG; `GET
  /v1/links/{id}/qr.svg`, error correction M, an optional `size` in pixels). The address in the QR
  is `k7q.example.com/<code>?q`; the worker records `?q` as source `qr` and does not pass it on.
  Built on clx.cx, not in the browser, so that API clients get it too.
- **Rules:** `{countries?, devices?, bots?, url}` — countries as ISO alpha-2 codes (`cf.country`), devices
  `mobile`/`desktop` (as the collector tells them), bots as the categories of `edge/bots.ts`
  (`search`, `ai_training`, `ai_search`, `ai_user`, `monitoring`, `ad_review`, `social_preview`, `headless`, `other`, by
  User-Agent), at least one of the three; the first match wins, otherwise the main target. Up to 10
  rules per link. A rule with `bots` takes only bots of those categories, never a browser; a rule
  without it takes bots as before — a rule for bots goes above the others. Only a redirect, no
  block. A rule that one rule above it takes every visitor of (each of that one's conditions absent
  or holding all of its own, both devices counting as none) is never used, so a list with one is
  `409 rule_unreachable`, details `{field: "rules[j]", shadowed_by: i}` — pairs only, not several
  rules covering one together; saved links are not checked again (`unreachable` in
  `edge/contract.ts`, [ADR 0042](./decisions/0042-unreachable-rules.md)). A worker before it ignores `bots` and would send everyone to such a rule, so a rule with
  `bots` is `409 update_required` until the account's `bundle` is that release or later
  (`BOTS_SINCE`, as external sites, §5); a rule naming `ai_search` or `ai_user` likewise until the
  release that tells them apart (`AI_BOTS_SINCE`, ADR 0051) — an older one never returns them; a
  worker taken back by hand matches a saved rule's bots as its own release counts them. In the worker's config a link's `rules` never holds a rule
  with `bots`; the whole ordered list goes in `all` (only when there is one), which only a worker
  that knows `bots` reads, so an older one — on any path — can only miss such a rule
  ([ADR 0041](./decisions/0041-bot-rules.md)). A click records where it was sent — the
  matched rule's conditions, sorted, and URL (`AT,DE;mobile>https://…`; past 40 countries the first
  40 and `+N#<fingerprint>`) or the main target (`>https://…`), the first 512 characters (`destinationOf` in
  `edge/contract.ts`) — in its row's `page`, which a
  link has no other use for: no new column or migration, and while the rules stay the same no
  extra row (the destination follows from the country and the device, already in the row). A bot's
  click records no destination (it counts as a bot, by category), so a rule with `bots` never shows
  among them.
  Clicks counted by a bundle before this record `''` ([ADR 0019](./decisions/0019-link-flows.md)).
- **Targets:** `https://` only, not on a link host of the account (no loops), up to 2048 characters.
- **Sync clx.cx → worker** — everything the worker serves for the account: its sites (config of §5)
  and its links with rules. A delete-then-insert sync can leave sites or links without settings for
  as long as the second half fails, and rewriting everything on every change would cost an account
  with 10,000 links ~20,000 D1 writes per edit. So config is **immutable versions plus a commit
  log**, and a change costs writes only for what changed:
  - every sync has a `revision` (a growing per-account number that clx.cx issues in the same
    transaction as the change) and a random `sync_id`. It writes **new rows only** —
    `cfg(key, revision, sync_id, deleted, data)`, where `key` is a site host (an external site's
    collector host and path, §5) or a link code and a
    deletion is a row with `deleted = 1` — and never touches existing rows;
  - the sync becomes visible in one statement, which is atomic on its own:
    `INSERT INTO commits (revision, sync_id) SELECT R', U WHERE (SELECT max(revision) FROM commits)
    = R`. A late or repeated job — even a Cloudflare request that timed out on our side and executed
    later — either fails this condition or has a `sync_id` that no commit names, so its rows are
    **never visible**; rows of an abandoned sync stay invisible the same way;
  - the worker reads one key in one query: the row with the greatest `revision` among those whose
    `(revision, sync_id)` is in `commits`, then `deleted = 1` means "none" (index on
    `(key, revision)`). Nothing can change between two reads of the same request;
  - sync jobs of one account run one at a time and are coalesced, so 500 sites added in a minute
    become a few syncs, not 500; a large change goes in chunks of at most 100 rows per REST call
    before the commit;
  - cleanup after a commit: rows whose `sync_id` is in no commit and that are older than an hour,
    and versions superseded by a newer committed version. Commits are never deleted; a rollback is
    a new forward revision whose rows restore the earlier values;
  - every sync starts by reading the worker's latest commit: a new database (reinstall) starts
    from 0 and gets every site; a database whose head is *ahead* of clx.cx's revision (restored
    from elsewhere, changed by hand) is not trusted — clx.cx moves its revision above that head and
    writes every site again (found on clx.cx's next sync of that account, or, with no change
    pending, by the worker-side check below); a site that is deleted or in `route_conflict` is
    written as deleted;
  - a check from the worker side — every push's heartbeat carries the worker's latest commit
    (`revision`, §7). When no sync of the account is pending and none finished in the last 10
    minutes (the worker reads its head shortly before it pushes, and a sync may commit in between),
    a commit other than the one clx.cx synced means the database was changed elsewhere: clx.cx
    moves its revision above both and writes every site again, as for a head found ahead. (Planned
    first as a separate `GET /hook/sync` compared by the worker; the heartbeat carries the same
    number at no extra request, and clx.cx is the side that knows whether a sync is in flight —
    [ADR 0001](./decisions/0001-sync-check-in-heartbeat.md).) The worker never writes config itself;
  - config has a size budget per Cloudflare account — 50 MB of `data`, counted by clx.cx before it
    syncs; over it the change is refused (`storage_limit`, §15);
  - a link and site cache in isolate memory — 60 s, for speed only.
- **Abuse** is the domain owner's responsibility; on clx.cx: an `/abuse` page (not in the footer since 11.10.2026: clx.cx carries no one's links; linked from the terms) and disabling a clx
  account by an admin command (a sync that deletes every key).

## 7. Totals on clx.cx

- **What is sent** — totals only, no breakdowns, as items of two kinds:
  - hour and running day, **sites only**: `(target, hour) → views, bots` (final for a closed hour)
    and `(target, day, as_of_hour, final = false) → views, bots, visitors`, a snapshot as of the end
    of `as_of_hour`. They are queued in `outbox`, one row per **closed hour of the whole account** —
    not one row per target, so the queue does not grow with the number of sites and links; an hour
    with more than 2,000 items is queued as several parts;
  - **final day**, sites and links: `(target, day, final = true) → views, bots, visitors`. It is not
    copied into the queue: the day close writes it to `final_days` (§5), the worker sends it from
    there and deletes the row when clx.cx has accepted it. Links send only this — their "today"
    comes from the user's D1 with the breakdowns.
  Daily totals are computed by the worker (it has all the hours); clx.cx does not recompute days
  from hours.
- **Body** (`v: 1`, up to 2,000 items and 256 KB): `{ v, bundle, schema, queue, revision,
  error?, dropped?, items: [...] }` — one `outbox` part, or a page of pending final days (an
  empty `items` when nothing waits: the heartbeat); every item has its own `id` within the body;
  `revision` is the worker's latest config commit (§6), `dropped` its counters from `sync_status`.
  The shapes are in `edge/contract.ts`. The body carries no account.
- **The receiver `POST /hook/push` does not trust the body:**
  - `Bearer EDGE_KEY` → SHA-256 → the current or previous hash → the internal `account_id`;
  - a strict schema: known fields only, `target` belongs to the account, `hour`/`day` not in the
    future and not older than 31 days, numbers — integers ≥ 0 and ≤ 10⁹, the strings
    `bundle`/`schema`/`error` — up to 200 characters;
  - answer `200 {accepted: [id], rejected: [{id, reason}]}`; a bad item is rejected on its own, the
    rest are accepted.
- **Writing on clx.cx** — one D1 transaction (`batch`), inserts of 14 rows per statement (D1 takes
  at most 100 parameters per query, `d1/platform/limits`):
  - hour: `INSERT … ON CONFLICT DO UPDATE` with the same values — a repeat and a late delivery are
    safe;
  - day: update only if the new row's `(final, as_of_hour)` is greater than the stored one (`final`
    never goes back from `true` to `false`), so an old snapshot never overwrites a new one.
  A double push is harmless by protocol; no lock is needed.
- **The queue on the user's side:** after the answer the worker deletes the `outbox` part when
  nothing is left to retry, or rewrites it with only the retryable items and their attempt counts;
  for final days it deletes the accepted `final_days` rows. Rejection reasons are of two kinds,
  fixed in the contract: **terminal** (`budget`, `invalid`, `unknown_target`, `too_old`) — the item
  is dropped at once (a final day's row is deleted); **retryable** (`busy`) — kept, and dropped after
  3 attempts. Dropped items are only counted, per reason, in `sync_status` (same `batch`) and shown
  in the status UI; there is no rejected-items table.
- **Queue size**, bounded on both sides: `outbox` keeps hourly and running items for at most 7 days
  (older parts are deleted, with a mark in the heartbeat) — at the `api` maximum of 500 sites about
  7 × 24 parts of ~30 KB, ≈ 5 MB; pending final days are `final_days` rows, at most 31 days old
  (then clx.cx would refuse them; older ones are deleted and counted as `too_old`), counted in the
  `final_days` bound of §8. Under storage backpressure (§8) the worker queues no new hourly or running
  items; final days keep flowing from `final_days`.
- **Whole-request errors:**
  - `401` — after 20 in a row, one attempt a day (an endless retry loop on a revoked key would burn
    the user's quota); a successful secret install (§4) resets the counter through the D1 REST API;
  - `429`/`5xx`/timeout — retry next hour, the queue is left as is.
- **clx.cx schema** — new:
  - `edge_accounts(id, user_id, cf_account_id UNIQUE, …)`, `targets(id, account_id, kind, …)`;
  - `hourly(account_id, target_id, hour, views, bots)` PK `(account_id, target_id, hour)` — 2 days
    (only for the "today" chart);
  - `daily(account_id, target_id, day, as_of_hour, final, views, bots, visitors)` PK
    `(account_id, target_id, day)` — 400 days;
  - the clx.cx cron only deletes expired rows.
- **Report:** totals and charts — from clx.cx `hourly`/`daily`, except a link's **today** (links
  have no hourly totals on clx.cx), which is read from the user's D1 like the breakdowns, under
  the same limit and with the same unavailable state; breakdowns (top 10 pages, sources,
  countries, devices, browsers, OS, bots by category; for a link its `pages` are its destinations,
  plus `flows` — the top 200 source and destination pairs, one more dimension of the same pass) —
  from the user's D1 through the D1 REST API when the report is opened:
  - periods `today`, `7d`, `30d` — UTC days ending with today; the series is hourly for `today`,
    daily otherwise;
  - everything is **as of** the end of the latest closed hour the worker sent today (`as_of`; the
    start of today when nothing came yet): the series stops there and the breakdowns read the
    user's D1 up to the same hour, so the open hour — counted there, not yet sent — never shows
    in one part of the report and not in another. A link's report has no hour waiting to be sent:
    its days not final on clx.cx (today, or any the worker has not sent yet) and its breakdowns are
    read live, open hour included, in one statement (so its totals and breakdowns are of one
    moment), and it is as of that read;
  - closed days come from the daily detail, days not closed yet (today, or days a stalled worker
    has not reached) from the hourly detail — never both;
  - one `/query` call — one statement, since D1 takes one statement with params
    ([`cloudflare-facts.md`](./cloudflare-facts.md)) — 5 s timeout;
  - identical requests in flight are merged; the answer is cached for 5 minutes (in isolate memory —
    for speed only); a cached answer and a merged request do not count against the limit;
  - at most 30 breakdown requests a minute per user (a rate limiting binding);
  - a Cloudflare `429`/`5xx`/timeout, a missing or unreadable token, an account out of service or
    the limit — the totals from clx.cx are shown (`200`), while breakdowns and a link's "today"
    are "temporarily unavailable", with the reason (`cloudflare`, `not_installed`,
    `rate_limited`); the account's state is not changed here — the token check owns it (§3);
  - "today" is marked incomplete when the account is over today's write budget (§8).
  See [ADR 0004](./decisions/0004-report-as-of.md).

## 8. Quotas and limits

Checked against Cloudflare's live documentation pages on 04.10.2026: `workers/platform/limits`,
`workers/platform/pricing`, `d1/platform/pricing`, `d1/platform/limits`,
`email-service/platform/pricing`.

**clx.cx, Workers Paid.** Included: 10M requests/month, D1 50M writes/month and 25B reads, Email
Sending 3,000 e-mails/month. Beyond that it is billed ($0.30 per 1M requests, $1 per 1M D1 writes,
$0.35 per 1,000 e-mails), so the budget is capped by D1 writes, not by items per body:
- a **site** with traffic, per day: 24 hour writes + up to 24 updates of the day row + 24 hour
  deletions after 2 days ≈ 72 writes; repeats after a lost answer are the same writes again —
  counted with a ×1.5 margin: **110**;
- a **link** with clicks, per day: the final day row + its deletion after 400 days ≈ 2, with the
  margin **3** (links have no hourly totals on clx.cx, §7);
- **write budget per account** (per connected Cloudflare account, per UTC day), counted by the
  receiver — every accepted item and the heartbeat — and by the API (idempotency rows and changes
  count too; the API's share is not counted yet, `docs/TODO.md`): `free` 3,000 a day (≈ 27 sites with traffic); `api` 3,000 + 110 per site +
  3 per link. Over budget only the final day items are accepted; hours and running snapshots are
  rejected for good (`reason: budget`, no retry) — daily totals stay exact, the "today" chart is
  marked "incomplete";
- **connected `free` accounts cap** — 500 at launch: 500 × 3,000 × 30 = 45M writes/month in the
  worst case; sign-up, sessions, the API call log, upgrade advice and expiry deletions fit in the
  remaining 5M; beyond that — a waiting list until the operator decides to raise it (every +100
  accounts is at worst ≈ +9M writes ≈ up to $9/month extra);
- **`api` (Pro) accounts are on top of that**, bought for $9 per 30 days (§18) or given by an
  admin: one at full limits is at most (3,000 + 500 × 110 + 10,000 × 3) × 30 ≈ 2.6M writes/month
  (≈ $2.6 billed), within its price;
- the Cloudflare API call log (§13 item 1) records only mutating calls; breakdown reads are not
  logged;
- requests: ≤ 24 pushes a day per connected Cloudflare account (more parts only for very large
  accounts) — negligible;
- the **QR API** (`qr.clx.cx`, ADR 0044) is one request per view of an embedded image the browser
  has not cached (`/qr.inline` is also cached at the edge for 24 hours), with no D1 or KV: about
  8,000 a month when it moved (November 2026). It shares the 10M; if it ever
  weighs, its Custom Domain is removed or `clx-qr` deleted — the product does not depend on it.

**The user's account, Workers Free.** 100,000 worker requests/day, 10 ms CPU per request, 5 crons
per account; D1 — 100,000 writes/day, 5M reads, 10 databases, 500 MB per database, 50 D1 queries
per invocation. All of it is per Cloudflare account and shared by every site and link clx serves
there, and by the user's other workers. D1 writes spent:

| Event | Writes |
|---|---|
| a view or click, the totals and hour rows exist | 2 (the `totals` row, `views_hourly`) |
| a visitor new for the day | +2: `visitors_daily` at once, the hash deletion when the day closes (a repeat visitor is an ignored `INSERT OR IGNORE` — 0 rows written, checked 05.10.2026) |
| a new hour row (a new combination) | +5: two `rows_hourly` counters, the day row at rollup, the hour deletion after 31 days, the day deletion after 400 days |
| a bot | 2 (the `totals` row, `bots_hourly`) + 2 for a new row (deletions) |
| overhead per **active target** per day | 4: its `totals` row created and deleted, its `final_days` row created at the close and deleted when clx.cx accepts it |
| overhead per account per day | `outbox` ≈ 50 (24 parts inserted and deleted); config sync ≈ 2 per changed site or link plus one commit (§6) |

D1 counts every index entry as a row written, so a new row of a keyed table costs 2; the counting
tables are `WITHOUT ROWID` (one entry per row), which is what the figures above assume
([`cloudflare-facts.md`](./cloudflare-facts.md)).

The steady-state worst case — every event comes from a new visitor and makes a new hour row:
2 + 2 + 5 = **9 writes**. The guaranteed ceiling per Cloudflare account is
(100,000 − 50 − 4 × active targets) / 9:
- a typical account (up to ~100 active sites and links) — ≈ **11,000 events a day**;
- the `api` maximum in one account (500 sites + 10,000 links, all active every day) —
  (100,000 − 42,050) / 9 ≈ **6,400 events a day**: the overhead of 10,500 targets is itself over
  40% of the Free quota, which the upgrade advice reports.
The UI shows the account's own figure as "guaranteed". A typical site (returning visitors,
repeating pages — 2–3 writes per event) gets 30–45 thousand; the upgrade advice (below) works from
measured use.

**Database size.** Every growing table of `clx-edge` has a bound, per Cloudflare account:

| Table | Bound | Estimate |
|---|---|---|
| hourly detail | 1,500 rows × 24 × 31 days ≈ 1.1M rows (§5 caps) | ≈ 135 MB |
| daily detail | 1,500 × 400 days ≈ 0.6M rows | ≈ 70 MB |
| `totals` | one row per active target and day, at most 31 days while clx.cx cannot be reached, usually 2: ≤ 0.33M rows at the `api` maximum | ≈ 25 MB |
| `final_days` | one row per active target and closed day until clx.cx accepts it — usually none, at most 31 days: ≤ 0.33M rows at the `api` maximum | ≈ 20 MB |
| config | the 50 MB `data` budget (§6) and its versions | ≤ 50 MB |
| `outbox` | hourly and running items of sites, at most 7 days (§7) | ≈ 5 MB |
| visitors, salts, bots, counters | one open day, small | ≈ 10 MB |
| **total** | | **≈ 315 MB** of the 500 MB Free limit |

The per-row size (120 bytes with indexes) is an estimate, measured at stage 4. **Backpressure:**
every D1 answer reports the database size (`meta.size_after`); at 400 MB the collector stops
creating combination rows (views go to `(other)`, totals stay exact), no new hourly or running
items are queued (§7), config syncs that grow it are refused with `storage_limit` (§15), and the
heartbeat reports the state — so the database does not reach the limit between two advice runs.

When a quota runs out:
- **worker requests (100k)** — Cloudflare stops invoking the worker: the counter route returns an
  error (the site's pages are not affected — the worker sits only on `<path>/*`), **links stop
  working**;
- **D1 writes** — writes fail; the collector answers `204` without writing, redirects keep working
  (reads remain);
- **D1 reads (5M)** — a redirect cannot read the link or its host → `503 Retry-After` (with the host unread, for any GET or HEAD of a one-segment path that could be a link: a site's route has two at least); the isolate cache is no
  guarantee.
To grow, the user moves to Workers Paid; clx changes nothing. Workers Paid is **never required**,
on any clx plan — clx tells the user when it is time (below).

**Upgrade advice — when to move a Cloudflare account to Workers Paid.** Computed per connected
Cloudflare account once a day by the clx.cx cron, from measured use, not from our estimate:
- **sources:**
  - Cloudflare's GraphQL Analytics API with the working token (right **Account Analytics Read**,
    §3): worker invocations of the whole account (all scripts — the quota is shared), D1 rows
    written and read for the whole account. **Checked on a Free account 05.10.2026:**
    `workersInvocationsAdaptive`, `d1AnalyticsAdaptiveGroups` and `d1StorageAdaptiveGroups` answer;
    D1 rows appeared about 15 minutes after the writes; invocations of a script made minutes earlier
    were still counted under `__unknown__` after 20 minutes — so the advice uses account-wide sums,
    never per-script ones. On Free they keep 90 days and one query spans at most 32 days (checked 06.10.2026);
  - the D1 REST API (`GET /accounts/{id}/d1/database/{db}`, D1 Read): the size of `clx-edge`;
  - without the Analytics datasets the request, write and read metrics are **unavailable**, not
    guessed: the advice then shows only size and the backpressure state, and says why;
- **metrics**, each against its Free limit: worker requests/day (100,000), D1 writes/day (100,000),
  D1 reads/day (5M), `clx-edge` size (500 MB);
- **data**: the last 7 complete UTC days (today is never used); the trend is a least-squares line
  through them, used only when there are at least 4 days and the slope is positive — otherwise
  "no forecast"; the days count from the first day with use, so a new account gets no forecast
  until it has 4; size is judged by its current value, without a trend (it grows slowly);
- **backpressure** is not reported by the worker separately: it is on exactly when the database
  is at 400 MB (`FULL_BYTES`), so the advice reads it from the size — 400 MB is `over`;
- **levels** — the highest one that applies, per metric; the account shows its worst metric:
  - `over` — a limit was reached on any of the 7 days (requests, writes or reads at the limit,
    size ≥ 500 MB, backpressure on, or pushes reporting write failures — the last not yet read,
    `docs/TODO.md`): e-mail at once, with what
    stopped working (the list above);
  - `upgrade_soon` — the busiest day ≥ 80%, or the forecast reaches 100% within 7 days: e-mail
    (at most once a week per account) and a banner;
  - `watch` — the busiest day ≥ 60%, or the forecast reaches 100% within 30 days;
  - `ok` — none of the above;
  - each level names the metric, the busiest day and, when there is one, the forecast date: "D1
    writes: busiest day 84,000 of 100,000; at this trend the limit is reached around 19.10";
- size grows slowly and has a free alternative: when it alone is `watch` or worse, the advice also
  offers shorter hourly retention (31 → 14 days) instead of an upgrade;
- **schedule and failures:** at most once per UTC day per account (never sooner than 20 hours, and
  only once a new complete day exists), a slice of accounts per hourly run; `403` leaves that
  metric unavailable; `401` stores nothing and hands the account to the token check (§3), which
  owns `revoked`; anything passing (`429`, `5xx`, network) is retried the next hour;
- **an account already on Workers Paid** — read each time from its entitlements
  (`GET /accounts/{id}/entitlements`, readable with the working token's rights: a D1 database may
  hold 10 GB there, 500 MB on Free) — has no daily limit to reach: requests, writes and reads are
  not judged, only the size is — against the backpressure point, 400 MB, which stops detail on any
  plan — the advice says `paid`, and no e-mail or banner tells it to move to Paid. Entitlements
  refused (`403`) leave the account judged as Free; a passing failure delays the whole advice to the
  next hour, so a Paid account is not told to move on a hiccup. See [ADR 0029](./decisions/0029-workers-paid-from-entitlements.md);
- the advice is in the UI (account status) and in the API (`GET /v1/accounts/{id}`, §15), so an
  integrator can pass it on to its customer — only while the account is in service (`ready`,
  `no_connection`): an account no longer measured shows none. See
  [ADR 0005](./decisions/0005-upgrade-advice.md).

**clx limits** (one place to change — `src/limits.ts`):

Paused objects (§18 — beyond `free` when Pro ends) count against none of them; their totals rows
were written before the pause, so the write budget counts only what is live.

| | `free` | `api` — Pro (§15, §18) |
|---|---|---|
| Cloudflare accounts | 1 | 50 |
| sites | 10 | 500 |
| of them external (§5) | 0 | all |
| links | 200 | 10,000 |
| rules per link | 10 | 10 |
| totals writes on clx.cx a day | 3,000 | 3,000 + 110 per site + 3 per link |
| breakdown requests a minute | 30 | 30 |
| API keys | 1 | 5 |

## 9. clx.cx accounts

- Kept from v1: PBKDF2-SHA256 passwords with 100,000 rounds (`src/auth/password.ts`; workerd's
  WebCrypto is believed to refuse more than 100,000 iterations — to be checked at stage 6), a
  15-minute JWT (`src/auth/jwt.ts`), a 7-day refresh session in KV `SESSIONS`
  (`src/auth/routes.ts`).
- New:
  - `POST /auth/signup {email, password, turnstile, locale, code?}` (`code` — a partner or promo
    code, §19; without it the `clx_ref` cookie) → a confirmation e-mail (24 h) with a
    link `/app#/confirm?t=<token>` (in the fragment, so the token reaches no server log or
    `Referer`; `/ru/app#/…` for a Russian account — the account keeps the sign-up page's language,
    and every e-mail speaks it, [ADR 0015](./decisions/0015-app-language.md));
    `POST /auth/confirm {token}`; a signed-in unconfirmed user can ask again
    (`POST /auth/confirm/resend`, the new link replaces the old one). Before confirming the user
    can sign in but cannot connect a Cloudflare account, make an invoice, switch Pro on or move
    partner money (`email_unconfirmed`). Passwords: 10–256
    characters. Users made by `scripts/user.mjs` are confirmed;
  - `POST /auth/reset {email, turnstile}` + `POST /auth/reset/confirm {token, password}` — password
    reset by e-mail (1 h, `/app#/reset?t=<token>`); a reset ends all sessions: every refresh session and
    access token carries the user's session version, a reset bumps it (`users.session_version`), so
    all issued before are refused at once; it confirms the address too. A new user starts at the
    sign-up time as the version, so a deleted user's sessions never open a user who gets the same
    id (ADR 0010). What tells a known address
    from an unknown one — a token, an e-mail through Cloudflare — is done after the answer, and the
    e-mail limit is taken for any address; a new link replaces the old one only when its e-mail
    goes;
  - one-time e-mail tokens: 32 random bytes, D1 keeps only the SHA-256 and the expiry; consumed by
    one `DELETE … RETURNING`, so a second use fails;
  - sign-up and reset answer the same for a known and an unknown e-mail ("if the address exists, the
    e-mail is on its way"); an existing address that signs up again gets an "you already have an
    account" e-mail;
  - at most one e-mail per address per 10 minutes and 5 a day — a counter in D1 (global, unlike the
    rate limiting binding);
  - Turnstile on sign-up and reset;
  - IP floods — the rate limiting binding (60 s window, per location — a first line, not exact);
  - e-mail — Cloudflare Email Sending from `no-reply@clx.cx` (the `send_email` binding `EMAIL`,
    `env.EMAIL.send({to, from, subject, text})`; beta, Workers Paid only — docs, 07.10.2026). Until a
    domain is onboarded for sending, e-mail reaches only the account's verified addresses
    (`email-service/platform/limits`). clx.cx was onboarded on 07.10.2026: the records sit on
    `cf-bounce` (MX, SPF) and `cf-bounce._domainkey` (DKIM); the zone's own mail server keeps the
    apex MX, SPF and its DMARC record (`docs/cloudflare-facts.md`).
    New accounts start with a daily quota Cloudflare does not publish;
  - deleting an account (`DELETE /v1/me` with the password, page session only): first every session
    and API key of the user ends (a fence — nothing of theirs can start a new connect meanwhile;
    refused before it with `balance_not_empty` while money or an open payment is left, §18),
    then every Cloudflare account is disconnected (§4), then its totals, call log, e-mail counters
    and the user with keys, sites and links go at once, its money records to `billing_archive`
    (§18). Refused while an operation runs on one of
    its accounts. Refresh sessions in KV are not indexed by user: they stop working at once and
    expire within 7 days;
- Pages `/privacy`, `/terms`, `/abuse`.

## 10. Reports on clx.cx

The page stack stays (`ui/*`, CSP without `unsafe-inline`); every page action is a `/v1` call (§15).
Pages:
- **Connection:** a "bootstrap token → check → install" wizard with step status.
- **Sites:** add a site by its host, suggested from the account's zones as the reader types
  (`GET /v1/accounts/{id}/zones`; a host in none of them is flagged before sending) — clx.cx still
  finds the zone itself, as the API does ([ADR 0011](./decisions/0011-zone-picker.md)) — the
  snippet, excluded paths, rotate, delete, route status. A host in no zone is offered as an
  external site (§5): on Pro, with a collector host picked from the account's zones (an active
  site's host first) and the note that it must answer through Cloudflare; on `free`, a pointer to Pro. The list shows each site's views of the
  last 7 closed days as a sparkline that opens its report; a site whose counter has counted a view
  opens at its report, one still to install at its snippet (`views_7d`, `views_today`, `counted` of `GET /v1/sites`).
- **Links:** the link hosts (one per site at a click), a list of links with 7-day clicks, create and edit, rules, QR (SVG).
  The link editor is a screen ([ADR 0043](./decisions/0043-link-editor-screen.md)): `#/links/new`
  and `#/links/<id>/edit`, Back returns, leaving with unsaved edits asks first; from 860 px of the
  editor a pinned summary beside the form (above Save when narrower) says what the link does in
  order and marks a rule with no condition yet or one a rule above takes all of (ADR 0042).
- **Report** of a site and of a link — "today", 7, 30 days. Hours arrive up to an hour late, so
  "today" is labelled "as of HH:00 UTC"; visitors — "sum of daily uniques". Tiles, the series and
  the breakdowns are drawn by `affiliate-charts` ([ADR 0016](./decisions/0016-brand-and-report-charts.md)).
  A link whose clicks went more than one way (it has rules, or had in the period) also gets "Where
  the clicks went": a sankey from its sources to its destinations (`ui/flows.ts`; at most eight a
  side, the rest joined), each destination named from what its clicks recorded — "Rule 2 (DE,
  AT)", "Main address", or by its URL ("… (earlier rule: DE, AT)") when today's rules no longer hold it
  ([ADR 0019](./decisions/0019-link-flows.md)); a rule with `bots` is skipped when numbering, as it
  records none ([ADR 0041](./decisions/0041-bot-rules.md)). A rule's row in the editor: countries,
  device, who (anyone, any bot, bots of one category — a set the API wrote is kept), the URL.
- **Status:** last push, bundle and schema version, queue depth, last error, rejected rows, the
  upgrade advice (a banner at `upgrade_soon` and `over`, §8), "reinstall", "renew the token" and
  "disconnect" — the last shows what could not be removed and the link to revoke the working
  token in Cloudflare (§4).
- **API keys** (1 on `free`, 5 on `api`): issue with scopes and allow lists, the key shown once, change the allow lists, revoke — keys
  are issued only from a page session (§15), so without this page a user cannot get one.
- **Balance** (§18): the balance and the journal, Pro on or off with the day it is paid through
  and any grace, a top-up in crypto (amount, coin, then the address and the exact sum with a
  countdown) and a pointer to `/pay` in the bot for Stars; what is paused, when it is.
- **Partners** (§19): the code and the links (the site, the Russian site ru.clx.cx and the bot), referrals, the wallet with what is
  held and what is available, move to the balance, ask for a payout.

## 11. Open source

- **clx:** a public repository with a clean history, AGPL-3.0, a README, `wrangler.example.jsonc`.
  The repository holds the product only.
- **The QR API** (`qr.clx.cx`) — the worker of `investblog/qr-generator`, MIT, in its own public
  repository; clx's repository holds only `scripts/deploy-qr.mjs`, which deploys a pinned commit of it, and
  `scripts/probe-qr.mjs`, its live check
  ([ADR 0044](./decisions/0044-qr-api-on-qr-clx-cx.md)).
- **`@spintax/qr-svg`** — a separate open library on npm, MIT, in its own public repository
  (`investblog/qr-svg`), published 22.10.2026 with provenance. API: `generateMatrix(text, opts)`,
  `renderSvg(matrix, opts)`, `buildPathData`. One ES5 file, zero dependencies (the uqr encoder is
  ported into it and tested against uqr); its tests decode the output back with `jsqr`. clx pins the
  exact version and imports it by default ([ADR 0033](./decisions/0033-qr-from-npm.md), which
  replaced the copy in `src/qr/` of [ADR 0009](./decisions/0009-qr-copy-in-repo.md)).

## 12. What v1 loses

Removed at stage 1: the v1 collector (beacons forwarded through a CDN), its rollup and reports, the
service token and the site-registration API of the old network, the `sites`/`user_networks` tables
and the old network's data. What stays: sign-in, the page shell, the bot classifier (`src/bots.ts`,
moving into `clx-edge`).

## 13. Risks and open questions

1. **Users' tokens are the main target.** Whoever gets `MASTER_KEYS` and the D1 `clx` rows can write workers
   into every connected account. Measures: minimal rights (§3), the secret only in the Worker,
   decryption in one function, a log of every Cloudflare API call made on a user's behalf (account,
   method, path, status, time) in D1 `clx`, visible to the user, 90 days.
2. **A link host without a DNS record.** Options: (a) Workers Custom Domains
   (`/accounts/{id}/workers/domains`) — per the docs (`workers/configuration/routing/custom-domains`,
   04.10.2026) it creates the DNS record and certificate itself and cannot sit on a host with a
   CNAME; the token rights are not documented; (b) DNS Write and a proxied `AAAA 100::`; (c) the user
   creates the record by following instructions. MVP was (c). **Since 11.10.2026 — (a)**: with the
   working token's rights alone it works and never takes over an existing record (ADR 0024).
3. **The D1 REST API** accepts several statements separated by `;` or as an array (API docs,
   04.10.2026) but does not promise a transaction — so the config sync (§6) and snapshots (§7) are built
   so that a partial failure is safe. (On a Free account 05.10.2026 a call whose second of three
   statements failed left nothing of the first — but one observation is not a promise: migrations
   stay re-runnable, §4.)
4. **Free quotas are shared** with the user's other workers — the upgrade advice (§8) reads the
   whole account through the Analytics API; without it we see only our own use.
5. **Route conflicts** with the user's other workers and Pages — refuse, never overwrite.
6. **The user deleted the worker or database by hand** — the heartbeat stops (§4); "reinstall"
   installs again (the IDs in our records will not match — the old records are dropped); totals on
   clx.cx are kept.
7. **The working token's lifetime** — one year; renewal — a new bootstrap token.
8. **Privacy.** No cookies ≠ anonymous: IP and UA are processed in memory, the daily hash is a
   pseudonymous identifier until the day closes, a page path can carry personal data (measures —
   §5). Roles: the site owner is the controller, the worker runs in their account; clx.cx is the
   processor of totals. Retention — the table in §2. The `/privacy` text and a template for the
   user's own site policy — stage 6; legal review is out of the spec's scope.
9. **Pages on the same host — the main integrator case, verified 05.10.2026** on a Free account
   (`scripts/probe-pages.mjs`): a worker route `<host>/<path>/*` runs on a Pages custom domain; the
   worker answers its own paths (`POST` → 204, the script → 200); a pass-through `fetch(request)`
   reaches the Pages project — a probe under the path gets the project's own 404, another method its
   own 405, with the same headers as the same request outside the route. One difference remains: on
   HTTP/1.1 header names come back in another case and order through the worker
   (`CF-Cache-Status` / `cf-cache-status`); on HTTP/2 every header name is lower case anyway. The
   check needed no Pages right in the token.
10. **Footprint scan of our own output** (`test/snippet.test.ts`). A test builds snippets for 1,000
    seeds and checks that: no identifier or string literal of 4+ characters other than browser API
    names and values is shared by more than 1% of them; the shape of the code (identifiers and
    literals masked) is shared by at most 1% of them; no `<path>` or name hits the forbidden word list
    (§5). The first draft asked for "no shared substring of 8+ characters" — unworkable as written:
    runs of JavaScript syntax such as `)=>{let ` are in every snippet and in every site's own code,
    so they are no signature; the names, literals and shape are (stage 4, 05.10.2026: 975 shapes in
    1,000 seeds, none more than twice).
11. **API keys reach the working tokens behind them**: a leaked key with the `accounts` or `sites`
    scope can change workers or routes in the Cloudflare accounts it may touch. Measures (§15):
    least-privilege scopes (a build pipeline holds no `accounts`), per-key allow lists of Cloudflare
    accounts and IPs, keys hashed and shown once, revocable one by one, the Cloudflare API call log
    (item 1) shows the key ID.
12. **Backups of the clx.cx database.** A nightly copy of D1 `clx` to R2 (bucket `clx-backups`, 30
    days), since 01.11.2026 ([ADR 0040](./decisions/0040-nightly-backup.md), superseding 0006). A copy
    plus `MASTER_KEYS` is as good as the users' tokens (item 1). The users' own databases are theirs;
    clx.cx keeps only totals (§7).

## 14. Implementation stages

Every stage — tests (vitest on a local D1), review, deploy, a live check. From stage 2 every feature
is built as `/v1` endpoints first (§15) and the page calls them; `docs/openapi.yaml` grows with each
stage.

1. **Public repository** (§11, §12): clean history, license, README, removal of the old network's
   data. Check: `git ls-files` has no agent files and no private strings.
2. **Connecting an account** (§3) and the API frame (§15): plans, API keys, idempotency, errors,
   `/v1/accounts`; bootstrap → working token → probe calls → encryption → log. First of all — the
   Pages check of §13 item 9 and the Analytics datasets on Free (§8). Check: on a test Cloudflare
   account the token is created, every operation in the §3 table passes, the bootstrap token is
   deleted; `401` and `403` give different states; a repeated `POST /v1/accounts` with the same
   `Idempotency-Key` creates nothing new.
3. **Deploy** (§4): bundle, migrations, install with rollback, update with a return to the previous
   bundle, disconnect. Check: on a test account everything is created and fully removed; a taken
   `clx-edge` name is left alone.
4. **Counter + totals** (§5, §7, §8): `/v1/sites`, route, the per-site snippet generator and its
   footprint test (§13 item 10), collector, rollup, queue, receiver, a report with breakdowns from
   the user's database, upgrade advice. Check: a site added by API on a test Pages site, the snippet
   embedded at build time → the visit is in the report within an hour; a probe under `<path>/` gets
   the site's own 404; a repeated and a late push of an hour and an old day snapshot do not change the numbers; a
   foreign target in the body is rejected; after 3 days of downtime the cron catches up within a day
   (15–18 runs), none over the query ledger of §5; a site with 1,500+ combinations in an hour stays within the caps.
   Built in parts, each with its own review and live check: 4a sites, route, snippet, config sync;
   4b the collector; 4c the worker's hourly run, the push and the receiver; 4d the report (4d-1) and
   the upgrade advice (4d-2); **4e the pages of §10** — connection, sites, report, status — for
   everything built so far (stages 2–4 were API only; links get their page in stage 5).
5. **Links, QR, rules** (§6): `/v1/links`, versioned sync, redirect, clicks. Check: a country rule, scanning a QR
   with a phone → a click with source `qr`; an interrupted sync leaves the previous links working.
6. **Sign-up** (§9): e-mails, Turnstile, reset, privacy/terms/abuse. Check: a live e-mail; reusing an
   e-mail token is refused.
7. **`@spintax/qr-svg`** (§11) — in parallel with 2–4. At stage 5 clx kept a copy of it in the
   repository (`src/qr/`); published 22.10.2026, clx takes it from npm (ADR 0033).
8. **External sites** (§5, ADR 0037; after billing's stage 5, before its pages): `kind` and
   `collector_host` on sites, the `ext:` config, the external collector and snippet, a bundle that
   serves them, the page's choice. Check: on a test account a site whose host is in no zone, its
   snippet on a page off Cloudflare (ru.clx.cx, GitHub Pages) in a real browser — `Origin` arrives,
   no console error, two pages and two sources apart in the report; a foreign `Origin` is dropped.

## 15. Management API

The API is how clx is used without a browser: from a console, by an agent, or by a site generator
that adds a site and embeds its counter at build time.

- **One contract.** `/v1` is the only implementation: the clx.cx page is a thin client over the same
  endpoints with its session token, so the page and the API cannot drift apart. The contract is
  `docs/openapi.yaml`; a test checks that every route in the code is in it and back.
- **Plans** ([ADR 0014](./decisions/0014-a-key-on-free.md)). `free` — what sign-up gives (limits
  in §8), the page and one API key, so an agent can set clx up within those limits. `api` — sold
  as **Pro**, $9 per 30 days from the balance (§18, [ADR 0034](./decisions/0034-pro-for-a-balance.md)):
  the higher limits of §8 and up to 5 keys. The stored value stays `api`, the name integrators read
  in `GET /v1/me`; an admin may also give it by hand, uncharged (`plan_comp`, §17). Neither
  plan requires Workers Paid in the user's Cloudflare accounts — the upgrade advice (§8) says when
  one should move.
- **Keys.** `Authorization: Bearer <key>`; 32 random bytes with a readable prefix (`clx_`) so that
  secret scanners catch a leaked one; D1 keeps only the SHA-256. 1 per user on `free`, 5 on `api`, revoked one by
  one. Checking a key writes **at most once a day per key** (`last_used_at`), never per call.
  - **scopes**, chosen at creation, least by default: `accounts` (connect, renew, disconnect —
    the only scope that takes bootstrap tokens), `sites` (add, change, rotate, delete sites),
    `links` (links, rules, QR), `reports` (read totals and breakdowns), `billing` (the balance,
    invoices, Pro, reading the partner wallet — never moving its money, §19); a build pipeline needs
    only `sites` + `reports`;
  - **allow lists**: optionally the Cloudflare accounts a key may touch (so one customer's key
    cannot reach another's) and the client IPs. Without an account list a key touches every
    account of its user, those connected later too. `PATCH /v1/keys/{id}` changes both lists of a
    live key (a field left out stays, `null` lifts the limit), so a growing customer keeps its key;
    the scopes stay as issued;
  - **issuing**: `POST /v1/keys` works only with a page session, never with a key; the answer
    carries the key once. Its idempotency record stores the key ID, not the key, so a repeat
    returns `409 key_already_issued` with that ID; a lost key is revoked and issued again.
    `GET /v1/keys` lists them (ID, prefix, scopes, allow lists, last use), `DELETE /v1/keys/{id}`
    revokes. Rotation — a new key, the old one revoked when the client has switched.
- **Idempotency.** Every `POST`, `PUT`, `PATCH` and `DELETE` takes an `Idempotency-Key` header
  (required with an API key, sent by the page too). The record is keyed by `(principal, method,
  canonical path, Idempotency-Key)` — the principal is the key ID, the user for a page session, or
  `t:<user>` for the Telegram bot (§17) —
  and stores a hash of the canonical body. A repeat with the same body returns the first answer and does nothing again; the same key
  with another body is `409 idempotency_conflict`; records live 24 hours.
  - **operations with Cloudflare side effects** (connect, install, route creation, rotation,
    delete) are recorded **before** the first Cloudflare call: an `operations` row (state, step,
    the ID of every resource created so far — §4 ownership) is reserved under the idempotency
    record, and every step writes its result before the next one starts. A retry, a crash or the
    cron resumes the same operation from its last recorded step — it never starts a second one;
  - a step can still die **after** Cloudflare created something and **before** its ID was written.
    So every resource clx creates has a deterministic identity — the script and database `clx-edge`,
    the route pattern of the site, the working token named `clx-<operation id>` — and a resumed step
    first **looks it up** (list scripts, databases, routes, tokens) and adopts what it finds instead
    of creating it again (a script is adopted only if its sha256 is a clx bundle, §4);
  - the working token is the one thing that cannot be adopted: its secret is shown only at
    creation. A resumed connect that finds a `clx-<operation id>` token it holds no secret for
    deletes it with the bootstrap token of the same request and creates a new one. The bootstrap
    token lives only in the request (§3 item 7): if the request dies before the working token is
    stored, the operation ends as `bootstrap_lost`, and its answer and the status page name the
    possibly orphaned token so the customer can revoke it; the next connect with a new bootstrap
    token looks for `clx-*` tokens of earlier lost operations and deletes them too.
- **Long operations** (connecting an account, install, update, route creation) answer `202` with the
  object in its current state; the caller polls `GET` on it. Webhooks to the integrator — later, if
  polling proves not enough.
- **Errors** — `{ "error": { "code": "route_conflict", "message": "…", "details": {…} } }`, codes
  stable and listed in the contract: `invalid_request`, `not_found`, `limit_reached`,
  `idempotency_conflict`, `scope_required`, `key_already_issued`, `account_not_ready`, `route_conflict`, `name_taken`,
  `resource_drift`, `permission_error`, `revoked`, `cron_limit`, `self_check_timeout`, `credentials_missing`, `credentials_unreadable`, `zone_not_found`, `site_exists`, `site_not_active`, `update_required`, `route_not_ours`, `link_host_in_use`, `link_host_not_ready`, `link_exists`, `rule_unreachable`, `email_unconfirmed`, `invalid_password`, `bootstrap_lost`, `invalid_global_key`, `global_key_permission_error`, `account_choice`, `session_required`, `storage_limit`, `rate_limited`, `paused`, `insufficient_balance`, `invoice_limit`, `payments_unavailable`, `balance_not_empty`, `below_minimum`, `invalid_address`. `429` has `Retry-After`.
- **Rate limits** — the rate limiting binding per key: 120 requests a minute (per location, a first
  line), breakdown reports within the 30 a minute of §8. Mutations count towards the clx.cx write
  budget (§8): one idempotency row + the change itself.
- **Endpoints** (everything is scoped to the clx account of the key; another account's object is
  `404`, never `403`; a key outside its allow list or scope gets `404` or `403 scope_required` — paths
  under `/v1/accounts` need `accounts`, `/v1/sites` `sites`, `/v1/link-hosts` and `/v1/links` `links`
  (each also reads its own objects; reading accounts is open to `sites` too — a build pipeline
  needs the account ids), the reports `reports`):

| Method and path | What it does |
|---|---|
| `GET /v1/me` | plan, limits, current use, whether the address is confirmed, the language |
| `PATCH /v1/me` `{locale}` | the language of the app and the e-mails, set by the header's language switch (page session only, ADRs 0015, 0021; the Telegram bot's `/lang` is the one other caller, §17) |
| `DELETE /v1/me` `{password}` | delete the account (page session only, §9) |
| `POST /v1/keys`, `GET /v1/keys`, `PATCH /v1/keys/{id}`, `DELETE /v1/keys/{id}` | API keys — page session only |
| `POST /v1/accounts` `{cf_account_id, bootstrap_token}`, or from a page `{global_key, cf_account_id?}` | connect a Cloudflare account and install `clx-edge` (§3, §4) → `202`; several accounts behind a key → `409 account_choice` (§3 item 9) |
| `GET /v1/accounts`, `GET /v1/accounts/{id}` | state (`pending`, `bootstrap_lost`, `connected` — token ready, not yet installed, `installing`, `ready`, `permission_error`, `revoked`, `resource_drift`, `no_connection`), `paused_at` (§18), last push, versions, **upgrade advice** (§8) |
| `GET /v1/accounts/{id}/zones` | the account's zones, read live with the working token (Zone Read), up to 1,000 — the pages suggest a site's or link host's host from them |
| `POST /v1/accounts/{id}/token` `{bootstrap_token}` or from a page `{global_key}` | renew the working token |
| `POST /v1/accounts/{id}/install` | install `clx-edge` again — after a failed install, or a reinstall (§4) → `202` |
| `DELETE /v1/accounts/{id}` | disconnect (§4) |
| `POST /v1/sites` `{account_id, host, excluded_paths?, collector_host?}` | add a site: the zone is found in the account, the route is created → the site with its snippet. With `collector_host` it is an external site (§5, Pro): the zone is the collector host's (`zone_not_found` names the field `collector_host`); a `host` in a zone of the account is `400 invalid_request`, a `collector_host` that is a link host `409 invalid_request`; `403 limit_reached` on `free`, `409 update_required` on an older bundle, `409 operation_in_progress` while another operation holds the account |
| `GET /v1/sites?account_id=`, `GET /v1/sites/{id}` | `kind` (`zone`, `external`), `collector_host` (null for `zone`), state (`route_pending`, `active`, `route_conflict`), `paused_at` (§18), `snippet: {inline, script_tag}` |
| `PATCH /v1/sites/{id}` | excluded paths |
| `POST /v1/sites/{id}/rotate` | a new seed → new `<path>`, names and snippet (§5); the old path counts for 30 more days. An external site is not rotated (`400 invalid_request`) |
| `DELETE /v1/sites/{id}` | remove the route; totals stay until the account is disconnected |
| `POST /v1/link-hosts` `{site_id}` or `{account_id, host}`, `GET /v1/link-hosts?account_id=`, `GET`/`DELETE /v1/link-hosts/{id}` | link hosts, one per site if wished (§6) → `202`, poll `GET` until `active` and `synced`; `{site_id}` of an external site is `400 invalid_request` (its host is in no zone), and a site's collector host cannot be a link host |
| `POST /v1/links`, `GET /v1/links`, `GET`/`PATCH`/`DELETE /v1/links/{id}` | links with their rules on a link host (`{link_host_id, url, code?, rules?}`, §6); `paused_at` (§18); a rule with `bots` on an older worker → `409 update_required`; a rule one above it takes whole → `409 rule_unreachable` (ADR 0042) |
| `GET /v1/links/{id}/qr.svg` | the QR code |
| `GET /v1/sites/{id}/report?period=`, `GET /v1/links/{id}/report?period=` | totals and series; `&breakdowns=1` adds the breakdowns (§7) |
| `GET /v1/billing`, `POST /v1/billing/pro` `{on}` | balance, Pro, paid through, grace, the journal; Pro on or off (§18) |
| `POST /v1/billing/invoices` `{usd, coin}` or `{stars}`, `GET /v1/billing/invoices/{id}` | a top-up invoice and its state — crypto with a page session or key, Stars from the bot only (§18) |
| `GET /v1/partner` | code, links, referrals, wallet, payouts (§19) |
| `POST /v1/billing/refunds` `{invoice_id, address?}` | ask for a refund of a deposit — page session only (§18) |
| `POST /v1/partner/transfer` `{usd}`, `POST /v1/partner/payouts` `{usd, address}` | move partner money to the balance, ask for a payout — page session only (§19) |

- **For a site generator** the whole path is three steps: `POST /v1/accounts` once per customer
  account (its bootstrap token comes from the customer — clx needs its own working token, with the
  rights of §3), `POST /v1/sites` per site, and the `snippet` from the answer embedded into every
  page at build time. The snippet is stable, so rebuilding a site needs no call; only `rotate`
  changes it (or, rarely, a change of every snippet's code by clx — ADR 0039; the old one keeps working).
- **MCP** ([ADR 0023](./decisions/0023-mcp-server.md)). `POST https://clx.cx/mcp` — a stateless
  MCP server over Streamable HTTP, the same `/v1` as tools, for agents that speak MCP (Claude Code,
  Cursor, VS Code and the like):
  - **one implementation**: a tool calls `/v1` inside the Worker with the caller's headers — the
    key's scopes, allow lists, rate limit, idempotency and checks are `/v1`'s own; the MCP layer only
    maps arguments to a request and the answer to a result;
  - **sign-in** — an API key only, `Authorization: Bearer clx_…` (the app's session token, with
    every scope and none of a key's limits, is refused). `initialize`, `server/discover`,
    `tools/list` and the resources answer without one, so directories see the tools; `tools/call`
    without one is `401` with `WWW-Authenticate: Bearer`. No OAuth for now: connectors that require
    it (claude.ai's) cannot connect. A request with an `Origin` other than clx.cx is `403` (DNS
    rebinding); native clients send none; no CORS;
  - **tools** — every `/v1` call a key may make (not those for a page session only: keys, the
    language, deleting the account), one tool each; reads are `readOnlyHint`; a change that replaces
    or removes (update, rotate, reinstall, renew, delete, disconnect)
    `destructiveHint`; all but `whoami` `openWorldHint` (they reach the user's Cloudflare). A
    mutating tool takes an optional `idempotency_key` (1–200 visible ASCII characters, as the header);
    without it the server makes one, and a repeated call is not protected (the tool says so). An
    error of `/v1` is the tool's result with `isError` and the same code and message (`429` with
    its `retry_after`); an argument the tool does not list is refused. A test holds the tools to
    `docs/openapi.yaml`;
  - **resources** — the documents for agents: `/agents.md`, `/api.md`, `/auth.md`, `/openapi.yaml`;
  - **protocol**: revision `2026-07-28` (no `initialize`, no session: `_meta` in every request and
    the `MCP-Protocol-Version`, `Mcp-Method`, `Mcp-Name` headers matching the body; `server/discover`)
    and, through `initialize`, `2025-11-25`, `2025-06-18`, `2025-03-26`, `2024-11-05`, never with
    `Mcp-Session-Id`. `POST` only (`OPTIONS` 204, others 405), JSON answers, notifications `202`, no
    batches; the body is capped by bytes, the answer too (refused, never cut). No SDK: the layer is
    clx's own, after spintax.net's;
  - **discovery**: the server card at `/.well-known/mcp/server-card.json` and `server-cards.json`
    (SEP-2127 is a draft: a conservative superset), an entry in `/.well-known/api-catalog`,
    `llms.txt`, and how to connect on `/agents`. A DNS-AID record (`_mcp._agents.clx.cx`) and the
    official MCP registry are the owner's steps.

## 16. The site and the app

clx.cx is a public site with the app inside it ([ADR 0012](./decisions/0012-site-and-app.md)).
- **Addresses.** The site at the root: `/`, `/analytics`, `/short-links`, `/for-site-generators`, `/pricing`,
  `/getting-started`, `/how-it-works`, `/open-source`, `/vs-301`,
  `/faq`, `/privacy`, `/terms`, `/abuse`, the QR code tools (`/qr-code-generator`,
  `/qr-code-extension`, `/qr-code-api`, `/qr-code-privacy`, below) in English (`/short-links` shows its example link's flows
  as the app draws them, ADR 0019), the same — `/qr-code-api` aside —
  in Russian on `ru.clx.cx` (`/`, `/privacy`, …; no trailing slash; `clx.cx/ru/<page>` redirects), see
  "The Russian host" below. The app at `/app` (and
  `/ru/app`, ADRs 0015, 0017) — the pages of §10, hash-routed (`/app#/accounts/…`), `noindex`. The API, sign-in and the workers' reports stay
  where they were (`/v1`, `/auth`, `/hook`, `/admin`).
- **The QR API** ([ADR 0044](./decisions/0044-qr-api-on-qr-clx-cx.md)) answers on `qr.clx.cx`, a
  Workers Custom Domain of its own worker `clx-qr` (qr-generator at a pinned commit,
  `scripts/deploy-qr.mjs`): `/qr/<preset>/<sha256>.svg?data=&ecc=&q=`, `/qr.svg` (302 to it),
  `/qr.inline`. Not the product's worker, no bindings, no logs; the link QR `/v1/links/{id}/qr.svg`
  is separate (§6). Images embedded on other sites bring their viewers' requests to it, so the privacy
  and abuse pages cover it before the extension links there. Its pages on this site
  ([ADR 0045](./decisions/0045-qr-tools-pages.md)): `/qr-code-generator` (in every footer; drawn in
  the browser by its own script `/qr.js` with `@spintax/qr-svg`, the typed text never sent, the
  code's link on the API built there; under its form the extension's video, ADR 0050), `/qr-code-extension` (in every footer too, since 28.11.2026:
  the pages about clx had no link to it), `/qr-code-api` (English) and their
  privacy policy `/qr-code-privacy` (a legal page). No call to sign up on them; clx is a card and a
  link to `/short-links`. The generator, the extension's page and the policy are in the extension's
  seven languages ([ADR 0046](./decisions/0046-qr-pages-in-the-extensions-languages.md)): English,
  Russian, and German, Spanish, French, Brazilian Portuguese and Turkish on clx.cx under their prefix
  (`/de/qr-code-generator`, `/pt-br/…`). Those five have no other page: their header's menu is the
  English one in their words, each link marked EN; the three pages link one another and the language
  switch in their language, and every other link (the menu, the brand, sign-in, the footer's other
  pages, `/short-links`, `/privacy`) leads to the English page.
- **Marketing languages** ([ADR 0047](./decisions/0047-serbian-marketing-pages.md)): the pages about
  clx — `/`, `/analytics`, `/short-links`, `/for-site-generators`, `/pricing`, `/faq`,
  `/getting-started`, `/how-it-works`, `/open-source`, `/qr-code-generator` and the 404 — also in a language the app, the
  mail and the bot do not speak, on clx.cx under its prefix. The first is Serbian, Latin script and
  ekavian only (`/sr`, `/sr/pricing`; `lang` and hreflang `sr-Latn`, `og:locale` `sr_RS`). Its home
  page has no sign-in card; sign-up, sign-in and the app lead to English, and so do the pages it lacks
  (the legal texts, `/vs-301`, the comparisons, the extension's page and its policy, the docs for
  agents), their links saying "na engleskom" where the reader would not expect English. Its words
  live in `site/lang/sr/`.
- **One table** (`site/pages.ts`) lists the pages and their languages; the generated pages, their
  canonical and hreflang (with `x-default` on English), the sitemap, robots.txt, the header's menu
  and the footer all derive from it. The language comes from the address only. On a phone the menu
  folds behind a button only when `/theme.js` ran (it marks the page and opens the menu); without
  scripts it is a row of links.
- **The app in the site's frame** ([ADR 0017](./decisions/0017-app-in-the-site-frame.md)). The
  app's page carries the site's header (menu, theme, the language switch leading to the app in each
  language; no link to the app) and footer; the app's sections and sign-out are a row under the
  header. Signed in, an account of the other language moves the app to its own address. The site's
  header shows "Dashboard" (the app) instead of "Sign in" where the app left its mark
  (`localStorage` `clx-signed-in`, read by `/theme.js`).
- **Sign-in on the home page** ([ADR 0026](./decisions/0026-sign-in-on-the-home-page.md)). Sign-in,
  sign-up and the reset request are three forms of one card on the English home page and, since the
  Russian pages have their own host, on `/ru/signin` (a copy of the Russian home page; §16), shown by
  the fragment — `/#login`, `/#register`, `/#recover` (`/ru/signin#…`); beside the hero on a wide screen,
  under it on a narrow one; without a fragment the card is hidden. The header's "Sign in" opens
  `#login`, every call to sign up opens `#register`. Sign-in leads to `/app#/`, which takes the
  session from the refresh cookie. The app without a session goes to `#login` with the page asked for as
  `?next=`, and sign-in comes back to it (an app route only); its old `#/signup`
  and `#/reset` go to `#register` and `#recover`. The e-mails' links (`/app#/confirm?t=`,
  `/app#/reset?t=`) still open the app's pages, which lead back to the card. The forms are printed
  at build time from the app's dictionaries; `/site.js` switches and sends them.
- **Sitemap.** `/sitemap.xml` (indexed pages × languages, hreflang alternates; once Russian moves
  to its own host, each host lists only its own pages — see "The Russian host") names its view in a
  processing instruction, `<?xml-stylesheet type="text/xsl" href="/sitemap.xsl"?>`: in a browser
  with XSLT it becomes a page in the site's style, one row per page with its languages; elsewhere it
  is plain XML. A `<url>` holds only `loc`, `xhtml:link`, `changefreq` and `priority`
  ([ADR 0020](./decisions/0020-sitemap-view-xslt.md)).
- **Anchor map.** `/keywords.json` gives each indexed page and language except the legal ones the
  words other sites may link to it with: a `primary` anchor and 3–5 others, `type` (`general` for a
  home page, `product` for the rest), the page's own title and description, tags, a date. Anchors
  and tags live in `site/keywords.ts`; title and description are taken from the rendered page. A
  test checks the pipeline's mechanical rules; that an anchor is a noun phrase and says what its
  page says is checked by reading ([ADR 0025](./decisions/0025-anchor-map.md)).
- **Build.** `scripts/build-ui.mjs` bundles the app (`public/app.js`) and the site's script
  (`public/site.js`), then `site/build.ts` writes the pages; `scripts/check-site.mjs` checks the
  result before every deploy. Nothing generated is committed.
- **Languages.** English and Russian for the site; the app and the e-mails too
  ([ADR 0015](./decisions/0015-app-language.md)): the app at `/app` and `/ru/app` speaks the
  address's language until sign-in, then the account's (`users.locale`, set at sign-up from the
  page, changed by the header's language switch with `PATCH /v1/me {locale}`,
  [ADR 0021](./decisions/0021-language-switch-in-the-header.md)); the e-mails speak the account's
  and link to its app. The switch is one for the site and the app: the current language's flag and
  code, a menu of the languages (after spintax.net; flags from `country-flag-icons`, one symbol per
  language in `/icons.svg`, which pages link rather than carry), a `<details>`
  that works without scripts. The words are dictionaries of one shape (`ui/i18n/`, `src/mail-text.ts`).
  Legal texts exist in both, English is the original.
- **For agents** ([ADR 0013](./decisions/0013-docs-for-agents.md)), English only: `/agents` — the
  walkthrough an agent follows with a key from its person; `/api` — the reference, generated from
  `docs/openapi.yaml`, which is also served (`/openapi.yaml`, `/openapi.json`). Both and the home page
  have a markdown copy (`/agents.md`, `/api.md`, `/index.md` = `llms.txt`), also served at the page's
  own address to `Accept: text/markdown` (those paths run the Worker first; `Vary: Accept`). Beside
  them: `llms.txt`, `auth.md` (root and `/.well-known/`), `/.well-known/api-catalog` (RFC 9727,
  `application/linkset+json`), the skill `clx-sites` (`/.well-known/agent-skills/`, index with its
  sha256 digest), `Link: …rel="api-catalog", …rel="describedby"` on every page but the app, and
  `Content-Signal: search=yes, ai-input=yes, ai-train=yes` in robots.txt. The zone's Browser
  Integrity Check is off: it refused `Python-urllib` on every path, `/v1` included.
- **Brand** ([ADR 0016](./decisions/0016-brand-and-report-charts.md)): the 301.st components in
  violet (`#4D48ED`, from the logo), the Onest typeface served from `public/fonts/`, the clx mark in
  the header, `favicon.svg`, `favicon.ico` (16/32/48) and `apple-touch-icon.png`.
- **Content pages**: the home page, the two tools, site generators, pricing and the questions
  (`/faq` gathers the pages' own questions); an Open Graph card (its words over a sankey of flows made
  up from its path, `scripts/build-og.mjs`, ADR 0022) and JSON-LD for every indexed page
  (ADR 0016); comparison pages ([ADR 0018](./decisions/0018-comparison-pages.md)): `/bitly-alternative`,
  `/plausible-alternative` in English, `/clck-alternative`, `/liveinternet-alternative` in Russian (on `ru.clx.cx`),
  linked from their language's footer, and `/vs-301` in both languages — clx beside its parent service
  301.st (301.ru in Russian), with links to it; every fact about the other service is from its own pages, with
  its source and date, in `docs/comparisons.md`. `/how-it-works` (what clx creates in an account, the
  token's rights, where data lives, leaving) and `/open-source` (AGPL, the released bundles, running
  one's own copy) are linked from the footer, as is `/getting-started` (sign up, connect Cloudflare,
  the first site or link, with the connect video; also linked from `/how-it-works` and the app's
  connect page). A guide video is our own poster linking to it on YouTube, never a player
  ([ADR 0050](./decisions/0050-guide-videos-and-getting-started.md)). The footer also carries the 301 glyph linking to
  https://301.st (https://301.ru in Russian); the home page rotates the banners of our services
  (ADR 0018); a page's closing call to sign up is drawn as clx's own banner of the same shape (its
  mark, the heading, the free plan in a line, the button as its only link). Pages link each other in their text (`seeAlso` in `site/layout.ts`): the tools to
  each other, to their comparison and to their group on `/faq`; a test requires every indexed page
  but the home page and the legal ones to be linked from another page's text.
- **The Russian host** ([ADR 0030](./decisions/0030-telegram-bot-and-russian-host.md)).
  From Russia sites behind Cloudflare often do not open without a VPN, so the Russian pages move to
  `ru.clx.cx` on GitHub Pages: a public repository holding only the built pages (an orphan commit),
  a `CNAME` record that is DNS only. Russian has no `/ru` prefix there; `clx.cx/ru/<page>` answers
  301 to the same page on `ru.clx.cx`, `clx.cx/ru` to its home page. The app (`clx.cx/ru/app`, it
  needs the API) and the Russian sign-in card stay on clx.cx, the card at `/ru/signin` (`#login`,
  `#register`, `#recover`; `noindex`, canonical on `ru.clx.cx`); a page of `ru.clx.cx` opened with
  a card's fragment (the old `/ru#login` keeps it through the 301) sends it there. One URL function knows the host; canonical, hreflang and the switch derive from it;
  each host has its own sitemap and robots.txt. On `ru.clx.cx` the first way in is the Telegram bot
  (§17), then sign-up and sign-in on clx.cx; the CSP is a `<meta>`. On since 16.10:
  `RU_LIVE` in `site/urls.ts` turns it on for both builds (`CLX_RU_ORIGIN` sets another origin, or
  `off` for Russian under `/ru`, for a trial build); `scripts/build-ui.mjs` writes `dist-ru/` and
  `public/_redirects` (the 301s), and
  `scripts/deploy-ru.mjs <repository>` pushes `dist-ru/` to its `gh-pages` as one orphan commit.
  The Open Graph cards of the Russian pages stay on clx.cx.
- **IndexNow** ([ADR 0053](./decisions/0053-indexnow.md)): a deploy of either host tells the search
  engines of the protocol (Bing, Yandex and others; not Google) which indexed pages it changed, by
  their fingerprints in the host's `/indexnow-hashes.json` (`scripts/indexnow.mjs`).

## 17. The Telegram bot

A full client of the API for those who cannot open clx.cx ([ADR 0030](./decisions/0030-telegram-bot-and-russian-host.md)):
@clxcxbot, `src/tg/`; set up by `scripts/tg-setup.mjs` (the Worker's secrets, the webhook, the
command menus in English and Russian).
- **Route.** `POST /hook/telegram` in the main Worker — not a `/v1` method, so not in
  `docs/openapi.yaml` or the MCP tools: the secret header compared in constant time (401
  otherwise), 30 messages a minute per Telegram user (the rate limiting binding `TG_LIMIT`, no
  write per message; past it, silence), checked before anything is written. An `update_id` is
  claimed (`tg_updates`) before it is handled and marked done after: another delivery of a done
  update is answered 200, of one still running 500, and a claim a minute old is taken over; a
  passing failure (the database, a `5xx` of `/v1`) gives the claim back and answers 500, and
  Telegram redelivers; every final outcome answers 200. A mailed code is spent in the same
  transaction as what it allows. The webhook takes one connection (`max_connections: 1`), so a
  user's updates come one at a time, in order.
  A reply Telegram does not take is logged, not retried: a repeat would mail a second code.
  Private chats and the support group (`TELEGRAM_SUPPORT_CHAT`, below) only; anything else is
  answered 200 unrecorded. Without
  `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_CODE_KEY` — 503 `telegram_not_configured`.
- **Identity.** `/start` → an e-mail address → a six-digit code mailed to it (an HMAC with
  `TELEGRAM_CODE_KEY`, 15 minutes, three tries counted atomically) → the account found or made (the
  address confirmed) and linked. The same answer whether the account existed. One Telegram user ↔
  one account, unique on both sides. An account made in the bot has no password; the reset request
  sets one for the site. `t.me/clxcxbot?start=<source>` (1–32 of `A–Z a–z 0–9 _ -`, lower-cased)
  is written to `users.source` of an account the bot makes, never to an existing one (ADR 0031);
  `start=ref_<code>` is a partner's or promo code instead (§19), kept in the dialog and applied only
  to an account the bot makes.
  Sign-up keeps the site's switches and limits; Turnstile has no place in a
  chat, so codes are limited per Telegram user (checked first), per address and by the site's daily
  mail budget.
- **The link.** `/unlink` in the bot; in the app the account shows the linked Telegram user and
  unlinks it (`DELETE /v1/me/telegram`, page session only); a password reset ends the link along
  with the sessions. A link is mailed (best effort) with a single-use unlink token valid 7 days
  (`#/telegram-unlink?t=`): it opens a page that asks to confirm, and the unlink is a `POST
  /auth/telegram/unlink`. An unlink from the bot is mailed too.
- **Actions.** Through the `/v1` handlers in process, as a principal of kind `telegram` — not a page
  session: a server-side list of the routes it may call, its own idempotency space (`t:<user>`),
  `Idempotency-Key: tg-<update_id>`. Commands: `/sites` (each site's 7 closed days as a text
  sparkline, their sum and today's views; 20 at most), `/links` (each link's clicks of 7 days),
  `/accounts` (their states), `/site <host>` (adds a site — the account asked by number when more
  than one has the worker — and answers with the snippet), `/link <url>` (a short link on the link
  host, asked by number when several; with none, one is made on a site the user picks),
  `/connect` (a Cloudflare account: a code mailed to the account first — fresh, single-use, its own
  three tries, bound to `connect`, the user, the link and the dialog — then a warning, the
  bootstrap token, the message deleted; unless the connection finished and clx confirmed the
  token deleted, the bot says it may still be valid and how to revoke it by hand — any failure
  there is final, since the bot keeps no token to try again with), `/pay` (the balance, Pro on or
  off, and a top-up in Stars: a pack, then Telegram's invoice — §18; the bot says Stars are bought
  through @PremiumBot where a store refuses), `/partner` (the code, the link, the wallet — moving
  its money is page-only), `/lang ru|en`,
  `/unlink`, `/cancel`, `/help`; signed in or not, `/support` and `/terms` (below). Not in the bot: the password, API keys, disconnecting an account,
  deleting a site — page-only routes refuse the `telegram` principal as they refuse an API key.
- **Notices.** What clx mails a user about an account — the upgrade advice (§8), the token about to
  expire or no longer working, the worker gone silent — also goes to the linked Telegram user, in
  the account's language (`sendNotice`). A notice tried again while its e-mail fails (the advice,
  the renewal) sends the message with the e-mail, so it does not go every hour; one sent once (a
  silent worker, a revoked token) sends it anyway. A failed message changes nothing. A message
  that is not text (a photo, a sticker) is ignored: it answers no question and spends no try.
- **Dialogs.** A step lives two hours, a code 15 minutes; a command ends the dialog it interrupts
  (`/help` excepted).
- **Support** ([ADR 0031](./decisions/0031-bot-support-group.md), `src/tg/support.ts`). The group
  `TELEGRAM_SUPPORT_CHAT` (a var; without it `/support` says support is not set up). `/support`
  sends the next message, or the text after it, to the group as `🆘 #u<Telegram id> #<language>`,
  who wrote it and, for a linked Telegram, the address, plan and source — one message, cut to fit
  4,096 characters once escaped (3,000 of the question at most); one Telegram does not take is
  told to the person, not retried. The question's dialog ends before the send, so a failure after
  it does not post it twice. No outbox, on purpose: a Worker that dies between ending the dialog
  and the send loses that question (the person sees no "sent" and asks again), and one that dies
  after an inline `/support <text>` was sent may post it twice — both rare, both harmless in a chat. An admin's reply to a question — routed only by its first line,
  `🆘 #u<id> #<language>`, never by a tag elsewhere in the bot's messages — goes to that person in
  that language, and the group hears whether it went. clx stores nothing for it; the messages stay
  in the group, whose every member reads them, so the group holds the support staff only (the
  privacy page says so). Telegram sends to the person can repeat only if a Worker dies after the
  send and before the update is marked done. Admins are Telegram's answer (`getChatMember`: `creator`,
  `administrator`) on every reply and command; anyone else is not heard, nor is a command addressed
  to another bot (`/plan@other_bot`; the bot's own name from `getMe`). Operator commands there:
  `/user <email>`, `/plan <email> free|api` (the person is told in Telegram; `api` sets
  `plan_comp`, §18), `/sources [days]`, money (§18, §19 — each writes the operator's Telegram
  user id and a snapshot of their name into its row): `/credit <invoice> <usd>`, `/adjust <email> <usd> <note>`,
  `/refund <request> [usd]`, `/refunded <id> <txid>`, `/decline <request>`, `/refundstars <charge id>`, `/void <invoice>`, `/payouts`, `/paid <id> <txid>`, `/reject <id>`,
  `/promo <code> <kind> <usd> [max uses] [until]`, and `/help`; their menu is set for the group's admins only (`tg-setup.mjs commands`). `/terms` — the
  terms in three lines and links to the full terms and privacy pages.

## 18. Billing

[ADR 0034](./decisions/0034-pro-for-a-balance.md), [ADR 0035](./decisions/0035-crypto-on-the-site-stars-in-the-bot.md).
The model and its traps come from catchall.in, run by the same seller (301ST Ltd).

- **Money** is integer micro-USD. The balance is the sum of an append-only journal, `ledger`
  (`deposit`, `charge`, `bonus`, `adjustment`, `refund`, `partner_transfer`); no row is ever changed.
  A mutable balance would lose a race silently; a journal shows it.
- **Pro periods.** Pro is on while a row of `pro_periods` (user, start date, end date or none) is
  open. `POST /v1/billing/pro {on: true}` opens a period in one statement that requires a balance
  of at least $9 (and no delete under way), then charges today; switched off and on within a day,
  a second period starts the same day and the day is still charged once. `{on: false}` ends the
  period after today, or at its first unpaid day. `users.plan` follows: `api` while a period is open
  or `plan_comp` is set, else `free`.
- **Charges.** One day is 300,000 micro-USD ($9 / 30, exact). A charge is one conditional `INSERT`
  — only if the balance covers it, the period is still open and holds the day, no plan is given by
  hand and no delete is under way — under a unique index on `(user_id, charge_date)`, so a cron
  delivered twice (`cloudflare-facts.md`), a switch racing the cron, or off-and-on in one day charges
  once. Each hourly run of clx.cx's cron (at :20) settles up to 100 users, graces first and the oldest
  grace first, then open periods not yet charged today — their unpaid days up to today, oldest
  first, a whole day at a time; a deposit runs the same for its user at once.
- **Grace.** The first day not covered sets `users.grace_since`: Pro keeps working, the user gets an
  e-mail and a Telegram notice. When no unpaid day is left the grace ends. If one is still there 3
  days later, the period is closed at its first unpaid day — the unpaid days fall outside it and are
  owed by no one — the plan returns to `free` (below) and the user is told. Pro does not come back by
  itself. "Paid through" is the last day of the unbroken run of paid days from the start.
- **Pause on `free`** (ADR 0034). Moving to `free` keeps working, chosen top down so that what is
  kept can work: the oldest Cloudflare account in service (else the oldest), then the 10 oldest
  zone sites of that account (external sites are Pro only: every one is paused, §5), then the 200 oldest links on its link hosts, and the oldest API key; the
  rest get `paused_at`. A paused site's
  and a paused link's config rows are withdrawn by the next sync (§6, as for a deleted one; the route
  and the link host stay), so the site's paths pass through to the origin and nothing counts, and
  the link answers `404`; every site and link of a paused account is withdrawn, its worker stays.
  A paused key is refused like a revoked one. Paused objects keep their host or code reserved, show
  "paused" on the page and in `/v1`, can be deleted but not changed, and do not count against
  limits. Pro again clears every `paused_at` and syncs them back; on free, deleting or revoking a
  kept object lets the next paused one work (a mark, `users.replan_at`, set before the delete and
  cleared after, leaves a run that died in between to the check below). Each hour the cron
  re-applies the plan to users so marked, users whose
  stored plan disagrees with their periods, or who have more working on free than free allows (a
  downgrade that failed halfway, an object made by a call that began on Pro, a connect that
  finished after the pause).
- **A plan given by hand** (`/plan <email> api`, §17) sets `plan_comp` and settles the paid period
  as a grace that ran out would, but without the plan changing: closed at its first unpaid day, or
  after today when all is paid, and `grace_since` cleared; no charges while `plan_comp` is set.
  `/plan <email> free` clears it: the plan returns to `free` (and pauses) unless the user switches
  Pro on again.
- **Top-ups** make an invoice first; one deposit per invoice (unique index), whatever told us it was
  paid. An invoice is `pending` → `paid`, `expired` or `review`; `expired` → `paid` (crypto that came
  late, found by the reconcile run for 30 days after expiry) or `review`; `review` → `paid` (an
  operator's `/credit`) or `void` (`/void <invoice>`, nothing came). `paid` and `void` are final.
  At most 3 `pending` invoices whose hour has not run out, per user (`invoice_limit`); `pending` and
  `review` are **open**. Invoices, Pro and the partner wallet need a confirmed e-mail
  (`email_unconfirmed`).
  - **Crypto (Trybit).** `POST /v1/billing/invoices {usd, coin}`: whole dollars, 9 to 1,000; `coin`
    one of `USDT_TRC20`, `USDT_BSC`, `USDT_ERC20`, `USDC_ERC20`. The invoice carries our id as
    `order_id` and expires in an hour; the answer and `GET /v1/billing/invoices/{id}` give the
    address and the amount to send, fees included. `POST /hook/trybit` is only a signal and must
    carry a valid token (else `401`); the status is read from Trybit with our key. What arrived
    (`received_usd`, rounded down to the micro-USD) is credited; `partial`, paid-with-nothing and a
    canceled invoice with money go to `review` and to the support group, where an operator credits
    what arrived as that invoice's deposit (`/credit <invoice> <usd>`) or voids it (`/void`); a
    `review` invoice Trybit later reports paid in full (the payer added the rest) is credited by the
    webhook. The token is required, unlike catchall.in's: the reconcile run finds what a refused
    notification would have told. Every 15 minutes (minute :02, :17, …) the cron asks Trybit about
    `pending` invoices older than 20 minutes and `expired` ones up to 30 days old (20 a run, oldest
    asked longest ago first, honouring `Retry-After`); a `pending` one a day past its expiry with
    nothing arrived is `expired`. A Trybit answer about another invoice, or without what arrived,
    is asked again, never guessed. `payments_unavailable` (503) when the four `PAYMENTS_*` settings
    are not all there or Trybit did not make the invoice (it is then `void` at once).
  - **Stars** (§17). `/pay` in the bot: packs Telegram sells, 750★ → $9 and 2500★ → $30; the same
    route makes the invoice (`{stars}`, Telegram principal only), its payload is the invoice id.
    A Stars invoice lives an hour and shares the three pending places with crypto ones; one whose
    `sendInvoice` failed stays `pending` (a lost answer looks like a refusal, and Telegram may have
    sent it). `pre_checkout_query` is
    answered from reads only, with no claim and no per-user limit, and refused once the hour is
    out. `successful_payment` is never dropped by the per-user limit and credits the invoice's own
    sum only when the invoice of the payload belongs to the user linked to the paying Telegram, the
    currency is `XTR`, the stars are exactly the invoice's and it is `pending`, up to 15 minutes
    past its hour (a payment approved just before). Anything else — the stars are taken all the
    same — goes to the support group with the charge id; the invoice, when it is the payer's and
    still `pending` or `expired`, moves to `review` holding that id (an operator credits it with
    `/credit` or refunds the stars). Every payment is first written to `star_payments` by its
    `telegram_payment_charge_id` (`received` → `credited` | `review`, with the Telegram user, the
    payload, the stars), tied to no user or invoice, so neither a lost support message nor a
    deleted account nor a late delivery loses it. One delivery handles a charge at a time (a
    claim; another is answered 500 and comes back), a charge already settled is a repeat, and one
    whose claim is a minute old (its handling died) is handled again. The operators' message of a
    payment in review is kept with it until it has gone; the cron sends again, every 15 minutes,
    what did not. The charge id of a credited invoice is also its `processor_id`. Every 15 minutes
    the cron makes a `pending` Stars invoice past those 15 minutes `expired`: no checkout is
    approved for it any more, and a payment delivered later still lands in `star_payments`.
- **Refunds and corrections** — an operator in the support group, each one journal row with the
  operator's Telegram user id and a snapshot of their name: `/credit <invoice>` (a `review`
  invoice's deposit), `/adjust <email> <usd> <note>` (either way, never below a zero balance; keyed
  by the command's message, so an update Telegram delivers twice writes once), `/void <invoice>`,
  `/refund <request> [usd]`, `/decline <request>`.
  **A refund starts with the user**: `POST /v1/billing/refunds {invoice_id, address?}` (page
  session only, a deposit under 90 days old, something of it not yet refunded, one open request per
  deposit — `refund_open`) writes a `refunds` row `requested` — for crypto with the
  address the user typed, checked for the invoice's network (Base58Check for Tron, `0x` and 40 hex
  digits for the others); nothing moves yet — and tells the
  support group (a request the group did not hear of is told again by the cron every 15 minutes).
  A crypto request already made answers a second `/refund` with what was taken and by whom, never
  a second "send it". The operator's `/refund <request> <usd>` takes at most what that deposit brought in
  less what was refunded from it already, and never more than the balance less the credit no deposit brought and the promo bonus it takes back (§19) — both checked in the
  statement that moves the request to `pending`, the journal row written in the same batch only if
  it moved. Crypto, less the
  network fee, goes to the request's address by the operator, who marks it done (`/refunded <id>
  <txid>`). A Stars deposit is refunded whole only (Telegram returns the whole payment; `/refund
  <request>` with no sum): the journal
  row is written first, then `refundStarPayment` is called and the request marked done; a call that
  failed is retried by `/refund` on the same request, and Telegram's "already refunded" counts as
  done. `/decline` closes a request not yet made (`declined`), so it no longer holds up deleting the
  account. A Stars payment in review that was never credited goes back whole by `/refundstars
  <charge id>`, no journal row: its invoice, if one is held in review by it, is made `void` first, so
  a `/credit` racing it cannot credit it, and one credited meanwhile is not refunded (a `/credit` of
  a Stars invoice marks its payment `credited` in the same batch, so this holds after the account
  and its invoices are gone); the payment is `refunding` while Telegram is asked, then `refunded`. A refund also takes
  back what that deposit earned — the partner's clawback (§19) and a promo bonus granted on it, in
  proportion to the refunded share — in the same batch.
- **API** (scope `billing`; a page session has every scope): `GET /v1/billing` — balance, Pro on or
  off, paid through, grace, the last 50 journal rows, the last 10 top-ups (each with `refundable_micro_usd`, what a request may still take by the rule above) and refund requests; `POST /v1/billing/pro`;
  `POST /v1/billing/invoices`; `GET /v1/billing/invoices/{id}`; `POST /v1/billing/refunds` (page
  session only).
- **Deleting a clx account** (§9) is refused with `balance_not_empty` while the balance or the
  partner wallet is not zero, a payout request or a refund is open, an invoice is open (`pending`,
  `review`), a crypto one `expired` less than 30 days ago (late crypto may still arrive; an expired
  Stars invoice is approved for no checkout, and a payment delivered late is kept apart from the
  account, in `star_payments`), a referral's deposit is under 90 days old (a
  refund would claw back its commission), or a referral's refund is open. The checks and `users.deleting_at` are one conditional
  `UPDATE`; every money writer — a deposit, a charge, a commission, an operator's command — requires
  `deleting_at IS NULL` in its own statement, so nothing lands between the check and the archive.
  A deletion that fails afterwards clears `deleting_at`; one that died (the Worker stopped) leaves
  it, and the cron clears a `deleting_at` older than 15 minutes of a user who is still there. The
  same checks also refuse while a referral's deposit has no commission yet. When it goes, its
  journal rows, invoices, refunds (without their address) and partner rows are copied into `billing_archive` (one row per deleted
  user, without the address) and then deleted with the user — never kept under a user id SQLite
  gives to the next user (ADR 0010).
- **Low balance.** A user with Pro on whose balance covers fewer than 14 days is told once (e-mail
  and Telegram), and again only after it has been above. Users on `api` before billing get a $9
  bonus and an open period from the migration (`0015`); this notice comes 14 days before
  the bonus runs out.

## 19. Partners

[ADR 0036](./decisions/0036-partners.md). Every user is a partner: the app's "Partners" page shows
the code, the links, the referrals' count and the wallet.

- **Codes.** `users.ref_code` — 8 random lowercase letters and digits, made at sign-up (users from
  before the program get theirs from the migration, an account made by a script when it first opens
  the page); partner and promo codes share one name space, looked up case-insensitively, partner
  codes first; `/promo` refuses a partner's code.
- **Attribution.** `?ref=CODE` on a page the Worker serves — the home page, which the Partners page
  links to, and the Russian sign-in card `/ru/signin` (the other pages are static files that never
  reach it) — answers `302` to the same page
  without it, never cached, and sets the cookie `clx_ref` for 30 days (last touch), only for a valid
  code and a document navigation (no `Sec-Fetch-Dest`, or `document`), the lookups limited per
  address. Every other page is a static file, on clx.cx (`/analytics`, `/sr…`, the QR pages) and on
  the Russian host (GitHub Pages, ADR 0030, which cannot set clx.cx's cookie anyway): its script keeps a
  `?ref=` for the tab (`sessionStorage`) and adds it to the page's links to those two pages (sign-up,
  sign-in, the home page), so the click carries it to the Worker (ADR 0048). `POST /auth/signup` takes
  `code?` (a partner or promo code; one that is no code is refused, `invalid_code`); without one it
  reads the cookie, and a cookie whose code is gone is let go. The bot takes `start=ref_CODE`
  (other start parameters stay the source, §17) and keeps it in the dialog until the account is
  made. `users.referred_by` is written once, when the account is made, never to oneself, and never
  changes. A partner's account cannot be deleted while a referral's deposit is under 90 days old or
  has no commission yet, or a referral's refund is open (§18), so a refund always finds the wallet to
  claw back from; after that `referred_by` is cleared (a foreign key, `ON DELETE SET NULL`).
- **Commission** — 30% of each credited deposit of a referral (`rate_bp` in the row), one level, for
  life, rounded down; held 30 days. Always on the whole deposit: refunds never change it. Each refund
  of the deposit writes a `clawback` — the rate times all that was refunded from it, rounded down,
  less the clawbacks already written for it — after the hold too, whether the commission is written
  yet or not, so commission + clawbacks always equals the rate times what the deposit kept. One
  commission per deposit (unique index). It is written **in the same batch as the deposit**, and
  only while the referrer exists and is not being deleted (`deleting_at`); a deposit that lands
  while the partner deletes their account earns nothing. The cron every 15 minutes writes any
  missing one — every credited deposit of a referral since the program started that has none, 50 a
  run, oldest first — under the same condition.
- **Wallet** — `partner_ledger` (`commission`, `clawback`, `transfer`, `payout`, `payout_return`).
  Available is the sum without commissions still held; clawbacks may take it below zero, and then
  nothing can leave it. `POST /v1/partner/transfer {usd}` moves money to one's clx balance — both
  journals in one D1 batch; `POST /v1/partner/payouts {usd, address}` asks for a payout from $20 to
  a USDT TRC20 address (Base58Check): the request and its `payout` row (the money reserved) are one
  batch, so a transfer cannot spend it meanwhile. An operator pays it (`/payouts`, `/paid <id>
  <txid>`, which writes nothing more) or refuses it (`/reject <id>`, the only path that writes
  `payout_return`). Neither may take the available sum below zero; both
  are page-session only, need a confirmed e-mail and an `Idempotency-Key` (refused without one), and
  are idempotent by it — the key is also written with the move (the transfer's rows, the payout's
  `idem_ref`), so a retry after a Worker that died before its answer was stored resumes it within
  24 hours, and another request with that key is `idempotency_conflict`. A payout request the
  support group did not hear of is told again by the cron every 15 minutes; `/paid` takes a Tron
  transaction id (64 hex digits) only. `GET /v1/partner` (scope `billing`; also the bot's `/partner`, read only) —
  code, links, referrals, wallet, the last 50 wallet rows, the last 10 payouts.
- **Promo codes** — `first_deposit`, `any_deposit` (with an end date), `signup_credit` (granted when
  the e-mail is confirmed); a fixed bonus in dollars, granted **once per user and code** (a unique
  index); a use is counted when its bonus is granted, in the same `INSERT`, and a code whose uses
  are spent or whose end has passed binds no new account. A deposit bonus needs a
  deposit of at least $9 not refunded from and names it, so a refund of that deposit takes it back
  in proportion (§18); it is written in the deposit's batch, or by the cron. A start credit names no
  deposit and is not taken back; it is granted when the e-mail is confirmed (the confirmation link,
  or an account the bot makes) or by the cron, and it is spent only on Pro days, never refunded or
  paid out: a refund leaves on the balance every credit no deposit brought (a start credit, the
  migration's Pro bonus), and also the deposit bonus it takes back.
  Made by an operator (`/promo <code> <kind> <usd> [max uses] [until YYYY-MM-DD]`; an
  `any_deposit` code needs its end date).

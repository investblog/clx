// What clx tells an AI agent: the /agents page, the skill file, auth.md, llms.txt and the MCP server
// card. English only — the reader is a program. Written by hand, against docs/openapi.yaml (the /api
// page is made from it); a curl here that the API does not take is a bug of this file.
import { SUPPORTED_VERSIONS } from '../src/mcp/protocol.ts';
import { SERVER_INFO, TABLE } from '../src/mcp/table.ts';
import { BOT_URL, ORIGIN } from './pages.ts';

export const SKILL = {
  name: 'clx-sites',
  description:
    "Connect a person's Cloudflare account to clx, add their sites and embed the visit counter, make short links with QR codes and rules, and read visit and click reports through the clx API. Use when asked to count visits or make short links on a domain the person keeps on Cloudflare.",
};

const CF_TOKENS = 'https://dash.cloudflare.com/?to=/:account/settings/api-tokens';

/** The body of /agents. */
export function agentsBody(): string {
  return `<article class="doc">
<h1>clx for AI agents</h1>
<p class="lead">You are setting up visit counting or short links for a person whose domains are on Cloudflare. clx installs a small worker, <code>clx-edge</code>, and a D1 database into their own Cloudflare account; visits and clicks are counted there, and clx.cx keeps only totals. This page is the whole walkthrough. Every endpoint is in the <a href="/api">API reference</a>.</p>

<h2 id="ask">What to ask your human for</h2>
<ol>
<li><strong>An API key</strong> <code>clx_…</code>. The person signs up at <a href="/app">clx.cx/app</a> and confirms their address. The free plan has one key, enough for one Cloudflare account, 10 sites and 200 links; Pro (<code>plan: "api"</code> in the API: 50 accounts, 500 sites including sites not on Cloudflare, 5 keys) is $9 per 30 days from a prepaid balance; the person tops it up and switches Pro on themselves, on the app's <a href="/app#/billing">Balance</a> page or with <code>/pay</code> in the Telegram bot <a href="${BOT_URL}">@clxcxbot</a>. They issue the key on the <a href="/app#/keys">Keys</a> page with the scopes you need: <code>accounts</code>, <code>sites</code>, <code>links</code>, <code>reports</code> for the whole setup; <code>sites</code> + <code>reports</code> for a build pipeline that only adds sites; <code>billing</code> to read the balance, make a crypto top-up and switch Pro on or off (refunds and every move of partner money — to the balance or out as a payout — need the person's own sign-in). The key is shown once.</li>
<li><strong>The Cloudflare account ID</strong> — 32 hex characters, in the dashboard address after <code>dash.cloudflare.com/</code>.</li>
<li><strong>A bootstrap token</strong>, made by the person in that account. clx uses it within one request to make its own working token, then deletes it. Steps for them:
<ol>
<li>Open <a href="${CF_TOKENS}">Settings → Account API tokens</a> (under Account settings, not the User API tokens; Super Administrator role) → Create token → Start from scratch.</li>
<li>Any name, e.g. <code>clx bootstrap</code>.</li>
<li>Permissions, scope Entire Account — search for each name alone: <code>Account API Tokens</code> — Edit; <code>Account Settings</code> — Read.</li>
<li>Token expiration: Custom, today to tomorrow → Apply. Review token → Create token, and hand it to you.</li>
</ol>
</li>
</ol>
<p>Do not store the bootstrap token or print it in logs.</p>

<h3 id="mint">If you already hold a Cloudflare key</h3>
<p>If the person has given you their login's Global API Key (with the e-mail of that login), make the bootstrap token yourself instead of sending them to the dashboard. The login needs the Super Administrator role in this account. A token will not do, even one with Account API Tokens — Edit: Cloudflare refuses a token that makes another token able to manage tokens (<code>1001</code>, “sub-token is not allowed to have permissions to manage other tokens”). The key stays with you: send clx only the bootstrap token. clx takes a Global API Key only on its own page, from the signed-in person, never with a clx API key or through MCP — so do not ask a person for one just for clx.</p>
<p>The token is never printed: it stays in a shell variable and goes from there into the connect. It expires in a day (over two days, or never, and clx warns <code>bootstrap_long_lived</code>). Keep the token and the Idempotency-Key until the connect has its result: a <code>5xx</code> or <code>cloudflare_unavailable</code> answer is retried with both the same. Bash with <code>curl</code> and <code>jq</code>:</p>
<pre><code>cfa() { curl -s -H "X-Auth-Email: $CF_EMAIL" -H "X-Auth-Key: $CF_GLOBAL_API_KEY" "$@"; }
CF=https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT_ID
# 1. the ids of the two rights
PERMS=$(cfa $CF/tokens/permission_groups)
W=$(jq -r '.result[]? | select(.name == "Account API Tokens Write") | .id' &lt;&lt;&lt; "$PERMS")
R=$(jq -r '.result[]? | select(.name == "Account Settings Read") | .id' &lt;&lt;&lt; "$PERMS")
# 2. the bootstrap token: the whole account, for a day (UTC, no fractional seconds; macOS: date -u -v+1d …)
EXP=$(date -u -d '+1 day' +%Y-%m-%dT%H:%M:%SZ)
MADE=$(jq -n --arg a "$CF_ACCOUNT_ID" --arg e "$EXP" --arg w "$W" --arg r "$R" \\
  '{name: "clx bootstrap", expires_on: $e, policies: [{effect: "allow",
    resources: {("com.cloudflare.api.account." + $a): "*"}, permission_groups: [{id: $w}, {id: $r}]}]}' |
  cfa -X POST $CF/tokens -H "Content-Type: application/json" -d @-)
BOOT_ID=$(jq -r 'select(.success) | .result.id' &lt;&lt;&lt; "$MADE")
BOOT=$(jq -r 'select(.success) | .result.value' &lt;&lt;&lt; "$MADE")
[ -n "$BOOT" ] || echo "STOP, no token: $(jq -c .errors &lt;&lt;&lt; "$MADE")"   # go on only with a token
unset MADE
# 3. connect: the token goes from the variable into the body, never to the screen
IDEM=$(uuidgen)
jq -n --arg a "$CF_ACCOUNT_ID" --arg t "$BOOT" '{cf_account_id: $a, bootstrap_token: $t}' |
  curl -s -X POST ${ORIGIN}/v1/accounts -H "Authorization: Bearer $CLX_KEY" \\
    -H "Idempotency-Key: $IDEM" -H "Content-Type: application/json" -d @-</code></pre>
<p>Then poll the account as below. clx deletes the bootstrap token itself. Only if the connect failed for good (a <code>4xx</code>), or the account shows the warning <code>bootstrap_not_deleted</code>, delete it yourself; in every case forget it after:</p>
<pre><code># 4.
cfa -X DELETE $CF/tokens/$BOOT_ID
unset BOOT</code></pre>

<h2 id="mcp">If your client speaks MCP</h2>
<p>The same API is an MCP server at <code>${ORIGIN}/mcp</code> (Streamable HTTP, stateless; revision 2026-07-28 and the older ones through <code>initialize</code>). Sign in with the same key; every call below is a tool of the same name and arguments — <code>whoami</code>, <code>connect_account</code>, <code>add_site</code>, <code>add_link</code>, <code>link_report</code> and the rest. A mutating tool takes an optional <code>idempotency_key</code>: pass one and reuse it when you retry.</p>
<pre><code># Claude Code
claude mcp add --transport http clx ${ORIGIN}/mcp --header "Authorization: Bearer $CLX_KEY"

# Cursor, VS Code and other clients: a remote server with a header
{ "mcpServers": { "clx": { "url": "${ORIGIN}/mcp", "headers": { "Authorization": "Bearer clx_..." } } } }</code></pre>
<p>The server card: <a href="/.well-known/mcp/server-card.json">/.well-known/mcp/server-card.json</a>. There is no OAuth, so connectors that require it (claude.ai's) cannot connect yet.</p>

<h2 id="connect">1. Connect the account</h2>
<pre><code>export CLX=https://clx.cx
export CLX_KEY=clx_...   # from the person

curl -s $CLX/v1/me -H "Authorization: Bearer $CLX_KEY"   # via "key"; plan "free" or "api" sets the limits

curl -s -X POST $CLX/v1/accounts \\
  -H "Authorization: Bearer $CLX_KEY" \\
  -H "Idempotency-Key: connect-&lt;cf_account_id&gt;-1" \\
  -H "Content-Type: application/json" \\
  -d '{"cf_account_id": "&lt;32 hex&gt;", "bootstrap_token": "&lt;token&gt;"}'</code></pre>
<p>The answer is <code>202</code> with <code>account</code>; keep <code>account.id</code>. clx then installs <code>clx-edge</code>: poll <code>GET /v1/accounts/{id}</code> every 5–10 seconds while <code>state</code> is <code>installing</code>; it settles as <code>ready</code> (usually under a minute) or as a problem to show the person. At <code>ready</code>, go on: the worker serves already. It also confirms itself on its first cron, which Cloudflare may run late — until then <code>account.operation</code> shows the install at step <code>selfcheck</code> (up to 15 minutes), and a confirmation that never comes leaves the warning <code>not_confirmed</code> in <code>error.warnings</code>. Neither needs waiting for or acting on.</p>
<ul>
<li><code>connected</code> with an <code>error</code> — the install failed; show the error to the person, then <code>POST /v1/accounts/{id}/install</code>.</li>
<li><code>permission_error</code>, <code>revoked</code>, <code>resource_drift</code>, <code>bootstrap_lost</code> — stop polling and show <code>error</code> to the person: a right is missing, the working token was revoked, <code>clx-edge</code> was changed outside clx, or the connect died before clx stored its token (revoke the token named there and connect again with a new bootstrap token).</li>
<li>A <code>5xx</code> or <code>cloudflare_unavailable</code> answer to the connect leaves the account <code>pending</code>: send the same request again with the same Idempotency-Key (the bootstrap token must still be valid) and clx resumes where it stopped. A connect left alone for an hour turns <code>bootstrap_lost</code>. Three <code>502</code> codes end the connect instead — <code>token_rights_mismatch</code>, <code>token_check_failed</code>, <code>permission_catalog</code>: nothing is left to resume; show the error to the person and connect again later with a new Idempotency-Key.</li>
<li><code>invalid_bootstrap</code>, <code>bootstrap_permission_error</code> — the token is wrong or lacks a right: ask for a new one with exactly the rights above.</li>
<li><code>name_taken</code> — a worker or database named <code>clx-edge</code> that clx did not make is in the account; clx will not touch it. The person decides.</li>
<li><code>limit_reached</code>, <code>account_taken</code>, <code>already_connected</code> — report to the person; do not retry.</li>
</ul>

<h2 id="site">2. Add a site and embed the counter</h2>
<p>The host must be in a zone of that account and proxied through Cloudflare (orange cloud). <code>GET /v1/accounts/{id}/zones</code> lists the zones to pick from. A site hosted elsewhere is counted on Pro only, as an external site: add <code>"collector_host"</code>, a host of the account's zones that Cloudflare already proxies (for example a site already in clx), and its snippet sends there; ask the person which host. <code>zone_not_found</code> without it means the host is in none of the account's zones.</p>
<pre><code>curl -s -X POST $CLX/v1/sites \\
  -H "Authorization: Bearer $CLX_KEY" \\
  -H "Idempotency-Key: site-example.com-1" \\
  -H "Content-Type: application/json" \\
  -d '{"account_id": "&lt;account.id&gt;", "host": "example.com"}'</code></pre>
<p>The answer carries <code>site.snippet</code>: <code>inline</code> (a <code>&lt;script&gt;</code>, under 600 bytes for a site on Cloudflare) or <code>script_tag</code> (an external <code>&lt;script src="…"&gt;</code> with <code>defer</code> — use it if the site's CSP forbids inline scripts). Put one of them into every page, e.g. before <code>&lt;/body&gt;</code>. The snippet is stable — a rebuild needs no call; <code>POST /v1/sites/{id}/rotate</code> changes it, and, rarely, so does a change clx makes to every snippet (the one embedded keeps working as it was). The counter answers once <code>site.config</code> is <code>synced</code> and <code>site.state</code> is <code>active</code> (seconds). <code>route_conflict</code> means another worker already holds the host's route: show <code>error</code> to the person.</p>

<h2 id="links">3. Short links and QR codes</h2>
<p>Links live on a link host — a host given wholly to <code>clx-edge</code>, with no site on it. Make one per site, so the sites' links share nothing: <code>{"site_id"}</code> gives a random three-character name under the site's host, such as <code>k7q.example.com</code>; <code>{"account_id", "host"}</code> takes a host you name. clx makes it a custom domain of the worker: Cloudflare creates its DNS record and certificate — add no record yourself. A host that already has a record is never taken over (a named one ends <code>conflict</code>). Poll <code>GET /v1/link-hosts/{id}</code> until <code>state</code> is <code>active</code> and <code>config</code> <code>synced</code> (seconds). Both take the scope <code>links</code>:</p>
<pre><code>curl -s -X POST $CLX/v1/link-hosts \\
  -H "Authorization: Bearer $CLX_KEY" -H "Idempotency-Key: host-1" \\
  -H "Content-Type: application/json" -d '{"site_id": "&lt;site.id&gt;"}'

curl -s -X POST $CLX/v1/links \\
  -H "Authorization: Bearer $CLX_KEY" -H "Idempotency-Key: link-spring-1" \\
  -H "Content-Type: application/json" \\
  -d '{"link_host_id": "&lt;link_host.id&gt;", "url": "https://example.com/spring", "code": "spring",
       "rules": [{"countries": ["DE", "AT"], "url": "https://example.com/de/spring"},
                 {"devices": ["mobile"], "url": "https://example.com/m/spring"}]}'</code></pre>
<p><code>link.short_url</code> is the address to share. Rules are tried in order; the first match wins, else <code>url</code>. A rule may also take bots by category — <code>{"bots": ["search", "social_preview"], "url": …}</code> — and never takes a browser; put it above the others, which take bots too. The QR code is <code>GET /v1/links/{id}/qr.svg?size=512</code> with the same <code>Authorization</code> header — scans count with source <code>qr</code>.</p>
<p>To check a link, open it without following the redirect: <code>curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" https://k7q.example.com/spring</code> → <code>302</code> and the target. Such a <code>GET</code> is counted as a bot (curl and scripts are), not as a view — a person's click in a browser is a view; a <code>HEAD</code> (<code>curl -I</code>) is redirected but not counted. A rule by country can only be seen from that country; the <code>rules</code> in the link's answer are what the worker applies.</p>

<h2 id="reports">4. Reports</h2>
<pre><code>curl -s "$CLX/v1/sites/&lt;site.id&gt;/report?period=7d&amp;breakdowns=1" -H "Authorization: Bearer $CLX_KEY"</code></pre>
<p><code>period</code> is <code>today</code>, <code>7d</code> or <code>30d</code>; <code>breakdowns=1</code> adds the top pages, sources, countries, devices, browsers, OS and bots, read from the account's own database. Totals reach clx.cx hourly, so a new site shows nothing for the first hour — sometimes longer, when Cloudflare is slow to start the new worker's cron. <code>as_of</code> says how fresh today is (<code>null</code> before the worker's first push). Links have the same report at <code>/v1/links/{id}/report</code>; their today is read live from the account's database, so a click shows within minutes.</p>
<p>When <code>unavailable</code> is set, the breakdowns are missing, and a link's report also lacks the days the worker has not sent yet — its totals then cover clx.cx's closed days only, so do not report them as complete: <code>rate_limited</code> — more than 30 reads of the account databases a minute for this user, ask again in a minute; <code>cloudflare</code> — retry later; <code>not_installed</code> — the worker or its token is gone, check the account's <code>state</code>.</p>

<h2 id="generator">For a site generator</h2>
<p>Three calls: <code>POST /v1/accounts</code> once per customer's Cloudflare account, <code>POST /v1/sites</code> per site, then embed <code>snippet.inline</code> into every page at build time. A key with <code>sites</code> + <code>reports</code>, limited to the customer's account, is enough after the connect.</p>

<h2 id="rules">Ground rules</h2>
<ul>
<li>Send an <code>Idempotency-Key</code> with every POST, PUT, PATCH and DELETE: a new key per intended action, the same key when you retry it. A retry then never does the thing twice.</li>
<li><code>429</code>: wait <code>Retry-After</code> seconds. <code>409 operation_in_progress</code>: another operation on the account is running — wait a few seconds and retry. <code>5xx</code> and <code>cloudflare_unavailable</code>: retry with backoff, with the same Idempotency-Key.</li>
<li>Branch on <code>error.code</code>; show <code>error.message</code> to the person when you stop. Do not loop on a <code>4xx</code>.</li>
<li>clx changes nothing in the person's zones but the routes it makes for <code>clx-edge</code> and the custom domains of link hosts (Cloudflare makes their DNS records, never over an existing one). Zone settings are theirs: Cloudflare Web Analytics can stay on (clx answers carry no HTML, so it does not interfere; turn it off in the dashboard if one counter is enough), and Browser Integrity Check may refuse scripted clicks on short links.</li>
<li>Disconnecting (<code>DELETE /v1/accounts/{id}</code>) removes <code>clx-edge</code> and its database; the answer names the working token for the person to revoke in Cloudflare, and anything clx could not delete in <code>left</code>.</li>
</ul>

<h2 id="cheatsheet">Cheat sheet</h2>
<pre><code>base_url:      ${ORIGIN}
auth:          Authorization: Bearer clx_...   (1 key on free, 5 on api = Pro; scopes accounts, sites, links, reports)
idempotency:   Idempotency-Key on every POST/PUT/PATCH/DELETE; replays for 24 h
connect:       POST /v1/accounts {cf_account_id, bootstrap_token} -&gt; 202; poll GET /v1/accounts/{id}
               while pending|installing; ready, else show error
bootstrap:     Account API Tokens Edit + Account Settings Read, Entire Account, expires tomorrow;
               holding a Global API Key yourself? mint it: POST api.cloudflare.com/client/v4/accounts/{id}/tokens (#mint)
site:          POST /v1/sites {account_id, host, collector_host?} -&gt; site.snippet.inline | script_tag
               (collector_host: a site not on Cloudflare, Pro only)
link host:     POST /v1/link-hosts {site_id} | {account_id, host} -&gt; 202; poll GET until active+synced
link:          POST /v1/links {link_host_id, url, code?, rules?} -&gt; link.short_url
qr:            GET /v1/links/{id}/qr.svg?size=512
report:        GET /v1/{sites|links}/{id}/report?period=today|7d|30d&amp;breakdowns=1
limits:        120 req/min per key (429 + Retry-After); reads of the account's database for reports
               30/min per user, cached 5 min (over: 200 with unavailable "rate_limited")
errors:        {"error": {"code", "message", "details"}}
reference:     ${ORIGIN}/api  (${ORIGIN}/api.md, ${ORIGIN}/openapi.json)</code></pre>
</article>`;
}

export function skillMd(): string {
  return `---
name: ${SKILL.name}
description: ${SKILL.description}
---

# Skill: clx sites and links

## What this skill does
Sets up clx for a person: connects their Cloudflare account (clx installs the \`clx-edge\` worker
and a D1 database there), adds sites and returns the counter snippet to embed, makes short links
with rules and QR codes on a link host, and reads visit and click reports.

## When to use it
- The person wants visits counted on a site they keep on Cloudflare, without a third-party script.
- The person wants short links or QR codes on their own domain.
- A site generator has to add a site and embed its counter at build time.

## Prerequisites (from the person)
- A clx API key \`clx_…\` (one comes with the free plan) with the scopes needed: \`accounts\`, \`sites\`, \`links\`, \`reports\`.
- The Cloudflare account ID and a bootstrap token: Account API Tokens — Edit, Account Settings —
  Read, scope Entire Account, expiring tomorrow. clx deletes it after use; never store it.
  Already holding the person's Global API Key (with its login's e-mail)? Make the bootstrap token
  yourself (a token cannot: Cloudflare refuses a sub-token that manages tokens, 1001): \`POST https://api.cloudflare.com/client/v4/accounts/{id}/tokens\`
  with those two rights (ids from \`…/tokens/permission_groups\`), expiring tomorrow — ${ORIGIN}/agents#mint.
  The key never goes to clx: clx takes one only on its own page, never with a clx API key or through MCP.

## How to call it
Base URL \`${ORIGIN}\`; \`Authorization: Bearer $CLX_KEY\`; an \`Idempotency-Key\` on every POST, PUT,
PATCH and DELETE (new per action, the same on retry).

1. \`POST /v1/accounts {"cf_account_id", "bootstrap_token"}\` → \`202\`; poll \`GET /v1/accounts/{id}\`
   while \`state\` is \`pending\` or \`installing\`; go on at \`ready\`, else show \`error\` to the person.
2. \`POST /v1/sites {"account_id", "host"}\` → embed \`site.snippet.inline\` (or \`script_tag\`) in every page.
   A site not on Cloudflare (Pro only): add \`"collector_host"\`, a proxied host of the account's zones.
3. Links: a link host per site — \`POST /v1/link-hosts {"site_id"}\` (a random name under the site's
   host; clx makes its DNS record through Cloudflare), poll \`GET /v1/link-hosts/{id}\` until
   \`active\` and \`synced\`; \`POST /v1/links {"link_host_id", "url", "code"?, "rules"?}\` →
   \`link.short_url\`; QR at \`GET /v1/links/{id}/qr.svg\`.
4. \`GET /v1/sites/{id}/report?period=7d&breakdowns=1\` (and \`/v1/links/{id}/report\`). Totals arrive hourly.

Over MCP: the same calls are tools of \`${ORIGIN}/mcp\` with the same key (\`whoami\`, \`connect_account\`,
\`add_site\`, \`add_link\`, \`site_report\`, …); pass \`idempotency_key\` to mutating tools.

## Rules
- Branch on \`error.code\`; show \`error.message\` to the person and stop on a \`4xx\` you cannot fix.
- \`429\`: wait \`Retry-After\`. \`409 operation_in_progress\`: retry in a few seconds.
- Full walkthrough: ${ORIGIN}/agents.md. Reference: ${ORIGIN}/api.md, ${ORIGIN}/openapi.json.
`;
}

export function authMd(): string {
  return `# clx auth.md

clx's management API (${ORIGIN}/v1) takes **bearer API keys**:

    Authorization: Bearer clx_...

## Getting a key
- A person signs up at ${ORIGIN}/app (e-mail and password, with a CAPTCHA) and confirms the address.
- The person issues a key on the Keys page of the app, choosing its scopes (\`accounts\`, \`sites\`,
  \`links\`, \`reports\`, \`billing\`) and, optionally, the Cloudflare accounts and client IPs it may be used for.
  The key is shown once; one per user on the free plan, up to 5 on Pro (\`plan: "api"\`: $9 per 30 days from a
  prepaid balance, topped up and switched on by the person on the app's Balance page or with /pay in
  the Telegram bot at ${BOT_URL}), revoked one by one.

The MCP server (${ORIGIN}/mcp) takes the same key in the same header.

## Registration / provisioning
There is no OAuth and no self-service registration for agents: an agent gets its key from its
person. Issuing a key needs the person's signed-in session, never another key.

## Cloudflare access
To connect a Cloudflare account, clx takes a short-lived bootstrap token from the person (Account
API Tokens — Edit, Account Settings — Read) inside one request, makes its own working token with
it and deletes it. An agent that holds the person's Global API Key makes that bootstrap token
itself and sends clx only the token (${ORIGIN}/agents#mint); clx takes the key only on its own
page. See ${ORIGIN}/agents.
`;
}

export function llmsTxt(): string {
  return `# clx

> A visit counter and short links with QR codes that run as a worker in your own Cloudflare
> account. clx.cx installs the worker, keeps only totals, and has a management API for agents
> and site generators. Open source (AGPL-3.0).

## Docs

- [For AI agents](${ORIGIN}/agents.md): the end-to-end setup an agent runs with an API key from its person
- [Management API](${ORIGIN}/api.md): every endpoint, authentication, idempotency, errors
- [OpenAPI](${ORIGIN}/openapi.json): the contract, machine-readable
- [Authentication](${ORIGIN}/auth.md): how keys are issued
- [MCP server](${ORIGIN}/mcp): the same API as MCP tools, signed in with the same key ([server card](${ORIGIN}/.well-known/mcp/server-card.json))
- [Agent skill](${ORIGIN}/.well-known/agent-skills/${SKILL.name}/SKILL.md)

## Policies

- [Privacy](${ORIGIN}/privacy)
- [Terms](${ORIGIN}/terms)
- [Abuse](${ORIGIN}/abuse)
`;
}

/** The MCP server card (ADR 0023): SEP-2127 is a draft, so a conservative superset of the shapes in
 *  use — the discovery fields and the registry's `servers[]` with its remote — as spintax.net's. It
 *  describes the live server at /mcp; its name and version are the server's own (src/mcp/table.ts). */
export function mcpServerCard(): string {
  const description = `The clx management API as MCP tools: connect a Cloudflare account, add sites and get their counter snippet, make short links with rules and QR codes, read visit and click reports. ${TABLE.length} tools, one per /v1 call an API key may make; sign in with the person's clx API key.`;
  const auth = { type: 'bearer', header: 'Authorization', format: 'Bearer clx_…', documentation: `${ORIGIN}/auth.md` };
  const common = {
    protocolVersions: SUPPORTED_VERSIONS,
    capabilities: { tools: { listChanged: false }, resources: {} },
    authentication: auth,
  };
  return `${JSON.stringify(
    {
      $comment: 'MCP Server Card. SEP-2127 is still a draft, so this card is a conservative superset of the shapes in circulation (registry server.json remotes + discovery fields). It describes a real, live server.',
      name: 'cx.clx/mcp',
      title: SERVER_INFO.title,
      description,
      serverInfo: SERVER_INFO,
      url: `${ORIGIN}/mcp`,
      transport: 'streamable-http',
      ...common,
      version: '1',
      servers: [
        {
          name: 'cx.clx/mcp',
          title: SERVER_INFO.title,
          description,
          summary: 'Visit counting and short links on your own Cloudflare account, as MCP tools.',
          version: SERVER_INFO.version,
          websiteUrl: `${ORIGIN}/agents`,
          icons: [{ src: `${ORIGIN}/apple-touch-icon.png`, mimeType: 'image/png', sizes: ['180x180'] }],
          remotes: [
            {
              type: 'streamable-http',
              url: `${ORIGIN}/mcp`,
              headers: [{ name: 'Authorization', description: 'Bearer and the person’s clx API key (clx_…), issued at https://clx.cx/app#/keys', isRequired: true, isSecret: true }],
            },
          ],
          ...common,
        },
      ],
    },
    null,
    2,
  )}\n`;
}

export function apiCatalog(): string {
  return `${JSON.stringify(
    {
      linkset: [
        {
          anchor: `${ORIGIN}/v1`,
          'service-desc': [{ href: `${ORIGIN}/openapi.json`, type: 'application/openapi+json', title: 'OpenAPI description' }],
          'service-doc': [{ href: `${ORIGIN}/api`, type: 'text/html', title: 'Management API reference' }],
          describedby: [{ href: `${ORIGIN}/agents`, type: 'text/html', title: 'Guide for AI agents' }],
        },
        {
          anchor: `${ORIGIN}/mcp`,
          'service-desc': [{ href: `${ORIGIN}/.well-known/mcp/server-card.json`, type: 'application/json', title: 'MCP server card' }],
          'service-doc': [{ href: `${ORIGIN}/agents#mcp`, type: 'text/html', title: 'Connecting over MCP' }],
        },
      ],
    },
    null,
    2,
  )}\n`;
}

// A small Cloudflare for the tests: one account's tokens and catalog, its D1 databases (real SQLite
// in memory, so what clx writes there can be read back the way the worker reads it), Workers
// scripts with versions, deployments and schedules, zones and their routes. `fetch` is stubbed for
// api.cloudflare.com only.
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, vi } from 'vitest';

export const ACC = 'a'.repeat(32);
export const OTHER = 'b'.repeat(32);
export const BOOT = 'boot_'.padEnd(40, 'x');

interface Script {
  code: string;
  bindings: { type: string; name: string; text?: string; id?: string }[];
  secrets: Map<string, string>;
  versions: string[];
  live: string;
  crons: string[];
  handlers: string[];
}

/** The login behind the Global API Key of the tests (ADR 0052). */
export const KEY_EMAIL = 'owner@example.org';
export const GLOBAL = 'cfk_'.padEnd(48, 'k');

export const fakeCf = {
  tokens: new Map<string, { id: string; name: string; value: string; status: string; rights: string[] }>(),
  /** the accounts the key's login sees, and whether it may make tokens (Super Administrator) */
  keyAccounts: [] as { id: string; name: string }[],
  keyMayMakeTokens: true,
  /** every call that reached the fake, method and path */
  seen: [] as string[],
  seq: 0,
  /** path fragments that answer 503 once (a passing failure), or 403 to the working token */
  failOnce: new Set<string>(),
  denyWorking: new Set<string>(),
  /** path fragments where the working token gets 401 (unusable) */
  rejectWorking: new Set<string>(),
  /** token ids whose DELETE fails */
  stuck: new Set<string>(),
  /** method + path fragments that answer 400 every time ("PUT /schedules") */
  refuse: new Set<string>(),
  /** hosts whose route patterns another worker holds */
  takenHosts: new Set<string>(),
  /** D1 queries whose SQL matches answer 503 */
  failSql: null as RegExp | null,
  /** the account's use per UTC day (`YYYY-MM-DD`), as GraphQL Analytics answers it */
  analytics: {} as Record<string, { requests: number; writes: number; reads: number }>,
  /** what a database's `file_size` says */
  dbSize: 1_000_000,
  /** the account is on Workers Paid: its entitlements list D1's 10 GB a database */
  paid: false,
  /** how long from now the bootstrap token's `expires_on` is, as verify answers it */
  bootstrapTtl: 86_400_000,
  /** called when a route is made, before the answer: a concurrent change lands here */
  onRoutePost: null as null | (() => Promise<void>),
  /** called once the route is made, before the answer: a throw is a Worker that died there */
  onRouteMade: null as null | (() => Promise<void>),
  /** called when zones are listed, before the answer: a concurrent change lands here */
  onZones: null as null | (() => Promise<void>),
  /** called for every call before it is answered: a change made meanwhile lands here, and an
   *  answer it returns is the call's (a slow call that ends in a 503, say) */
  onCall: null as null | ((method: string, path: string) => Promise<Response | void>),
  scripts: new Map<string, Script>(),
  dbs: new Map<string, { name: string; sql: string[]; db: DatabaseSync }>(),
  zones: [
    { id: 'zone1', name: 'example.com', status: 'active' },
    { id: 'zone2', name: 'shop.example.org', status: 'pending' },
  ],
  routes: new Map<string, { id: string; pattern: string; script: string }[]>(),
  /** the account's workers.dev subdomain; null — the Workers pages were never opened (no crons) */
  subdomain: 'acct' as string | null,
  /** how many more subdomain names answer "taken" (another account holds them) */
  subdomainTaken: 0,
  /** a subdomain appears just before clx asks for one */
  subdomainRace: false,
  /** how many reads of a script just created (its code, its deployments) answer 404 10007 */
  lagReads: 0,
  lagging: 0,
  /** the account's Workers Custom Domains */
  domains: new Map<string, { id: string; hostname: string; service: string; zone_id: string }>(),
  /** hosts that already have a DNS record someone made: a custom domain there is refused */
  dnsRecords: new Set<string>(),

  reset() {
    this.paid = false;
    this.bootstrapTtl = 86_400_000;
    this.subdomain = 'acct';
    this.subdomainTaken = 0;
    this.subdomainRace = false;
    this.lagReads = 0;
    this.lagging = 0;
    this.domains.clear();
    this.dnsRecords.clear();
    this.tokens.clear();
    this.failOnce.clear();
    this.denyWorking.clear();
    this.rejectWorking.clear();
    this.stuck.clear();
    this.refuse.clear();
    this.takenHosts.clear();
    this.failSql = null;
    this.analytics = {};
    this.dbSize = 1_000_000;
    this.onRoutePost = null;
    this.onRouteMade = null;
    this.onZones = null;
    this.onCall = null;
    this.scripts.clear();
    for (const d of this.dbs.values()) d.db.close();
    this.dbs.clear();
    this.routes.clear();
    this.seq = 0;
    this.keyAccounts = [{ id: ACC, name: 'Test account' }];
    this.keyMayMakeTokens = true;
    this.seen = [];
    this.tokens.set('boot', { id: 'boot', name: 'bootstrap', value: BOOT, status: 'active', rights: [] });
  },
  /** A script put there by someone else (the user, another tool). */
  foreignScript(name: string, code = 'export default {}', handlers = ['fetch'], crons: string[] = []) {
    this.scripts.set(name, { code, bindings: [], secrets: new Map(), versions: ['vx'], live: 'vx', crons, handlers });
  },
  /** A database put there by someone else. */
  foreignDb(uuid: string, name: string) {
    this.dbs.set(uuid, { name, sql: [], db: new DatabaseSync(':memory:') });
  },
  /** The schema number clx wrote into a database (edge/migrations.ts), or null. */
  schemaOf(uuid: string): number | null {
    const d = this.dbs.get(uuid);
    try {
      return (d?.db.prepare("SELECT value FROM meta WHERE key = 'schema'").get() as { value: number } | undefined)?.value ?? null;
    } catch {
      return null;
    }
  },
  /** A route someone else made. */
  foreignRoute(zone: string, pattern: string, script: string) {
    const list = this.routes.get(zone) ?? [];
    list.push({ id: `r${++this.seq}`, pattern, script });
    this.routes.set(zone, list);
  },
};

/** Split SQL into statements at `;` outside single-quoted strings. */
function statements(sql: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (const ch of sql) {
    if (ch === "'") quoted = !quoted;
    // A trigger's body has its own semicolons; the statement ends after its END.
    if (ch === ';' && !quoted && !(/^\s*CREATE\s+TRIGGER\b/iu.test(cur) && !/\bEND\s*$/iu.test(cur))) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

const CATALOG = [
  ...['Account Settings Read', 'Account Analytics Read', 'D1 Read', 'D1 Write', 'Workers Scripts Read', 'Workers Scripts Write', 'Account API Tokens Write'].map((name, i) => ({ id: `g${i}`, name, scopes: ['com.cloudflare.api.account'] })),
  ...['Zone Read', 'Workers Routes Read', 'Workers Routes Write'].map((name, i) => ({ id: `z${i}`, name, scopes: ['com.cloudflare.api.account.zone'] })),
];

const ok = (result: unknown) => Response.json({ success: true, result, errors: [] });
const no = (status: number, code = 1000) => Response.json({ success: false, result: null, errors: [{ code, message: `fake ${status}` }] }, { status });

async function workers(path: string, method: string, init: RequestInit, url: URL): Promise<Response | null> {
  const base = `/accounts/${ACC}/workers/scripts`;
  if (path === base && method === 'GET') return ok([...fakeCf.scripts].map(([id, s]) => ({ id, handlers: s.handlers, etag: 'e' })));
  const m = path.match(new RegExp(`^${base}/([^/]+)(/[a-z]+)?$`, 'u'));
  if (!m) return null;
  const [, name, sub] = m as unknown as [string, string, string | undefined];
  const script = fakeCf.scripts.get(name);
  if (!sub && method === 'PUT') {
    const form = init.body as FormData;
    const code = await (form.get('worker.js') as Blob).text();
    const meta = JSON.parse(await (form.get('metadata') as Blob).text()) as { bindings: Script['bindings']; keep_bindings?: string[] };
    const secrets = meta.keep_bindings?.includes('secret_text') && script ? new Map(script.secrets) : new Map<string, string>();
    for (const b of meta.bindings) if (b.type === 'secret_text') secrets.set(b.name, b.text!);
    const version = `v${++fakeCf.seq}`;
    const handlers = /scheduled/u.test(code) ? ['fetch', 'scheduled'] : ['fetch'];
    fakeCf.scripts.set(name, { code, bindings: meta.bindings.filter((b) => b.type !== 'secret_text'), secrets, versions: [...(script?.versions ?? []), version], live: version, crons: script?.crons ?? [], handlers });
    if (!script) fakeCf.lagging = fakeCf.lagReads;
    return ok({ id: name, deployment_id: version.replace(/-/gu, ''), handlers });
  }
  if (!script) return no(404, 10007);
  if (method === 'GET' && (!sub || sub === '/deployments') && fakeCf.lagging > 0) {
    fakeCf.lagging--;
    return no(404, 10007);
  }
  if (!sub && method === 'GET') {
    const boundary = `b${Math.random().toString(16).slice(2)}`;
    return new Response(`--${boundary}\r\nContent-Disposition: form-data; name="worker.js"\r\n\r\n${script.code}\r\n--${boundary}--\r\n`, { headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } });
  }
  if (!sub && method === 'DELETE' && url.searchParams.get('force') === 'true') {
    fakeCf.scripts.delete(name);
    return ok(null);
  }
  if (sub === '/deployments' && method === 'GET') return ok({ deployments: [{ versions: [{ version_id: script.live, percentage: 100 }] }] });
  if (sub === '/deployments' && method === 'POST') {
    const body = JSON.parse(String(init.body)) as { versions: { version_id: string; percentage: number }[] };
    const v = body.versions[0]!;
    if (v.percentage !== 100 || !script.versions.includes(v.version_id)) return no(400);
    script.live = v.version_id;
    return ok({ id: 'dep' });
  }
  if (sub === '/schedules' && method === 'GET') return ok({ schedules: script.crons.map((cron) => ({ cron })) });
  if (sub === '/schedules' && method === 'PUT') {
    if (fakeCf.subdomain === null) return no(403, 10063);
    script.crons = (JSON.parse(String(init.body)) as { cron: string }[]).map((s) => s.cron);
    return ok({ schedules: script.crons.map((cron) => ({ cron })) });
  }
  return no(404);
}

function d1(path: string, method: string, init: RequestInit, url: URL): Response | null {
  const base = `/accounts/${ACC}/d1/database`;
  if (path === base && method === 'GET') {
    const name = url.searchParams.get('name');
    return ok([...fakeCf.dbs].filter(([, d]) => !name || d.name.includes(name)).map(([uuid, d]) => ({ uuid, name: d.name })));
  }
  if (path === base && method === 'POST') {
    const { name } = JSON.parse(String(init.body)) as { name: string };
    if ([...fakeCf.dbs.values()].some((d) => d.name === name)) return no(400, 7502);
    const uuid = `db-${++fakeCf.seq}`;
    fakeCf.dbs.set(uuid, { name, sql: [], db: new DatabaseSync(':memory:') });
    return ok({ uuid, name });
  }
  const m = path.match(new RegExp(`^${base}/([^/]+)(/query)?$`, 'u'));
  if (!m) return null;
  const d = fakeCf.dbs.get(m[1]!);
  if (!d) return no(404, 7404);
  if (!m[2] && method === 'DELETE') {
    d.db.close();
    fakeCf.dbs.delete(m[1]!);
    return ok(null);
  }
  if (!m[2] && method === 'GET') return ok({ uuid: m[1], name: d.name, file_size: fakeCf.dbSize });
  if (m[2] && method === 'POST') {
    const { sql, params } = JSON.parse(String(init.body)) as { sql: string; params?: (string | number)[] };
    if (fakeCf.failSql && fakeCf.failSql.test(sql)) return no(503);
    d.sql.push(sql);
    // With params D1 takes a single statement (7400, docs/cloudflare-facts.md).
    if (params) {
      if (statements(sql).length !== 1) return no(400, 7400);
      // D1 refuses a compound SELECT of more than 5 terms (cloudflare-facts.md). Counted over the
      // whole statement — stricter than D1, which counts per compound.
      if ((sql.match(/\b(UNION|INTERSECT|EXCEPT)\b/giu)?.length ?? 0) > 4) return no(400, 7500);
      try {
        return ok([{ results: d.db.prepare(sql).all(...params) as unknown[], meta: { changes: 0 } }]);
      } catch {
        return no(400, 7500);
      }
    }
    const out: { results: unknown[]; meta: { changes: number } }[] = [];
    // All or nothing, as observed on D1 (docs/cloudflare-facts.md).
    d.db.exec('BEGIN');
    try {
      for (const st of statements(sql)) {
        const prepared = d.db.prepare(st);
        if (/^\s*(SELECT|WITH)/iu.test(st)) out.push({ results: prepared.all() as unknown[], meta: { changes: 0 } });
        else out.push({ results: [], meta: { changes: Number(prepared.run().changes) } });
      }
      d.db.exec('COMMIT');
    } catch (e) {
      d.db.exec('ROLLBACK');
      return no(400, 7500);
    }
    return ok(out);
  }
  return no(404);
}

async function zones(path: string, method: string, init: RequestInit, url: URL): Promise<Response | null> {
  if (path === '/zones' && method === 'GET') {
    const name = url.searchParams.get('name');
    await fakeCf.onZones?.();
    return ok(fakeCf.zones.filter((z) => !name || z.name === name));
  }
  const m = path.match(/^\/zones\/([^/]+)\/workers\/routes(?:\/([^/]+))?$/u);
  if (!m) return null;
  const zone = m[1]!;
  if (!fakeCf.zones.some((z) => z.id === zone)) return no(404, 1001);
  const list = fakeCf.routes.get(zone) ?? [];
  fakeCf.routes.set(zone, list);
  if (!m[2] && method === 'GET') return ok(list);
  if (!m[2] && method === 'POST') {
    const body = JSON.parse(String(init.body)) as { pattern: string; script: string };
    if (!fakeCf.scripts.has(body.script)) return no(400, 10019);
    // A host someone else's worker already serves: their route appears under the same pattern.
    if ([...fakeCf.takenHosts].some((h) => body.pattern.startsWith(`${h}/`)) && !list.some((r) => r.pattern === body.pattern)) list.push({ id: `r${++fakeCf.seq}`, pattern: body.pattern, script: "their-worker" });
    if (list.some((r) => r.pattern === body.pattern)) return no(409, 10020);
    const route = { id: `r${++fakeCf.seq}`, pattern: body.pattern, script: body.script };
    await fakeCf.onRoutePost?.();
    list.push(route);
    await fakeCf.onRouteMade?.();
    return ok(route);
  }
  if (m[2] && method === 'GET') {
    const route = list.find((r) => r.id === m[2]);
    return route ? ok(route) : no(404, 10009);
  }
  if (m[2] && method === 'DELETE') {
    const i = list.findIndex((r) => r.id === m[2]);
    if (i < 0) return no(404, 10009);
    list.splice(i, 1);
    return ok({ id: m[2] });
  }
  return no(404);
}

async function cloudflare(url: URL, init: RequestInit): Promise<Response> {
  const method = init.method ?? 'GET';
  const path = url.pathname.replace('/client/v4', '');
  fakeCf.seen.push(`${method} ${path}`);
  const headers = init.headers as Record<string, string>;
  const bearer = String(headers.authorization ?? '').replace('Bearer ', '');
  // A Global API Key: its two headers; a wrong pair is Cloudflare's 9103.
  const keyed = headers['x-auth-key'] !== undefined;
  if (keyed && (headers['x-auth-key'] !== GLOBAL || headers['x-auth-email'] !== KEY_EMAIL)) return no(403, 9103);
  const caller = keyed ? { id: 'global', name: 'global key', value: '', status: 'active', rights: [] } : [...fakeCf.tokens.values()].find((t) => t.value === bearer && t.status === 'active');
  if (!caller) return no(401, 9109);
  const hooked = await fakeCf.onCall?.(method, path);
  if (hooked) return hooked;
  if (keyed && path === '/accounts') return ok(fakeCf.keyAccounts);
  // A login without the Super Administrator role: Cloudflare's 10000, which also means a missing right.
  if (keyed && !fakeCf.keyMayMakeTokens && path.includes('/tokens')) return no(403, 10000);
  for (const f of fakeCf.failOnce)
    if (path.includes(f)) {
      fakeCf.failOnce.delete(f);
      return no(503);
    }
  if (caller.name.startsWith('clx-') && [...fakeCf.rejectWorking].some((f) => path.includes(f))) return no(401, 9109);
  if (caller.name.startsWith('clx-') && [...fakeCf.denyWorking].some((f) => path.includes(f))) {
    if (path === '/graphql') return Response.json({ data: null, errors: [{ message: 'not authorized', extensions: { code: 'authz' } }] });
    return no(403, 9109);
  }
  if ([...fakeCf.refuse].some((f) => `${method} ${path}`.includes(f))) return no(400, 10021);
  if (path === '/graphql') {
    // The account's use per day (the advice reads it under the aliases inv and d1).
    const days = Object.entries(fakeCf.analytics);
    return Response.json({
      data: {
        viewer: {
          accounts: [
            {
              workersInvocationsAdaptive: [],
              inv: days.map(([date, u]) => ({ sum: { requests: u.requests }, dimensions: { date } })),
              d1: days.map(([date, u]) => ({ sum: { rowsWritten: u.writes, rowsRead: u.reads }, dimensions: { date } })),
            },
          ],
        },
      },
      errors: null,
    });
  }
  if (!path.startsWith(`/accounts/${ACC}`) && !path.startsWith('/zones')) return no(403);
  if (path.endsWith('/tokens/verify')) return ok({ id: caller.id, status: 'active', expires_on: new Date(Date.now() + fakeCf.bootstrapTtl).toISOString() });
  if (path === `/accounts/${ACC}`) return ok({ id: ACC, name: 'Test account' });
  // As the probe of 15.10.2026 saw them: a Free account lists no D1 entitlement, a Paid one 10 GB.
  if (path === `/accounts/${ACC}/entitlements`) {
    const row = (key: string, value: unknown) => ({ id: key, feature: { key }, allocation: { value } });
    return ok([row('pages.concurrent_builds', 1), ...(fakeCf.paid ? [row('d1.max_storage_per_db_mb', 10000), row('workers.enabled', true)] : [])]);
  }
  if (path.endsWith('/tokens/permission_groups')) return ok(CATALOG);
  if (path.endsWith('/tokens') && method === 'GET') {
    const page = Number(url.searchParams.get('page') ?? 1);
    return ok([...fakeCf.tokens.values()].slice((page - 1) * 50, page * 50).map(({ id, name, status }) => ({ id, name, status })));
  }
  if (path.endsWith('/tokens') && method === 'POST') {
    const body = JSON.parse(String(init.body)) as { name: string; policies: { permission_groups: { id: string }[] }[] };
    const id = `t${++fakeCf.seq}`;
    const t = { id, name: body.name, value: `working_${id}`.padEnd(40, 'w'), status: 'active', rights: body.policies.flatMap((p) => p.permission_groups.map((g) => g.id)) };
    fakeCf.tokens.set(id, t);
    return ok({ id, name: t.name, value: t.value, policies: body.policies });
  }
  const del = path.match(/\/tokens\/([^/]+)$/u);
  if (del && method === 'DELETE') {
    if (fakeCf.stuck.has(del[1]!)) return no(500);
    return fakeCf.tokens.delete(del[1]!) ? ok({ id: del[1] }) : no(404);
  }
  // The workers.dev subdomain (docs/cloudflare-facts.md, 12.10.2026): one per account, 10036 once set.
  if (path === `/accounts/${ACC}/workers/subdomain` && method === 'PUT') {
    const { subdomain } = JSON.parse(String(init.body)) as { subdomain: string };
    // Someone made one between the refused crons and this call (the dashboard, a parallel run).
    if (fakeCf.subdomainRace) fakeCf.subdomain = 'theirs';
    if (fakeCf.subdomain !== null) return no(409, 10036);
    if (fakeCf.subdomainTaken > 0 && fakeCf.subdomainTaken--) return no(409, 10032);
    fakeCf.subdomain = subdomain;
    return ok({ subdomain });
  }
  const answer = domains(path, method, init, url) ?? (await workers(path, method, init, url)) ?? d1(path, method, init, url) ?? (await zones(path, method, init, url));
  return answer ?? no(404);
}

/** Workers Custom Domains (docs/cloudflare-facts.md, 11.10.2026): a host with a DNS record of its own
 *  is refused with 100117; deleting answers 200 with an empty body. */
function domains(path: string, method: string, init: RequestInit, url: URL): Response | null {
  const m = path.match(/^\/accounts\/[^/]+\/workers\/domains(?:\/([^/]+))?$/u);
  if (!m) return null;
  if (!m[1] && method === 'GET') return ok([...fakeCf.domains.values()].filter((d) => !url.searchParams.get('hostname') || d.hostname === url.searchParams.get('hostname')));
  if (!m[1] && method === 'PUT') {
    const body = JSON.parse(String(init.body)) as { zone_id: string; hostname: string; service: string };
    if (!fakeCf.scripts.has(body.service)) return no(400, 100114);
    if (fakeCf.dnsRecords.has(body.hostname)) return no(409, 100117);
    const found = [...fakeCf.domains.values()].find((d) => d.hostname === body.hostname);
    if (found) return found.service === body.service ? ok(found) : no(409, 100117);
    const d = { id: `d${++fakeCf.seq}`, hostname: body.hostname, service: body.service, zone_id: body.zone_id };
    fakeCf.domains.set(d.id, d);
    return ok(d);
  }
  if (m[1] && method === 'GET') {
    const d = fakeCf.domains.get(m[1]);
    return d ? ok(d) : no(404, 100102);
  }
  if (m[1] && method === 'DELETE') return fakeCf.domains.delete(m[1]) ? new Response(null, { status: 200 }) : no(404, 100102);
  return no(404);
}

/** The Telegram Bot API, as far as the bot uses it: what it sent and deleted. */
export const fakeTg = {
  sent: [] as { chat_id: number; text: string }[],
  deleted: [] as { chat_id: number; message_id: number }[],
  /** while true, every call fails (Telegram unreachable) */
  down: false,
  /** "chat:user" pairs getChatMember answers as administrator */
  admins: new Set<string>(),
  /** chats a message to fails (the bot blocked) */
  blocked: new Set<number>(),
  /** Stars invoices sent, and the answers to pre-checkouts */
  invoices: [] as Record<string, unknown>[],
  preCheckouts: [] as { pre_checkout_query_id: string; ok: boolean; error_message?: string }[],
  /** while true, sendInvoice fails */
  invoiceDown: false,
  /** Stars refunded, by charge id; a second refund of one is refused as Telegram refuses it */
  refunded: [] as { user_id: number; telegram_payment_charge_id: string }[],
  /** while true, refundStarPayment fails */
  refundDown: false,
  reset() {
    this.refunded = [];
    this.refundDown = false;
    this.sent = [];
    this.deleted = [];
    this.invoices = [];
    this.preCheckouts = [];
    this.invoiceDown = false;
    this.down = false;
    this.admins = new Set();
    this.blocked = new Set();
  },
  /** The texts sent to a chat, joined. */
  said(chat: number) {
    return this.sent.filter((m) => m.chat_id === chat).map((m) => m.text).join('\n---\n');
  },
};

function telegram(url: URL, init: RequestInit): Response {
  if (fakeTg.down) return Response.json({ ok: false, description: 'down' }, { status: 502 });
  const method = url.pathname.split('/').pop();
  const body = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
  if (method === 'sendMessage' && fakeTg.blocked.has(Number(body.chat_id))) return Response.json({ ok: false, description: 'Forbidden: bot was blocked by the user' }, { status: 403 });
  if (method === 'sendMessage') fakeTg.sent.push({ chat_id: Number(body.chat_id), text: String(body.text) });
  else if (method === 'getMe') return Response.json({ ok: true, result: { id: 123, is_bot: true, username: 'clxcxbot' } });
  else if (method === 'getChatMember') return Response.json({ ok: true, result: { status: fakeTg.admins.has(`${body.chat_id}:${body.user_id}`) ? 'administrator' : 'member' } });
  else if (method === 'deleteMessage') fakeTg.deleted.push({ chat_id: Number(body.chat_id), message_id: Number(body.message_id) });
  else if (method === 'sendInvoice') {
    if (fakeTg.invoiceDown) return Response.json({ ok: false, description: 'Bad Request' }, { status: 400 });
    fakeTg.invoices.push(body);
  } else if (method === 'refundStarPayment') {
    if (fakeTg.refundDown) return Response.json({ ok: false, description: 'Internal Server Error' }, { status: 500 });
    if (fakeTg.refunded.some((r) => r.telegram_payment_charge_id === body.telegram_payment_charge_id)) return Response.json({ ok: false, description: 'Bad Request: CHARGE_ALREADY_REFUNDED' }, { status: 400 });
    fakeTg.refunded.push(body as (typeof fakeTg.refunded)[number]);
  } else if (method === 'answerPreCheckoutQuery') fakeTg.preCheckouts.push(body as (typeof fakeTg.preCheckouts)[number]);
  else return Response.json({ ok: false, description: 'unknown method' }, { status: 404 });
  return Response.json({ ok: true, result: true });
}

/** Stub fetch for api.cloudflare.com (and api.telegram.org) for the suite that calls this. */
export function useFakeCloudflare(): void {
  const realFetch = globalThis.fetch;
  beforeAll(() => {
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.hostname === 'api.telegram.org') return telegram(url, init);
      return url.hostname === 'api.cloudflare.com' ? cloudflare(url, init) : realFetch(input, init);
    });
  });
  afterAll(() => vi.unstubAllGlobals());
}

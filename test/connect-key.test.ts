// Connecting a Cloudflare account with a login's Global API Key (ADR 0052): from a signed-in page
// only, the key makes the working token itself, and neither the key nor its e-mail is kept anywhere.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SETTLE } from '../src/cf/connect';
import { app } from '../src/index';
import { signAccess } from '../src/auth/jwt';
import type { Env } from '../src/types';
import { fakeCtx, testEnv } from './env';
import { ACC, BOOT, fakeCf, GLOBAL, KEY_EMAIL, OTHER, useFakeCloudflare } from './fake-cf';

let env: Env;
let dispose: () => Promise<void>;
beforeAll(async () => ({ env, dispose } = await testEnv()));
afterAll(() => dispose());
const settle = { ...SETTLE };
beforeAll(() => void Object.assign(SETTLE, { firstMs: 1, budgetMs: 2000 }));
afterAll(() => void Object.assign(SETTLE, settle));
useFakeCloudflare();

beforeEach(async () => {
  for (const t of ['cf_calls', 'edge_accounts', 'operations', 'idempotency', 'api_keys', 'users']) await env.DB.prepare(`DELETE FROM ${t}`).run();
  await env.DB.prepare("INSERT INTO users (id, email, password_hash, created_at, email_confirmed_at, plan) VALUES (1, 'free@example.com', 'x', 0, 0, 'free'), (2, 'api@example.com', 'x', 0, 0, 'api')").run();
  fakeCf.reset();
});

const session = async (user: number) => `Bearer ${await signAccess('test-jwt-secret', user, Date.now())}`;
let ip = 0;
let idem = 0;
const answers: string[] = [];
async function call(method: string, path: string, auth: string, body?: unknown) {
  const headers: Record<string, string> = { authorization: auth, 'cf-connecting-ip': `10.3.0.${++ip % 250}`, 'idempotency-key': `g${++idem}` };
  if (body !== undefined) headers['content-type'] = 'application/json';
  const { ctx, settle: done } = fakeCtx();
  const res = await app.request(`https://clx.cx${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }, env, ctx);
  await done();
  const text = await res.text();
  answers.push(text);
  return { status: res.status, body: JSON.parse(text) as Record<string, any> };
}
const key = { email: KEY_EMAIL, key: GLOBAL };
const byKey = async (body: Record<string, unknown> = {}, user = 2) => call('POST', '/v1/accounts', await session(user), { global_key: key, ...body });
const clxTokens = () => [...fakeCf.tokens.values()].filter((t) => t.name.startsWith('clx-'));

/** Every row of every table, as text: the key and its e-mail must be in none of them. */
async function everything(): Promise<string> {
  const tables = (await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all<{ name: string }>()).results;
  const out: unknown[] = [];
  for (const t of tables) out.push((await env.DB.prepare(`SELECT * FROM "${t.name}"`).all()).results);
  return JSON.stringify(out);
}

describe('connect with a Global API Key', () => {
  it('one account behind the key: connected at once, its working token made by the key, nothing to delete', async () => {
    const r = await byKey();
    expect(r.status).toBe(202);
    expect(r.body.account).toMatchObject({ cf_account_id: ACC, name: 'Test account' });
    expect(clxTokens()).toHaveLength(1);
    // The bootstrap token of the fake account was never touched: the key path has none to delete.
    expect(fakeCf.tokens.has('boot')).toBe(true);
    const op = await env.DB.prepare("SELECT data FROM operations WHERE kind = 'connect'").first<string>('data');
    expect(JSON.parse(op!).warnings ?? []).toEqual([]);
  });

  it('several accounts: account_choice lists them, a connected one marked; then each is connected on its own', async () => {
    fakeCf.keyAccounts = [
      { id: ACC, name: 'Test account' },
      { id: OTHER, name: 'Other account' },
    ];
    const first = await byKey();
    expect([first.status, first.body.error.code]).toEqual([409, 'account_choice']);
    expect(first.body.error.details.accounts).toEqual([
      { cf_account_id: ACC, name: 'Test account', connected: false },
      { cf_account_id: OTHER, name: 'Other account', connected: false },
    ]);
    expect((await byKey({ cf_account_id: ACC })).status).toBe(202);
    const again = await byKey();
    expect(again.body.error.details.accounts[0]).toMatchObject({ cf_account_id: ACC, connected: true });
    // The fake's login may not reach the other account: one failure does not touch the one made.
    const other = await byKey({ cf_account_id: OTHER });
    expect([other.status, other.body.error.code]).toEqual([400, 'global_key_permission_error']);
    expect(clxTokens()).toHaveLength(1);
  });

  it('never with an API key: session_required, and Cloudflare is not called', async () => {
    const connected = await call('POST', '/v1/accounts', await session(2), { cf_account_id: ACC, bootstrap_token: BOOT });
    await env.DB.prepare("UPDATE operations SET state = 'failed' WHERE kind = 'install'").run();
    const made = await call('POST', '/v1/keys', await session(2), { scopes: ['accounts'] });
    fakeCf.seen = [];
    const r = await call('POST', '/v1/accounts', `Bearer ${made.body.key}`, { global_key: key });
    expect([r.status, r.body.error.code]).toEqual([403, 'session_required']);
    const renew = await call('POST', `/v1/accounts/${connected.body.account.id}/token`, `Bearer ${made.body.key}`, { global_key: key });
    expect([renew.status, renew.body.error.code]).toEqual([403, 'session_required']);
    // Nor as a bootstrap token, where it would go to Cloudflare as Bearer.
    const asToken = await call('POST', '/v1/accounts', `Bearer ${made.body.key}`, { cf_account_id: ACC, bootstrap_token: GLOBAL });
    expect([asToken.status, asToken.body.error.details.field]).toEqual([400, 'bootstrap_token']);
    const oldKey = await call('POST', '/v1/accounts', await session(2), { cf_account_id: ACC, bootstrap_token: 'a'.repeat(37) });
    expect([oldKey.status, oldKey.body.error.details.field]).toEqual([400, 'bootstrap_token']);
    expect(fakeCf.seen).toEqual([]);
  });

  it('a malformed request: both credentials, an account id that is there but not a string', async () => {
    const both = await call('POST', '/v1/accounts', await session(2), { global_key: key, bootstrap_token: BOOT, cf_account_id: ACC });
    expect([both.status, both.body.error.details.field]).toEqual([400, 'global_key']);
    for (const bad of [null, 7, '', [ACC]]) {
      const r = await byKey({ cf_account_id: bad });
      expect([r.status, r.body.error.details.field], String(bad)).toEqual([400, 'cf_account_id']);
    }
    expect(fakeCf.seen).toEqual([]);
  });

  it('Cloudflare refusing a malformed key with a 400 and a nested cause is the key, not an outage', async () => {
    fakeCf.onCall = async (_m, p) =>
      p === '/accounts' ? Response.json({ success: false, errors: [{ code: 6003, message: 'Invalid request headers', error_chain: [{ code: 6103, message: 'Invalid format for X-Auth-Key header' }] }] }, { status: 400 }) : undefined;
    const r = await byKey();
    expect([r.status, r.body.error.code]).toEqual([400, 'invalid_global_key']);
  });

  it('an error text that would echo the key or its e-mail has both cut out', async () => {
    fakeCf.onCall = async (_m, p) => (p === `/accounts/${ACC}` ? Response.json({ success: false, errors: [{ code: 1, message: `bad ${GLOBAL} for ${KEY_EMAIL}` }] }, { status: 500 }) : undefined);
    const { cf } = await import('../src/cf/api');
    const err = await cf({ email: KEY_EMAIL, key: GLOBAL }, 'GET', `/accounts/${ACC}`).catch((e: Error) => e);
    expect(String((err as Error).message)).toContain('[redacted]');
    expect(String((err as Error).message)).not.toContain(GLOBAL);
    expect(String((err as Error).message)).not.toContain(KEY_EMAIL);
  });

  it('an account left pending is not "connected" in the choice: it may be connected again', async () => {
    fakeCf.keyAccounts = [
      { id: ACC, name: 'Test account' },
      { id: OTHER, name: 'Other account' },
    ];
    await env.DB.prepare("INSERT INTO edge_accounts (id, user_id, cf_account_id, state, created_at, updated_at) VALUES ('pend', 2, ?, 'bootstrap_lost', 0, 0)").bind(ACC).run();
    const r = await byKey();
    expect(r.body.error.details.accounts[0]).toMatchObject({ cf_account_id: ACC, connected: false });
  });

  it('a retry with a wrong key after the token was made: the record goes, and the token left is named to revoke', async () => {
    fakeCf.failOnce.add('/workers/scripts');
    const lost = await byKey({ cf_account_id: ACC });
    expect(lost.status).toBe(502);
    const made = clxTokens()[0]!;
    const retry = await call('POST', '/v1/accounts', await session(2), { cf_account_id: ACC, global_key: { email: 'someone@example.org', key: GLOBAL } });
    expect([retry.status, retry.body.error.code]).toEqual([400, 'invalid_global_key']);
    expect(retry.body.error.details.revoke_token).toBe(made.name);
    expect(await env.DB.prepare('SELECT count(*) AS n FROM edge_accounts').first<number>('n')).toBe(0);
  });

  it('a connect begun with a bootstrap token and resumed with the key warns that token was not deleted', async () => {
    const first = await call('POST', '/v1/accounts', await session(2), { cf_account_id: ACC, bootstrap_token: BOOT });
    const id = first.body.account.id as string;
    const op = await env.DB.prepare("SELECT data FROM operations WHERE kind = 'connect'").first<string>('data');
    // The state a lost answer leaves: the account pending, its connect at "probed".
    await env.DB.batch([
      env.DB.prepare("UPDATE operations SET state = 'running', step = 'probed', data = ? WHERE kind = 'connect'").bind(JSON.stringify({ ...JSON.parse(op!), warnings: [] })),
      env.DB.prepare("UPDATE operations SET state = 'failed' WHERE kind = 'install'"),
      env.DB.prepare("UPDATE edge_accounts SET state = 'pending', operation_id = (SELECT id FROM operations WHERE kind = 'connect') WHERE id = ?").bind(id),
    ]);
    const resumed = await byKey({ cf_account_id: ACC });
    expect(resumed.status).toBe(202);
    const done = await env.DB.prepare("SELECT data FROM operations WHERE kind = 'connect'").first<string>('data');
    expect(JSON.parse(done!).warnings).toContain('bootstrap_not_deleted');
  });

  it('a key Cloudflare refuses with this e-mail, a login that may not make tokens, a malformed key', async () => {
    const wrong = await call('POST', '/v1/accounts', await session(2), { global_key: { email: 'someone@example.org', key: GLOBAL } });
    expect([wrong.status, wrong.body.error.code]).toEqual([400, 'invalid_global_key']);
    fakeCf.keyMayMakeTokens = false;
    const denied = await byKey();
    expect([denied.status, denied.body.error.code]).toEqual([400, 'global_key_permission_error']);
    expect(await env.DB.prepare('SELECT count(*) AS n FROM edge_accounts').first<number>('n')).toBe(0);
    const bad = await call('POST', '/v1/accounts', await session(2), { global_key: { email: KEY_EMAIL, key: 'not-a-key' } });
    expect([bad.status, bad.body.error.details.field]).toEqual([400, 'global_key.key']);
    const noMail = await call('POST', '/v1/accounts', await session(2), { global_key: { email: '', key: GLOBAL } });
    expect([noMail.status, noMail.body.error.details.field]).toEqual([400, 'global_key.email']);
    // A control character would only fail in fetch, after the account was reserved.
    const nul = await call('POST', '/v1/accounts', await session(2), { cf_account_id: ACC, global_key: { email: 'owner\u0000@example.org', key: GLOBAL } });
    expect([nul.status, nul.body.error.details.field]).toEqual([400, 'global_key.email']);
    expect(await env.DB.prepare('SELECT count(*) AS n FROM edge_accounts').first<number>('n')).toBe(0);
  });

  it('a key connect that broke off early and is retried with the key warns of no bootstrap token', async () => {
    fakeCf.failOnce.add('/tokens/permission_groups');
    const lost = await byKey({ cf_account_id: ACC });
    expect(lost.status).toBe(502);
    const resumed = await byKey({ cf_account_id: ACC });
    expect(resumed.status).toBe(202);
    const done = await env.DB.prepare("SELECT data FROM operations WHERE kind = 'connect'").first<string>('data');
    expect(JSON.parse(done!).warnings ?? []).not.toContain('bootstrap_not_deleted');
  });

  it('a working token that fails its check is deleted again with the same key', async () => {
    fakeCf.rejectWorking.add('/d1/database');
    const r = await byKey();
    expect([r.status, r.body.error.code]).toEqual([502, 'token_check_failed']);
    expect(clxTokens()).toEqual([]);
    expect(await env.DB.prepare('SELECT count(*) AS n FROM edge_accounts').first<number>('n')).toBe(0);
  });

  it('renewing the working token with the key replaces it, and the old one goes', async () => {
    const r = await call('POST', '/v1/accounts', await session(2), { cf_account_id: ACC, bootstrap_token: BOOT });
    // The install the connect started has ended (a renewal waits for it otherwise).
    await env.DB.prepare("UPDATE operations SET state = 'failed' WHERE kind = 'install'").run();
    const before = clxTokens().map((t) => t.id);
    const renewed = await call('POST', `/v1/accounts/${r.body.account.id}/token`, await session(2), { global_key: key });
    expect(renewed.status).toBe(200);
    const after = clxTokens().map((t) => t.id);
    expect(after).toHaveLength(1);
    expect(after).not.toEqual(before);
  });

  it('the key and its e-mail are kept nowhere: no table, no answer', async () => {
    answers.length = 0;
    fakeCf.keyAccounts = [
      { id: ACC, name: 'Test account' },
      { id: OTHER, name: 'Other account' },
    ];
    await byKey();
    await byKey({ cf_account_id: ACC });
    fakeCf.rejectWorking.add('/d1/database');
    await call('POST', '/v1/accounts', await session(2), { global_key: { email: 'someone@example.org', key: GLOBAL } });
    const all = await everything();
    for (const secret of [GLOBAL, KEY_EMAIL, 'someone@example.org']) {
      expect(all.includes(secret), secret).toBe(false);
      expect(answers.some((a) => a.includes(secret)), secret).toBe(false);
    }
  });
});

#!/usr/bin/env node
// node scripts/probe-connect.mjs [base URL, default https://clx.cx]
//
// The stage 2 live check (docs/spec.md §14): on the throwaway Cloudflare account of
// .secrets/test-cloudflare.env, as the clx user of .secrets/user-probe@clx.cx.txt (an `api` plan
// user made with scripts/user.mjs). It signs in, issues an API key, mints a bootstrap token with the
// Global API Key, connects the account through POST /v1/accounts with the key, checks the result
// in Cloudflare (bootstrap gone, one `clx-…` working token), replays the call, then disconnects,
// deletes the working token and revokes the key. Nothing secret is printed.
//
// --global-key (ADR 0052): the same account connected with the test login's Global API Key from a
// signed-in session — a wrong e-mail is invalid_global_key, an API key gets session_required, the
// login's accounts come back to choose from, the working token is made by the key and nothing is
// left to delete. PROBE_LOGIN=email:password signs in as another clx user (the local dev user when
// the base is `wrangler dev`).
import fs from 'node:fs';
import { lockSecrets } from './secrets-dir.mjs';

const BASE = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'https://clx.cx';
const BY_KEY = process.argv.includes('--global-key');
const CF = 'https://api.cloudflare.com/client/v4';
lockSecrets();
const env = Object.fromEntries(
  fs
    .readFileSync('.secrets/test-cloudflare.env', 'utf8')
    .split(/\r?\n/u)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim().replace(/^(['"])(.*)\1$/u, '$2')]),
);
const login0 = process.env.PROBE_LOGIN;
const [email, password] = login0 ? [login0.slice(0, login0.indexOf(':')), login0.slice(login0.indexOf(':') + 1)] : fs.readFileSync('.secrets/user-probe@clx.cx.txt', 'utf8').split(/\r?\n/u);
const account = env.CF_ACCOUNT_ID;
const admin = { 'X-Auth-Email': env.CF_EMAIL, 'X-Auth-Key': env.CF_GLOBAL_API_KEY, 'Content-Type': 'application/json' };

async function cfAdmin(method, path, body) {
  const json = await (await fetch(`${CF}${path}`, { method, headers: admin, body: body && JSON.stringify(body) })).json();
  if (!json.success) throw new Error(`${method} ${path} → ${JSON.stringify(json.errors)}`);
  return json.result;
}
async function clx(method, path, auth, body, idem) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { authorization: auth, ...(body ? { 'content-type': 'application/json' } : {}), ...(idem ? { 'idempotency-key': idem } : {}) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}
const step = (what, ok, extra = '') => console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` — ${extra}` : ''}`);
const clxTokens = async () => (await cfAdmin('GET', `/accounts/${account}/tokens?per_page=50`)).filter((t) => /^clx-[A-Za-z0-9_-]{22}$/u.test(t.name));

// 1. Sign in, issue a key with the accounts scope only.
const login = await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
const session = `Bearer ${(await login.json()).access_token}`;
step('sign in', login.ok);
const run = Date.now().toString(36);
const issued = await clx('POST', '/v1/keys', session, { scopes: ['accounts'], allow_accounts: [account] }, `probe-key-${run}`);
step('API key issued (accounts scope, this account only)', issued.status === 201, issued.body.prefix);
const key = `Bearer ${issued.body.key}`;

if (BY_KEY) {
  await probeKey();
  process.exit(0);
}

/** A disconnect waits out the install still running (409 operation_in_progress), up to 5 minutes. */
async function disconnect(id, auth) {
  for (let i = 0; ; i++) {
    const gone = await clx('DELETE', `/v1/accounts/${id}`, auth, undefined, `probe-disconnect-${run}-${i}`);
    if (gone.status !== 409 || i >= 30) return gone;
    await new Promise((r) => setTimeout(r, 10_000));
  }
}

async function probeKey() {
  const cred = { email: env.CF_EMAIL, key: env.CF_GLOBAL_API_KEY };
  let id = null;
  try {
    const wrong = await clx('POST', '/v1/accounts', session, { cf_account_id: account, global_key: { email: `nobody-${run}@example.org`, key: cred.key } }, `probe-wrong-${run}`);
    step('a wrong e-mail → invalid_global_key', wrong.status === 400 && wrong.body.error?.code === 'invalid_global_key', `${wrong.status} ${wrong.body.error?.code}`);
    const viaKey = await clx('POST', '/v1/accounts', key, { global_key: cred }, `probe-apikey-${run}`);
    step('with a clx API key → 403 session_required', viaKey.status === 403 && viaKey.body.error?.code === 'session_required', `${viaKey.status} ${viaKey.body.error?.code}`);
    const asToken = await clx('POST', '/v1/accounts', key, { cf_account_id: account, bootstrap_token: cred.key }, `probe-astoken-${run}`);
    step('the key as bootstrap_token → 400 before any call', asToken.status === 400 && asToken.body.error?.details?.field === 'bootstrap_token', `${asToken.status}`);

    // No account named: the login's accounts, to choose from if there are several.
    const t0 = Date.now();
    let body = { global_key: cred };
    let idem = `probe-list-${run}`;
    let connected = await clx('POST', '/v1/accounts', session, body, idem);
    if (connected.status === 409 && connected.body.error?.code === 'account_choice') {
      const listed = connected.body.error.details.accounts;
      step('account_choice lists the test account', listed.some((a) => a.cf_account_id === account && !a.connected), `${listed.length} account(s)`);
      body = { cf_account_id: account, global_key: cred };
      idem = `probe-connect-${run}`;
      connected = await clx('POST', '/v1/accounts', session, body, idem);
    } else step('one account behind the key: connected at once', connected.body.account?.cf_account_id === account);
    step('POST /v1/accounts with the key', connected.status === 202, `${connected.status} ${connected.body.account?.state ?? JSON.stringify(connected.body.error)} in ${Date.now() - t0} ms`);
    id = connected.body.account?.id ?? null;
    const working = await clxTokens();
    step('one working token, named clx-<operation>, made by the key', working.length === 1 && working[0].name === connected.body.account?.token?.name, working.map((t) => t.name).join(', '));
    step('no bootstrap warning: there was no bootstrap token', !(connected.body.account?.error?.warnings ?? []).some((w) => w.startsWith('bootstrap')));
    step('the answer holds no key', !JSON.stringify(connected.body).includes(cred.key));
    const replay = await clx('POST', '/v1/accounts', session, body, idem);
    step('replay returns the first answer', JSON.stringify(replay.body) === JSON.stringify(connected.body));
    step('still one working token', (await clxTokens()).length === 1);
    if (id) {
      const gone = await disconnect(id, session);
      step('DELETE /v1/accounts/{id}', gone.status === 200, `revoke ${gone.body.revoke_token}`);
      id = gone.status === 200 ? null : id;
    }
  } finally {
    if (id) console.log(`LEFT the clx account ${id} connected: disconnect it`);
    for (const t of await clxTokens()) await cfAdmin('DELETE', `/accounts/${account}/tokens/${t.id}`);
    const scripts = (await cfAdmin('GET', `/accounts/${account}/workers/scripts`)).filter((s) => s.id === 'clx-edge');
    if (scripts.length) console.log('LEFT the clx-edge worker in the test account');
    const revoked = await clx('DELETE', `/v1/keys/${issued.body.id}`, session, undefined, `probe-revoke-${run}`);
    step('cleanup: clx tokens deleted, key revoked', revoked.status === 200 && (await clxTokens()).length === 0);
  }
}

let boot = null;
try {
  // 2. A bootstrap token with the two rights a user gives it (the user picks "until tomorrow"; a day here).
  const groups = await cfAdmin('GET', `/accounts/${account}/tokens/permission_groups`);
  const id = (name) => groups.find((g) => g.name === name).id;
  boot = await cfAdmin('POST', `/accounts/${account}/tokens`, {
    name: `probe-bootstrap-${run}`,
    expires_on: new Date(Date.now() + 86_400_000).toISOString().replace(/\.\d{3}Z$/u, 'Z'),
    policies: [{ effect: 'allow', resources: { [`com.cloudflare.api.account.${account}`]: '*' }, permission_groups: [{ id: id('Account Settings Read') }, { id: id('Account API Tokens Write') }] }],
  });
  step('bootstrap token minted', true, boot.name);

  // 3. Connect through the API with the key.
  const t0 = Date.now();
  const connected = await clx('POST', '/v1/accounts', key, { cf_account_id: account, bootstrap_token: boot.value }, `probe-connect-${run}`);
  step('POST /v1/accounts', connected.status === 202, `${connected.status} ${connected.body.account?.state ?? JSON.stringify(connected.body.error)} in ${Date.now() - t0} ms`);
  const tokens = await cfAdmin('GET', `/accounts/${account}/tokens?per_page=50`);
  step('bootstrap token deleted', !tokens.some((t) => t.id === boot.id));
  const working = await clxTokens();
  step('one working token, named clx-<operation>', working.length === 1 && working[0].name === connected.body.account?.token?.name, working.map((t) => t.name).join(', '));
  const replay = await clx('POST', '/v1/accounts', key, { cf_account_id: account, bootstrap_token: boot.value }, `probe-connect-${run}`);
  step('replay returns the first answer', JSON.stringify(replay.body) === JSON.stringify(connected.body));
  step('still one working token', (await clxTokens()).length === 1);

  // 4. Disconnect, then the working token is deleted here (clx cannot delete it — §4).
  const gone = await clx('DELETE', `/v1/accounts/${connected.body.account.id}`, key, undefined, `probe-disconnect-${run}`);
  step('DELETE /v1/accounts/{id}', gone.status === 200, `revoke ${gone.body.revoke_token}`);
} finally {
  // The bootstrap token too, if a failed connect left it: it can mint tokens for a day.
  const left = (await cfAdmin('GET', `/accounts/${account}/tokens?per_page=50`)).filter((t) => t.id === boot?.id || /^clx-[A-Za-z0-9_-]{22}$/u.test(t.name));
  for (const t of left) await cfAdmin('DELETE', `/accounts/${account}/tokens/${t.id}`);
  const revoked = await clx('DELETE', `/v1/keys/${issued.body.id}`, session, undefined, `probe-revoke-${run}`);
  step('cleanup: clx tokens deleted, key revoked', revoked.status === 200 && (await clxTokens()).length === 0);
}

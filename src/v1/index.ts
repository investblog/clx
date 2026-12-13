// The management API (docs/spec.md §15). The page is a thin client over the same endpoints.
// Stage 2: who am I, API keys, connecting Cloudflare accounts. Stage 3: installing clx-edge.
// Stage 4: sites and their reports. Stage 5: the link host and short links.
import { Hono, type Context } from 'hono';
import { CfError, type CfCred } from '../cf/api';
import { accountView, connect, listAccounts, workingToken, type EdgeAccount } from '../cf/connect';
import { disconnect, runDeploy, startDeploy } from '../cf/deploy';
import { addLink, addLinkHost, deleteLink, deleteLinkHost, linkHostById, linkHostView, linkView, patchLink, type LinkHostRow, type LinkRow } from '../cf/links';
import { addSite, deleteSite, listZones, patchSite, refusePaused, rotateSite, siteView, syncAccount, validHost, type SiteRow } from '../cf/sites';
import { verifyPassword } from '../auth/password';
import { sha256 } from '../lib/crypto';
import QR from '@spintax/qr-svg';
import { LIMITS, planOf, SCOPES } from '../limits';
import { LOCALES, type Locale } from '../mail-text';
import { linkReport, PERIODS, siteReport, type Period } from '../report';
import type { Env, Principal } from '../types';
import { KEY_PREFIX, mayTouch, principalOf, requireScope, requireSession } from './auth';
import { ApiError, errorBody, fail, newId } from './http';
import { canonicalPath, IDEM_TTL, idempotent, type Answer } from './idempotency';
import { balanceOf, DAY_PRICE, GRACE_MS, isoDay, openPeriod, paidThrough, PRO_PRICE, proOff, proOn } from '../billing/pro';
import { markReplan, resumeNext } from '../billing/pause';
import { createCrypto, invoiceView, type InvoiceRow } from '../billing/invoices';
import { createStars } from '../billing/stars';
import { refundable, refundView, requestRefund, type RefundRow } from '../billing/refunds';
import { partnerView, requestPayout, transfer } from '../partners/wallet';
import { RATE_BP } from '../partners/accrue';

type C = Context<{ Bindings: Env }>;
const MAX_BODY = 65_536;
/** A delete's mark older than this belongs to a delete that died (§18): the cron clears it. */
export const DELETING_TTL = 15 * 60_000;

async function bodyOf(c: C): Promise<Record<string, unknown>> {
  if (Number(c.req.header('content-length') ?? 0) > MAX_BODY) fail(413, 'payload_too_large', 'The request body is over 64 KB.');
  const raw = await c.req.text();
  if (raw.length > MAX_BODY) fail(413, 'payload_too_large', 'The request body is over 64 KB.');
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as unknown;
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    // reported below
  }
  return fail(400, 'invalid_request', 'The body must be a JSON object.');
}

const send = (c: C, a: Answer) => c.json(a.body as object, a.status as 200);

/** Work that goes on after the answer; the per-minute cron resumes it if this run dies. */
const background = (c: C, work: Promise<unknown>) => c.executionCtx.waitUntil(work.catch((e: unknown) => console.error('background', e)));

/** Start the install of a connected account and run its first steps after the answer. */
async function install(c: C, p: Principal, edge: EdgeAccount): Promise<EdgeAccount> {
  const opId = await startDeploy(c.env, p.id, edge, 'install');
  background(c, runDeploy(c.env, opId));
  return (await c.env.DB.prepare('SELECT * FROM edge_accounts WHERE id = ?').bind(edge.id).first<EdgeAccount>())!;
}

/**
 * One endpoint: who calls, may they, and — for a mutation — the idempotency record around the
 * handler (§15). `replay` turns a stored answer back into a response.
 */
function handle(opts: { scope?: string; session?: boolean | 'or-bot'; replay?: (stored: { status: number; answer: unknown }) => Answer }, run: (c: C, p: Principal, body: Record<string, unknown>, idemRef: string | null) => Promise<Answer>) {
  return async (c: C) => {
    const p = await principalOf(c);
    if (opts.session) requireSession(p, opts.session === 'or-bot');
    if (opts.scope) requireScope(p, opts.scope);
    if (c.req.method === 'GET') return send(c, await run(c, p, {}, null));
    const body = await bodyOf(c);
    const key = c.req.header('idempotency-key');
    if (!key) {
      if (p.via === 'key') fail(400, 'invalid_request', 'Mutating calls with an API key need an Idempotency-Key header.');
      return send(c, await run(c, p, body, null));
    }
    const replay = opts.replay ?? ((s) => ({ status: s.status, body: s.answer }));
    const path = canonicalPath(new URL(c.req.url));
    const idemRef = await sha256(`${p.id}|${c.req.method}|${path}|${key}`);
    return send(c, await idempotent(c.env.DB, { principal: p.id, method: c.req.method, path, key, body }, replay, () => run(c, p, body, idemRef)));
  };
}

export const v1 = new Hono<{ Bindings: Env }>();

v1.onError((e, c) => {
  if (e instanceof ApiError) return c.json(errorBody(e), e.status as 400);
  if (e instanceof CfError) {
    console.error('cloudflare', e.message);
    return c.json({ error: { code: 'cloudflare_unavailable', message: 'Cloudflare did not answer as expected; retry shortly.', details: { status: e.status } } }, 502);
  }
  console.error('v1', e);
  return c.json({ error: { code: 'internal', message: 'Something went wrong on our side; retry shortly.' } }, 500);
});

v1.get(
  '/me',
  handle({}, async (c, p) => {
    const row = (await c.env.DB.prepare('SELECT id, email, email_confirmed_at, locale FROM users WHERE id = ?').bind(p.userId).first<{ id: number; email: string; email_confirmed_at: number | null; locale: string }>())!;
    const user = { id: row.id, email: row.email, email_confirmed: row.email_confirmed_at !== null, locale: row.locale };
    const use = await c.env.DB.prepare(
      "SELECT (SELECT count(*) FROM edge_accounts WHERE user_id = ?1 AND state != 'pending' AND paused_at IS NULL) AS cf_accounts, (SELECT count(*) FROM api_keys WHERE user_id = ?1 AND revoked_at IS NULL AND paused_at IS NULL) AS api_keys",
    )
      .bind(p.userId)
      .first<{ cf_accounts: number; api_keys: number }>();
    // snake_case, as `use` and the rest of /v1 (the table in src/limits.ts is camelCase).
    const l = LIMITS[planOf(p.plan)];
    const limits = { cf_accounts: l.cfAccounts, sites: l.sites, external_sites: l.externalSites, links: l.links, rules_per_link: l.rulesPerLink, api_keys: l.apiKeys };
    // The Telegram linked to the account (§17): the app shows it and unlinks it.
    const tg = await c.env.DB.prepare('SELECT tg_user_id, username, linked_at FROM tg_identities WHERE user_id = ?').bind(p.userId).first<{ tg_user_id: number; username: string | null; linked_at: number }>();
    const telegram = tg ? { id: tg.tg_user_id, username: tg.username, linked_at: new Date(tg.linked_at).toISOString() } : null;
    return { status: 200, body: { user, plan: planOf(p.plan), limits, use, via: p.via, telegram } };
  }),
);

/** The user's language (ADR 0015): the app after sign-in and the e-mails speak it. A page session, or the Telegram bot's /lang (§17). */
v1.patch(
  '/me',
  handle({ session: 'or-bot' }, async (c, p, body) => {
    if (!LOCALES.includes(body.locale as Locale)) fail(400, 'invalid_request', `locale must be one of ${LOCALES.join(', ')}.`, { field: 'locale' });
    await c.env.DB.prepare('UPDATE users SET locale = ? WHERE id = ?').bind(body.locale, p.userId).run();
    return { status: 200, body: { locale: body.locale } };
  }),
);

/**
 * Delete the account (§9), from a page session with the password: every Cloudflare account is
 * disconnected first (§4 — clx-edge, its database and routes removed where the token still can),
 * then the totals go at once instead of after 30 days, then the user with everything of theirs.
 */
v1.delete(
  '/me',
  handle({ session: true }, async (c, p, body) => {
    const db = c.env.DB;
    const user = await db.prepare('SELECT password_hash FROM users WHERE id = ?').bind(p.userId).first<{ password_hash: string }>();
    if (!(await verifyPassword(typeof body.password === 'string' ? body.password.slice(0, 256) : '', user?.password_hash ?? null))) fail(403, 'invalid_password', 'The password is wrong.', { field: 'password' });
    // An operation running on an account (an install, a renewal) would refuse the disconnect halfway:
    // refused here, before anything is ended.
    if (await db.prepare('SELECT 1 FROM edge_accounts WHERE user_id = ? AND lease_until > ?').bind(p.userId, Date.now()).first())
      fail(409, 'operation_in_progress', 'An operation on one of your Cloudflare accounts is running; retry in a minute.');
    // Money left, or a payment still open, refuses the delete (§18). The check and the mark are one
    // statement, and every money writer requires the mark to be absent, so nothing lands between
    // this and the archive; a mark left by a delete that died is cleared by the cron after 15 minutes.
    const now = Date.now();
    const marked = await db
      .prepare(
        "UPDATE users SET deleting_at = ?1 WHERE id = ?2 AND (deleting_at IS NULL OR deleting_at < ?1 - ?3) AND (SELECT coalesce(sum(amount), 0) FROM ledger WHERE user_id = ?2) = 0 AND NOT EXISTS (SELECT 1 FROM invoices WHERE user_id = ?2 AND (status IN ('pending', 'review') OR (status = 'expired' AND rail = 'crypto' AND expires_at > ?1 - ?4))) AND NOT EXISTS (SELECT 1 FROM refunds WHERE user_id = ?2 AND status IN ('requested', 'pending')) AND NOT EXISTS (" +
          PARTNER_HOLDS +
          ')',
      )
      .bind(now, p.userId, DELETING_TTL, 30 * 86_400_000, 90 * 86_400_000, RATE_BP)
      .run();
    if (!marked.meta.changes) {
      const balance = await balanceOf(db, p.userId);
      if (balance !== 0) fail(409, 'balance_not_empty', 'There is money on your balance; spend it or ask for a refund in /support before deleting the account.', { balance_micro_usd: balance });
      if (await db.prepare("SELECT 1 FROM invoices WHERE user_id = ?1 AND (status IN ('pending', 'review') OR (status = 'expired' AND rail = 'crypto' AND expires_at > ?2))").bind(p.userId, now - 30 * 86_400_000).first())
        fail(409, 'balance_not_empty', 'A top-up of yours is still open (unpaid, in review, or expired less than 30 days ago, when late crypto may still arrive); delete the account once it is settled.');
      if (await db.prepare("SELECT 1 FROM refunds WHERE user_id = ? AND status IN ('requested', 'pending')").bind(p.userId).first())
        fail(409, 'balance_not_empty', 'A refund of yours is still open; delete the account once it is done.');
      if (await db.prepare(PARTNER_HOLDS).bind(now, p.userId, 0, 0, 90 * 86_400_000, RATE_BP).first())
        fail(409, 'balance_not_empty', 'Your partner wallet is not empty, a payout is waiting, or a referral topped up less than 90 days ago (a refund would take its commission back); delete the account once that is over.');
      fail(409, 'operation_in_progress', 'The account is being deleted already; retry in a minute.');
    }
    try {
      return await deleteUser(c, p, now);
    } catch (e) {
      await db.prepare('UPDATE users SET deleting_at = NULL WHERE id = ? AND deleting_at = ?').bind(p.userId, now).run();
      throw e;
    }
  }),
);

/** What a partner's account holds up its delete with (§18, §19): money in the wallet, a payout
 *  waiting, a referral's deposit under 90 days old or without its commission yet, a referral's refund
 *  open — so a clawback always finds the wallet. `?1` now, `?2` the user, `?5` 90 days, `?6` the rate. */
const PARTNER_HOLDS = `SELECT 1 WHERE (SELECT coalesce(sum(amount), 0) FROM partner_ledger WHERE user_id = ?2) <> 0
  OR EXISTS (SELECT 1 FROM partner_payouts WHERE user_id = ?2 AND status = 'requested')
  OR EXISTS (SELECT 1 FROM ledger l JOIN users r ON r.id = l.user_id WHERE r.referred_by = ?2 AND l.type = 'deposit'
    AND (l.created_at > ?1 - ?5 OR (l.amount * ?6 / 10000 > 0 AND NOT EXISTS (SELECT 1 FROM partner_ledger c WHERE c.type = 'commission' AND c.invoice_id = l.invoice_id))))
  OR EXISTS (SELECT 1 FROM refunds f JOIN users r ON r.id = f.user_id WHERE r.referred_by = ?2 AND f.status IN ('requested', 'pending'))`;

/** A user's account goes (§9) — after the money checks of DELETE /me. */
async function deleteUser(c: C, p: Principal, now: number): Promise<Answer> {
  const db = c.env.DB;
  // The fence first: every session and API key of the user ends, so nothing of theirs can start a
  // new connect while the accounts are being disconnected (this call runs on).
  await db.batch([
    db.prepare('UPDATE users SET session_version = session_version + 1 WHERE id = ?').bind(p.userId),
    db.prepare('UPDATE api_keys SET revoked_at = coalesce(revoked_at, ?) WHERE user_id = ?').bind(Date.now(), p.userId),
  ]);
  const keys = (await db.prepare('SELECT id FROM api_keys WHERE user_id = ?').bind(p.userId).all<{ id: string }>()).results.map((k) => `k:${k.id}`);
  const left: string[] = [];
  const revoke: string[] = [];
  const ids: string[] = [];
  // Again until none is left: a connect that began before the fence may add one meanwhile.
  for (let round = 0; round < 3; round++) {
    const accounts = (await db.prepare('SELECT * FROM edge_accounts WHERE user_id = ?').bind(p.userId).all<EdgeAccount>()).results;
    if (!accounts.length) break;
    for (const a of accounts) {
      const r = await disconnect(c.env, p.id, a);
      ids.push(a.id);
      left.push(...r.left);
      if (r.revoke_token) revoke.push(r.revoke_token);
    }
  }
  // An account still there — a connect that began before the fence and is still running — is
  // never deleted by the cascade behind its back (its token would be left in Cloudflare): the
  // delete stops here; signed in again, the user repeats it once that connect is over.
  // What was disconnected goes at once either way — a repeat would not find these accounts again.
  const accountIds = JSON.stringify(ids);
  const disconnected = [
    ...['hourly', 'daily', 'departed'].map((t) => db.prepare(`DELETE FROM ${t} WHERE account_id IN (SELECT value FROM json_each(?))`).bind(accountIds)),
    db.prepare('DELETE FROM cf_calls WHERE edge_account_id IN (SELECT value FROM json_each(?))').bind(accountIds),
  ];
  if (await db.prepare('SELECT 1 FROM edge_accounts WHERE user_id = ?').bind(p.userId).first()) {
    await db.batch(disconnected);
    fail(409, 'operation_in_progress', 'A Cloudflare account was being connected meanwhile; sign in again and repeat the delete in a minute.', { left, revoke_tokens: revoke });
  }
  const email = await db.prepare('SELECT email FROM users WHERE id = ?').bind(p.userId).first<string>('email');
  await db.batch([
    ...disconnected,
    // Money records stay for accounting, without the address and never under this user id, which
    // SQLite gives to the next user (§18, ADR 0010).
    db
      .prepare(
        `INSERT INTO billing_archive (user_created_at, deleted_at, data)
         SELECT created_at, ?2, json_object(
           'ledger', (SELECT json_group_array(json_object('id', id, 'type', type, 'amount', amount, 'op_key', op_key, 'day', day, 'invoice_id', invoice_id, 'note', note, 'by_tg', by_tg, 'by_name', by_name, 'at', created_at)) FROM ledger WHERE user_id = ?1),
           'pro_periods', (SELECT json_group_array(json_object('start_day', start_day, 'end_day', end_day)) FROM pro_periods WHERE user_id = ?1),
             'invoices', (SELECT json_group_array(json_object('id', id, 'rail', rail, 'usd', usd, 'coin', coin, 'stars', stars, 'status', status, 'processor_id', processor_id, 'created_at', created_at, 'paid_at', paid_at)) FROM invoices WHERE user_id = ?1),
             'refunds', (SELECT json_group_array(json_object('id', id, 'invoice_id', invoice_id, 'rail', rail, 'status', status, 'amount', amount, 'txid', txid, 'by_tg', by_tg, 'by_name', by_name, 'created_at', created_at, 'settled_at', settled_at)) FROM refunds WHERE user_id = ?1),
             'partner_ledger', (SELECT json_group_array(json_object('id', id, 'type', type, 'amount', amount, 'invoice_id', invoice_id, 'rate_bp', rate_bp, 'matures_at', matures_at, 'payout_id', payout_id, 'at', created_at)) FROM partner_ledger WHERE user_id = ?1),
             'partner_payouts', (SELECT json_group_array(json_object('id', id, 'amount', amount, 'status', status, 'txid', txid, 'by_tg', by_tg, 'by_name', by_name, 'created_at', created_at, 'settled_at', settled_at)) FROM partner_payouts WHERE user_id = ?1),
             'promo_redemptions', (SELECT json_group_array(json_object('promo_id', promo_id, 'invoice_id', invoice_id, 'amount', amount, 'at', created_at)) FROM promo_redemptions WHERE user_id = ?1))
         FROM users WHERE id = ?1 AND (EXISTS (SELECT 1 FROM ledger WHERE user_id = ?1) OR EXISTS (SELECT 1 FROM pro_periods WHERE user_id = ?1) OR EXISTS (SELECT 1 FROM invoices WHERE user_id = ?1) OR EXISTS (SELECT 1 FROM partner_ledger WHERE user_id = ?1))`,
      )
      .bind(p.userId, now),
    // The keys' idempotency records; the session's own go after this answer is stored, within 24 hours.
    db.prepare('DELETE FROM idempotency WHERE principal IN (SELECT value FROM json_each(?))').bind(JSON.stringify(keys)),
    db.prepare('DELETE FROM email_sends WHERE email = ?').bind(email),
    // Keys, sites, links, link hosts, e-mail tokens and what is left of the accounts go with the
    // user (ON DELETE CASCADE).
    db.prepare('DELETE FROM users WHERE id = ?').bind(p.userId),
  ]);
  return { status: 200, body: { ok: true, left, revoke_tokens: revoke } };
}

/** Unlink the Telegram of the account (§17) — from a page session: this is how a stolen Telegram is
 *  taken back. */
v1.delete(
  '/me/telegram',
  handle({ session: true }, async (c, p) => {
    // Its dialog goes with it: a question asked before the unlink is not answered after.
    const [, done] = await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM tg_states WHERE tg_user_id IN (SELECT tg_user_id FROM tg_identities WHERE user_id = ?)').bind(p.userId),
      c.env.DB.prepare('DELETE FROM tg_identities WHERE user_id = ?').bind(p.userId),
    ]);
    if (!done!.meta.changes) fail(404, 'not_found', 'No Telegram is linked to this account.');
    return { status: 200, body: { ok: true } };
  }),
);

// ---- API keys: issued, listed and revoked from a page session only ----

const keyView = (k: { id: string; prefix: string; scopes: string; allow_accounts: string | null; allow_ips: string | null; created_at: number; last_used_day: number | null; paused_at?: number | null }) => ({
  id: k.id,
  paused_at: k.paused_at ? new Date(k.paused_at).toISOString() : null,
  prefix: k.prefix,
  scopes: k.scopes.split(','),
  allow_accounts: k.allow_accounts?.split(',') ?? null,
  allow_ips: k.allow_ips?.split(',') ?? null,
  created_at: new Date(k.created_at).toISOString(),
  last_used: k.last_used_day === null ? null : new Date(k.last_used_day * 86_400_000).toISOString().slice(0, 10),
});

function stringList(v: unknown, field: string, re: RegExp, max: number): string[] | null {
  if (v === undefined || v === null) return null;
  if (!Array.isArray(v) || !v.length || v.length > max || !v.every((x) => typeof x === 'string' && re.test(x))) fail(400, 'invalid_request', `"${field}" must be a non-empty list of at most ${max} valid values.`, { field });
  return [...new Set(v as string[])];
}

v1.post(
  '/keys',
  handle(
    {
      session: true,
      // Only an issued key is stored without its secret; a stored refusal replays as it was.
      replay: (s) =>
        s.status === 201
          ? { status: 409, body: { error: { code: 'key_already_issued', message: 'This Idempotency-Key already issued a key; it is shown once. Revoke it and issue a new one if it was lost.', details: s.answer } } }
          : { status: s.status, body: s.answer },
    },
    async (c, p, body, idemRef) => {
      // Every plan has keys (ADR 0014): one on free, more on api.
      const limits = LIMITS[planOf(p.plan)];
      // A retry of a call that died after its insert finds that key, and never shows it again.
      const issued = idemRef ? await c.env.DB.prepare('SELECT id FROM api_keys WHERE idem_ref = ? AND created_at > ?').bind(idemRef, Date.now() - IDEM_TTL).first<{ id: string }>() : null;
      if (issued) fail(409, 'key_already_issued', 'This Idempotency-Key already issued a key; it is shown once. Revoke it and issue a new one if it was lost.', { key_id: issued.id });
      const scopes = stringList(body.scopes, 'scopes', /^[a-z]+$/u, SCOPES.length) ?? fail(400, 'invalid_request', '"scopes" is required.', { field: 'scopes' });
      const unknown = scopes.filter((s) => !(SCOPES as readonly string[]).includes(s));
      if (unknown.length) fail(400, 'invalid_request', `Unknown scopes: ${unknown.join(', ')}.`, { field: 'scopes' });
      const accounts = stringList(body.allow_accounts, 'allow_accounts', /^[0-9a-f]{32}$/u, limits.cfAccounts);
      const ips = stringList(body.allow_ips, 'allow_ips', /^[0-9a-f.:]{2,45}$/u, 20);
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const key = KEY_PREFIX + btoa(String.fromCharCode(...bytes)).replace(/\+/gu, '-').replace(/\//gu, '_').replace(/=+$/u, '');
      const row = { id: newId(), prefix: key.slice(0, 8), scopes: scopes.join(','), allow_accounts: accounts?.join(',') ?? null, allow_ips: ips?.join(',') ?? null, created_at: Date.now(), last_used_day: null };
      // The limit is part of the insert, so two calls at once cannot both pass it.
      const added = await c.env.DB.prepare(
        'INSERT INTO api_keys (id, user_id, prefix, key_hash, scopes, allow_accounts, allow_ips, created_at, idem_ref) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?10 WHERE (SELECT count(*) FROM api_keys WHERE user_id = ?2 AND revoked_at IS NULL AND paused_at IS NULL) < ?9',
      )
        .bind(row.id, p.userId, row.prefix, await sha256(key), row.scopes, row.allow_accounts, row.allow_ips, row.created_at, limits.apiKeys, idemRef)
        .run();
      if (!added.meta.changes) fail(403, 'limit_reached', `At most ${limits.apiKeys} API key(s) on the ${planOf(p.plan)} plan; revoke one first.`, { limit: limits.apiKeys });
      return { status: 201, body: { ...keyView(row), key }, stored: { key_id: row.id } };
    },
  ),
);

v1.get(
  '/keys',
  handle({ session: true }, async (c, p) => {
    const rows = (await c.env.DB.prepare('SELECT * FROM api_keys WHERE user_id = ? AND revoked_at IS NULL ORDER BY created_at').bind(p.userId).all<Parameters<typeof keyView>[0]>()).results;
    return { status: 200, body: { keys: rows.map(keyView) } };
  }),
);

/** A key's allow lists, changed in place (the key itself stays): a field left out stays as it is,
 *  `null` lifts the limit — every account of the user, those connected later too; every IP. */
v1.patch(
  '/keys/:id',
  handle({ session: true }, async (c, p, body) => {
    if (!('allow_accounts' in body) && !('allow_ips' in body)) fail(400, 'invalid_request', 'Give "allow_accounts" or "allow_ips" (null lifts the limit).');
    const limits = LIMITS[planOf(p.plan)];
    // Only the fields given, in one statement: two changes at once never write back each other's
    // old list, and a key revoked meanwhile is not found.
    const set: [string, string | null][] = [];
    if ('allow_accounts' in body) set.push(['allow_accounts', stringList(body.allow_accounts, 'allow_accounts', /^[0-9a-f]{32}$/u, limits.cfAccounts)?.join(',') ?? null]);
    if ('allow_ips' in body) set.push(['allow_ips', stringList(body.allow_ips, 'allow_ips', /^[0-9a-f.:]{2,45}$/u, 20)?.join(',') ?? null]);
    const row = await c.env.DB.prepare(`UPDATE api_keys SET ${set.map(([col]) => `${col} = ?`).join(', ')} WHERE id = ? AND user_id = ? AND revoked_at IS NULL AND paused_at IS NULL RETURNING *`)
      .bind(...set.map(([, v]) => v), c.req.param('id'), p.userId)
      .first<Parameters<typeof keyView>[0]>();
    if (!row) {
      const key = await c.env.DB.prepare('SELECT paused_at FROM api_keys WHERE id = ? AND user_id = ? AND revoked_at IS NULL').bind(c.req.param('id'), p.userId).first<{ paused_at: number | null }>();
      if (key) refusePaused(key, 'key');
      fail(404, 'not_found', 'No such key.');
    }
    return { status: 200, body: keyView(row!) };
  }),
);

v1.delete(
  '/keys/:id',
  handle({ session: true }, async (c, p) => {
    await markReplan(c.env, p);
    const done = await c.env.DB.prepare('UPDATE api_keys SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL').bind(Date.now(), c.req.param('id'), p.userId).run();
    if (!done.meta.changes) fail(404, 'not_found', 'No such key.');
    await resumeNext(c.env, p);
    return { status: 200, body: { ok: true } };
  }),
);

// ---- Cloudflare accounts (§3) ----

const BOOTSTRAP = /^[A-Za-z0-9_-]{20,200}$/u;
/** A Global API Key: `cfk_…` since 2026, before that 37–45 lowercase hex (Cloudflare's token
 *  formats page). 40 hex is also an old token's shape, so only the other lengths are told apart. */
const GLOBAL_KEY = /^(?:cfk_[A-Za-z0-9_-]{30,80}|[0-9a-f]{37,45})$/u;
const surelyKey = (s: string) => GLOBAL_KEY.test(s) && !/^[0-9a-f]{40}$/u.test(s);

/** What a connect or a renewal brings: a bootstrap token, or — from a signed-in page only, never
 *  with an API key (ADR 0052) — a login's Global API Key with its e-mail, used in this request and
 *  never kept. */
function credOf(p: Principal, body: Record<string, unknown>): CfCred {
  if (body.global_key !== undefined && body.bootstrap_token !== undefined) fail(400, 'invalid_request', 'Send "bootstrap_token" or "global_key", not both.', { field: 'global_key' });
  if (body.global_key === undefined) {
    const bootstrap = typeof body.bootstrap_token === 'string' ? body.bootstrap_token.trim() : '';
    // A Global API Key pasted as a token is refused before it goes anywhere: a key is taken only
    // from the page, in its own field.
    if (surelyKey(bootstrap)) fail(400, 'invalid_request', 'This is a Global API Key, not a bootstrap token: make a bootstrap token, or connect with the key on the clx page.', { field: 'bootstrap_token' });
    if (!BOOTSTRAP.test(bootstrap)) fail(400, 'invalid_request', '"bootstrap_token" is missing or malformed.', { field: 'bootstrap_token' });
    return bootstrap;
  }
  requireSession(p);
  const g = (typeof body.global_key === 'object' && body.global_key ? body.global_key : {}) as Record<string, unknown>;
  const email = typeof g.email === 'string' ? g.email.trim() : '';
  const key = typeof g.key === 'string' ? g.key.trim() : '';
  if (email.length > 254 || !/^[^\s@\p{Cc}]+@[^\s@\p{Cc}]+$/u.test(email)) fail(400, 'invalid_request', '"global_key.email" must be the e-mail of the Cloudflare login.', { field: 'global_key.email' });
  if (!GLOBAL_KEY.test(key)) fail(400, 'invalid_request', '"global_key.key" is not a Global API Key.', { field: 'global_key.key' });
  return { email, key };
}

async function accountOf(c: C, p: Principal): Promise<EdgeAccount> {
  const edge = await c.env.DB.prepare('SELECT * FROM edge_accounts WHERE id = ? AND user_id = ?').bind(c.req.param('id'), p.userId).first<EdgeAccount>();
  if (!edge || !mayTouch(p, edge.cf_account_id)) return fail(404, 'not_found', 'No such account.');
  return edge;
}

/** Reading accounts takes `accounts`, or `sites` — a build pipeline needs the account ids (§15). */
function requireAccountRead(p: Principal): void {
  if (!p.scopes.has('accounts') && !p.scopes.has('sites')) fail(403, 'scope_required', 'Reading accounts needs the "accounts" or "sites" scope.', { scope: 'accounts' });
}

v1.post(
  '/accounts',
  handle({ scope: 'accounts' }, async (c, p, body) => {
    let cfAccountId = typeof body.cf_account_id === 'string' ? body.cf_account_id : '';
    const cred = credOf(p, body);
    // A Global API Key may leave the account out: its login's accounts are listed, one is taken as
    // it is, several come back for the user to tick (ADR 0052). Left out means absent, not empty.
    const choose = typeof cred !== 'string' && body.cf_account_id === undefined;
    if (!choose && !/^[0-9a-f]{32}$/u.test(cfAccountId)) fail(400, 'invalid_request', '"cf_account_id" must be 32 hex characters.', { field: 'cf_account_id' });
    if (!choose && !mayTouch(p, cfAccountId)) fail(403, 'scope_required', 'This key may not touch that Cloudflare account.');
    // Before the address is confirmed the user can sign in but not connect an account (§9).
    if (!(await c.env.DB.prepare('SELECT email_confirmed_at IS NOT NULL AS ok FROM users WHERE id = ?').bind(p.userId).first<number>('ok')))
      fail(403, 'email_unconfirmed', 'Confirm your e-mail address first: the link is in the e-mail clx sent at sign-up.');
    if (choose) {
      const seen = await listAccounts(cred);
      if (!seen.length) fail(400, 'global_key_permission_error', 'This login sees no Cloudflare account.');
      if (seen.length > 1) {
        // Connected means past the connect: one pending or broken off may be connected again.
        const mine = new Set(
          (await c.env.DB.prepare("SELECT cf_account_id FROM edge_accounts WHERE user_id = ? AND state NOT IN ('pending', 'bootstrap_lost')").bind(p.userId).all<{ cf_account_id: string }>()).results.map(
            (r) => r.cf_account_id,
          ),
        );
        fail(409, 'account_choice', 'This login sees several Cloudflare accounts: choose which to connect.', { accounts: seen.map((a) => ({ cf_account_id: a.id, name: a.name, connected: mine.has(a.id) })) });
      }
      cfAccountId = seen[0]!.id;
    }
    // 202: a connected account goes on to the install (§4); the caller polls GET for its state.
    const edge = await connect(c.env, p, cfAccountId, cred);
    return { status: 202, body: { account: accountView(edge.state === 'connected' ? await install(c, p, edge) : edge) } };
  }),
);

v1.get(
  '/accounts',
  handle({}, async (c, p) => {
    requireAccountRead(p);
    const rows = (await c.env.DB.prepare('SELECT * FROM edge_accounts WHERE user_id = ? ORDER BY created_at').bind(p.userId).all<EdgeAccount>()).results;
    return { status: 200, body: { accounts: rows.filter((a) => mayTouch(p, a.cf_account_id)).map(accountView) } };
  }),
);

v1.get(
  '/accounts/:id',
  handle({}, async (c, p) => {
    requireAccountRead(p);
    const edge = await accountOf(c, p);
    const op = edge.operation_id
      ? await c.env.DB.prepare('SELECT kind, state, step, data, updated_at FROM operations WHERE id = ?').bind(edge.operation_id).first<{ kind: string; state: string; step: string; data: string; updated_at: number }>()
      : null;
    const operation = op ? { kind: op.kind, state: op.state, step: op.step, error: (JSON.parse(op.data) as { error?: unknown }).error ?? null, updated_at: new Date(op.updated_at).toISOString() } : null;
    const hosts = (await c.env.DB.prepare("SELECT * FROM link_hosts WHERE account_id = ? AND state != 'deleted' ORDER BY created_at").bind(edge.id).all<LinkHostRow>()).results;
    return { status: 200, body: { account: { ...accountView(edge), operation, link_hosts: hosts.map((h) => linkHostView(h, edge.synced_revision)) } } };
  }),
);

v1.get(
  '/accounts/:id/zones',
  handle({}, async (c, p) => {
    requireAccountRead(p);
    const edge = await accountOf(c, p);
    return { status: 200, body: await listZones(await workingToken(c.env, edge), edge.cf_account_id) };
  }),
);

v1.post(
  '/accounts/:id/token',
  handle({ scope: 'accounts' }, async (c, p, body) => {
    const edge = await accountOf(c, p);
    refusePaused(edge, 'Cloudflare account');
    return { status: 200, body: { account: accountView(await connect(c.env, p, edge.cf_account_id, credOf(p, body), edge)) } };
  }),
);

v1.post(
  '/accounts/:id/install',
  handle({ scope: 'accounts' }, async (c, p) => {
    const edge = await accountOf(c, p);
    refusePaused(edge, 'Cloudflare account');
    return { status: 202, body: { account: accountView(await install(c, p, edge)) } };
  }),
);

v1.delete(
  '/accounts/:id',
  handle({ scope: 'accounts' }, async (c, p) => {
    await markReplan(c.env, p);
    const left = await disconnect(c.env, p.id, await accountOf(c, p));
    await resumeNext(c.env, p);
    return { status: 200, body: { ok: true, ...left } };
  }),
);

// ---- Sites (§5) ----

/** Excluded path prefixes: up to 50, each `/…` of at most 200 characters. */
function excludedOf(v: unknown): string[] {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > 50 || !v.every((x) => typeof x === 'string' && /^\/[^\s?#]{0,199}$/u.test(x)))
    fail(400, 'invalid_request', '"excluded_paths" must be a list of at most 50 path prefixes starting with "/".', { field: 'excluded_paths' });
  return [...new Set(v as string[])];
}

/** A site of the caller, with its account; one outside the key's allow list is not found. */
async function siteOf(c: C, p: Principal): Promise<{ site: SiteRow; edge: EdgeAccount }> {
  const site = await c.env.DB.prepare('SELECT * FROM sites WHERE id = ? AND user_id = ?').bind(c.req.param('id'), p.userId).first<SiteRow>();
  const edge = site ? await c.env.DB.prepare('SELECT * FROM edge_accounts WHERE id = ?').bind(site.account_id).first<EdgeAccount>() : null;
  if (!site || !edge || !mayTouch(p, edge.cf_account_id)) return fail(404, 'not_found', 'No such site.');
  return { site, edge };
}

/** Sync the account's config after the answer (§6); the per-minute cron catches up if this fails. */
const sync = (c: C, p: Principal, accountId: string) => background(c, syncAccount(c.env, accountId, p.id));

v1.post(
  '/sites',
  handle({ scope: 'sites' }, async (c, p, body) => {
    const accountId = typeof body.account_id === 'string' ? body.account_id : '';
    const host = typeof body.host === 'string' ? body.host.trim().toLowerCase().replace(/\.$/u, '') : '';
    if (!validHost(host)) fail(400, 'invalid_request', '"host" must be a host name such as example.com.', { field: 'host' });
    // An external site (§5, ADR 0037): its route on this host of the account's zones.
    const collector = body.collector_host === undefined || body.collector_host === null ? undefined : typeof body.collector_host === 'string' ? body.collector_host.trim().toLowerCase().replace(/\.$/u, '') : '';
    if (collector !== undefined && !validHost(collector)) fail(400, 'invalid_request', '"collector_host" must be a host name such as example.com.', { field: 'collector_host' });
    if (collector === host) fail(400, 'invalid_request', '"collector_host" must be another host than the site\'s.', { field: 'collector_host' });
    const excluded = excludedOf(body.excluded_paths);
    const edge = await c.env.DB.prepare('SELECT * FROM edge_accounts WHERE id = ? AND user_id = ?').bind(accountId, p.userId).first<EdgeAccount>();
    if (!edge || !mayTouch(p, edge.cf_account_id)) return fail(404, 'not_found', 'No such account.', { field: 'account_id' });
    const site = await addSite(c.env, p, edge, host, excluded, collector);
    sync(c, p, edge.id);
    return { status: 202, body: { site: siteView(site, edge.synced_revision) } };
  }),
);

v1.get(
  '/sites',
  handle({ scope: 'sites' }, async (c, p) => {
    const accountId = c.req.query('account_id') ?? null;
    const rows = (
      await c.env.DB.prepare(
        "SELECT s.*, e.cf_account_id, e.synced_revision FROM sites s JOIN edge_accounts e ON e.id = s.account_id WHERE s.user_id = ?1 AND s.state != 'deleted' AND (?2 IS NULL OR s.account_id = ?2) ORDER BY s.created_at",
      )
        .bind(p.userId, accountId)
        .all<SiteRow & { cf_account_id: string; synced_revision: number }>()
    ).results;
    const mine = rows.filter((r) => mayTouch(p, r.cf_account_id));
    // Totals are the `reports` scope's (§15), as on the links.
    if (!p.scopes.has('reports')) return { status: 200, body: { sites: mine.map((r) => siteView(r, r.synced_revision)) } };
    // Views of the last 7 closed days and of today so far (its running snapshot), from clx.cx's own
    // totals (§10), and whether the counter has ever counted a view: the page then opens the site at
    // its report rather than at its snippet. Only the accounts listed (the query's and the key's
    // narrowing); a target is unique per account.
    const day = Math.floor(Date.now() / 86_400_000);
    const accounts = JSON.stringify([...new Set(mine.map((r) => r.account_id))]);
    const key = (r: { account_id: string; target: string }) => `${r.account_id} ${r.target}`;
    const [week, counted] = mine.length
      ? await c.env.DB.batch([
          c.env.DB.prepare("SELECT d.account_id, d.target, d.day, d.views FROM daily d JOIN sites s ON s.account_id = d.account_id AND s.target = d.target WHERE s.user_id = ?1 AND s.state != 'deleted' AND s.account_id IN (SELECT value FROM json_each(?2)) AND d.day >= ?3 AND d.day <= ?4").bind(p.userId, accounts, day - 7, day),
          c.env.DB.prepare("SELECT s.account_id, s.target FROM sites s WHERE s.user_id = ?1 AND s.state != 'deleted' AND s.account_id IN (SELECT value FROM json_each(?2)) AND EXISTS (SELECT 1 FROM daily d WHERE d.account_id = s.account_id AND d.target = s.target AND d.views > 0)").bind(p.userId, accounts),
        ])
      : [{ results: [] }, { results: [] }];
    const views = new Map<string, number[]>();
    const today = new Map<string, number>();
    for (const r of week!.results as { account_id: string; target: string; day: number; views: number }[]) {
      if (r.day === day) {
        today.set(key(r), r.views);
        continue;
      }
      const days = views.get(key(r)) ?? Array<number>(7).fill(0);
      days[r.day - (day - 7)] = r.views;
      views.set(key(r), days);
    }
    const seen = new Set((counted!.results as { account_id: string; target: string }[]).map(key));
    return {
      status: 200,
      body: { sites: mine.map((r) => ({ ...siteView(r, r.synced_revision), views_7d: views.get(key(r)) ?? Array<number>(7).fill(0), views_today: today.get(key(r)) ?? 0, counted: seen.has(key(r)) })) },
    };
  }),
);

v1.get(
  '/sites/:id',
  handle({ scope: 'sites' }, async (c, p) => {
    const { site, edge } = await siteOf(c, p);
    return { status: 200, body: { site: siteView(site, edge.synced_revision) } };
  }),
);

v1.get(
  '/sites/:id/report',
  handle({ scope: 'reports' }, async (c, p) => {
    const { site, edge } = await siteOf(c, p);
    const period = c.req.query('period') ?? 'today';
    if (!Object.hasOwn(PERIODS, period)) fail(400, 'invalid_request', `"period" must be one of ${Object.keys(PERIODS).join(', ')}.`, { field: 'period' });
    const report = await siteReport(c.env, { id: p.userId, plan: p.plan }, edge, site.target, period as Period, c.req.query('breakdowns') === '1');
    return { status: 200, body: { report } };
  }),
);

v1.patch(
  '/sites/:id',
  handle({ scope: 'sites' }, async (c, p, body) => {
    const { site, edge } = await siteOf(c, p);
    const updated = await patchSite(c.env, site, excludedOf(body.excluded_paths));
    sync(c, p, edge.id);
    return { status: 200, body: { site: siteView(updated, edge.synced_revision) } };
  }),
);

v1.post(
  '/sites/:id/rotate',
  handle({ scope: 'sites' }, async (c, p) => {
    const { site, edge } = await siteOf(c, p);
    const rotated = await rotateSite(c.env, p.id, edge, site);
    sync(c, p, edge.id);
    return { status: 200, body: { site: siteView(rotated, edge.synced_revision) } };
  }),
);

v1.delete(
  '/sites/:id',
  handle({ scope: 'sites' }, async (c, p) => {
    const { site, edge } = await siteOf(c, p);
    await markReplan(c.env, p);
    const deleted = await deleteSite(c.env, p.id, edge, site);
    await resumeNext(c.env, p);
    sync(c, p, edge.id);
    return { status: 200, body: { site: siteView(deleted, edge.synced_revision) } };
  }),
);

// ---- Short links (§6) ----

// ---- Link hosts (§6, ADR 0024) ----

/** A link host of the caller, with its account; one outside the key's allow list is not found. */
async function linkHostOf(c: C, p: Principal, id: string, field?: string): Promise<{ host: LinkHostRow; edge: EdgeAccount }> {
  const host = await linkHostById(c.env.DB, id);
  const edge = host ? await c.env.DB.prepare('SELECT * FROM edge_accounts WHERE id = ? AND user_id = ?').bind(host.account_id, p.userId).first<EdgeAccount>() : null;
  if (!host || !edge || !mayTouch(p, edge.cf_account_id)) return fail(404, 'not_found', 'No such link host.', field ? { field } : undefined);
  return { host, edge };
}

v1.post(
  '/link-hosts',
  handle({ scope: 'links' }, async (c, p, body) => {
    let edge: EdgeAccount;
    let site: SiteRow | undefined;
    if (body.site_id !== undefined) {
      if (body.host !== undefined || body.account_id !== undefined) fail(400, 'invalid_request', 'Give "site_id", or "account_id" and "host" — not both.', { field: 'site_id' });
      site = (await c.env.DB.prepare('SELECT * FROM sites WHERE id = ? AND user_id = ?').bind(typeof body.site_id === 'string' ? body.site_id : '', p.userId).first<SiteRow>()) ?? undefined;
      const e = site ? await c.env.DB.prepare('SELECT * FROM edge_accounts WHERE id = ?').bind(site.account_id).first<EdgeAccount>() : null;
      if (!site || !e || !mayTouch(p, e.cf_account_id)) return fail(404, 'not_found', 'No such site.', { field: 'site_id' });
      edge = e;
    } else {
      if (typeof body.account_id !== 'string' || typeof body.host !== 'string') fail(400, 'invalid_request', 'Give "site_id", or "account_id" and "host".', { field: typeof body.account_id !== 'string' ? 'account_id' : 'host' });
      const e = await c.env.DB.prepare('SELECT * FROM edge_accounts WHERE id = ? AND user_id = ?').bind(body.account_id, p.userId).first<EdgeAccount>();
      if (!e || !mayTouch(p, e.cf_account_id)) return fail(404, 'not_found', 'No such account.', { field: 'account_id' });
      edge = e;
    }
    const host = typeof body.host === 'string' ? body.host.trim().toLowerCase().replace(/\.$/u, '') : undefined;
    const made = await addLinkHost(c.env, p, edge, site ? { site } : { host });
    sync(c, p, edge.id);
    return { status: 202, body: { link_host: linkHostView(made, edge.synced_revision) } };
  }),
);

v1.get(
  '/link-hosts',
  handle({ scope: 'links' }, async (c, p) => {
    const accountId = c.req.query('account_id') ?? null;
    const rows = (
      await c.env.DB.prepare(
        "SELECT h.*, e.cf_account_id, e.synced_revision FROM link_hosts h JOIN edge_accounts e ON e.id = h.account_id WHERE e.user_id = ?1 AND h.state != 'deleted' AND (?2 IS NULL OR h.account_id = ?2) ORDER BY h.created_at",
      )
        .bind(p.userId, accountId)
        .all<LinkHostRow & { cf_account_id: string; synced_revision: number }>()
    ).results.filter((r) => mayTouch(p, r.cf_account_id));
    return { status: 200, body: { link_hosts: rows.map((r) => linkHostView(r, r.synced_revision)) } };
  }),
);

v1.get(
  '/link-hosts/:id',
  handle({ scope: 'links' }, async (c, p) => {
    const { host, edge } = await linkHostOf(c, p, c.req.param('id') ?? '');
    return { status: 200, body: { link_host: linkHostView(host, edge.synced_revision) } };
  }),
);

v1.delete(
  '/link-hosts/:id',
  handle({ scope: 'links' }, async (c, p) => {
    const { host, edge } = await linkHostOf(c, p, c.req.param('id') ?? '');
    const gone = await deleteLinkHost(c.env, p, edge, host);
    sync(c, p, edge.id);
    return { status: 200, body: { link_host: linkHostView(gone, edge.synced_revision) } };
  }),
);

/** A link of the caller, with its account and host; one outside the key's allow list is not found. */
async function linkOf(c: C, p: Principal): Promise<{ link: LinkRow; edge: EdgeAccount; host: string | null }> {
  const link = await c.env.DB.prepare('SELECT * FROM links WHERE id = ? AND user_id = ?').bind(c.req.param('id'), p.userId).first<LinkRow>();
  const edge = link ? await c.env.DB.prepare('SELECT * FROM edge_accounts WHERE id = ?').bind(link.account_id).first<EdgeAccount>() : null;
  if (!link || !edge || !mayTouch(p, edge.cf_account_id)) return fail(404, 'not_found', 'No such link.');
  const host = await linkHostById(c.env.DB, link.host_id);
  return { link, edge, host: host && host.state !== 'deleted' ? host.host : null };
}

v1.post(
  '/links',
  handle({ scope: 'links' }, async (c, p, body) => {
    const { host, edge } = await linkHostOf(c, p, typeof body.link_host_id === 'string' ? body.link_host_id : '', 'link_host_id');
    const link = await addLink(c.env, p, host, { code: body.code, url: body.url, rules: body.rules });
    sync(c, p, edge.id);
    return { status: 201, body: { link: linkView(link, host.host, edge.synced_revision) } };
  }),
);

v1.get(
  '/links',
  handle({ scope: 'links' }, async (c, p) => {
    const accountId = c.req.query('account_id') ?? null;
    const rows = (
      await c.env.DB.prepare(
        "SELECT l.*, e.cf_account_id, e.synced_revision, h.host AS link_host FROM links l JOIN edge_accounts e ON e.id = l.account_id LEFT JOIN link_hosts h ON h.id = l.host_id AND h.state != 'deleted' WHERE l.user_id = ?1 AND l.state != 'deleted' AND (?2 IS NULL OR l.account_id = ?2) ORDER BY l.created_at",
      )
        .bind(p.userId, accountId)
        .all<LinkRow & { cf_account_id: string; synced_revision: number; link_host: string | null }>()
    ).results;
    const mine = rows.filter((r) => mayTouch(p, r.cf_account_id));
    // Totals are the `reports` scope's (§15): a key with `links` alone sees the links, not their clicks.
    if (!p.scopes.has('reports')) return { status: 200, body: { links: mine.map((r) => linkView(r, r.link_host, r.synced_revision)) } };
    // Clicks of the last 7 closed days, from clx.cx's own totals (§10): today is in the report.
    const day = Math.floor(Date.now() / 86_400_000);
    const clicks = new Map(
      (
        await c.env.DB.prepare('SELECT d.target, sum(d.views) AS n FROM daily d JOIN links l ON l.account_id = d.account_id AND l.target = d.target WHERE l.user_id = ?1 AND d.day >= ?2 AND d.day < ?3 GROUP BY d.target')
          .bind(p.userId, day - 7, day)
          .all<{ target: string; n: number }>()
      ).results.map((r) => [r.target, r.n]),
    );
    return { status: 200, body: { links: mine.map((r) => ({ ...linkView(r, r.link_host, r.synced_revision), clicks_7d: clicks.get(r.target) ?? 0 })) } };
  }),
);

// The QR code of a link (§6): an SVG of its address with `?q`, so scans are counted as source qr.
// Not JSON, so not through handle(): the same auth and scope, the image as the body.
v1.get('/links/:id/qr.svg', async (c) => {
  const p = await principalOf(c);
  requireScope(p, 'links');
  const { link, host } = await linkOf(c, p);
  if (link.state === 'deleted') fail(404, 'not_found', 'No such link.');
  if (!host) fail(404, 'not_found', 'The link host of this link is gone.');
  const size = c.req.query('size');
  if (size !== undefined && !/^(6[4-9]|[7-9]\d|[1-9]\d{2,3})$/u.test(size)) fail(400, 'invalid_request', '"size" must be an integer 64–9999 (pixels); without it the SVG scales to its container.', { field: 'size' });
  const svg = QR.renderSvg(QR.generateMatrix(`https://${host}/${link.code}?q`, { ecc: 'M' }), size ? { size: Number(size) } : {});
  return c.body(svg, 200, { 'content-type': 'image/svg+xml', 'content-disposition': `inline; filename="${link.code}.svg"` });
});

v1.get(
  '/links/:id/report',
  handle({ scope: 'reports' }, async (c, p) => {
    const { link, edge } = await linkOf(c, p);
    const period = c.req.query('period') ?? 'today';
    if (!Object.hasOwn(PERIODS, period)) fail(400, 'invalid_request', `"period" must be one of ${Object.keys(PERIODS).join(', ')}.`, { field: 'period' });
    const report = await linkReport(c.env, { id: p.userId, plan: p.plan }, edge, link.target, period as Period, c.req.query('breakdowns') === '1');
    return { status: 200, body: { report } };
  }),
);

v1.get(
  '/links/:id',
  handle({ scope: 'links' }, async (c, p) => {
    const { link, edge, host } = await linkOf(c, p);
    return { status: 200, body: { link: linkView(link, host, edge.synced_revision) } };
  }),
);

v1.patch(
  '/links/:id',
  handle({ scope: 'links' }, async (c, p, body) => {
    const { link, edge, host } = await linkOf(c, p);
    if (body.code !== undefined) fail(400, 'invalid_request', 'A link keeps its code; create a new link for another one.', { field: 'code' });
    const updated = await patchLink(c.env, p, link, { url: body.url, rules: body.rules });
    sync(c, p, edge.id);
    return { status: 200, body: { link: linkView(updated, host, edge.synced_revision) } };
  }),
);

v1.delete(
  '/links/:id',
  handle({ scope: 'links' }, async (c, p) => {
    const { link, edge, host } = await linkOf(c, p);
    await markReplan(c.env, p);
    const deleted = await deleteLink(c.env, link);
    await resumeNext(c.env, p);
    sync(c, p, edge.id);
    return { status: 200, body: { link: linkView(deleted, host, edge.synced_revision) } };
  }),
);

/** The balance and Pro (§18): the balance, the open period, the last 50 journal rows. */
async function billingView(db: D1Database, userId: number) {
  const user = (await db.prepare('SELECT plan_comp, grace_since FROM users WHERE id = ?').bind(userId).first<{ plan_comp: number; grace_since: number | null }>())!;
  const period = await openPeriod(db, userId);
  const through = await paidThrough(db, userId, period);
  const journal = (
    await db
      .prepare('SELECT id, type, amount, day, invoice_id, note, created_at FROM ledger WHERE user_id = ? ORDER BY id DESC LIMIT 50')
      .bind(userId)
      .all<{ id: number; type: string; amount: number; day: number | null; invoice_id: string | null; note: string | null; created_at: number }>()
  ).results;
  const invoices = (await db.prepare('SELECT * FROM invoices WHERE user_id = ? ORDER BY created_at DESC LIMIT 10').bind(userId).all<InvoiceRow>()).results;
  // What the page may offer to refund: the request's own rule (§18).
  const left = await refundable(db, userId, invoices.map((i) => i.id));
  return {
    balance_micro_usd: await balanceOf(db, userId),
    pro: {
      on: !!period || !!user.plan_comp,
      given: !!user.plan_comp,
      since: period ? isoDay(period.start_day) : null,
      paid_through: through === null ? null : isoDay(through),
      grace_until: user.grace_since === null ? null : new Date(user.grace_since + GRACE_MS).toISOString(),
      price_micro_usd: PRO_PRICE,
      day_micro_usd: DAY_PRICE,
    },
    journal: journal.map((r) => ({ id: r.id, type: r.type, amount_micro_usd: r.amount, day: r.day === null ? null : isoDay(r.day), invoice_id: r.invoice_id, note: r.note, at: new Date(r.created_at).toISOString() })),
    invoices: invoices.map((i) => ({ ...invoiceView(i), refundable_micro_usd: left.get(i.id) ?? 0 })),
    refunds: (await db.prepare('SELECT * FROM refunds WHERE user_id = ? ORDER BY created_at DESC LIMIT 10').bind(userId).all<RefundRow>()).results.map(refundView),
  };
}

v1.get(
  '/billing',
  handle({ scope: 'billing' }, async (c, p) => ({ status: 200, body: await billingView(c.env.DB, p.userId) })),
);

/** A top-up (§18, ADR 0035): crypto with the address and the exact amount to send; Stars from the
 *  bot only, which sends Telegram's invoice itself. */
v1.post(
  '/billing/invoices',
  handle({ scope: 'billing' }, async (c, p, body, idemRef) => {
    if (p.via === 'telegram') return { status: 201, body: { invoice: invoiceView(await createStars(c.env, p.userId, body, idemRef)) } };
    if (body.stars !== undefined) fail(400, 'invalid_request', 'Stars are paid in the Telegram bot: send /pay to @clxcxbot.', { field: 'stars' });
    const invoice = await createCrypto(c.env, p.userId, body, idemRef);
    return { status: 201, body: { invoice: invoiceView(invoice) } };
  }),
);

v1.get(
  '/billing/invoices/:id',
  handle({ scope: 'billing' }, async (c, p) => {
    const invoice = await c.env.DB.prepare('SELECT * FROM invoices WHERE id = ? AND user_id = ?').bind(c.req.param('id'), p.userId).first<InvoiceRow>();
    if (!invoice) fail(404, 'not_found', 'No such invoice.');
    return { status: 200, body: { invoice: invoiceView(invoice!) } };
  }),
);

/** A refund of a top-up (§18): asked for here, made by an operator. A page session only — the
 *  address the money goes to is typed by the user, never by a key or the bot. */
v1.post(
  '/billing/refunds',
  handle({ session: true, scope: 'billing' }, async (c, p, body) => ({ status: 201, body: { refund: refundView(await requestRefund(c.env, p.userId, body)) } })),
);

/** The partner program (§19): the code, the links, the referrals, the wallet. */
v1.get(
  '/partner',
  handle({ scope: 'billing' }, async (c, p) => ({ status: 200, body: await partnerView(c.env, p.userId) })),
);

/** Money out of the wallet (§19) — page actions only, and only with an Idempotency-Key: a retried
 *  click must never move it twice. */
const needKey = (idemRef: string | null) => {
  if (!idemRef) fail(400, 'invalid_request', 'Money moves need an Idempotency-Key header.');
};

v1.post(
  '/partner/transfer',
  handle({ session: true, scope: 'billing' }, async (c, p, body, idemRef) => {
    needKey(idemRef);
    await transfer(c.env, p.userId, body, idemRef!);
    return { status: 200, body: await partnerView(c.env, p.userId) };
  }),
);

v1.post(
  '/partner/payouts',
  handle({ session: true, scope: 'billing' }, async (c, p, body, idemRef) => {
    needKey(idemRef);
    const id = await requestPayout(c.env, p.userId, body, idemRef!);
    return { status: 201, body: { payout_id: id, ...(await partnerView(c.env, p.userId)) } };
  }),
);

/** Pro on or off (§18): on needs a confirmed e-mail and $9 on the balance; off ends it after today. */
v1.post(
  '/billing/pro',
  handle({ scope: 'billing' }, async (c, p, body) => {
    if (typeof body.on !== 'boolean') fail(400, 'invalid_request', '"on" must be true or false.', { field: 'on' });
    await (body.on ? proOn(c.env, p.userId) : proOff(c.env, p.userId));
    return { status: 200, body: await billingView(c.env.DB, p.userId) };
  }),
);

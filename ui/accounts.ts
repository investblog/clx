// Pages of stage 4e-1 (docs/spec.md §10): connected Cloudflare accounts, connecting one, an
// account's status with its actions, and API keys. Every action is a /v1 call (§15).
import { ApiError, call, SignedOut, type Account, type Key, type Me } from './api';
import { busy, pageBusy } from './busy';
import { looksLikeGlobalKey } from './cf-key';
import { askConfirm, openDrawer, showSecret } from './dialog';
import { copyButton, h } from './dom';
import { errorText, label, locale, num, t, warningText, when } from './i18n';
import { urlFor } from '../site/urls.ts';

/** Whether the page that drew this is still the one on screen (a newer route bumps it). */
export type Live = () => boolean;
export type Tone = 'success' | 'warning' | 'danger' | 'neutral';

const CF_TOKENS = 'https://dash.cloudflare.com/?to=/:account/settings/api-tokens';
const CF_PROFILE_TOKENS = 'https://dash.cloudflare.com/profile/api-tokens';
const accountTokens = (cfId: string) => `https://dash.cloudflare.com/${cfId}/settings/api-tokens`;

/** Fields that may hold a Global API Key or its e-mail (ADR 0052): emptied whenever their page is
 *  gone — replaced by the router (another route or a redraw), or the whole page left (one kept in
 *  the back-forward cache would come back filled). An `input` event lets each form reset with it:
 *  the e-mail field, the list of accounts, the idempotency key. */
const secretFields = new Set<HTMLInputElement>();
const empty = (f: HTMLInputElement) => {
  f.value = '';
  f.dispatchEvent(new Event('input'));
};
/** Called by the router once it has drawn a page: the fields of the page it replaced go. */
export function forgetDetached(): void {
  for (const f of secretFields)
    if (!f.isConnected) {
      f.value = '';
      secretFields.delete(f);
    }
}
// Left whole, the page keeps its fields registered: back from the cache, they are the ones shown.
addEventListener('pagehide', () => secretFields.forEach(empty));

const STATE_TONE: Record<string, Tone> = { bootstrap_lost: 'danger', connected: 'warning', ready: 'success', permission_error: 'danger', revoked: 'danger', resource_drift: 'danger', no_connection: 'warning' };
const ADVICE_TONE: Record<string, Tone> = { ok: 'success', upgrade_soon: 'warning', over: 'danger' };

export const badge = (text: string, tone: Tone = 'neutral') => h('span', { class: `badge badge--${tone}` }, text);
const stateBadge = (s: string) => badge(label.accountState(s), STATE_TONE[s]);
const adviceBadge = (level: string, paid = false) => badge(label.adviceLevel(level, paid), ADVICE_TONE[level]);
export const notice = (text: string, tone: 'error' | 'success' | 'loading' | 'idle' = 'error') => h('div', { class: 'auth-status', 'data-type': tone, role: 'status' }, text);
export function failure(e: unknown): string {
  // Rules are numbered from 1 on the page, from 0 in the API (`rules[2]`).
  const at = e instanceof ApiError && e.code === 'rule_unreachable' ? /^rules\[(\d+)\]$/u.exec(String(e.details.field)) : null;
  if (at && e instanceof ApiError && typeof e.details.shadowed_by === 'number') return t.links.unreachable(Number(at[1]) + 1, e.details.shadowed_by + 1);
  if (e instanceof ApiError) return errorText(e.code, e.message);
  // The session ended mid-action: the router finds that out again and goes to the sign-in card.
  if (e instanceof SignedOut) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return t.common.sessionEnded;
  }
  return t.common.network;
}
/** A value the reader copies into another site, with its own copy button. */
function copyable(text: string): HTMLElement {
  return h('span', { class: 'copyable' }, h('code', {}, text), copyButton(text, t.common.copy));
}
export const rows = (pairs: [string, Node | string][]) => h('dl', { class: 'kv' }, ...pairs.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]));
/** A table in its scrolling frame; a column with a priority hides on a narrow table (app.css). */
export function table(head: [string, ('low' | 'medium')?][], body: HTMLElement[]): HTMLElement {
  const th = head.map(([text, p]) => h('th', p ? { 'data-priority': p } : {}, text));
  return h('div', { class: 'card table-scroll' }, h('table', { class: 'table' }, h('thead', {}, h('tr', {}, ...th)), h('tbody', {}, ...body)));
}
export const cell = (content: Node | string | null, priority?: 'low' | 'medium') => h('td', priority ? { 'data-priority': priority } : {}, content);
export const pageHead = (title: string, ...right: (Node | null)[]) => h('div', { class: 'page-head' }, h('h2', {}, title), ...right);

/**
 * The Idempotency-Key of one user action: kept while its call has no final answer — the network
 * failed or the answer was lost, the same call is still running (`operation_in_progress`), or a
 * `429`/`5xx` the server does not keep (src/v1/idempotency.ts) — so clicking again repeats the
 * same request; dropped once the server has answered for good, so the next click is a new request.
 */
function once(): { key: () => string; answered: (e?: unknown) => void } {
  let key: string | null = null;
  return {
    key: () => (key ??= crypto.randomUUID()),
    answered: (e) => {
      const pending = e !== undefined && (!(e instanceof ApiError) || e.code === 'operation_in_progress' || e.status === 429 || e.status >= 500);
      if (!pending) key = null;
    },
  };
}

/** A button locked with the design system's shimmer (its Turnstile pattern): the work it started runs. */
export function locked(button: HTMLButtonElement, on: boolean, shimmer = on): void {
  button.disabled = on;
  button.toggleAttribute('data-turnstile-pending', shimmer);
}

/**
 * A button that runs `work`, shows its error next to it and stays locked, shimmering, with the
 * loading bar on, while it runs. `ask` comes first (a confirmation: false does nothing); `held`
 * locks it from the start — an operation on the account is running (`working`), or only waits.
 */
export function action(text: string, cls: string, work: (key: string) => Promise<void>, opts: { ask?: () => Promise<boolean>; held?: 'working' | 'waiting' } = {}): HTMLElement {
  const out = h('span', { class: 'action-status', role: 'status' });
  const button = h('button', { type: 'button', class: `btn ${cls}` }, text);
  if (opts.held) locked(button, true, opts.held === 'working');
  const idem = once();
  button.addEventListener('click', async () => {
    if (opts.ask && !(await opts.ask())) return;
    locked(button, true);
    const done = busy();
    out.textContent = '';
    try {
      await work(idem.key());
      idem.answered();
    } catch (e) {
      idem.answered(e);
      out.textContent = failure(e);
    } finally {
      done();
      locked(button, false);
    }
  });
  return h('span', { class: 'action' }, button, out);
}

/** A destructive action: asks in a dialog first; Cancel does nothing. */
export function confirmAction(text: string, ask: { title: string; body: string; confirmLabel: string }, work: (key: string) => Promise<void>, cls = 'btn--danger'): HTMLElement {
  return action(text, cls, work, { ask: () => askConfirm({ ...ask, danger: true }) });
}

// ---- the list ----

export async function accountsPage(me: Me): Promise<HTMLElement> {
  const { accounts } = await call<{ accounts: Account[] }>('GET', '/v1/accounts');
  const room = me.use.cf_accounts < me.limits.cf_accounts;
  const head = pageHead(t.accounts.title, room ? h('a', { class: 'btn btn--primary', href: '#/connect' }, t.accounts.connect) : h('span', { class: 'muted' }, t.accounts.atLimit(me.use.cf_accounts, me.limits.cf_accounts)));
  if (!accounts.length) return h('div', {}, head, h('div', { class: 'card empty-state' }, h('p', {}, t.accounts.empty), h('p', {}, h('a', { href: '#/connect' }, t.accounts.emptyLink))));
  return h(
    'div',
    {},
    head,
    table(
      [[t.accounts.colName], [t.accounts.colState], [t.account.advice, 'medium'], [t.accounts.colPush, 'low']],
      accounts.map((a) =>
        h(
          'tr',
          {},
          cell(h('a', { href: `#/accounts/${a.id}` }, a.name ?? a.cf_account_id)),
          cell(stateBadge(a.state)),
          cell(a.advice ? adviceBadge(a.advice.level, a.advice.paid) : '—', 'medium'),
          cell(a.push ? when(a.push.at) : t.accounts.noPush, 'low'),
        ),
      ),
    ),
  );
}

// ---- connecting ----

type Choice = { cf_account_id: string; name: string; connected: boolean };

export function connectPage(go: (hash: string) => void, live: Live): HTMLElement {
  const c = t.connect;
  const account = h('input', { class: 'input', id: 'cf-account', required: '', pattern: '[0-9a-f]{32}', placeholder: c.accountIdPlaceholder, autocomplete: 'off', spellcheck: 'false' });
  const token = h('input', { class: 'input masked', id: 'cf-bootstrap', required: '', type: 'text', autocomplete: 'off', spellcheck: 'false', 'data-1p-ignore': '', 'data-lpignore': 'true' });
  const email = h('input', { class: 'input', id: 'cf-email', type: 'email', autocomplete: 'off', spellcheck: 'false', 'data-1p-ignore': '', 'data-lpignore': 'true' });
  const accountRow = h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'cf-account' }, c.accountId), account, h('p', { class: 'field-hint' }, c.accountIdHint));
  const emailRow = h('div', { class: 'field', hidden: '' }, h('label', { class: 'field-label', for: 'cf-email' }, c.email), email, h('p', { class: 'field-hint' }, c.emailHint));
  // A key's login with several accounts: one box each, filled from the 409 account_choice answer.
  const choice = h('fieldset', { class: 'field', hidden: '', 'aria-live': 'polite' });
  const status = notice('', 'idle');
  const submit = h('button', { type: 'submit', class: 'btn btn--primary' }, c.submit);
  const form = h(
    'form',
    { class: 'auth-form' },
    h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'cf-bootstrap' }, c.token), token),
    accountRow,
    emailRow,
    choice,
    status,
    h('div', { class: 'auth-actions' }, submit),
  );

  // Which fields show (the extension's keyMode): a key asks for its login's e-mail and needs no
  // Account ID — the login's accounts are listed instead. A hidden field is emptied, so nothing
  // stale is sent; a list made for other credentials goes.
  const isKey = () => looksLikeGlobalKey(token.value.trim());
  // While a request runs the fields cannot change, so an answer always meets what was sent; any
  // edit after it starts the next request afresh: a new idempotency key, and no list made for
  // the credentials before.
  const idem = once();
  const idems = new Map<string, ReturnType<typeof once>>();
  // The router's own answer (it moves on before the next page is drawn), and the form still shown.
  const here = () => live() && form.isConnected;
  const freeze = (on: boolean) => {
    for (const f of [token, email, account]) f.readOnly = on;
    choice.disabled = on;
  };
  const dropChoice = () => {
    choice.hidden = true;
    choice.replaceChildren();
    idems.clear();
    submit.textContent = c.submit;
    submit.disabled = false;
  };
  const keyMode = () => {
    const key = isKey();
    emailRow.hidden = !key;
    email.required = key;
    if (!key) email.value = '';
    accountRow.hidden = key;
    account.required = !key;
    if (key) account.value = '';
  };
  const edited = () => {
    keyMode();
    idem.answered();
    if (!choice.hidden) dropChoice();
    status.dataset.type = 'idle';
    status.textContent = '';
  };
  for (const f of [token, email, account]) f.addEventListener('input', edited);
  // Nothing of the key outlives its use: emptied after success, and when the page is left (a page
  // kept in the back-forward cache would come back filled).
  const wipe = () => {
    token.value = email.value = '';
    dropChoice();
    keyMode();
  };
  secretFields.add(token).add(email);
  const showChoice = (accounts: Choice[]) => {
    const boxes = accounts.map((a) => {
      const box = h('input', { type: 'checkbox', value: a.cf_account_id });
      box.disabled = a.connected;
      return box;
    });
    choice.replaceChildren(
      h('legend', { class: 'field-label' }, c.choose),
      ...accounts.map((a, i) =>
        h('label', { class: 'field-hint' }, boxes[i]!, ' ', a.name, ' ', h('code', {}, a.cf_account_id.slice(0, 8)), ' ', h('span', { 'data-out': '' }, a.connected ? badge(c.alreadyConnected) : '')),
      ),
    );
    choice.hidden = false;
    submit.textContent = c.submitChosen;
    const first = boxes.find((b) => !b.disabled);
    if (first) first.focus();
    else {
      // Every account of the login is connected: nothing to tick, nothing to send.
      submit.disabled = true;
      status.dataset.type = 'success';
      status.textContent = c.allConnected;
    }
  };

  /** One request per ticked account, each on its own (ADR 0052): one failing undoes no other. */
  const connectTicked = async (global_key: { email: string; key: string }): Promise<boolean> => {
    // A box's own `disabled` — the fieldset is disabled while this runs.
    const ticked = [...choice.querySelectorAll<HTMLInputElement>('input[type=checkbox]')].filter((b) => b.checked && !b.disabled);
    if (!ticked.length) throw new ApiError(400, 'form', c.chooseNone);
    let failed = 0;
    for (const box of ticked) {
      if (!here()) return false;
      const out = box.parentElement!.querySelector<HTMLElement>('[data-out]')!;
      const own = idems.get(box.value) ?? once();
      idems.set(box.value, own);
      try {
        await call('POST', '/v1/accounts', { cf_account_id: box.value, global_key }, own.key());
        own.answered();
        box.checked = false;
        box.disabled = true;
        out.replaceChildren(badge(c.connectedNow, 'success'));
      } catch (err) {
        own.answered(err);
        if (err instanceof SignedOut) throw err;
        failed++;
        out.replaceChildren(h('span', { class: 'action-status' }, failure(err)));
      }
    }
    return failed === 0;
  };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    locked(submit, true);
    freeze(true);
    const done = busy();
    status.dataset.type = 'loading';
    status.textContent = c.checking;
    try {
      if (!isKey()) {
        const { account: a } = await call<{ account: Account }>('POST', '/v1/accounts', { cf_account_id: account.value.trim().toLowerCase(), bootstrap_token: token.value.trim() }, idem.key());
        idem.answered();
        token.value = '';
        if (here()) go(`#/accounts/${a.id}`);
        return;
      }
      const global_key = { email: email.value.trim(), key: token.value.trim() };
      if (choice.hidden) {
        try {
          const { account: a } = await call<{ account: Account }>('POST', '/v1/accounts', { global_key }, idem.key());
          idem.answered();
          wipe();
          if (here()) go(`#/accounts/${a.id}`);
        } catch (err) {
          idem.answered(err);
          if (!(err instanceof ApiError && err.code === 'account_choice')) throw err;
          status.dataset.type = 'idle';
          status.textContent = '';
          locked(submit, false);
          freeze(false);
          showChoice(err.details.accounts as Choice[]);
        }
        return;
      }
      if (await connectTicked(global_key)) {
        wipe();
        if (here()) go('#/');
        return;
      }
      status.dataset.type = 'error';
      status.textContent = c.someFailed;
      locked(submit, false);
    } catch (err) {
      idem.answered(err);
      status.dataset.type = 'error';
      status.textContent = failure(err);
      locked(submit, false);
    } finally {
      freeze(false);
      done();
    }
  });
  const [open1, openLink, open2] = c.open;
  const [name1, name2] = c.name;
  const [key1, keyLink, key2] = c.keyWhere;
  return h(
    'div',
    { class: 'narrow' },
    h('p', {}, h('a', { href: '#/' }, t.account.back)),
    h('h2', {}, c.title),
    // The site's guide to the whole path, with the video of these steps (site/videos.ts, ADR 0050).
    h('p', {}, h('a', { href: urlFor('/getting-started', locale), target: '_blank', rel: 'noopener' }, c.guide)),
    // Step by step, one value per copy button — what goes into Cloudflare's search box and only that
    // (catchall.in's lesson: a whole "A:Read, B:Edit" line pasted into the search finds nothing).
    h(
      'ol',
      { class: 'steps' },
      h('li', {}, open1, h('a', { href: CF_TOKENS, target: '_blank', rel: 'noopener' }, openLink ?? ''), open2),
      h('li', {}, name1, copyable('clx bootstrap'), name2),
      h('li', {}, c.policy, h('ul', { class: 'perms' }, h('li', {}, copyable('Account API Tokens'), c.tokensEdit), h('li', {}, copyable('Account Settings'), c.settingsRead))),
      h('li', {}, c.expiry),
      h('li', {}, c.create),
    ),
    // The other way, folded under the recommended one: the login's root key, used once (ADR 0052).
    h(
      'div',
      { class: 'faq' },
      h(
        'details',
        {},
        h('summary', {}, c.keyTitle),
        h('p', {}, key1, h('a', { href: CF_PROFILE_TOKENS, target: '_blank', rel: 'noopener' }, keyLink ?? ''), key2),
        h('p', {}, c.keyUse),
        h('p', { class: 'field-hint' }, c.keyRisk),
      ),
    ),
    h('div', { class: 'card' }, form),
  );
}

// ---- one account ----

function adviceCard(a: Account): HTMLElement {
  const adv = a.advice;
  const title = (extra?: Node) => h('h3', { class: 'h4' }, `${t.account.advice} `, extra ?? null);
  if (!adv) return h('section', { class: 'card' }, title(), h('p', { class: 'muted' }, t.account.advicePending));
  const mb = (n: number) => (n < 1024 * 1024 ? t.account.underMb : t.account.mb(Math.round(n / 1024 / 1024)));
  return h(
    'section',
    { class: 'card stack stack--sm' },
    title(adviceBadge(adv.level, adv.paid)),
    adv.paid ? h('p', {}, t.account.onPaid) : null,
    table(
      [[t.account.colMetric], [adv.paid ? t.account.colNow : t.account.colPeak], [adv.paid ? t.account.colLimitPaid : t.account.colLimit, 'low'], [t.account.colForecast, 'medium'], ['']],
      Object.entries(adv.metrics).map(([k, m]) =>
        h(
          'tr',
          {},
          cell(label.metric(k)),
          cell(k === 'size' ? mb(m.busiest.value) : `${num(m.busiest.value)}${m.busiest.day ? ` (${m.busiest.day})` : ''}`),
          cell(k === 'size' ? mb(m.limit) : num(m.limit), 'low'),
          cell(m.forecast ? t.account.forecastAt(m.forecast) : '—', 'medium'),
          cell(adviceBadge(m.level, adv.paid)),
        ),
      ),
    ),
    adv.unavailable?.length ? h('p', { class: 'muted' }, adv.unavailable.includes('analytics') ? t.account.noAnalytics : t.account.noSize) : null,
    adv.suggest === 'shorter_hourly_retention' ? h('p', {}, adv.paid ? t.account.shorterRetentionPaid : t.account.shorterRetention) : null,
    h('p', { class: 'muted text-sm' }, adv.paid ? t.account.countedPaid(when(adv.at)) : t.account.counted(when(adv.at))),
  );
}

function banner(a: Account): HTMLElement | null {
  const adv = a.advice;
  // The banner speaks of Free's limits; on Workers Paid the card says what there is about the size.
  if (!adv || adv.paid || (adv.level !== 'upgrade_soon' && adv.level !== 'over') || !adv.metric) return null;
  const m = adv.metrics[adv.metric]!;
  const what = label.metric(adv.metric);
  const text = adv.level === 'over' ? t.account.over(what) : t.account.soon(what, num(m.busiest.value), num(m.limit), m.forecast);
  return h('div', { class: `banner banner--${adv.level === 'over' ? 'danger' : 'warning'}`, role: 'alert' }, text);
}

/** An install whose worker is up and only waits for its self-check, which just confirms it
 *  (docs/spec.md §4): the reader is told not to wait. Not an update: a missing self-check rolls it back. */
const onlyConfirming = (a: Account) => a.operation?.state === 'running' && a.operation.kind === 'install' && a.operation.step === 'selfcheck' && a.state === 'ready';

function operationCard(a: Account): HTMLElement | null {
  const op = a.operation;
  if (!op) return null;
  const running = op.state === 'running';
  const step = op.step.startsWith('failed') ? t.account.stopped : label.step(op.step);
  const head = h('strong', {}, `${label.operation(op.kind)}: `);
  const updated = h('p', { class: 'muted text-sm' }, t.account.updated(when(op.updated_at)));
  if (onlyConfirming(a)) {
    const [w1, wLink, w2] = t.account.waitSelfcheck;
    return h('section', { class: 'card card--compact' }, head, t.account.uploaded, h('p', {}, w1, h('a', { href: '#/sites' }, wLink ?? ''), w2), updated);
  }
  return h(
    'section',
    { class: 'card card--compact' },
    head,
    running ? t.account.running(step) : op.state === 'failed' ? t.account.failed(step) : t.account.done,
    op.error ? h('p', { class: 'muted' }, errorText(op.error.code, op.error.message ?? '')) : null,
    updated,
  );
}

export async function accountPage(id: string, live: Live, redraw: () => void): Promise<HTMLElement> {
  const { account: a } = await call<{ account: Account }>('GET', `/v1/accounts/${id}`);
  // While an operation runs the page asks again — every few seconds, every 30 s while it only waits
  // for the worker's self-check (up to 15 minutes) — and redraws only when the account changed, so
  // what the reader is typing (a new bootstrap token) is not wiped.
  // While a disconnect runs it waits (a redraw then would lose its answer, the token to revoke); once
  // disconnected the page stays for what that left to do, and stops asking.
  const seen = JSON.stringify(a);
  let paused = false;
  let gone = false;
  const poll = (ms: number): unknown =>
    setTimeout(async () => {
      if (!live() || gone) return;
      if (paused) return poll(ms);
      const next = await call<{ account: Account }>('GET', `/v1/accounts/${id}`).catch(() => null);
      if (!live() || gone) return;
      if (paused) return poll(ms);
      if (next && JSON.stringify(next.account) !== seen) redraw();
      else poll(ms);
    }, ms);
  if (a.operation?.state === 'running' || a.state === 'installing' || a.state === 'pending') poll(a.operation?.step === 'selfcheck' ? 30_000 : 3000);
  // While an operation runs the server refuses a reinstall, and a renewal while an install or update
  // runs: their buttons are locked, shimmering with the loading bar unless the install only waits to
  // be confirmed. Disconnecting stays open — the way out of any of them.
  const op = a.operation?.state === 'running' ? a.operation : null;
  const held = !op ? undefined : onlyConfirming(a) ? 'waiting' : 'working';
  const renewHeld = op && (op.kind === 'install' || op.kind === 'update') ? held : undefined;
  if (live()) pageBusy(held === 'working');

  const c = t.account;
  const warnings = a.error?.warnings ?? [];
  const errorCode = a.error?.code;
  const disconnectOut = h('div', {});
  const renew = h('input', { class: 'input masked', type: 'text', autocomplete: 'off', spellcheck: 'false', 'data-1p-ignore': '', 'data-lpignore': 'true', placeholder: c.renewPlaceholder, 'aria-label': c.renewPlaceholder });
  // A Global API Key pasted here asks for its login's e-mail, as on the connect page (ADR 0052).
  const renewEmail = h('input', { class: 'input', type: 'email', hidden: '', autocomplete: 'off', spellcheck: 'false', 'data-1p-ignore': '', 'data-lpignore': 'true', placeholder: c.renewEmail, 'aria-label': c.renewEmail });
  secretFields.add(renew).add(renewEmail);
  renew.addEventListener('input', () => {
    renewEmail.hidden = !looksLikeGlobalKey(renew.value.trim());
    if (renewEmail.hidden) renewEmail.value = '';
  });
  const [r1, r2, rLink, r3] = c.revoke;
  return h(
    'div',
    { class: 'stack stack--md' },
    h('p', {}, h('a', { href: '#/' }, c.back)),
    pageHead(a.name ?? a.cf_account_id, stateBadge(a.state)),
    banner(a),
    errorCode ? notice(errorText(errorCode, errorCode)) : null,
    warnings.length ? h('ul', { class: 'warnings' }, ...warnings.map((w) => h('li', {}, warningText(w)))) : null,
    operationCard(a),
    h(
      'section',
      { class: 'card' },
      h('h3', { class: 'h4' }, c.worker),
      rows([
        ['Account ID', a.cf_account_id],
        [c.version, a.edge ? `${a.edge.bundle.slice(0, 12)} — ${a.edge.up_to_date ? c.upToDate : c.newer}` : c.notInstalled],
        [c.schema, a.edge?.schema != null ? String(a.edge.schema) : '—'],
        [c.installed, when(a.edge?.installed_at)],
        [c.token, a.token ? c.tokenUntil(a.token.name, when(a.token.expires_at)) : '—'],
      ]),
    ),
    h(
      'section',
      { class: 'card' },
      h('h3', { class: 'h4' }, c.link),
      a.push
        ? rows([
            [c.lastPush, when(a.push.at)],
            [c.queue, num(a.push.queue)],
            [c.workerError, a.push.error ?? c.none],
            [c.dropped, Object.keys(a.push.dropped).length ? Object.entries(a.push.dropped).map(([k, n]) => `${label.drop(k)}: ${num(n)}`).join(', ') : c.nothing],
          ])
        : h('p', { class: 'muted' }, c.noPush),
    ),
    adviceCard(a),
    h(
      'section',
      { class: 'card stack stack--sm' },
      h('h3', { class: 'h4' }, c.actions),
      h(
        'div',
        { class: 'actions' },
        action(c.reinstall, 'btn--ghost', async (key) => {
          await call('POST', `/v1/accounts/${a.id}/install`, undefined, key);
          redraw();
        }, { held }),
      ),
      h(
        'div',
        { class: 'actions' },
        renew,
        renewEmail,
        action(c.renew, 'btn--ghost', async (key) => {
          const value = renew.value.trim();
          if (!value) throw new ApiError(400, 'form', c.renewEmpty);
          const byKey = looksLikeGlobalKey(value);
          if (byKey && !renewEmail.value.trim()) throw new ApiError(400, 'form', c.renewNoEmail);
          await call('POST', `/v1/accounts/${a.id}/token`, byKey ? { global_key: { email: renewEmail.value.trim(), key: value } } : { bootstrap_token: value }, key);
          renew.value = renewEmail.value = '';
          renewEmail.hidden = true;
          redraw();
        }, { held: renewHeld }),
      ),
      h(
        'div',
        { class: 'actions' },
        confirmAction(c.disconnect, { title: c.disconnect, body: c.disconnectAsk, confirmLabel: c.disconnectConfirm }, async (key) => {
          paused = true;
          const r = await call<{ revoke_token: string | null; left: string[] }>('DELETE', `/v1/accounts/${a.id}`, undefined, key).finally(() => (paused = false));
          gone = true;
          if (live()) pageBusy(false);
          disconnectOut.replaceChildren(
            notice(r.left.length ? c.disconnectedLeft(r.left) : c.disconnected, r.left.length ? 'error' : 'success'),
            ...(r.revoke_token ? [h('p', {}, r1, h('code', {}, r.revoke_token), r2, h('a', { href: accountTokens(a.cf_account_id), target: '_blank', rel: 'noopener' }, rLink ?? ''), r3)] : []),
            h('p', {}, h('a', { href: '#/' }, c.back)),
          );
        }),
      ),
      disconnectOut,
    ),
  );
}

// ---- API keys ----

/** A key's allow lists as fields: the connected accounts (and any the key names that are gone), the
 *  IPs; read back as lists, `null` for no limit. */
function limitFields(accounts: Account[], key?: Key) {
  const k = t.keys;
  const named = key?.allow_accounts ?? [];
  const ids = [...accounts.map((a) => a.cf_account_id), ...named.filter((id) => !accounts.some((a) => a.cf_account_id === id))];
  const accountBoxes = ids.map((id) => {
    const box = h('input', { type: 'checkbox', value: id });
    box.checked = named.includes(id);
    return { el: h('label', { class: 'check' }, box, ` ${accounts.find((a) => a.cf_account_id === id)?.name ?? id}`), box };
  });
  const ips = h('input', { class: 'input', id: 'key-ips', placeholder: k.ipsPlaceholder, autocomplete: 'off' });
  ips.value = key?.allow_ips?.join(', ') ?? '';
  return {
    els: [
      // None ticked means all, those connected later too — said under the name, with no account yet as well.
      h(
        'fieldset',
        { class: 'field fieldset-group', 'aria-describedby': 'key-accounts-hint' },
        h('legend', { class: 'field-label' }, k.onlyAccounts),
        h('p', { class: 'field-hint', id: 'key-accounts-hint' }, k.accountsHint),
        ...(ids.length ? accountBoxes.map((a) => a.el) : [h('p', { class: 'muted text-sm' }, k.noAccounts)]),
      ),
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'key-ips' }, k.onlyIps), ips),
    ],
    accounts: () => {
      const list = accountBoxes.filter((a) => a.box.checked).map((a) => a.box.value);
      return list.length ? list : null;
    },
    ips: () => {
      const list = ips.value.split(/[\s,]+/u).filter(Boolean);
      return list.length ? list : null;
    },
  };
}

/** The drawer of a key's allow lists, changed in place: the key itself stays. */
function keyLimitsDrawer(key: Key, accounts: Account[], redraw: (message?: string) => void): void {
  const k = t.keys;
  openDrawer(k.limits, (close) => {
    const fields = limitFields(accounts, key);
    return h(
      'div',
      { class: 'stack stack--md' },
      h('p', { class: 'muted' }, h('code', {}, `${key.prefix}…`), ` ${k.limitsNote}`),
      ...fields.els,
      h(
        'div',
        { class: 'actions' },
        action(k.save, 'btn--primary', async (idem) => {
          await call('PATCH', `/v1/keys/${key.id}`, { allow_accounts: fields.accounts(), allow_ips: fields.ips() }, idem);
          close();
          redraw();
        }),
      ),
    );
  });
}

/** The drawer of a new key: scopes, accounts, IPs; the key itself is shown once in a dialog. */
function newKeyDrawer(accounts: Account[], redraw: (message?: string) => void): void {
  const k = t.keys;
  openDrawer(k.new, (close) => {
    const scopeBoxes = Object.keys(t.scope).map((s) => {
      const box = h('input', { type: 'checkbox', value: s });
      return { s, el: h('label', { class: 'check' }, box, ` ${label.scope(s)}`), box };
    });
    const fields = limitFields(accounts);
    return h(
      'div',
      { class: 'stack stack--md' },
      h('fieldset', { class: 'field' }, h('legend', { class: 'field-label' }, k.scopes), ...scopeBoxes.map((s) => s.el)),
      ...fields.els,
      h(
        'div',
        { class: 'actions' },
        action(k.issue, 'btn--primary', async (key) => {
          const scopes = scopeBoxes.filter((s) => s.box.checked).map((s) => s.s);
          if (!scopes.length) throw new ApiError(400, 'invalid_request', k.needScope);
          const allow = fields.accounts();
          const ipList = fields.ips();
          const issued = await call<Key & { key: string }>('POST', '/v1/keys', { scopes, ...(allow ? { allow_accounts: allow } : {}), ...(ipList ? { allow_ips: ipList } : {}) }, key).catch((e: unknown) => {
            // Issued, but the answer was lost: the key is active and will never be shown — the list
            // shows it, so it can be revoked.
            if (e instanceof ApiError && e.code === 'key_already_issued') {
              close();
              redraw(failure(e));
            }
            throw e;
          });
          close();
          redraw();
          showSecret(k.issued, issued.key, k.issuedNote);
        }),
      ),
    );
  });
}

export async function keysPage(me: Me, redraw: (message?: string) => void): Promise<HTMLElement> {
  const k = t.keys;
  const [{ keys }, { accounts }] = await Promise.all([call<{ keys: Key[] }>('GET', '/v1/keys'), call<{ accounts: Account[] }>('GET', '/v1/accounts')]);
  const add = h('button', { type: 'button', class: 'btn btn--primary' }, k.new);
  add.addEventListener('click', () => newKeyDrawer(accounts, redraw));
  const [i1, iLink, i2] = k.intro;
  const accountName = (id: string) => accounts.find((a) => a.cf_account_id === id)?.name ?? id;
  const limitsButton = (key: Key) => {
    const b = h('button', { type: 'button', class: 'btn btn--ghost btn--sm' }, k.limits);
    b.addEventListener('click', () => keyLimitsDrawer(key, accounts, redraw));
    return b;
  };
  return h(
    'div',
    { class: 'stack stack--md' },
    pageHead(t.titles.keys, me.use.api_keys < me.limits.api_keys ? add : null),
    h('p', { class: 'muted' }, i1, h('a', { href: '/agents' }, iLink ?? ''), `${i2} ${me.plan === 'api' ? k.api(me.limits.api_keys) : k.free}`),
    keys.length
      ? table(
          [[k.colKey], [k.colScopes], [k.colAccounts, 'medium'], [k.colIps, 'low'], [k.colCreated, 'low'], [k.colUsed, 'medium'], ['']],
          keys.map((key) =>
            h(
              'tr',
              {},
              cell(h('code', {}, `${key.prefix}…`)),
              cell(key.scopes.map(label.scope).join(', ')),
              cell(key.allow_accounts?.map(accountName).join(', ') ?? k.all, 'medium'),
              cell(key.allow_ips?.join(', ') ?? k.any, 'low'),
              cell(when(key.created_at), 'low'),
              cell(key.last_used ?? '—', 'medium'),
              cell(
                h(
                  'div',
                  { class: 'actions' },
                  limitsButton(key),
                  confirmAction(
                    k.revoke,
                    { title: k.revoke, body: k.revokeAsk(key.prefix), confirmLabel: k.revoke },
                    async (idem) => {
                      await call('DELETE', `/v1/keys/${key.id}`, undefined, idem);
                      redraw();
                    },
                    'btn--ghost btn--sm',
                  ),
                ),
              ),
            ),
          ),
        )
      : h('div', { class: 'card empty-state' }, h('p', {}, k.empty)),
  );
}

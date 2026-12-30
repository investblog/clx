#!/usr/bin/env node
// Tells IndexNow which pages a deploy changed (docs/decisions/0053). One submission reaches every
// engine of the protocol (Bing, Yandex, Seznam, Naver and others); Google takes no part, its channel
// is the sitemap.
//
//   node scripts/indexnow.mjs plan main     before the deploy: the built fingerprints against the live ones
//   node scripts/indexnow.mjs submit main   after it: wait until the new version is live, send the plan
//   node scripts/indexnow.mjs <url> […]     by hand: exactly these, all of one host
//   --dry-run   print, do not send
//
// `pnpm run deploy` runs both for clx.cx, scripts/deploy-ru.mjs for the Russian host (`ru`). `plan` and
// `submit` never fail a deploy: a fault is printed and the exit code stays 0. temp/indexnow-<host>.json
// holds `next`, what the coming deploy changes (each plan writes it anew, so a deploy that failed leaves
// nothing behind), and `owed`, what is published and not yet accepted by IndexNow.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { HASHES_FILE, changedUrls } from '../site/indexnow.ts';
import { INDEXNOW_KEY } from '../site/pages.ts';
import { originOf, RU_ORIGIN } from '../site/urls.ts';

const ENDPOINT = 'https://api.indexnow.org/indexnow';
const WAIT_MS = 10 * 60_000; // GitHub Pages builds and spreads a push in minutes
const say = (text) => console.log(`[indexnow] ${text}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const planFile = (host) => `temp/indexnow-${host}.json`;
const outOf = (host) => (host === 'ru' ? process.env.CLX_RU_OUT || 'dist-ru' : process.env.CLX_SITE_OUT || 'public');
const builtHashes = (host) => fs.readFileSync(path.join(outOf(host), HASHES_FILE), 'utf8');
const union = (...lists) => [...new Set(lists.flat())].sort();
function readPlan(host) {
  if (!fs.existsSync(planFile(host))) return { owed: [], next: [] };
  try {
    const { owed, next } = JSON.parse(fs.readFileSync(planFile(host), 'utf8'));
    return { owed: union(owed), next: union(next) };
  } catch (e) {
    console.error(`[indexnow] ${planFile(host)} is unreadable (${e.message}): what it held is not sent`);
    return { owed: [], next: [] };
  }
}
/** Whole or not at all: a write cut short leaves the file as it was. */
function writePlan(host, plan) {
  fs.mkdirSync('temp', { recursive: true });
  fs.writeFileSync(`${planFile(host)}.tmp`, JSON.stringify(plan));
  fs.renameSync(`${planFile(host)}.tmp`, planFile(host));
}

/** A file of the live site past any cache: a query of its own on every request. */
const live = (origin, file) => fetch(`${origin}/${file}?t=${Date.now()}`, { headers: { 'cache-control': 'no-cache' }, signal: AbortSignal.timeout(15_000) });

/** A copy of clx on another address (README) must not announce clx.cx's pages. */
const isOurs = () => fs.existsSync('wrangler.jsonc') && fs.readFileSync('wrangler.jsonc', 'utf8').includes(`"${new URL(originOf('main')).host}/*"`);

async function post(origin, urls, dryRun) {
  say(`${urls.length} address(es) of ${origin}:\n  ${urls.join('\n  ')}`);
  if (dryRun) return say('--dry-run: not sent');
  const body = JSON.stringify({ host: new URL(origin).host, key: INDEXNOW_KEY, keyLocation: `${origin}/${INDEXNOW_KEY}.txt`, urlList: urls });
  for (let attempt = 1; ; attempt++)
    try {
      const res = await fetch(ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body, signal: AbortSignal.timeout(30_000) });
      // 202: accepted, the key is still to be checked.
      if (res.status === 200 || res.status === 202) return say(`${res.status} accepted`);
      throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    } catch (e) {
      if (attempt === 3) throw e;
      say(`attempt ${attempt}: ${e.message}; again`);
      await sleep(5000 * attempt);
    }
}

async function makePlan(host) {
  if (!isOurs()) return say('wrangler.jsonc does not serve clx.cx: nothing to announce');
  const origin = originOf(host);
  const { owed } = readPlan(host);
  writePlan(host, { owed, next: [] });
  const built = JSON.parse(builtHashes(host));
  const res = await live(origin, HASHES_FILE);
  if (!res.ok && res.status !== 404) throw new Error(`${origin}/${HASHES_FILE}: HTTP ${res.status}`);
  const next = changedUrls(res.ok ? await res.json() : null, built);
  writePlan(host, { owed, next });
  say(`${origin}: ${res.ok ? 'against the live site' : 'the first announcement'}, ${next.length} address(es) to send of ${Object.keys(built).length} pages${owed.length ? `, and ${owed.length} owed from before` : ''}`);
}

/** An engine that comes at once must find the key and the new pages, not the previous version. */
async function waitLive(host) {
  const origin = originOf(host);
  const want = builtHashes(host);
  const from = Date.now();
  for (;;) {
    try {
      const [key, hashes] = await Promise.all([`${INDEXNOW_KEY}.txt`, HASHES_FILE].map(async (f) => (await live(origin, f)).text()));
      if (key.trim() === INDEXNOW_KEY && hashes === want) return say(`${origin}: the new version is live, seen after ${Math.round((Date.now() - from) / 1000)} s`);
    } catch {
      // asked again below
    }
    if (Date.now() - from > WAIT_MS) throw new Error(`${origin} still serves another version`);
    await sleep(5000);
  }
}

async function submitPlan(host, dryRun) {
  if (!isOurs()) return;
  const { owed, next } = readPlan(host);
  const urls = union(owed, next);
  if (!urls.length) return say(`${originOf(host)}: no page changed, nothing to send`);
  if (dryRun) return post(originOf(host), urls, true);
  // Published: owed until accepted, whatever stops this run.
  writePlan(host, { owed: urls, next: [] });
  await waitLive(host);
  await post(originOf(host), urls, false);
  // Only what was sent: another deploy may have planned its own meanwhile.
  const now = readPlan(host);
  writePlan(host, { owed: now.owed.filter((u) => !urls.includes(u)), next: now.next });
}

const guarded = (step, hint) => step().catch((e) => console.error(`[indexnow] NOT DONE: ${e.message}. The deploy goes on; ${hint}`));
export const plan = (host) => guarded(() => makePlan(host), 'the pages it changes are not in the plan — send them by hand: node scripts/indexnow.mjs <url> […]');
export const submit = (host, dryRun = false) => guarded(() => submitPlan(host, dryRun), `the plan is kept, send it again: node scripts/indexnow.mjs submit ${host}`);

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2).filter((a) => a !== '--dry-run');
  const dryRun = process.argv.includes('--dry-run');
  const [mode, host] = args;
  if ((mode === 'plan' || mode === 'submit') && args.length === 2 && (host === 'main' || (host === 'ru' && RU_ORIGIN))) await (mode === 'plan' ? plan(host) : submit(host, dryRun));
  else if (args.length && args.every((a) => a.startsWith('https://'))) {
    const origins = [...new Set(args.map((a) => new URL(a).origin))];
    if (origins.length !== 1 || ![originOf('main'), RU_ORIGIN].includes(origins[0])) throw new Error(`addresses of one of our hosts at a time, not ${origins.join(', ')}`);
    await post(origins[0], args, dryRun);
  } else {
    console.error('usage: node scripts/indexnow.mjs plan|submit main|ru, or <url> […]  [--dry-run]');
    process.exit(2);
  }
}

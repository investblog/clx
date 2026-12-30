// IndexNow (docs/decisions/0053): the fingerprints a build writes for each host, what counts as a
// changed page, and the script around a deploy, with the network faked.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HASHES_FILE, changedUrls, fingerprint } from '../site/indexnow.ts';
import { INDEXNOW_KEY, SITE_PAGES } from '../site/pages.ts';

const run = promisify(execFile);
const dir = 'temp/indexnow-test';
/** A module for node's --import, run before the script. */
const preload = (code: string) => ['--import', `data:text/javascript,${encodeURIComponent(code)}`];
const read = (f: string) => fs.readFileSync(`${dir}/${f}`, 'utf8');

beforeAll(() => fs.mkdirSync(dir, { recursive: true }));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('fingerprint', () => {
  const page = (main: string, head = '<title>T</title>') => `<html><head>${head}</head><body><header>h</header><main class="m">${main}</main></body></html>`;
  const base = fingerprint(page('<p>Text <a href="/a">link</a></p>'));

  it('changes with the text, a link and the title', () => {
    expect(fingerprint(page('<p>Other <a href="/a">link</a></p>'))).not.toBe(base);
    expect(fingerprint(page('<p>Text <a href="/b">link</a></p>'))).not.toBe(base);
    expect(fingerprint(page('<p>Text <a href="/a">link</a></p>', '<title>U</title>'))).not.toBe(base);
  });

  it('counts line breaks in code, a static example, and not a tag around a word', () => {
    expect(fingerprint(page('<pre>a\nb</pre>'))).not.toBe(fingerprint(page('<pre>a b</pre>')));
    expect(fingerprint(page('<figure class="demo">a</figure>'))).not.toBe(fingerprint(page('<figure class="demo">b</figure>')));
    expect(fingerprint(page('<p>Text.</p>'))).toBe(fingerprint(page('<p><strong>Text</strong>.</p>')));
  });

  it('does not change with classes, the header or the example report', () => {
    expect(fingerprint(page('<p class="x">Text <a class="y" href="/a">link</a></p>').replace('>h<', '>menu<'))).toBe(base);
    expect(fingerprint(page('<figure class="demo" aria-hidden="true" data-dated><svg><title>13.11</title><svg>14.11</svg>15.11</svg></figure><p>Text <a href="/a">link</a></p>'))).toBe(base);
  });
});

it('changed: new, different and gone addresses; all when nothing is live', () => {
  expect(changedUrls({ a: '1', b: '1', gone: '1' }, { a: '1', b: '2', c: '1' })).toEqual(['b', 'c', 'gone']);
  expect(changedUrls(null, { b: '1', a: '1' })).toEqual(['a', 'b']);
});

describe('the build', () => {
  const build = (name: string, args: string[] = []) =>
    run(process.execPath, [...args, 'site/build.ts'], { env: { ...process.env, CLX_RU_ORIGIN: 'https://ru.clx.cx', CLX_SITE_OUT: `${dir}/${name}`, CLX_RU_OUT: `${dir}/${name}-ru` } });
  beforeAll(async () => {
    const later = 'const D = Date; globalThis.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + 9 * 864e5); } };';
    await Promise.all([build('now'), build('later', preload(later))]);
  });

  it('a build of another day has the same fingerprints, though the example report has other dates', () => {
    expect(read('later/index.html')).not.toBe(read('now/index.html'));
    for (const host of ['', '-ru']) expect(read(`later${host}/${HASHES_FILE}`)).toBe(read(`now${host}/${HASHES_FILE}`));
  });

  it('each host lists exactly the pages of its sitemap', () => {
    let n = 0;
    for (const host of ['', '-ru']) {
      const urls = Object.keys(JSON.parse(read(`now${host}/${HASHES_FILE}`)) as Record<string, string>);
      expect(urls.sort()).toEqual([...read(`now${host}/sitemap.xml`).matchAll(/<loc>([^<]+)<\/loc>/gu)].map((m) => m[1]).sort());
      n += urls.length;
    }
    expect(n).toBe(SITE_PAGES.filter((p) => p.indexed).reduce((k, p) => k + p.locales.length, 0));
  });
});

it('the key file holds its own name', () => {
  expect(INDEXNOW_KEY).toMatch(/^[0-9a-f]{32}$/u);
  expect(fs.readFileSync(`public/${INDEXNOW_KEY}.txt`, 'utf8')).toBe(INDEXNOW_KEY);
});

describe('scripts/indexnow.mjs', () => {
  const cwd = `${dir}/cwd`;
  const plan = `${cwd}/temp/indexnow-ru.json`;
  const built = { 'https://ru.clx.cx/': '2', 'https://ru.clx.cx/faq': '1' };
  const script = fs.realpathSync('scripts/indexnow.mjs');
  const state = () => JSON.parse(fs.readFileSync(plan, 'utf8')) as { owed: string[]; next: string[] };
  const all = Object.keys(built).sort();
  /** Runs the script with a fake `fetch`: the live fingerprints' status and body, IndexNow's status. */
  const call = async (args: string[], live: { status: number; body: unknown }, engine = 200, during = '') => {
    const fake = `
      globalThis.setTimeout = ((t) => (f) => t(f, 0))(globalThis.setTimeout);
      AbortSignal.timeout = () => undefined;
      globalThis.fetch = async (url, init) => {
        if (init?.method === 'POST') { console.log('POST ' + init.body); ${during}; return new Response('', { status: ${engine} }); }
        if (String(url).includes('.txt')) return new Response('${INDEXNOW_KEY}');
        return new Response(${JSON.stringify(typeof live.body === 'string' ? live.body : JSON.stringify(live.body))}, { status: ${live.status} });
      };`;
    const { stdout, stderr } = await run(process.execPath, [...preload(fake), script, ...args], { cwd, env: { ...process.env, CLX_RU_ORIGIN: 'https://ru.clx.cx', CLX_RU_OUT: 'dist-ru' } });
    const sent = [...stdout.matchAll(/^POST (.*)$/gmu)].map((m) => JSON.parse(m[1]!) as { host: string; key: string; keyLocation: string; urlList: string[] });
    return { out: stdout + stderr, sent };
  };
  beforeAll(() => {
    fs.mkdirSync(`${cwd}/dist-ru`, { recursive: true });
    fs.writeFileSync(`${cwd}/dist-ru/${HASHES_FILE}`, JSON.stringify(built));
    fs.writeFileSync(`${cwd}/wrangler.jsonc`, '{ "routes": [{ "pattern": "clx.cx/*" }] }');
  });
  beforeEach(() => {
    fs.rmSync(plan, { force: true });
  });

  it('sends the changed pages once the new version is live, and owes nothing after a 202', async () => {
    await call(['plan', 'ru'], { status: 200, body: { ...built, 'https://ru.clx.cx/': '1' } });
    expect(state()).toEqual({ owed: [], next: ['https://ru.clx.cx/'] });
    const { sent } = await call(['submit', 'ru'], { status: 200, body: built }, 202);
    expect(sent).toEqual([{ host: 'ru.clx.cx', key: INDEXNOW_KEY, keyLocation: `https://ru.clx.cx/${INDEXNOW_KEY}.txt`, urlList: ['https://ru.clx.cx/'] }]);
    expect(state()).toEqual({ owed: [], next: [] });
    expect((await call(['submit', 'ru'], { status: 200, body: built })).sent).toEqual([]);
  });

  it('a refused submission stays owed through the next deploy, and the exit code is 0', async () => {
    await call(['plan', 'ru'], { status: 404, body: '' });
    const { out, sent } = await call(['submit', 'ru'], { status: 200, body: built }, 503);
    expect(sent).toHaveLength(3);
    expect(out).toContain('NOT DONE: HTTP 503');
    await call(['plan', 'ru'], { status: 200, body: built });
    expect(state()).toEqual({ owed: all, next: [] });
  });

  it('a deploy that failed leaves nothing for the next one', async () => {
    await call(['plan', 'ru'], { status: 404, body: '' });
    await call(['plan', 'ru'], { status: 200, body: built });
    expect(state()).toEqual({ owed: [], next: [] });
  });

  it('a plan made while another submission is on its way is kept', async () => {
    await call(['plan', 'ru'], { status: 404, body: '' });
    const other = JSON.stringify({ owed: all, next: ['https://ru.clx.cx/new'] });
    await call(['submit', 'ru'], { status: 200, body: built }, 200, `process.getBuiltinModule('fs').writeFileSync('temp/indexnow-ru.json', ${JSON.stringify(other)})`);
    expect(state()).toEqual({ owed: [], next: ['https://ru.clx.cx/new'] });
  });

  it('an unreadable plan file is named and written anew', async () => {
    fs.mkdirSync(`${cwd}/temp`, { recursive: true });
    fs.writeFileSync(plan, '{"owed":[');
    expect((await call(['plan', 'ru'], { status: 404, body: '' })).out).toContain('unreadable');
    expect(state()).toEqual({ owed: [], next: all });
  });

  it('live fingerprints that cannot be read plan nothing and do not fail the deploy', async () => {
    expect((await call(['plan', 'ru'], { status: 500, body: '' })).out).toContain('NOT DONE');
    expect(state()).toEqual({ owed: [], next: [] });
  });

  it('a copy of clx on another address announces nothing', async () => {
    fs.writeFileSync(`${cwd}/wrangler.jsonc`, fs.readFileSync('wrangler.example.jsonc', 'utf8'));
    for (const host of ['main', 'ru']) {
      expect((await call(['plan', host], { status: 404, body: '' })).out).toContain('nothing to announce');
      expect((await call(['submit', host], { status: 404, body: '' })).sent).toEqual([]);
    }
  });
});

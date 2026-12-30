---
title: IndexNow — each deploy announces the pages it changed, told by their fingerprints
type: decision
status: accepted
date: 2026-12-30
---

# 0053. IndexNow after a deploy

**Context.** Search engines learned of a changed page only when they came for the sitemap. IndexNow
takes the addresses at once, and one submission reaches all its engines (Bing, Yandex, Seznam, Naver
and others). Google takes no part: its channel stays the sitemap in Search Console. The protocol asks
not to send unchanged pages again. The pages here are generated from `site/`, so git cannot tell which
address a commit changed.

**Decision.**
1. The build writes a fingerprint of every indexed page into its host's `/indexnow-hashes.json`: the
   title, description, hreflang, JSON-LD, and the text, links and pictures of `<main>`
   (`site/indexnow.ts`). Design, the header and the footer do not count. Neither does the example
   report: its dates move every day, and would make the home page and `/analytics` new at each deploy.
2. The file is deployed with the site, so the live copy is the previous deploy. `plan`, right before
   the publish, compares the build with it: new, changed and gone addresses. No live file (404) — the
   first time — means every page once.
3. `submit`, after the publish, waits until the host serves the key and the new fingerprints (10
   minutes at most), then sends. `pnpm run deploy` does it for clx.cx
   (`scripts/deploy.mjs`; not when it is given arguments, which go to wrangler), `scripts/deploy-ru.mjs` for
   ru.clx.cx: a submission names one host.
4. A fault of the network or of IndexNow never fails a deploy: it is printed, the exit code is 0. (A
   build without the key or the fingerprints is a broken build; `check-site` stops it as any other.)
   What was published and not accepted stays owed in `temp/`: `node scripts/indexnow.mjs submit main|ru`
   sends it again, or the next deploy does. The plan of a deploy that failed is dropped.
   If the live file could not be read, the changed pages go by hand:
   `node scripts/indexnow.mjs <url> […]`; `--dry-run` only prints.
5. The key is `public/<key>.txt`, one for both hosts. It is public by the protocol's design, so it is
   in git. A copy of clx on another address announces nothing: `wrangler.jsonc` must route clx.cx.

**Accepted limits.** A run killed between the publish and `submit` loses its announcement; a push that
GitHub Pages never publishes may be announced with the next deploy; a change of whitespace between
blocks counts as a change. Each costs one announcement missed or spare, and the sitemap still covers
every page.

**Not taken.** The whole sitemap at each deploy: the protocol calls it a mistake. A record of what was
sent kept only on the maintainer's machine: another machine would announce everything again.

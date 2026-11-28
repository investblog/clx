---
title: Guide videos on the site as our own posters linking to YouTube; a /getting-started page
type: decision
status: accepted
date: 2026-11-28
---

# 0050. Guide videos, and /getting-started

**Context.** There are two English guide videos:
- the extension's demo, on YouTube as `JGAe7W49Cgo`;
- connecting a Cloudflare account to clx (`docs/demo-video.md`), on YouTube as `5TCT6uNrzKc`.

The site's CSP allows no frame, script or image from another host (Turnstile's frame aside), and the
pages promise that nothing on them ties a visitor to a third party. A YouTube player would need
`frame-src` for YouTube and would make requests to Google, on load or on a click. There was no page
on the whole path from sign-up to the first site; the app's connect page lists only the token's
steps.

**Decision.**
- **A video on the site is a poster of our own, linking to the video on YouTube** in a new tab
  (`site/videos.ts`). The poster is the video's intro card, a 1280×720 JPEG in `public/video/`
  (`STATIC_FILES`). Beside it: the length and the language of the voice. No player, no frame, no
  request to YouTube until the visitor clicks; the CSP, both hosts' included, stays as it is.
- **A video without its YouTube id shows nothing.** Every page that carries one reads complete
  without it. A test fails on a YouTube link without an 11-character id, on any frame, and on any
  image from YouTube.
- **The extension's page** (`/qr-code-extension`, seven languages) shows its demo under the lead.
  On a screen of 1220 px or more it moves into the empty right part of `main`: 280 px, beside the
  820-px text, which keeps its width.
- **The generator** (`/qr-code-generator`, eight languages) shows the same video under its form, in
  the space the shorter column leaves; its note says it is the extension. Not on a phone: there the
  form stands above the code, and the extension is for desktop browsers. It replaces the planned
  silent loop under the form.
- **`/getting-started`** in the pages about clx (en, ru, sr) covers three steps: sign up, connect
  Cloudflare, add a site or a link. It carries the connect video.
  - It names the token's two rights and its expiry, but not the dashboard's clicks. The app's
    connect page lists those, and the bot and `/agents` have their own copies; a fourth copy would
    go stale with Cloudflare's next change (ADR 0049).
  - It is linked from every footer (eight languages), from `/how-it-works` and from the app's
    connect page.
- Videos are voiced in English; other languages get subtitles on YouTube, uploaded by the owner. The
  note under a poster names the subtitles only once they are there.

**Consequences.**
- A visitor who wants the video leaves the site for YouTube. Nothing on clx.cx changes for those
  who do not.
- A new video is one entry in `site/videos.ts` and a poster in `public/video/`.
- From Russia YouTube may not open without a VPN. The text steps beside the video carry the whole
  path on their own.

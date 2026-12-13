---
title: Connecting with a Global API Key — from a page only, the key makes the working token and is kept nowhere
type: decision
status: accepted
date: 2026-12-13
---

# 0052. A Global API Key instead of the bootstrap token

**Context.** Connecting an account took a bootstrap token the user makes by hand (§3): a custom
token, two rights, a custom expiry. People skip the step or get it wrong, and many paste the Global
API Key they already have. Other tools of the same author take the key and make a scoped token
from it, among them a browser extension where the key never leaves the browser. The owner decided
on 13.12.2026 that clx takes it too.

The key is the login's root credential: every account of the login, with no expiry and no scope.
Cloudflare calls it legacy and asks for tokens where possible. Since 28.10.2026 it has been refusing
such keys account by account (`9103`), and around 11.11.2026 many keys the author holds were
invalidated at once.

**Decision.**
1. `POST /v1/accounts` and `POST /v1/accounts/{id}/token` take `global_key: {email, key}` in the
   bootstrap token's place, **from a signed-in page only**. An API key gets `403 session_required`
   before any call to Cloudflare, and MCP does not offer the field at all (`x-session-only` in the
   contract; an unknown argument is refused there), so an agent never has a reason to ask a user
   for the key. An agent that already holds one (the person gave it, for their own work) makes the
   bootstrap token with it on Cloudflare's API and sends clx only that token — `/agents#mint`
   (14.12.2026: an agent's path without the key passing through clx.cx). A token cannot do this,
   even with Account API Tokens Edit: Cloudflare refuses a sub-token that manages tokens (`1001`). A call that follows a redirect would carry the key's headers along: with a key,
   none is followed.
2. The key and e-mail do the bootstrap token's work in the same request: the account is read with
   them (there is no token to verify), they make the working token with the same rights (§3 table),
   and an orphan or a token that fails its check is deleted with them. At the end nothing is
   deleted: the key is the user's own.
3. They are kept nowhere as a credential: not in `operations`, `cf_calls`, the answer or the logs
   (an error's text has both cut out); the idempotency record holds only the body's hash, as with
   the bootstrap token. A test reads every table and answer for them. The account's own name is
   kept and shown as with a bootstrap token, and Cloudflare makes it from the owner's e-mail by
   default (`…'s Account`): that is the account's name the user sees in Cloudflare, not the key's
   e-mail kept as such.
   A Global API Key sent as `bootstrap_token` is refused before any call, so it is never sent as a
   Bearer token through the API either (40 hex, which is also an old token's shape, excepted).
4. Without `cf_account_id` the login's accounts are listed: one is connected, several answer
   `409 account_choice` with each account's id, name and whether it is connected here. The page
   ticks them and connects each with its own request, so one failure leaves the others.
5. Cloudflare refusing the pair (`9103`, `9106`, `9107`, a malformed key `6003`/`6103`, any `400`
   or `401`) is `invalid_global_key`, with the reason people miss most: the key works only with the
   e-mail of its own login. Another `403` (code `10000` included, which also means a missing right)
   is `global_key_permission_error` (no Super Administrator role in that account).
6. The bootstrap token stays first on the page and in the guides, as the recommended way; the key
   is the second, with what it is said plainly.

**Consequences.**
- clx.cx sees a root credential for the length of one request. A compromise of clx.cx while a
  user connects would expose it; that is the trade the owner accepted for the easier path.
- `/agents` no longer says "clx does not take one": it says clx takes it only on its own page.
- A key Cloudflare has stopped taking fails with `invalid_global_key`; the page then points to the
  token.
- Rejected: storing the key to renew tokens later — a stored root credential is the first thing an
  attacker of clx.cx would take.
- An operation begun with a bootstrap token and resumed with a key cannot delete that token: it
  ends with the `bootstrap_not_deleted` warning, for the user to revoke it.

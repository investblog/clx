---
title: Cloudflare's new token screen — the link, the hints and a bootstrap token valid until tomorrow
type: decision
status: accepted
date: 2026-11-27
---

# 0049. Cloudflare's new token screen

**Context.** In November 2026 Cloudflare moved account settings into a dialog opened by *Settings*
at the foot of the sidebar (`docs/cloudflare-facts.md`, Tokens). It holds two lists of tokens:
*User settings → API credentials → API tokens* (user tokens, which clx does not take) and
*Account settings → Account API tokens* (the ones it does). A user who followed the old hint opened
the first. The token form has no expiry shorter than 7 days; *Custom* picks dates, and "today to
tomorrow" ends at 23:59 tomorrow, 24 to 48 hours away. clx warned about a bootstrap token valid for
more than 25 hours (§3 step 4), so almost every token made as asked was flagged. The account's home
page no longer shows the Account ID.

**Decision.**
- Every link to the account's tokens opens the new dialog:
  `dash.cloudflare.com/?to=/:account/settings/api-tokens`, and `/<id>/settings/api-tokens` for one
  account (the old address still answers, with the old page).
- The hints name *Settings → Account API tokens* under *Account settings*, say not to use the API
  tokens under *User settings*, and ask for *Custom, today to tomorrow* as the expiry. The Account
  ID hint points to the dashboard's address and a domain's Overview.
- The `bootstrap_long_lived` warning starts above 49 hours (`BOOTSTRAP_LONG_AFTER`): the longest
  "until tomorrow" plus an hour.

**Rejected.** Asking for "7 days", the shortest preset: a token that can make tokens for the whole
account would outlive its use by a week if clx failed to delete it. Dropping the warning: it still
catches "No expiration", the form's default.

**Consequences.** The app's connect form, `/agents` (and its generated `agents.md`, skill), the
Telegram bot's connect texts and `docs/spec.md` §3. A video walkthrough of the new screen follows
these texts.

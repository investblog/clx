---
title: AI agents in three bot categories — training crawlers, AI search, fetches on a person's request
type: decision
status: accepted
date: 2026-12-13
---

# 0051. AI agents apart

**Context.** One bot category, `ai_training`, held every AI agent the classifier knew. Feedback on
the launch post (11.12.2026) pointed out that it mixes two different visits. A crawler collects pages
for training. A fetcher such as ChatGPT-User opens one page because a person asked an assistant
about it. Searching the code turned up more:
- `PerplexityBot` and `Perplexity-User` were in `ai_training`, but Perplexity says the first indexes
  for its search and is "not used to crawl content for AI foundation models", and the second fetches
  on a user's request.
- `ChatGPT-User` was not named. It fell into `other` only because its string ends in
  `+https://openai.com/bot`.
- `Claude-User`, `Claude-SearchBot` and `OAI-SearchBot` were not named. Anthropic publishes the names
  but no full User-Agent. Strings seen in the wild (a third-party listing, 13.12) end either in
  `+claude-user@anthropic.com`, which no signature matched (counted as a person), or in
  `+claudebot@anthropic.com`, which `ClaudeBot` took as a training crawler.

**Decision.**
- **Three categories for AI agents**, as the vendors describe their own bots (their pages read on
  13.12.2026: OpenAI, Anthropic, Perplexity, Meta, Mistral, Google, DuckDuckGo):
  - `ai_user`, a fetch on a person's request: ChatGPT-User, Claude-User, Perplexity-User,
    MistralAI-User, meta-externalfetcher, Google-Agent, Google-GeminiNotebook (Google-NotebookLM,
    its former name);
  - `ai_search`, indexing for an AI's search answers: OAI-SearchBot, Claude-SearchBot, PerplexityBot,
    MistralAI-Index, meta-webindexer, DuckAssistBot (DuckDuckGo says "not used to train", not that
    a user starts it);
  - `ai_training` keeps its name and the rest, MistralAI-Training added. GoogleOther stays: Google
    calls it a generic crawler. Google-Extended and Applebot-Extended are robots.txt tokens never
    sent as a User-Agent; they stay, harmless.
- **The new two are matched first**, before `search` and `ai_training`. The first match wins, and an
  agent's string can end in the training crawler's contact. A test holds both Claude strings.
- **Order in the list** (`BOT_CATEGORIES`, the editor's and the API's order): `search`,
  `ai_training`, `ai_search`, `ai_user`, then the others as before.
- **Link rules.** A rule naming `ai_search` or `ai_user` is `409 update_required` until the account's
  bundle is the release that tells them apart (`AI_BOTS_SINCE = 13` in `edge/released.json`).
  Unlike ADR 0041's case there is nothing to send everyone to: an older worker that knows `bots`
  never returns these categories, so a rule naming only them misses. The check tells the user why,
  instead of a rule that silently never fires. "Any bot" in the editor is the full list, so on an
  older worker it asks for the update too. The check is at saving. A worker taken back by hand in
  the Cloudflare dashboard still classifies by its own signatures, so a saved rule matches the bots
  as that release counts them. For example, `["ai_training", "ai_user"]` on release 12 takes
  PerplexityBot, which release 13 counts as `ai_search`.
- **Saved rules are not migrated.** On 13.12.2026 the live `links` table held one rule with `bots`,
  `["search"]`, which the change leaves alone. A full list saved before the release (seven
  categories) would stop meaning "any bot". There is none.

**Consequences.**
- A link's views drop where an assistant's fetch was counted as a person (the `claude-user@` string);
  those hits move to the bots, under `ai_user`. Perplexity's hits move from `ai_training` to
  `ai_search` and `ai_user`, and ChatGPT-User's from `other` to `ai_user`. Hours already counted keep
  their old category.
- A site's report changes little. A bot reaches it only by running the snippet, which these fetchers
  mostly do not (Google, for one, does not promise that Google-Agent runs no script). A link, served
  by the worker itself, counts them from the request alone.
- The API's and MCP's enum of `bots` grows by two values; a client that checks it strictly must
  accept them.
- A User-Agent can be forged. These categories are as reliable as the rest of the classifier: a
  convenience for counting and rules, not a proof of who asked.

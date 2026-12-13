import { describe, expect, it } from 'vitest';
import { botCategory, browserOf, osOf } from '../edge/bots';

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

describe('bots', () => {
  it('sorts bots into categories, headless browsers included', () => {
    expect(botCategory('Mozilla/5.0 (compatible; Googlebot/2.1)')).toBe('search');
    expect(botCategory('Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2)')).toBe('ai_training');
    expect(botCategory(CHROME.replace('Chrome', 'HeadlessChrome'))).toBe('headless');
    expect(botCategory('curl/8.5.0')).toBe('other');
  });

  // The strings as the vendors publish them (checked 13.12.2026, ADR 0051); Anthropic publishes only
  // the names, so its strings are as seen in the wild — two end in the training crawler's contact.
  it('tells AI agents on a person’s request and AI search indexers from training crawlers', () => {
    const WEBKIT = 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko';
    const user = [
      `${WEBKIT}); compatible; ChatGPT-User/1.0; +https://openai.com/bot`,
      `${WEBKIT}; compatible; Claude-User/1.0; +claude-user@anthropic.com)`,
      `${WEBKIT}; compatible; Claude-User/1.0; +claudebot@anthropic.com)`,
      'Mozilla/5.0 (compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)',
      `${WEBKIT}; compatible; MistralAI-User/1.0; +https://docs.mistral.ai/robots)`,
      'meta-externalfetcher/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/web-crawlers)',
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36 (compatible; Google-Agent; +https://developers.google.com/crawling/docs/crawlers-fetchers/google-agent)',
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36 (compatible; Google-GeminiNotebook; +https://developers.google.com/crawling/docs/crawlers-fetchers/google-gemininotebook)',
    ];
    const search = [
      `${WEBKIT}); compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot`,
      `${WEBKIT}; compatible; Claude-SearchBot/1.0; +searchbot@anthropic.com)`,
      `${WEBKIT}; compatible; Claude-SearchBot/1.0; +claudebot@anthropic.com)`,
      'Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)',
      `${WEBKIT}; compatible; MistralAI-Index/1.0; +https://docs.mistral.ai/robots)`,
      'meta-webindexer/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/web-crawlers)',
      'DuckAssistBot/1.2; (+http://duckduckgo.com/duckassistbot.html)',
    ];
    const training = [
      `${WEBKIT}); compatible; GPTBot/1.4; +https://openai.com/gptbot`,
      `${WEBKIT}; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)`,
      `${WEBKIT}; compatible; MistralAI-Training/1.0; +https://docs.mistral.ai/robots)`,
      'meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/web-crawlers)',
    ];
    for (const ua of user) expect(botCategory(ua), ua).toBe('ai_user');
    for (const ua of search) expect(botCategory(ua), ua).toBe('ai_search');
    for (const ua of training) expect(botCategory(ua), ua).toBe('ai_training');
    // Gemini's notebook under its former name, and any case.
    expect(botCategory('Mozilla/5.0 (compatible; Google-NotebookLM; +https://developers.google.com/crawling)')).toBe('ai_user');
    expect(botCategory('mozilla/5.0 applewebkit/537.36 (khtml, like gecko; compatible; claude-searchbot/1.0; +searchbot@anthropic.com)')).toBe('ai_search');
    expect(botCategory('Mozilla/5.0 (compatible; CHATGPT-USER/1.0)')).toBe('ai_user');
    // Not an AI agent for all its Google: the search crawler stays one.
    expect(botCategory('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')).toBe('search');
  });
});

describe('families', () => {
  it('reads Edge, iOS, Android correctly and passes ordinary browsers', () => {
    expect(browserOf(CHROME.replace('Safari/537.36', 'Safari/537.36 Edg/140.0'))).toBe('edge');
    expect(osOf(IPHONE)).toBe('ios');
    expect(osOf('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/140 Mobile Safari/537.36')).toBe('android');
    expect(botCategory(CHROME)).toBeNull();
    expect(botCategory(IPHONE)).toBeNull();
    expect(botCategory('')).toBe('other');
  });
});

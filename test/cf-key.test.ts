// What the cabinet reads as a Global API Key in the token field (ui/cf-key.ts, ADR 0052).
import { describe, expect, it } from 'vitest';
import { looksLikeGlobalKey } from '../ui/cf-key';

describe('looksLikeGlobalKey', () => {
  it('takes both shapes of a key', () => {
    expect(looksLikeGlobalKey(`cfk_${'Ab9_-'.repeat(8)}`)).toBe(true);
    for (const n of [37, 40, 45]) expect(looksLikeGlobalKey('a1'.repeat(23).slice(0, n)), String(n)).toBe(true);
  });

  it('leaves tokens and anything else to the token path', () => {
    for (const s of [`cfat_${'x'.repeat(40)}`, `cfut_${'x'.repeat(40)}`, 'Ab'.repeat(20), 'a1'.repeat(18), 'a1'.repeat(23), 'A1'.repeat(20), `cfk_${'x'.repeat(10)}`, ''])
      expect(looksLikeGlobalKey(s), s).toBe(false);
  });
});

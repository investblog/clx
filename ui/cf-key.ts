/**
 * A Global API Key pasted where a bootstrap token goes (ADR 0052): `cfk_…` since 2026, before that
 * 37–45 lowercase hex. Neither is a token's shape (`cfat_`/`cfut_`, or 40 mixed-case characters).
 * 40 hex could be an old token by chance, at odds below one in 10¹⁸: it reads as a key.
 */
export const looksLikeGlobalKey = (s: string): boolean => /^cfk_[A-Za-z0-9_-]{30,80}$/u.test(s) || /^[0-9a-f]{37,45}$/u.test(s);

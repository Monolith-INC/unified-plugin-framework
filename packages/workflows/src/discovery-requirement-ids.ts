export type RequirementProjection = { readonly ok: true; readonly content: string; readonly ids: readonly string[] }
  | { readonly ok: false; readonly reason: 'invalid-id' | 'unknown-id' | 'duplicate-id' | 'missing-id' };

/** Replace only leading requirement ID tokens, preserving the remaining source bytes. */
export const projectDiscoveryRequirementIds = (source: string, expected: readonly string[]): RequirementProjection => {
  const valid = (id: string): boolean => /^[A-Z][A-Z0-9-]*-[A-Z]+[0-9]+$/u.test(id);
  const ids = [...source.matchAll(/^[ \t]*(?:[-*][ \t]+)?([A-Z][A-Z0-9-]*-[A-Z0-9-]*[0-9]+)(?=:)/gmu)].map((match) => match[1] ?? '');
  if (expected.length === 0 || expected.some((id) => !valid(id)) || new Set(expected).size !== expected.length)
    return { ok: false, reason: 'invalid-id' };
  if (ids.some((id) => !expected.includes(id))) return { ok: false, reason: 'unknown-id' };
  if (new Set(ids).size !== ids.length) return { ok: false, reason: 'duplicate-id' };
  if (ids.length !== expected.length) return { ok: false, reason: 'missing-id' };
  return { ok: true, ids, content: source.replace(/^([ \t]*(?:[-*][ \t]+)?)([A-Z][A-Z0-9-]*-[A-Z]+[0-9]+)(?=:)/gmu,
    (_match, prefix: string, id: string) => `${prefix}${id.replace(/([A-Z])([0-9]+)$/u, '$1-$2')}`) };
};

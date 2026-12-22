/** Definitions are opaque exact representations supplied by the host reader. */
export interface RegistrationIdentity {
  readonly host: string;
  readonly layer: string;
  readonly kind: 'hook' | 'mcp';
  readonly name: string;
  readonly format: string;
}
export interface Provenance {
  readonly owner: 'upf' | 'owner';
  readonly definition: string;
  readonly receipt: boolean;
}
export interface Registration {
  readonly identity: RegistrationIdentity;
  readonly definition: string;
  /** Observations must already be scoped to this exact identity. */
  readonly provenance: readonly Provenance[];
}
export type Decision = 'upf' | 'owner' | 'modified' | 'uncertain';
export interface DecisionReport {
  readonly index: number;
  readonly decision: Decision;
  readonly reason: 'verified' | 'changed-definition' | 'missing-provenance' | 'conflicting-provenance';
}
export interface InventoryReport {
  readonly registrations: readonly DecisionReport[];
  readonly missingExpectedIndexes: readonly number[];
  readonly duplicateIndexes: readonly (readonly number[])[];
  readonly competingHookFormatIndexes: readonly (readonly number[])[];
}
const sameIdentity = (a: RegistrationIdentity, b: RegistrationIdentity): boolean =>
  a.host === b.host && a.layer === b.layer && a.kind === b.kind && a.name === b.name && a.format === b.format;
const sameHookLayer = (a: RegistrationIdentity, b: RegistrationIdentity): boolean =>
  a.kind === 'hook' && b.kind === 'hook' && a.host === b.host && a.layer === b.layer;
const classify = (registration: Registration, index: number): DecisionReport => {
  const evidence = registration.provenance;
  const distinct = evidence.filter((item, i) => evidence.findIndex((other) => other.owner === item.owner && other.definition === item.definition) === i);
  switch (distinct.length) {
    case 0: return { index, decision: 'uncertain', reason: 'missing-provenance' };
    case 1: return !evidence.some((item) => item.receipt)
      ? { index, decision: 'uncertain', reason: 'missing-provenance' }
      : distinct[0]!.definition === registration.definition
      ? { index, decision: distinct[0]!.owner, reason: 'verified' }
      : { index, decision: 'modified', reason: 'changed-definition' };
    default: return { index, decision: 'uncertain', reason: 'conflicting-provenance' };
  }
};
const groups = (items: readonly Registration[], matches: (a: Registration, b: Registration) => boolean): readonly (readonly number[])[] =>
  items.map((item, index) => items.map((other, i) => matches(item, other) ? i : -1).filter((i) => i >= 0))
    .filter((group, index) => group.length > 1 && group[0] === index);
const duplicate = (a: Registration, b: Registration): boolean =>
  a.identity.host === b.identity.host && a.identity.layer === b.identity.layer && a.identity.kind === b.identity.kind && a.identity.name === b.identity.name &&
  (a.identity.kind === 'mcp' || a.definition === b.definition);
export const inventoryRegistrations = (registrations: readonly Registration[], expected: readonly RegistrationIdentity[]): InventoryReport => ({
  registrations: registrations.map(classify),
  missingExpectedIndexes: expected.map((identity, index) => registrations.some((item) => sameIdentity(item.identity, identity)) ? -1 : index).filter((index) => index >= 0),
  duplicateIndexes: groups(registrations, duplicate),
  competingHookFormatIndexes: groups(registrations, (a, b) => sameHookLayer(a.identity, b.identity)).filter((group) => new Set(group.map((index) => registrations[index]!.identity.format)).size > 1),
});

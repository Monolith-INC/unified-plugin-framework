import { brainstormingDiscoveryAdapter, DISCOVERY_OPERATIONS, discoveryLayerKey, requiredDiscoveryChecks, type DiscoveryOperation } from './discovery.js';

interface SkillSelection { readonly mode: DiscoveryOperation; readonly selected: readonly string[] }
interface ReviewMaterial { readonly revision?: string; readonly material?: string; readonly companions?: Readonly<Record<string, string>> }
interface SkillObservation extends ReviewMaterial {
  readonly step: string;
  readonly evidence: string;
  readonly sessionRecord?: string;
}
export type SkillEvidence = SkillObservation & (
  | { readonly status: 'completed' }
  | { readonly status: 'failed'; readonly recovery: string }
);
export interface ReviewStage extends ReviewMaterial { readonly step: string; readonly checkerVersion: string; readonly scope: string; readonly sources: readonly string[]; readonly claims: readonly { readonly claim: string; readonly source: string; readonly assessment: 'supported' | 'contradicted' | 'unknown-freshness' | 'unverified' }[]; readonly companions: Readonly<Record<string, string>>; readonly evidence: string }
export interface DiscoveryWork extends SkillSelection { readonly results: readonly SkillEvidence[]; readonly reviews?: readonly ReviewStage[] }
export type WorkEvent = ({ readonly kind: 'select-skills' } & SkillSelection) | ({ readonly kind: 'skill-result' } & SkillEvidence) | ({ readonly kind: 'stage-review' } & ReviewStage);
type Change = { readonly ok: true; readonly work: DiscoveryWork } | { readonly ok: false; readonly instruction: string };

const record = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null;
const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const optionalKeys = new Set(brainstormingDiscoveryAdapter.catalog.map(discoveryLayerKey));
export const isSelection = (value: unknown): value is SkillSelection => record(value)
  && DISCOVERY_OPERATIONS.some((mode) => mode === value.mode) && Array.isArray(value.selected)
  && value.selected.every((key: unknown) => nonempty(key) && optionalKeys.has(key))
  && new Set(value.selected).size === value.selected.length;
const writtenStep = (step: string): boolean =>
  step.startsWith('bmad-review:') || ['bmad-spec', 'bmad-product-brief', 'bmad-prd'].includes(step);
export const isSkillEvidence = (value: unknown): value is SkillEvidence => record(value)
  && nonempty(value.step) && nonempty(value.evidence)
  && (writtenStep(value.step) ? nonempty(value.revision) && nonempty(value.material)
    : value.revision === undefined && value.material === undefined)
  && (value.sessionRecord === undefined || nonempty(value.sessionRecord))
  && (value.status === 'failed' && nonempty(value.recovery)
    || value.status === 'completed' && value.recovery === undefined
      && (value.step !== 'bmad-forge-idea' || nonempty(value.sessionRecord)));
const isReviewStage = (value: unknown): value is ReviewStage => record(value) && nonempty(value.step) && nonempty(value.revision)
  && nonempty(value.material) && nonempty(value.checkerVersion) && nonempty(value.scope) && nonempty(value.evidence)
  && Array.isArray(value.sources) && value.sources.length > 0 && value.sources.every(nonempty)
  && Array.isArray(value.claims) && value.claims.length > 0 && value.claims.every((claim: unknown) => record(claim) && nonempty(claim.claim)
    && nonempty(claim.source) && (value.sources as readonly string[]).includes(claim.source) && nonempty(claim.assessment)
    && ['supported', 'contradicted', 'unknown-freshness', 'unverified'].includes(claim.assessment))
  && record(value.companions) && Object.values(value.companions).every(nonempty);
export const isDiscoveryWork = (value: unknown): value is DiscoveryWork => record(value) && isSelection(value)
  && Array.isArray(value.results) && value.results.every(isSkillEvidence)
  && (value.reviews === undefined || Array.isArray(value.reviews) && value.reviews.every(isReviewStage));

const stepsFor = (key: string): readonly string[] => key.startsWith('bmad-review:')
  ? key.slice('bmad-review:'.length).split('+').map((lens) => `bmad-review:${lens}`) : [key];
const checks = (work: DiscoveryWork): readonly (readonly string[])[] =>
  [...requiredDiscoveryChecks(work.mode), ...work.selected.map((key) => [key])]
    .flatMap((alternatives) => alternatives.length === 1
      ? alternatives.flatMap(stepsFor).map((key) => [key]) : [alternatives]);
const requiredRecovery = (step: string): string =>
  `Run ${step} and record its result. If it cannot run, report the failed step and follow its installed recovery instructions.`;

export const invalidateWrittenResults = (work: DiscoveryWork): DiscoveryWork => work;

const sameCompanions = (left: Readonly<Record<string, string>> = {}, right: Readonly<Record<string, string>> = {}): boolean =>
  Object.keys(left).length === Object.keys(right).length && Object.entries(left).every(([key, value]) => right[key] === value);

const matchesMaterial = (result: SkillEvidence, current: ReviewMaterial): boolean =>
  writtenStep(result.step) ? current.revision !== undefined && current.material !== undefined
    && result.revision === current.revision && result.material === current.material && sameCompanions(result.companions, current.companions)
    : result.revision === undefined && result.material === undefined;

/** The host runs each skill. A selection, an unread result, or a result for an old design cannot complete it. */
export const missingDiscoveryWork = (work: DiscoveryWork | undefined, current: ReviewMaterial = {}): string | undefined => {
  if (work === undefined) return 'Restore the discovery mode and optional skill choices with select-skills.';
  const matches = (alternatives: readonly string[], result: SkillEvidence): boolean =>
    alternatives.includes(result.step) && matchesMaterial(result, current);
  const latest = work.results.filter((result, index) => !work.results.slice(index + 1).some((later) => later.step === result.step && matchesMaterial(later, current)));
  // A staged design is the actual output of brainstorming; its bytes are verified at the runtime boundary.
  const hasDesign = nonempty(current.revision) && nonempty(current.material);
  const missing = checks(work).find((alternatives) => alternatives.some((key) => !writtenStep(key) || current.revision !== undefined)
    && !(hasDesign && alternatives.includes('brainstorming'))
    && !latest.some((result) => result.status === 'completed' && matches(alternatives, result)));
  return missing === undefined ? undefined
    : latest.flatMap((result) => result.status === 'failed' && matches(missing, result) ? [result.recovery] : [])[0]
      ?? requiredRecovery(missing.join(' or '));
};
export const recordDiscoveryWork = (work: DiscoveryWork | undefined, event: WorkEvent, current: ReviewMaterial): Change => {
  switch (event.kind) {
    case 'select-skills': return work === undefined && isSelection(event)
      ? { ok: true, work: { mode: event.mode, selected: event.selected, results: [] } }
      : { ok: false, instruction: 'Restore the recorded selection for this discovery session.' };
    case 'stage-review': {
      const { kind: _event, ...review } = event;
      const valid = work !== undefined && event.step.startsWith('bmad-review:') && checks(work).some((items) => items.includes(event.step))
        && nonempty(event.revision) && nonempty(event.material) && event.revision === current.revision && event.material === current.material
        && nonempty(event.checkerVersion) && nonempty(event.scope) && nonempty(event.evidence)
        && Array.isArray(event.sources) && event.sources.length > 0 && event.sources.every(nonempty)
        && Array.isArray(event.claims) && event.claims.length > 0 && event.claims.every((claim) => record(claim)
          && nonempty(claim.claim) && nonempty(claim.source) && event.sources.includes(claim.source)
          && nonempty(claim.assessment) && ['supported', 'contradicted', 'unknown-freshness', 'unverified'].includes(claim.assessment))
        && record(event.companions) && Object.values(event.companions).every(nonempty)
        && Object.keys(event.companions).length === Object.keys(current.companions ?? {}).length
        && Object.entries(event.companions).every(([key, digest]) => current.companions?.[key] === digest);
      return valid && work !== undefined ? { ok: true, work: { ...work, reviews: [...(work.reviews ?? []), structuredClone(review)] } }
        : { ok: false, instruction: 'Stage the complete review with its exact revision, sources, assessments and companion digests.' };
    }
    case 'skill-result': {
      const { kind: _event, ...observation } = event;
      const result = writtenStep(observation.step) && current.companions !== undefined ? { ...observation, companions: structuredClone(current.companions) } : observation;
      return work !== undefined && checks(work).some((alternatives) => alternatives.includes(result.step)) && isSkillEvidence(result)
        && matchesMaterial(result, current)
        && (!result.step.startsWith('bmad-review:') || result.status === 'failed' || work.reviews?.some((review) => review.step === result.step
          && isReviewStage(review) && review.revision === result.revision && review.material === result.material && review.evidence === result.evidence && sameCompanions(review.companions, current.companions)
          && review.claims.every((claim) => claim.assessment === 'supported')))
        ? { ok: true, work: { ...work, results: [...work.results, structuredClone(result)] } }
        : { ok: false, instruction: requiredRecovery(result.step) };
    }
  }
};

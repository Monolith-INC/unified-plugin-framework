import { ok, object, text, flatMap, parseSettings, nodeProjectIO, trackerCapabilities, operate, type Result } from '@agent-plugins/project';
import { nativeImplementationSkillPath, type DiscoveryDelivery } from '@agent-plugins/workflows';
import { advanceDelivery, deliveryFailure, isDeliveryCheckpoint, type DeliveryFailureCode, nativeDeliveryState, sameDeliveryScope, stageOrder, type DeliveryState } from './delivery-state.js';
import { readDeliverySession, readDeliveryReceipt, readLocalApproval, verifiedRequirements, publicationTrackerScope, saveDiscovery, type OpenSession, type PublicationRef } from './question-session.js';
import { discoveryState } from './question-command.js';
import { callNativeWorkflow } from './native-workflow-client.js';
import { nativeStoryContinuation } from './native-agile-delivery.js';
import { nativePlanningHandoff } from './backlog-refinement.js';
import { command } from './tooling-process.js';
import { NATIVE_CODEX_RELEASE } from './native-codex-pin.js';

const failure = (error: { readonly code: string; readonly message: string; readonly recovery: string; readonly details?: unknown }, state?: DeliveryState): DiscoveryDelivery =>
  ({ message: { kind: 'failure', code: error.code, reason: error.message, instruction: error.recovery, ...(state === undefined ? {} : { state }), ...(error.details === undefined ? {} : { details: error.details }) } });
const stateOf = (opened: OpenSession) => opened.record.state.phase === 'paused' ? opened.record.state.previous : opened.record.state;
const refOf = (opened: OpenSession) => opened.record.entry?.ref ?? stateOf(opened).session;
const selectStory = (marker: PublicationRef): string | undefined => marker.planning?.refinement?.story ?? marker.selectedStory ?? (marker.stories?.length === 1 ? marker.stories[0] : undefined);
const scopeMatches = async (root: string, marker: PublicationRef): Promise<boolean> => {
  const configured = flatMap(await nodeProjectIO(root).readSettings(), parseSettings);
  return configured.ok && (publicationTrackerScope(marker) === undefined
    ? trackerCapabilities(configured.value.tracker.adapter).directPublication === true
    : trackerCapabilities(configured.value.tracker.adapter).checkpointScope?.(configured.value.tracker) === publicationTrackerScope(marker));
};
const briefing = (opened: OpenSession): DeliveryState => ({ stage: 'discovery', owner: 'upf', ref: refOf(opened),
  sourceRevision: stateOf(opened).revision ?? `session:${stateOf(opened).session}:${stateOf(opened).occurrence}`, next: 'discovery-next', expectedOutput: 'Approved design' });
const backlog = (opened: OpenSession, revision: string): DeliveryState => ({ stage: 'backlog-refinement', owner: 'agile-backlog-toolkit', ref: refOf(opened), sourceRevision: revision,
  next: opened.record.publication === undefined && opened.record.draftTree === undefined ? 'refine-backlog' : 'resume-native-agile', expectedOutput: 'Refined work items',
  ...(opened.record.requirements === undefined ? {} : { artifactPath: opened.record.requirements.path }) });
const blocker = (code: DeliveryFailureCode, reason: string) => deliveryFailure(code, reason, 'Restore the same approved source and native work-item evidence; do not recreate work.');
const planningState = async (root: string, marker: PublicationRef, observed: DeliveryState): Promise<Result<DeliveryState>> => {
  const refinement = marker.planning?.refinement;
  if (refinement?.tasks === undefined || observed.nativeRef !== refinement.story) return ok(observed);
  const rows = await operate(nodeProjectIO(root), { operation: 'list_artifacts', ref: refinement.story })();
  const value = rows.ok && rows.value.status === 'completed' ? rows.value.value : undefined;
  if (!object(value) || value.hasMore !== false || !Array.isArray(value.items)) return blocker('native-plan-unverified', 'The native plan references could not be verified.');
  const assessment = await callNativeWorkflow(root, 'tracker_assess_story_planning', { ref: refinement.story });
  if (!assessment.ok) return assessment;
  const handoff = nativePlanningHandoff({ message: {} }, refinement, value.items, assessment.value).message.workflow;
  if (!object(handoff) || !text(handoff.next) || !text(handoff.planRevision)) return blocker('native-plan-unverified', 'The native plan handoff was not verified.');
  return ok({ ...observed, stage: handoff.step === 'implementation' ? 'implementation' : 'implementation-planning', expectedOutput: handoff.step === 'implementation' ? 'Implemented Story and verification evidence' : 'Accepted native implementation plan', next: handoff.next, ...(handoff.step === 'implementation' && text(handoff.evidence) ? { evidence: handoff.evidence, authorization: 'readiness-and-start-required' } : { evidence: handoff.planRevision }) });
};
const nativeState = async (root: string, opened: OpenSession, marker: PublicationRef): Promise<Result<DeliveryState>> => {
  const story = selectStory(marker);
  if (story === undefined || !marker.stories?.includes(story)) return blocker('state-ambiguous', 'Choose the same published Story before proceeding.');
  if (!await scopeMatches(root, marker)) return blocker('tracker-scope-changed', 'The original publication tracker could not be verified.');
  const head = await command('git', ['rev-parse', 'HEAD'], root, 5_000);
  if (!head.ok) return blocker('revision-unavailable', 'The current Git revision could not be verified.');
  const native = await callNativeWorkflow(root, 'tracker_resume_story', { ref: story, head: head.value.trim() });
  if (!native.ok) return native;
  const observed = nativeDeliveryState(native.value, story, marker.revision, head.value.trim());
  if (!observed.ok) return observed;
  const bound = { ...observed.value, ref: refOf(opened), publicationRevision: marker.digest };
  return bound.stage === 'implementation-planning' ? planningState(root, marker, bound) : ok(bound);
};
async function observedState(root: string, opened: OpenSession): Promise<Result<DeliveryState>> {
  const state = stateOf(opened);
  if (state.node !== 'complete') return ok(briefing(opened));
  const approved = readLocalApproval(root, opened.record);
  if (approved === undefined) return blocker('design-approval-stale', 'The approved design could not be verified.');
  const integrated = opened.record.nativeBacklog;
  if (integrated !== undefined) {
    const requirements = verifiedRequirements(root, opened.record);
    if (requirements?.revision !== integrated.sourceRevision) return blocker('publication-approval-stale','The native output belongs to a different source revision.');
    const handoff=await nativeStoryContinuation(root,integrated,requirements);
    if(!handoff.ok)return handoff;
    const details=handoff.value;
    if(!text(details.id))return ok({...backlog(opened,approved.revision),owner:'codex-workflows-plugin',next:'select-story',publicationRevision:integrated.approvalDigest});
    const bound={ref:refOf(opened),sourceRevision:approved.revision,nativeRef:details.id,publicationRevision:integrated.approvalDigest};
    const step=details.step;
    const stage=step==='implementation-planning'?'implementation-planning':step==='implementation-verified'||step==='reviewed'||step==='done'?'verification':'implementation';
    const scoped=details.next==='prepare-scoped-requirements'&&details.owner==='bmad-method';
    return ok({...bound,stage,owner:scoped?'bmad-method':step==='implementation-verified'?'monolithic-code-review-toolkit':'codex-workflows-plugin',
      next:text(details.next)?details.next:null,expectedOutput:scoped?'Story-scoped named requirements':stage==='implementation-planning'?'Accepted native implementation plan':stage==='implementation'?'Implemented Story and verification evidence':'Verified review and delivery evidence',
      ...(scoped?{artifactPath:requirements.path,evidence:requirements.revision}:{}),
      ...(text(details.evidence)?{evidence:details.evidence}:{}),...(text(details.authorization)?{authorization:details.authorization}:{})});
  }
  const marker = opened.record.publication;
  if (marker === undefined) return ok(verifiedRequirements(root, opened.record) === undefined
    ? { ...briefing(opened), owner:'bmad-method', next:'prepare-requirements', expectedOutput:'Finalized native requirements' } : backlog(opened, approved.revision));
  if (marker.revision !== approved.revision || marker.approval !== approved.approval.instance || marker.session !== approved.approval.session)
    return blocker('publication-approval-stale', 'The saved publication does not belong to the approved design.');
  return marker.planning?.refinement?.tasks === undefined ? ok(backlog(opened, approved.revision)) : nativeState(root, opened, marker);
}
function entryPoint(state: DeliveryState): string | undefined {
  if (state.next === 'next-state' || state.next === 'resume-native-agile' || state.next === 'select-story' || state.next === 'refine-backlog') return 'upf_discovery_entry';
  switch (state.owner) {
    case 'upf': return 'upf_discovery_entry';
    case 'bmad-method': return '.upf-tools/plugins/bmad-method/source/skills/bmad-prd/SKILL.md';
    case 'agile-backlog-toolkit': return state.next === null ? undefined : `.upf-tools/plugins/agile-backlog-toolkit/source/skills/${state.next}/SKILL.md`;
    case 'monolithic-code-review-toolkit': return state.next === 'review-story-preflight' || state.next === 'review-story-postflight'
      ? `.upf-tools/plugins/monolithic-code-review-toolkit/source/skills/${state.next}/SKILL.md` : undefined;
    case 'codex-workflows-plugin': return state.next === 'implement-work' ? nativeImplementationSkillPath(NATIVE_CODEX_RELEASE.version) : state.next === null ? undefined : `.upf-tools/native-codex-workflows/${NATIVE_CODEX_RELEASE.version}/skills/${state.next === 'plan-implementation' ? 'write-spec' : state.next === 'story-readiness' ? 'start-ticket' : state.next === 'delivery' ? 'resolve-ticket' : state.next}/SKILL.md`;
  }
}
const resultFor = (state: DeliveryState, receipt?: string, replayed?: boolean, session?: string): DiscoveryDelivery => ({ message: { kind: 'success', state, entryPoint: entryPoint(state), ...(session === undefined ? {} : { session, ...(['resume-native-agile','discovery-next','refine-backlog','select-story','prepare-scoped-requirements'].includes(state.next ?? '') ? { resume: { operation: 'next', session } } : {}) }), ...(receipt === undefined ? {} : { receipt }), ...(replayed === undefined ? {} : { replayed }) } });
// Compatibility for a pre-contract checkpoint incorrectly advanced solely on
// plan existence. New completion receipts carry the native Ready preview digest
// and authorization marker. Retain the old numbered record as history.
const prematurePlanning = (previous: DeliveryState, observed: DeliveryState): boolean =>
  sameDeliveryScope(previous, observed) && previous.stage === 'implementation'
  && previous.next === 'story-readiness' && previous.authorization === undefined
  && observed.stage === 'implementation-planning';

/** Fetch is non-mutating. Old snapshots recover from verified native facts without inventing a second tracker. */
export async function fetchState(root: string, session?: string, ref?: string): Promise<DiscoveryDelivery> {
  const opened = readDeliverySession(root, discoveryState, session, ref);
  if (!opened.ok) return failure(opened.error);
  const observed = await observedState(root, opened.value);
  if (!observed.ok) return failure(observed.error, opened.value.record.delivery?.state);
  const previous = opened.value.record.delivery;
  const sessionId = stateOf(opened.value).session;
  if (previous === undefined) return resultFor(observed.value, undefined, undefined, sessionId);
  switch (true) {
    case !sameDeliveryScope(previous.state, observed.value): return failure({code:'state-evidence-changed', message:'The current native evidence belongs to different work.', recovery:'Reconcile the original reference without recreating work.'}, previous.state);
    case prematurePlanning(previous.state, observed.value): return {message:{...resultFor(observed.value,undefined,undefined,sessionId).message,instruction:'The old checkpoint advanced before the native owner completed planning. Continue the same native planning and call next-state to reconcile the checkpoint.'}};
    case stageOrder(observed.value.stage) < stageOrder(previous.state.stage): return failure({code:'state-evidence-stale', message:'The native owner no longer confirms the saved stage.', recovery:'Restore or reconcile its evidence before continuing.'}, previous.state);
    case observed.value.stage === previous.state.stage: return resultFor(observed.value, isDeliveryCheckpoint({ state: observed.value, receipt: previous.receipt }) ? previous.receipt : undefined, undefined, sessionId);
    default: return { message: { ...resultFor(previous.state, previous.receipt, undefined, sessionId).message, nextAvailable: true, instruction: 'The native owner confirmed further progress. Call next-state to record the next boundary.' } };
  }
}
/** Advance only from verified native output. The immutable snapshot carries the state and receipt together. */
export async function nextState(root: string, session?: string, ref?: string, invocation?: string): Promise<DiscoveryDelivery> {
  const opened = readDeliverySession(root, discoveryState, session, ref);
  if (!opened.ok) return failure(opened.error);
  const previous = opened.value.record.delivery;
  const replay = invocation === undefined ? ok(undefined) : readDeliveryReceipt(opened.value, invocation, discoveryState);
  if (!replay.ok) return failure(replay.error, previous?.state);
  if (replay.value !== undefined) return resultFor(replay.value.state, replay.value.receipt, true, stateOf(opened.value).session);
  const observed = await observedState(root, opened.value);
  if (!observed.ok) return failure(observed.error, previous?.state);
  if (observed.value.stage === 'discovery') return failure({ code: 'transition-not-ready', message: observed.value.next === 'prepare-requirements' ? 'The requirements owner has not returned its finalized artifact.' : 'Discovery has not produced an approved design.', recovery: observed.value.next === 'prepare-requirements' ? 'Complete the native BMad requirements handoff, then retry next.' : 'Continue the existing Discovery event flow, then retry next.' }, observed.value);
  const advanced = previous!==undefined && prematurePlanning(previous.state,observed.value)
    ? advanceDelivery(undefined,observed.value,invocation) : advanceDelivery(previous, observed.value, invocation);
  if (!advanced.ok) return failure(advanced.error, previous?.state ?? observed.value);
  if (advanced.value === previous) return resultFor(previous.state, previous.receipt, true, stateOf(opened.value).session);
  const conflict = saveDiscovery(opened.value, { ...opened.value.record, delivery: advanced.value }, discoveryState);
  return conflict === undefined ? resultFor(advanced.value.state, advanced.value.receipt, false, stateOf(opened.value).session)
    : failure({ code: 'transition-conflict', message: 'The saved workflow changed while advancing.', recovery: 'Fetch the same state and retry; do not repeat native work.' }, previous?.state);
}

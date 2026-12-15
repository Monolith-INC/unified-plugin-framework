import { publicationTrackerScope } from "./question-session.js";
import { sha256 } from '@agent-plugins/compiler';
import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { isAbsolute, resolve, relative, sep } from 'node:path';
import { dispatchCodexClientMessage, dispatchCodexDiscovery, serveCodexDiscovery } from '@agent-plugins/adapter-codex';
import { hasTrackerActivity, knownTrackerAdapter, trackerCapabilities, flatMap, isArtifact, parseSettings, matchesDiscoveryReference, matchesDiscoveryTracker, nodeProjectIO, object, operate, parseJson, READY_CHECKPOINT_KIND, START_CHECKPOINT_KIND, text } from '@agent-plugins/project';
import type { DiscoveryDelivery, DiscoveryMessage, DiscoveryRuntime, QuestionCapabilities, QuestionRecoveryLookup } from '@agent-plugins/workflows';
import { checkpointDiscovery, checkpointPublishedStage, choosePublishedStory, discoveryChat, saveRecoveredPublication, verifiedPublicationRef, workflowFromContinuity } from './discovery-continuity.js';
import { verifyClosedDelivery } from './delivery-closeout.js';
import { draftPublication, recoverDraftPublication } from './draft-publication.js';
import { safePath } from './tooling-files.js';
import { command } from './tooling-process.js';
import { recoverStoryStart, recheckStoryReadyForStart } from './story-readiness.js';
import { continueEntry, entryRequest } from './discovery-entry.js';
import { hostDiscoveryReads } from './discovery-host-read.js';
import { isDiscoveryEntry } from './discovery-entry-state.js';
import { discoveryState, questionCapabilities, questionResponse, recordedRequest } from './question-command.js';
import { DESIGN_RECOVERY, discoveryRecovery, openDiscovery, readSavedDiscovery, savedDesign, type PublicationRef } from './question-session.js';

const scoped = (root: string, project: unknown): boolean => {
  if (!text(project) || !isAbsolute(project)) return false;
  try { return realpathSync(root) === realpathSync(project); }
  catch { return false; }
};

const deliver = (value: unknown): DiscoveryDelivery => {
  if (!object(value)) return { message: { kind: 'invalid-input' } };
  const state = discoveryState(value.state) ? value.state : undefined;
  const entry = isDiscoveryEntry(value.entry) ? value.entry : undefined;
  const decision = entry !== undefined && entry.step !== 'selected' ? entry.decision
    : state?.phase === 'waiting' && (value.kind === 'waiting' || value.kind === 'needs-input' || value.kind === 'needs-custom') ? state.pending : undefined;
  return { message: value, ...(state === undefined ? {} : { state }), ...(decision === undefined ? {} : { decision }) };
};

const reply = (root: string, session: string, message: DiscoveryMessage) => {
  if (message.state !== undefined && !discoveryState(message.state)) return { kind: 'invalid-input' };
  const saved = openDiscovery(root, discoveryState, session, message.state);
  if ('kind' in saved) return saved;
  const { state, entry } = saved.record;
  const response = questionResponse(message.response) ? message.response : undefined;
  const fallback = text(message.fallback) ? message.fallback : undefined;
  if (entry !== undefined && entry.step !== 'selected') {
    return response !== undefined ? continueEntry(root, session, { response })
      : fallback !== undefined ? continueEntry(root, session, { fallback }) : continueEntry(root, session);
  }
  if (state.phase !== 'waiting' || (response?.instance ?? fallback) !== state.pending.instance) return { kind: 'ignored', state };
  const event = response === undefined ? { kind: 'recover-input', instance: fallback, reply: message.reply !== false }
    : { kind: 'answer', response, ...(state.revision === undefined ? {} : { revision: state.revision }) };
  return recordedRequest(root, { session, state, event });
};

const deliveryArtifacts = async (io: ReturnType<typeof nodeProjectIO>, ref: string) => {
  const listed = await operate(io, { operation: 'list_artifacts', ref })();
  return listed.ok && listed.value.status === 'completed' && object(listed.value.value) &&
    Array.isArray(listed.value.value.items) && listed.value.value.hasMore === false ? listed.value.value.items.filter(isArtifact) : null;
};
const savedEvidence = (artifacts: NonNullable<Awaited<ReturnType<typeof deliveryArtifacts>>>, kind: string, ref: string) => {
  const artifact = artifacts.filter((entry) => entry.kind === kind).at(-1);
  if (artifact === undefined || artifact.revision !== `sha256:${sha256(artifact.content)}`) return null;
  const data = parseJson(artifact.content);
  return data.ok && object(data.value) && data.value.id === ref ? { proof: artifact.revision, data: data.value } : null;
};

const resumePublished = async (root: string, original: DiscoveryDelivery, marker: PublicationRef) => {
  const recovery = (instruction: string): DiscoveryDelivery => ({ ...original, message: { kind: 'recovery', state: original.state, instruction } });
  const ids = marker.stories ?? [];
  const runtime = nodeProjectIO(root);
  const raw = await runtime.readSettings();
  const settings = flatMap(raw,parseSettings);
  if (!settings.ok || (publicationTrackerScope(marker) === undefined
    ? trackerCapabilities(settings.value.tracker.adapter).directPublication !== true
    : trackerCapabilities(settings.value.tracker.adapter).checkpointScope?.(settings.value.tracker) !== publicationTrackerScope(marker)))
    return recovery('Restore the original publication tracker before reading or continuing these saved IDs.');
  const io = {...runtime,readSettings:async()=>raw};
  if (ids.length === 0) {
    const verified = await Promise.all((marker.scope ?? []).map(async ({ id, kind }) => {
      const item = await operate(io, { operation: 'get_work_item', ref: id })();
      return item.ok && item.value.status === 'completed' && object(item.value.value)
        && item.value.value.id === id && item.value.value.kind === kind ? { id, kind } : null;
    }));
    if (verified.length === 0 || verified.some((item) => item === null)) return recovery('The published scope could not be verified by its existing IDs. Do not publish again.');
    const [scope] = verified;
    return verified.length === 1 && scope !== null && scope !== undefined
      ? { ...original, message: { kind: 'ready', state: original.state,
        workflow: { step: 'published', next: 'track-decompose', id: scope.id, kind: scope.kind } } }
      : { ...original, message: { kind: 'waiting', state: original.state,
        workflow: { step: 'published', next: 'track-decompose', options: verified },
        instruction: 'Choose the existing scope to decompose. Do not publish it again.' } };
  }
  const ref = marker.selectedStory ?? (ids.length === 1 ? ids[0] : undefined);
  if (ref === undefined || !ids.includes(ref)) return { ...original, message: { kind: 'waiting', state: original.state,
    workflow: { step: 'published', next: 'select-published-story', options: ids },
    instruction: 'Select one of the published Stories with story on next. Do not publish again.' } };
  const found = await operate(io, { operation: 'get_work_item', ref })();
  if (!found.ok || found.value.status !== 'completed' || !object(found.value.value) || found.value.value.id !== ref ||
      found.value.value.kind !== 'user_story') return recovery('The published Story could not be verified by its existing ID. Reconcile the same item; do not publish or start again.');
  const item = found.value.value;
  const base = { kind: 'ready', state: original.state };
  switch (item.state) {
    case 'backlog': return { ...original, message: { ...base, workflow: { step: 'published', next: 'story-readiness', id: ref } } };
    case 'ready': {
      const artifacts = await deliveryArtifacts(io, ref);
      const evidence = artifacts?.filter((item) => item.kind === READY_CHECKPOINT_KIND).at(-1);
      return evidence === undefined || !(await recheckStoryReadyForStart(root, ref, evidence.revision)).ok ? recovery('Verify the Ready prerequisites for the same Story before requesting Start.')
        : { ...original, message: { ...base, workflow: { step: 'ready', next: 'start-ticket', id: ref,
          evidence: evidence.revision, authorization: 'implementation-start-required' } } };
    }
    case 'in_progress': {
      const artifacts = await deliveryArtifacts(io, ref);
      if (artifacts === null) return recovery('The current Story evidence could not be read. Reconcile it before repeating work.');
      const evidence=artifacts.filter((artifact)=>artifact.kind===READY_CHECKPOINT_KIND).at(-1);
      const start = artifacts.filter((artifact) => artifact.kind === START_CHECKPOINT_KIND && artifact.revision===evidence?.revision).at(-1);
      const receipt = start === undefined ? null : parseJson(start.content);
      if (start === undefined && hasTrackerActivity(artifacts,ref)) {
        const ready=evidence!==undefined && (await recheckStoryReadyForStart(root,ref,evidence.revision)).ok;
        return { ...original, message: { ...base, workflow: ready
          ? { step:'ready',next:'start-ticket',id:ref,evidence:evidence.revision,authorization:'implementation-start-required' }
          : { step:'published',next:'story-readiness',id:ref } } };
      }
      if (start === undefined || !receipt?.ok || !object(receipt.value) ||
          !(await recoverStoryStart(root, { id: ref, readyDigest: start.revision, branch: receipt.value.branch })).ok)
        return recovery('The active branch and the same Story’s Start receipt could not be verified. Do not start it again.');
      const verification = savedEvidence(artifacts, 'implementation-verification', ref);
      if (verification?.data.result !== 'passed') return { ...original, message: { ...base,
        workflow: { step: 'in-progress', next: 'implement-work', id: ref } } };
      const reviewed = savedEvidence(artifacts, 'requirements-review', ref);
      const head = await command('git', ['rev-parse', 'HEAD'], root, 5_000);
      if (!head.ok || verification.data.revision !== head.value.trim()) return recovery(
        'The verification belongs to a different revision. Reconcile the current branch before continuing the same Story.');
      if (reviewed?.data.revision !== verification.data.revision || reviewed?.data.verification !== verification.proof)
        return { ...original, message: { ...base, workflow: { step: 'implementation-verified',
          next: 'review-story-postflight', id: ref, evidence: verification.proof } } };
      return reviewed?.data.decision === 'accepted' ? { ...original, message: { ...base, workflow: {
        step: 'reviewed', next: 'delivery', id: ref, evidence: reviewed.proof, authorization: 'delivery-required' } } }
        : recovery('The current requirements review is not accepted. Address its findings on the same Story before delivery.');
    }
    case 'done': {
      const artifacts = await deliveryArtifacts(io, ref);
      const evidence = artifacts?.filter((artifact) => artifact.kind === 'upf-delivery-checkpoint').at(-1);
      return evidence === undefined || !await verifyClosedDelivery(root, ref, evidence)
        ? recovery('The tracker reports Done but delivery could not be verified. Do not repeat delivery.')
        : { ...original, message: { ...base, workflow: { step: 'done', id: ref, evidence: evidence.revision } } };
    }
    default: return recovery('Review the recorded item’s tracker state before proceeding.');
  }
};

const resumeValidatedDraft = async (root: string, original: DiscoveryDelivery, marker: PublicationRef | undefined) => {
  const handoff = original.message.handoff;
  if (!object(handoff) || !object(handoff.approval) || marker === undefined ||
      marker.session !== handoff.approval.session || marker.revision !== handoff.revision ||
      marker.approval !== handoff.approval.instance || !text(marker.proposal) || !text(marker.digest)) return original;
  const missingScope = marker.stories?.length === 0 && marker.scope === undefined;
  if (marker.stories !== undefined && !missingScope) return resumePublished(root, original, marker);
  const path = resolve(root, marker.proposal);
  const child = relative(root, path);
  const within = child !== '' && child !== '..' && !child.startsWith(`..${sep}`) && !isAbsolute(child);
  const file = within && await safePath(root, path) ? await readFile(path, 'utf8').catch(() => null) : null;
  const decoded = file === null ? null : parseJson(file);
  if (marker.pending === true && publicationTrackerScope(marker) !== undefined) return { ...original, message: { kind: 'ready', state: original.state,
    workflow: { step: 'publication-pending', next: 'publication-receipt', proposal: child, approvalDigest: marker.digest,
      instruction: 'Find and verify the tracker IDs from the existing publication attempt. Submit a receipt for the same draft refs. Never replay an uncertain create.' } } };
  if (marker.pending === true || missingScope) {
    const confirmed = await recoverDraftPublication(root, decoded?.ok ? decoded.value : null, marker.digest, marker.proof);
    const reconciled = confirmed?.ok ? saveRecoveredPublication(root, marker, confirmed.value) : undefined;
    return reconciled === undefined ? { ...original, message: { kind: 'recovery', state: original.state,
      instruction: 'Publication was approved and may be incomplete. Reconcile the original proposal and exact digest; do not request new approval or write new items.' } }
      : resumePublished(root, original, reconciled);
  }
  const preview = decoded?.ok ? await draftPublication(root, decoded.value) : null;
  if (!preview?.ok || !object(preview.value) || preview.value.approvalDigest !== marker.digest) {
    return { ...original, message: { kind: 'recovery', state: original.state,
      instruction: 'The recorded draft preview could not be verified. Reconcile the same proposal before requesting publication approval.' } };
  }
  return { ...original, message: { kind: 'ready', state: original.state,
    workflow: { step: 'drafts-validated', next: 'publication-approval', proposal: child, preview: preview.value } } };
};

const resolveRecordedDelivery = (root: string, result: DiscoveryDelivery, chat?: string, story?: unknown, read = true) => {
  const handoff = result.message.handoff;
  const session = object(handoff) && object(handoff.approval) ? handoff.approval.session : undefined;
  const marker = read && text(session) ? verifiedPublicationRef(root, session) : undefined;
  const verify = async (marker: PublicationRef | undefined) => {
    const recovered = await resumeValidatedDraft(root, result, marker);
    if (chat === undefined) return recovered;
    if (recovered === result) return checkpointDiscovery(root, chat, result);
    const current = marker === undefined ? undefined : verifiedPublicationRef(root, marker.session);
    if (current?.stories === undefined || !object(recovered.message.workflow) || !text(recovered.message.workflow.id)) return recovered;
    const savedStage = await checkpointPublishedStage(root, chat, current, recovered.message.workflow);
    return { ...recovered, message: { ...recovered.message, continuity: { status: savedStage ? 'saved' : 'not-saved' } } };
  };
  if (story !== undefined) {
    const selected = text(story) && marker !== undefined ? choosePublishedStory(root, marker, story) : undefined;
    return selected === undefined ? deliver(discoveryRecovery(result.state, 'Select an existing Story ID from the verified publication.')) : verify(selected);
  }
  return chat === undefined && marker === undefined ? result : verify(marker);
};

const mismatchedReference = (root: string, request: DiscoveryMessage, session: unknown): boolean|Promise<boolean> => {
  const entry = text(session) ? readSavedDiscovery(root, session, discoveryState)?.record.entry : undefined;
  if (entry === undefined) return text(request.ref);
  const provider=entry.source?.provider;
  if (!text(request.ref) && (provider===undefined || !knownTrackerAdapter(provider)
    || trackerCapabilities(provider).checkpointScope===undefined)) return false;
  return nodeProjectIO(root).readSettings().then(raw=>{
    const settings=flatMap(raw,parseSettings);
    if (!settings.ok) return true;
    return text(request.ref) ? !matchesDiscoveryReference(request.ref,entry,settings.value.tracker)
      : !matchesDiscoveryTracker(entry,settings.value.tracker);
  });
};
const guardReference = (mismatch:boolean|Promise<boolean>,onMatch:()=>ReturnType<DiscoveryRuntime["dispatch"]>,
  onMismatch:()=>ReturnType<DiscoveryRuntime["dispatch"]>):ReturnType<DiscoveryRuntime["dispatch"]> =>
  typeof mismatch==="boolean" ? mismatch ? onMismatch() : onMatch()
    : mismatch.then(rejected=>rejected ? onMismatch() : onMatch());
const referenceMismatch = () => deliver({
  ...discoveryRecovery(undefined, 'The saved Discovery checkpoint is not for this reference. Use fresh entry with the requested ref.'),
  reason: 'discovery-reference-mismatch',
});

const continueRecorded = (root: string, message: DiscoveryMessage, capabilities: QuestionCapabilities, chat?: string) => {
  const read = message.event === undefined || object(message.event) && message.event.kind === 'resume';
  const next = (request: DiscoveryMessage) => resolveRecordedDelivery(root, deliver(recordedRequest(root, request, capabilities)), chat, request.story, read);
  const restore = (session: string, request: DiscoveryMessage) => {
    const proceed = () => {
    const entry = read ? readSavedDiscovery(root, session, discoveryState)?.record.entry : undefined;
    return entry !== undefined && entry.step !== 'selected'
      ? Promise.resolve(entryRequest(root, { session }, capabilities)).then((value) => resolveRecordedDelivery(root, deliver(value), chat))
      : next(request);
    };
    return guardReference(mismatchedReference(root,message,session),proceed,referenceMismatch);
  };
  if (text(message.session)) return restore(message.session, message);
  if (message.state !== undefined || chat === undefined)
    return text(message.ref) ? referenceMismatch() : next(message);
  if (!read) return deliver(discoveryRecovery(undefined, 'Choose a saved Discovery session before submitting an event.'));
  return workflowFromContinuity(root, chat).then((saved) => {
    if (!text(saved?.session)) return deliver({
      ...discoveryRecovery(undefined, 'No Discovery checkpoint was recovered. For fresh work, use entry with the actual ref or idea title.'),
      reason: 'no-discovery-checkpoint',
    });
    return restore(saved.session, { session: saved.session, story: message.story, ...(message.event === undefined ? {} : { event: message.event }) });
  });
};

/** Connect a Discovery adapter to the project runtime. */
const projectRuntime = (root: string, hostChat?: string, useHostReads = false, python?: string): DiscoveryRuntime => {
 const hostReads = hostDiscoveryReads(root,python);
 const dispatch: DiscoveryRuntime['dispatch'] = (message, capabilities) => checkedDispatch(message,capabilities,false);
 const checkedDispatch = (message:DiscoveryMessage, capabilities:QuestionCapabilities, checked:boolean):ReturnType<DiscoveryRuntime['dispatch']> => {
    if (!scoped(root, message.project)) return deliver(discoveryRecovery(undefined, 'Use the Discovery adapter registered for the current project.'));
    const chat = discoveryChat(message.chat) ?? hostChat;
    if (useHostReads && message.hostRead !== undefined) return chat === undefined
      ? deliver(discoveryRecovery(undefined, 'Restore the original chat before continuing the tracker read.'))
      : hostReads.resume(message, chat, capabilities).then((value) => resolveRecordedDelivery(root, deliver(value), chat));
    if (!checked && text(message.session)) return guardReference(mismatchedReference(root,message,message.session),
      ()=>checkedDispatch({...message,ref:undefined},capabilities,true),referenceMismatch);
    if (text(message.session) && (message.response !== undefined || message.fallback !== undefined)) {
      const result = deliver(reply(root, message.session, message));
      return chat === undefined ? result : checkpointDiscovery(root, chat, result);
    }
    switch (message.operation) {
      case undefined:
      case 'entry': return Promise.resolve(useHostReads && text(message.ref) && message.session === undefined
        ? hostReads.start(message, chat, capabilities)
        : entryRequest(root, message, capabilities)).then((entry) => resolveRecordedDelivery(root, deliver(entry), chat));
      case 'next': return continueRecorded(root, message, capabilities, chat);
      case 'design': return deliver(text(message.path) ? savedDesign(root, message.path) ?? discoveryRecovery(undefined, DESIGN_RECOVERY)
        : discoveryRecovery(undefined, DESIGN_RECOVERY));
      default: return deliver({ kind: 'invalid-input' });
    }
  };
 return {dispatch}; };

export const serveEntryHost = (root: string, compatibility = false, lookup?: QuestionRecoveryLookup,
  transport?: Parameters<typeof serveCodexDiscovery>[2], python?: string) =>
  serveCodexDiscovery(projectRuntime(root, discoveryChat(process.env['CODEX_THREAD_ID']), !compatibility,python), root, transport, compatibility, lookup);
export const dispatchDiscoveryCommand = (root: string, operation: string, message: unknown) => object(message)
  ? (operation === 'route' ? dispatchCodexClientMessage : dispatchCodexDiscovery)(projectRuntime(root),
    { ...message, project: message.project ?? root, ...(operation === 'route' ? {} : { operation }) },
    // Compatibility callers may supply capabilities for offline workflow fixtures.
    operation === 'next' && object(message.event) && questionCapabilities(message.event.capabilities)
      ? message.event.capabilities : undefined)
  : deliver({ kind: 'invalid-input' });

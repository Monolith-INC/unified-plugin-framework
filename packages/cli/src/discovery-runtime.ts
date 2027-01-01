import { publicationTrackerScope } from "./question-session.js";
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { sha256 } from '@agent-plugins/compiler';
import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { isAbsolute, resolve, relative, sep } from 'node:path';
import { dispatchCodexClientMessage, dispatchCodexDiscovery, serveCodexDiscovery } from '@agent-plugins/adapter-codex';
import { knownTrackerAdapter, trackerCapabilities, flatMap, isArtifact, parseSettings, matchesDiscoveryReference, matchesDiscoveryTracker, nodeProjectIO, nativeLocalBinding, object, operate, parseJson, text, READY_CHECKPOINT_KIND, START_CHECKPOINT_KIND, DELIVERY_CHECKPOINT_KIND } from '@agent-plugins/project';
import { resumeNativePlanning, refinementEvent, resumeBacklogRefinement } from './backlog-refinement.js';
import { verifyDraftSource } from './discovery-draft-source.js';
import { AGILE_STAGE_HANDOFF, agileSkillPath, nativeAgileSkills, recordDecision, entryChoice, normalizeQuestionAnswer, type DiscoveryDelivery, type DiscoveryMessage, type DiscoveryRuntime, type QuestionCapabilities, type QuestionRecoveryLookup, type QuestionResponse } from '@agent-plugins/workflows';
import { checkpointDiscovery, checkpointPublishedStage, discoveryChat, savePlanningSelection, saveRecoveredProof, saveRecoveredPublication, verifiedPublicationRef, workflowFromContinuity } from './discovery-continuity.js';
import { compactPublicationPreview, draftPublication, recoverDraftPublication, restorePublicationProof, verifyNativePublication } from './draft-publication.js';
import { safePath } from './tooling-files.js';
import { command } from './tooling-process.js';
import { callNativeWorkflow } from './native-workflow-client.js';
import { discoveryProgress } from './discovery-progress.js';
import { fetchState, nextState } from './delivery-continuation.js';
import { nativeAgileStage } from "./native-agile-delivery.js";
import { continueEntry, entryRequest } from './discovery-entry.js';
import { hostDiscoveryReads } from './discovery-host-read.js';
import { isDiscoveryEntry } from './discovery-entry-state.js';
import { discoveryState, questionCapabilities, questionResponse, recordedRequest, presentNativeDesign, questionWording } from './question-command.js';
import { DESIGN_RECOVERY, discoveryRecovery, openDiscovery, publicationApprovalEvent, publicationConsent, readSavedDiscovery, savedDesign, type PublicationRef } from './question-session.js';

const scoped = (root: string, project: unknown): boolean => {
  if (!text(project) || !isAbsolute(project)) return false;
  try { return realpathSync(root) === realpathSync(project); }
  catch { return false; }
};

/** Recognize old receipt shapes only to offer reconciliation guidance, never as proof. */
export const legacyCheckpointGuidance = (state: string, ref: string, code: string, rows: unknown): string | undefined => {
  const kind = state === 'ready' && code === 'readiness_changed' ? READY_CHECKPOINT_KIND
    : state === 'in_progress' && code === 'start_unconfirmed' ? START_CHECKPOINT_KIND
    : state === 'done' && code === 'delivery_unconfirmed' ? DELIVERY_CHECKPOINT_KIND : undefined;
  if (kind === undefined || !Array.isArray(rows) || !rows.every(isArtifact)) return undefined;
  const matches = rows.filter((row) => row.kind === kind);
  if (matches.length !== 1) return undefined;
  const artifact = matches[0];
  if (artifact === undefined) return undefined;
  const decoded = parseJson(artifact.content);
  if (!decoded.ok || !object(decoded.value) || decoded.value.id !== ref) return undefined;
  const value = decoded.value;
  const legacy = state === 'ready' ? !('proposal' in value) && Array.isArray(value.files) && Array.isArray(value.coverage) && Array.isArray(value.artifacts)
    : state === 'in_progress' ? !('plan' in value) && text(value.branch) && value.readyRevision === artifact.revision
    : !('proposal' in value) && text(value.review) && text(value.verification) && text(value.reviewedSha) && text(value.landedSha) && text(value.destination) && text(value.baseSha);
  return legacy ? `This may be a UPF 0.14.8 ${state} receipt (${artifact.revision}). Preserve the original tracker, receipt, branch and evidence. Reconcile the same Story, receipt revision, tracker scope and ${state === 'done' ? 'GitHub delivery' : 'Ready and Start evidence'} with the workflow owner before continuing; do not recreate approval, repeat Start or infer delivery.` : undefined;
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
    : { kind: 'answer', response, ...(state.revision === undefined ? {} : { revision: state.revision }),
      ...(message.comments === undefined ? {} : { comments: message.comments }) };
  return recordedRequest(root, { session, state, event });
};

const isMatchingChildren = (items: readonly unknown[], expected: readonly string[]): boolean => {
  if (!items.every((item) => object(item) && text(item.id) && text(item.kind))) return false;
  const stories = items.flatMap((item) => object(item) && item.kind === 'user_story' && text(item.id) ? [item.id] : []);
  return stories.length === expected.length && new Set(stories).size === stories.length && stories.every((id) => expected.includes(id));
};

export const resumePublished = async (root: string, original: DiscoveryDelivery, marker: PublicationRef,
  capabilities: QuestionCapabilities, response?: QuestionResponse, requestedStory?: string, fallback?: string, previous?: PublicationRef, refinement?: unknown): Promise<DiscoveryDelivery> => {
  const recovery = (instruction: string, reason?: string): DiscoveryDelivery => ({ ...original,
    message: { kind: 'recovery', state: original.state, instruction, ...(reason === undefined ? {} : { reason }) } });
  const resumeOnly = 'Resume the same publication after recovery; do not publish or start again.';
  const ids = marker.stories ?? [];
  // The native owner resolves a historical UUID to the canonical Story and
  // verifies the original Start against the migration receipt. UPF only hands forward that result.
  const originalId=ids.length===1?ids[0]:undefined;
  if(originalId!==undefined&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(originalId)){
    const binding=await nativeLocalBinding(root);
    if(!binding.ok)return recovery(binding.error.message,binding.error.code);
    if(binding.value!==null){
      const head=await command('git',['rev-parse','HEAD'],root,5_000);
      const result=await callNativeWorkflow(root,'tracker_resume_story',{ref:originalId,head:head.ok?head.value.trim():null});
      if(!result.ok)return recovery(result.error.message,result.error.code);
      const value=result.value;
      const workflow=object(value)&&value.previousId===originalId&&text(value.id)&&text(value.migrationDigest)?discoveryProgress(value,value.id):null;
      return workflow===null?recovery('Native CWP could not verify the migrated Story; preserve the original receipt.')
        :{...original,message:{kind:'ready',state:original.state,workflow}};
    }
  }
  const runtime = nodeProjectIO(root);
  const raw = await runtime.readSettings();
  const settings = flatMap(raw,parseSettings);
  if (!settings.ok) return recovery(`${settings.error.message} ${settings.error.recovery} Keep the original publication tracker and scope. ${resumeOnly}`, settings.error.code);
  const remote = trackerCapabilities(settings.value.tracker.adapter).storage !== 'local';
  if (publicationTrackerScope(marker) === undefined
    ? trackerCapabilities(settings.value.tracker.adapter).directPublication !== true
    : trackerCapabilities(settings.value.tracker.adapter).checkpointScope?.(settings.value.tracker) !== publicationTrackerScope(marker))
    return recovery('Restore the original publication tracker before reading or continuing these saved IDs.');
  const io = {...runtime,readSettings:async()=>raw};
  const binding=remote?null:await nativeLocalBinding(root);
  if(binding!==null&&!binding.ok)return recovery(binding.error.message,binding.error.code);
  const nativeOwner=binding?.ok===true&&binding.value!==null;
  if (remote || marker.proof === undefined) {
    const path = resolve(root, marker.proposal);
    const child = relative(root, path);
    const within = child !== '' && child !== '..' && !child.startsWith(`..${sep}`) && !isAbsolute(child);
    const file = within && await safePath(root, path) ? await readFile(path, 'utf8').catch(() => null) : null;
    const proposal = file === null ? null : parseJson(file);
    if (!proposal?.ok || marker.published === undefined) return recovery('Restore the original proposal and reconcile the existing IDs before continuing. Do not create replacements.');
    const proof = await restorePublicationProof(root, proposal.value, marker.digest);
    if (proof === undefined || marker.proof !== undefined && !isDeepStrictEqual(marker.proof, proof))
      return recovery('The original publication proposal no longer matches its approved digest and evidence. Reconcile the existing IDs.');
    if (remote) {
      const verified = await verifyNativePublication(root, proposal.value, { approvalDigest: marker.digest, items: marker.published }, io);
      if (!verified.ok) return recovery(`${verified.error.message} ${verified.error.recovery} Restore the original tracker connection and reconcile the existing receipt.`, verified.error.code);
    }
    if (marker.proof === undefined) return resumePublished(root, original, { ...marker, proof }, capabilities, response, requestedStory, fallback, marker, refinement);
  }
  if (marker.proof === undefined || marker.published === undefined || marker.proof.length !== Object.keys(marker.published).length
    || new Set(Object.values(marker.published)).size !== marker.proof.length
    || new Set(marker.proof.map(({ ref }) => ref)).size !== marker.proof.length
    || marker.proof.some(({ ref }) => !Object.hasOwn(marker.published ?? {}, ref)))
    return recovery('The publication receipt lacks complete item evidence. Reconcile the existing publication before continuing.');
  const pages = async (operation: 'list_artifacts' | 'list_children', id: string, cursor?: string, seen: readonly string[] = []): Promise<readonly unknown[] | null> => {
    const reply = await operate(io, { operation, ref: id, ...(cursor === undefined ? {} : { cursor }) })();
    if (!reply.ok || reply.value.status !== 'completed' || !object(reply.value.value) || !Array.isArray(reply.value.value.items)) return null;
    const page = reply.value.value;
    const items = page.items as readonly unknown[];
    if (page.hasMore === false) return items.length <= 1000 ? items : null;
    if (page.hasMore !== true || !text(page.cursor) || seen.includes(page.cursor) || seen.length >= 100) return null;
    const later = await pages(operation, id, page.cursor, [...seen, page.cursor]);
    return later === null || items.length + later.length > 1000 ? null : [...items, ...later];
  };
  const handedOff = marker.planning?.refinement;
  if (handedOff?.tasks !== undefined && requestedStory !== undefined && requestedStory !== handedOff.story)
    return recovery('Resume the same published Story.');
  if (handedOff?.tasks !== undefined)
    return resumeNativePlanning(root,original,handedOff,await pages('list_artifacts',handedOff.story));
  const checked = await Promise.all(marker.proof.map(async (proof) => {
    const id = marker.published?.[proof.ref];
    const parent = proof.parent === null ? '' : marker.published?.[proof.parent];
    if (!text(id) || parent === undefined) return null;
    const [found, specs] = await Promise.all([operate(io, { operation: 'get_work_item', ref: id })(), remote || nativeOwner ? Promise.resolve([]) : pages('list_artifacts', id)]);
    if (!found.ok || found.value.status !== 'completed' || !object(found.value.value) || specs === null) return null;
    const item = found.value.value;
    return item.id === id && item.kind === proof.kind && item.parent === parent && text(item.title) && (nativeOwner || item.title === proof.title
      && (remote || typeof item.description === 'string' && `sha256:${sha256(item.description)}` === proof.body
      && specs.some((artifact) => isArtifact(artifact) && artifact.kind === 'draft-spec' && artifact.title === proof.spec.title
        && artifact.revision === proof.spec.revision && `sha256:${sha256(artifact.content)}` === proof.spec.revision)))
      ? { id, kind: proof.kind, title: item.title, parent, state: item.state,
        dependencies: proof.dependencies === undefined ? null : proof.dependencies.map((ref) => marker.published?.[ref] ?? null) } : null;
  }));
  if (checked.some((item) => item === null)) return recovery('The saved publication no longer matches its items, parents, titles, bodies or specifications. Reconcile the same IDs; do not publish again.');
  if (checked.some((item) => item?.dependencies?.some((id) => id === null))) return recovery('An approved dependency is absent from the verified publication. Reconcile the same batch.');
  const storyRows = checked.flatMap((item) => item !== null && item.kind === 'user_story' ? [item] : []);
  if (storyRows.length !== ids.length || storyRows.some(({ id }) => !ids.includes(id))) return recovery('The saved Story set does not match its publication evidence. Reconcile the existing batch.');
  const scopeRows = checked.flatMap((item) => item !== null && (item.kind === 'feature' || item.kind === 'epic') ? [item] : []);
  if (marker.scope !== undefined && (marker.scope.length !== scopeRows.length || new Set(marker.scope.map(({ id }) => id)).size !== marker.scope.length
    || marker.scope.some(({ id, kind }) => !scopeRows.some((row) => row.id === id && row.kind === kind))))
    return recovery('The saved scope does not match its publication evidence. Reconcile the existing batch.');
  const parents = checked.flatMap((item) => item !== null && item.kind === 'feature' ? [item] : []);
  const children = await Promise.all(parents.map(async ({ id }) => ({ id, items: await pages('list_children', id) })));
  if (children.some(({ id, items }) => items === null || !items.every(object)
    || !isMatchingChildren(items, storyRows.filter((row) => row.parent === id).map((row) => row.id))))
    return recovery('The Feature child set changed or could not be fully read. Reconcile the published batch before choosing Stories.');
  if (previous !== undefined) {
    const saved = saveRecoveredProof(root, previous, marker.proof);
    return saved === undefined ? recovery('The publication receipt changed before its evidence could be saved. Reconcile the same IDs.')
      : resumePublished(root, original, saved, capabilities, response, requestedStory, fallback, undefined, refinement);
  }
  // Discovery is terminal. Native Agile decisions use the durable publication/planning receipt.
  if (marker.planning?.refinement !== undefined && requestedStory !== undefined && requestedStory !== marker.planning.refinement.story)
    return recovery('Resume the same Story refinement; do not substitute another Story.');
  if (refinementEvent(refinement) || marker.planning?.refinement !== undefined)
    return resumeBacklogRefinement(root, original, marker, capabilities, story => pages('list_children', story), runtime, settings.value.artifactsPath, story => pages('list_artifacts', story), refinement, response, fallback);
  const agile = (skill: "decompose-backlog" | "generate-breakdown-work-items", selected: readonly string[]) => ({
    nextAction: { plugin: "agile-backlog-toolkit", skill },
    skillPath: agileSkillPath(skill), nativeSkills: nativeAgileSkills(),
    session: marker.session,
    approval: { instance: marker.approval, revision: marker.revision },
    designPath: readSavedDiscovery(root, marker.session, discoveryState)?.record.design?.designPath,
    requirements: readSavedDiscovery(root, marker.session, discoveryState)?.record.requirements,
    language: settings.value.language,
    artifactsPath: settings.value.artifactsPath,
    tracker: settings.value.tracker.adapter,
    publication: { proposal: marker.proposal, digest: marker.digest, published: marker.published,
      ...(skill === 'generate-breakdown-work-items' ? {} : { transport: { read: "node .upf-tools/bin/agent-plugin project request --input <request.json>",
        preview: "node .upf-tools/bin/agent-plugin project draft-publication --input <next-proposal.json>",
        apply: "node .upf-tools/bin/agent-plugin project draft-publication --input <next-proposal.json> --approve-digest <approved-digest>" } }) },
    selected,
    items: checked.flatMap(row => row === null ? [] : [{ ...row,
      spec: marker.proof?.find(proof => marker.published?.[proof.ref] === row.id)?.spec,
      draftRef: marker.proof?.find(proof => marker.published?.[proof.ref] === row.id)?.ref }]),
    instruction: skill === 'generate-breakdown-work-items'
      ? ['Agile Backlog Toolkit owns the selected Story and its native breakdown. Use its pinned skill and exact supplied Story, design and artifact references. Read the Story’s registered named requirements before generating its plan and Tasks; bind each delivery Task to exact requirement IDs, preserve operational roles. Do not run another hierarchy, draft or publication cycle.', 'Backlog refinement is active, Discovery is complete. Native Agile owns the complete breakdown including its saved plan, task proposal and persistence. When the native Task list is ready, use next with event {kind:"refinement-task-selection",story:"<existing selected Story ID>",planPath:"<saved project-relative implementation plan>",question:<native several-choice Task list>}. The existing question service records the choice in the refinement receipt, not the Discovery storyboard. Read next to recover the same selection before persisting. After selection, follow the original native filesystem breakdown to completion. The native Agile output must include the completed Breakdown Task according to its own contract; CWP owns lifecycle verification. Return Task draft paths via {kind:"refinement-complete",story:"<same Story ID>",drafts:{"<selected option key>":"<native Task Markdown path>"}}. Do not publish or call tracker creation while Agile owns refinement. Follow the returned native CWP publication action only after the native artifacts are complete.'].join('\n')
      : AGILE_STAGE_HANDOFF,
  });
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
        workflow: { step: 'published', next: 'decompose-backlog', id: scope.id, kind: scope.kind, agile: agile('decompose-backlog', [scope.id]) } } }
      : { ...original, message: { kind: 'waiting', state: original.state,
        workflow: { step: 'published', next: 'decompose-backlog', options: verified, agile: agile('decompose-backlog', []) },
        instruction: 'Choose the existing scope to decompose. Do not publish it again.' } };
  }
  const active = requestedStory ?? marker.selectedStory;
  if (requestedStory !== undefined && !ids.includes(requestedStory)) return recovery('The requested Story is not in this verified publication. Choose from the current batch.');
  const ref = storyRows.find((row) => row.id === active && row.state !== 'backlog')?.id;
  if (ref === undefined) {
    const identity = `sha256:${sha256(JSON.stringify([root, marker.revision, marker.approval, marker.digest, marker.published, marker.proof, storyRows]))}`;
    const existing = marker.planning?.identity === identity ? marker.planning : undefined;
    const selected = existing?.selected;
    if (selected !== undefined && (new Set(selected).size !== selected.length || selected.some(id => !ids.includes(id))))
      return recovery('The saved selection contains an invalid Story. Reconcile the published batch before planning.');
    const [first, ...rest] = storyRows;
    if (first === undefined) return recovery('No published Story is available for planning.');
    const suggested = storyRows.find(row => row.dependencies?.length === 0)
      ?? storyRows.find(row => row.dependencies === null);
    const reason = suggested?.dependencies === null ? 'first Story with no known blocker, confirm dependencies' : 'no declared dependencies';
    const storyOption = ({id,title,parent,dependencies}: typeof first, index: number) => ({ key: id, label: title,
        description: `${id}; parent ${parent}; ${dependencies === null ? 'dependencies unknown' : `dependencies: ${dependencies.join(', ') || 'none'}`}${id === suggested?.id ? `; suggested starting point: ${reason}` : ''}`,
        group: `Group ${Math.floor(index / 4) + 1}`, ...(id === suggested?.id ? { recommended: true } : {}) });
    const decision = existing?.choice ?? entryChoice({ kind: 'several', explanation: 'Select Stories to plan. Selection authorizes planning only; Ready and Start require separate approval. Dependencies are shown from approved review evidence when available; tracker dependency links are not verified.',
      allowNone: true, allowOther: true, continueLabel: 'Plan no Stories', options: [storyOption(first, 0), ...rest.map((row, index) => storyOption(row, index + 1))] }, randomUUID(), capabilities);
    if (decision === null) return recovery('The Story selection could not be prepared.');
    if (existing?.selected !== undefined) return response !== undefined || fallback !== undefined
      ? { ...original, message: { kind: 'ignored', state: original.state } }
      : { ...original, message: { kind: 'ready', state: original.state,
        workflow: { step: 'backlog-refinement', next: 'plan-selected-stories', ids: existing.selected, authorization: 'planning-only', agile: agile('generate-breakdown-work-items', existing.selected) } } };
    const planning = existing ?? { identity, choice: decision };
    if (existing === undefined && savePlanningSelection(root, marker, planning) === undefined) return recovery('The Story selection could not be saved. Retry the same publication.');
    if (fallback !== undefined) {
      if (existing === undefined || decision.instance !== fallback || decision.kind === 'text') return { ...original, message: { kind: 'ignored', state: original.state } };
      const replacement = entryChoice(decision.question, decision.instance, { native: null, canvas: null, reply: true });
      const saved = replacement === null ? undefined : savePlanningSelection(root, marker, { identity, choice: replacement });
      return saved === undefined || replacement === null ? recovery('The text selection could not be saved.')
        : { ...original, decision: replacement, message: { kind: 'waiting', state: original.state, workflow: { step: 'backlog-refinement', next: 'select-published-stories', options: storyRows } } };
    }
    if (response !== undefined) {
      const answer = normalizeQuestionAnswer(decision.continuation, response);
      if (answer.kind !== 'answer' || answer.custom !== null) return { ...original, decision, message: { kind: answer.kind, state: original.state } };
      const current = existing === undefined ? verifiedPublicationRef(root, marker.session) : marker;
      const receipt = recordDecision({ project: root, session: marker.session, node: 'planning', revision: identity, pending: decision }, response, answer);
      const saved = current === undefined ? undefined : savePlanningSelection(root, current, { ...planning, selected: answer.keys }, receipt);
      return saved === undefined ? recovery('The Story selection changed before it could be saved.') : { ...original, message: { kind: 'ready', state: original.state,
        workflow: { step: 'backlog-refinement', next: 'plan-selected-stories', ids: answer.keys, authorization: 'planning-only', agile: agile('generate-breakdown-work-items', answer.keys) } } };
    }
    return { ...original, decision, message: { kind: 'waiting', state: original.state,
      workflow: { step: 'backlog-refinement', next: 'select-published-stories', options: storyRows },
      instruction: 'Choose the published Stories to plan; no lifecycle transition is authorized.' } };
  }
  const found = await operate(io, { operation: 'get_work_item', ref })();
  if (!found.ok) return recovery(`${found.error.message} ${found.error.recovery} ${resumeOnly}`, found.error.code);
  if (found.value.status === 'setup-needed')
    return recovery(`Run project-bootstrap to complete missing setup for the original publication tracker and scope. ${resumeOnly}`, 'setup-needed');
  if (!object(found.value.value) || found.value.value.id !== ref || found.value.value.kind !== 'user_story')
    return recovery('The published Story could not be verified by its existing ID. Reconcile the same item; do not publish or start again.');
  const head = await command('git', ['rev-parse', 'HEAD'], root, 5_000);
  const progress = await callNativeWorkflow(root, 'tracker_resume_story', { ref, head: head.ok ? head.value.trim() : null });
  if (!progress.ok) {
    if (!['readiness_changed', 'start_unconfirmed', 'delivery_unconfirmed'].includes(progress.error.code))
      return { ...original, message: { kind: 'recovery', state: original.state, reason: progress.error.code, instruction: progress.error.message } };
    const artifacts = await operate(io, { operation: 'list_artifacts', ref })();
    const value = artifacts.ok && artifacts.value.status === 'completed' ? artifacts.value.value : undefined;
    const guidance = object(value) && value.hasMore === false
      ? legacyCheckpointGuidance(String(found.value.value.state), ref, progress.error.code, value.items) : undefined;
    return { ...original, message: { kind: 'recovery', state: original.state, reason: progress.error.code,
      instruction: guidance === undefined ? progress.error.message : `${progress.error.message} ${guidance}` } };
  }
  const workflow = discoveryProgress(progress.value, ref);
  return workflow === null ? recovery('The workflow could not confirm Story progress. Reconcile the same Story before continuing.')
    : { ...original, message: { kind: 'ready', state: original.state, workflow } };
};

const resumeValidatedDraft = async (root: string, original: DiscoveryDelivery, marker: PublicationRef | undefined,
  capabilities: QuestionCapabilities, response?: QuestionResponse, story?: string, fallback?: string, refinement?: unknown) => {
  const handoff = original.message.handoff;
  if (!object(handoff) || !object(handoff.approval) || marker === undefined ||
      marker.session !== handoff.approval.session || marker.revision !== handoff.revision ||
      marker.approval !== handoff.approval.instance || !text(marker.proposal) || !text(marker.digest)) return original;
  const missingScope = marker.stories?.length === 0 && marker.scope === undefined;
  if (marker.stories !== undefined && !missingScope && marker.pending !== true) return resumePublished(root, original, marker, capabilities, response, story, fallback, undefined, refinement);
  const path = resolve(root, marker.proposal);
  const child = relative(root, path);
  const within = child !== '' && child !== '..' && !child.startsWith(`..${sep}`) && !isAbsolute(child);
  const file = within && await safePath(root, path) ? await readFile(path, 'utf8').catch(() => null) : null;
  const decoded = file === null ? null : parseJson(file);
  if (marker.pending === true && publicationTrackerScope(marker) !== undefined) return { ...original, message: { kind: 'ready', state: original.state,
    workflow: { step: 'publication-pending', next: 'publication-receipt', proposal: child, approvalDigest: marker.digest,
      instruction: 'Find and verify the tracker IDs from the existing publication attempt. Submit a receipt for the same draft refs. Never replay an uncertain create.' } } };
  if (marker.pending === true || missingScope) {
    const native=await nativeLocalBinding(root);
    if(native.ok&&native.value!==null&&marker.pending===true&&within&&decoded?.ok)return {...original,message:{
      kind:"ready",state:original.state,workflow:{step:"publication-pending",next:"apply-publication",proposal:child,approvalDigest:marker.digest,
        transport:{command:"node .upf-tools/bin/agent-plugin project draft-publication",args:["--input",child,"--approve-digest",marker.digest]},
        instruction:"Resume the same approved native CWP batch. Its keyed publication reconciles existing items and read-back; do not request approval again."}}};
    const confirmed = await recoverDraftPublication(root, decoded?.ok ? decoded.value : null, marker.digest, marker.proof);
    const reconciled = confirmed?.ok ? saveRecoveredPublication(root, marker, confirmed.value) : undefined;
    return reconciled === undefined ? { ...original, message: { kind: 'recovery', state: original.state,
      ...(marker.pending === true && within && decoded?.ok ? {
        workflow: { step: 'publication-pending', next: 'reconcile-publication', proposal: child, approvalDigest: marker.digest },
        instruction: 'Check the saved proposal against the approved digest. Resume only that publication through draft-publication with its original approval. Stop on any conflict and keep the existing IDs.',
      } : { instruction: 'Restore the original proposal and reconcile the existing IDs before continuing. Do not create replacements.' }) } }
      : resumePublished(root, original, reconciled, capabilities, response, story);
  }
  const preview = decoded?.ok ? await draftPublication(root, decoded.value) : null;
  if (!preview?.ok || !object(preview.value) || preview.value.approvalDigest !== marker.digest) {
    return { ...original, message: { kind: 'recovery', state: original.state,
      instruction: 'The recorded draft preview could not be verified. Reconcile the same proposal before requesting publication approval.' } };
  }
  const consent = publicationConsent(original.state, marker.digest);
  return { ...original, message: { kind: 'ready', state: original.state,
    workflow: { step: 'drafts-validated', next: consent === undefined ? 'publication-approval' : 'apply-publication',
      proposal: child, preview: compactPublicationPreview(preview.value), ...(consent === undefined ? { approvalEvent: publicationApprovalEvent(marker.digest) } : {
        publicationApprovalInstance: consent, approvalDigest: marker.digest,
        transport: { command: 'node .upf-tools/bin/agent-plugin project draft-publication', args: ['--input', child, '--approve-digest', marker.digest] },
        instruction: 'The exact publication consent is saved. Apply the original proposal using this command and arguments; do not request approval again or edit the proposal.',
      }) } } };
};

/** One native briefing for the selected mode. The conversation is the native skill's work. */
function withNativeDiscovery(root: string, result: DiscoveryDelivery, chat?: string): DiscoveryDelivery {
  const state = result.state;
  if (state === undefined || state.phase !== 'active' || state.work === undefined || ['review', 'complete'].includes(state.node)) return result;
  switch (true) {
    case result.message.kind !== 'ready' && result.message.kind !== 'selected': return result;
    default: return { ...result, message: { ...result.message, handoff: { kind: 'native-discovery', owner: 'superpowers',
      skill: state.work.mode, selected: state.work.selected,
      output: { tool: 'upf_discovery_entry', project: root, operation: 'design', session: state.session, ...(chat === undefined ? {} : { chat }), path: '<saved project-relative design path>' },
      instruction: 'Open the installed selected Discovery skill now. Follow native brainstorming and selected BMad activities; for Quick, use scope-appropriate BMad elicitation without expanding the interview unnecessarily. Do not advance internal conversation nodes or send a brainstorming skill-result. Save the proposed design and call output.tool with the returned fields, substituting only its actual path. This verifies the file and opens its exact review. Resolve any remaining selected native output checks before retrying the same design request. Never implement in Discovery.' } } };
  }
}

const withAgileContext = async (root: string, result: DiscoveryDelivery, story?: string, capabilities?: QuestionCapabilities): Promise<DiscoveryDelivery> => {
  const handoff = result.message.handoff;
  if (!object(handoff) || handoff.kind !== 'prepare-work-item-preview' && handoff.kind !== 'resume-work-item-preview' && handoff.kind !== 'prepare-requirements' && handoff.kind !== 'prepare-native-backlog') return result;
  const settings = flatMap(await nodeProjectIO(root).readSettings(), parseSettings);
  if (handoff.kind==='prepare-native-backlog'&&settings.ok&&object(handoff.approval)&&text(handoff.approval.session)) {
    return nativeAgileStage(root,result,handoff.approval.session,settings.value.language,settings.value.tracker.adapter,story,capabilities);
  }
  return settings.ok ? { ...result, message: { ...result.message, handoff: { ...handoff,
    language: settings.value.language, artifactsPath: settings.value.artifactsPath,
    tracker: settings.value.tracker.adapter } } } : result;
};

const resolveRecordedDelivery = (root: string, result: DiscoveryDelivery, chat?: string, story?: unknown, read = true,
  capabilities: QuestionCapabilities = { native: null, canvas: null, reply: true }, response?: QuestionResponse, fallback?: string, refinement?: unknown) => {
  const presented = withNativeDiscovery(root, result, chat);
  const handoff = presented.message.handoff;
  const session = object(handoff) && object(handoff.approval) ? handoff.approval.session : undefined;
  const marker = read && text(session) ? verifiedPublicationRef(root, session) : undefined;
  const savedPublication = read && text(session) ? readSavedDiscovery(root, session, discoveryState)?.record.publication : undefined;
  if (savedPublication !== undefined && marker === undefined) return deliver({ ...discoveryRecovery(result.state,
    'The saved publication no longer matches its approved design. Reconcile its original approval and receipt before continuing.'), reason: 'publication-approval-stale' });
  const verify = async (marker: PublicationRef | undefined) => {
    const recovered = await resumeValidatedDraft(root, presented, marker, capabilities, response, text(story) ? story : undefined, fallback, refinement);
    if (refinement !== undefined && recovered === presented) return deliver(discoveryRecovery(result.state, 'Restore the verified published Story before recording backlog refinement.'));
    if (chat === undefined) return withAgileContext(root, recovered, text(story)?story:undefined,capabilities);
    if (recovered === presented) return checkpointDiscovery(root, chat, await withAgileContext(root, presented, text(story)?story:undefined,capabilities));
    const current = marker === undefined ? undefined : verifiedPublicationRef(root, marker.session);
    if (current?.stories === undefined || !object(recovered.message.workflow) || !text(recovered.message.workflow.id)) return recovered;
    const savedStage = await checkpointPublishedStage(root, chat, current, recovered.message.workflow);
    return { ...recovered, message: { ...recovered.message, continuity: { status: savedStage ? 'saved' : 'not-saved' } } };
  };
  return chat === undefined && marker === undefined ? withAgileContext(root, presented, text(story)?story:undefined,capabilities) : verify(marker);
};

const mismatchedReference = (root: string, request: DiscoveryMessage, session: unknown): boolean|Promise<boolean> => {
  const entry = text(session) ? readSavedDiscovery(root, session, discoveryState)?.record.entry : undefined;
  if (entry === undefined) return text(request.ref);
  if (entry.source?.draft !== undefined && !verifyDraftSource(root, entry.ref, entry.source.draft)) return true;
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
const sourceMismatch = (root: string, session: unknown) => {
  const entry = text(session) ? readSavedDiscovery(root, session, discoveryState)?.record.entry : undefined;
  return entry?.source?.draft !== undefined && !verifyDraftSource(root, entry.ref, entry.source.draft)
    ? deliver({ ...discoveryRecovery(undefined, 'The saved draft source or project changed. Start intake again and review the current source.'), reason: 'draft-source-changed' })
    : referenceMismatch();
};

const continueRecorded = (root: string, message: DiscoveryMessage, capabilities: QuestionCapabilities, chat?: string) => {
  const refinement = refinementEvent(message.event) ? message.event : undefined;
  const read = refinement !== undefined || message.event === undefined || object(message.event) && ['resume', 'requirements-complete'].includes(String(message.event.kind));
  const next = (request: DiscoveryMessage) => {
    const event=object(request.event)?request.event:undefined;
    const question=object(event?.question)?event.question:undefined;
    const saved=text(request.session)?readSavedDiscovery(root,request.session,discoveryState)?.record:undefined;
    // A stale model may still echo the former digest-only approval event. For
    // fresh native ABT handoffs, recover via the current exact owner preview;
    // never generate a new legacy publication prompt. Existing historical
    // native decisions remain valid for their original keyed recovery.
    const obsolete=event?.kind==='ask-choice'&&question?.kind==='confirm'&&typeof question.explanation==='string'
      && /^Approve publication:\nsha256:[a-f0-9]{64}$/u.test(question.explanation)&&saved?.requirements!==undefined
      &&saved.publication===undefined&&saved.nativeBacklog===undefined;
    return resolveRecordedDelivery(root, deliver(recordedRequest(root, refinement === undefined&&!obsolete ? request : { ...request, event: undefined }, capabilities)), chat, request.story, read||obsolete, capabilities, undefined, undefined, refinement);
  };
  const restore = (session: string, request: DiscoveryMessage) => {
    const savedEntry = readSavedDiscovery(root, session, discoveryState)?.record.entry;
    if (savedEntry?.source?.draft !== undefined && !verifyDraftSource(root, savedEntry.ref, savedEntry.source.draft))
      return deliver({ ...discoveryRecovery(undefined, 'The saved draft source or project changed. Start intake again and review the current source.'), reason: 'draft-source-changed' });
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
      ()=>checkedDispatch({...message,ref:undefined},capabilities,true),()=>sourceMismatch(root,message.session));
    if (text(message.session) && (message.response !== undefined || message.fallback !== undefined)) {
      const publication = verifiedPublicationRef(root, message.session);
      if (publication?.planning !== undefined && (questionResponse(message.response) || text(message.fallback)))
        return resolveRecordedDelivery(root, deliver(recordedRequest(root, { session: message.session }, capabilities)), chat, undefined, true, capabilities,
          questionResponse(message.response) ? message.response : undefined, text(message.fallback) ? message.fallback : undefined);
      const result = withNativeDiscovery(root, deliver(reply(root, message.session, message)), chat);
      return withAgileContext(root, result,undefined,capabilities).then(context => chat === undefined ? context : checkpointDiscovery(root, chat, context));
    }
    switch (message.operation) {
      case undefined:
      case 'entry': return Promise.resolve(useHostReads && text(message.ref) && message.session === undefined
        ? hostReads.start(message, chat, capabilities)
        : entryRequest(root, message, capabilities)).then((entry) => resolveRecordedDelivery(root, deliver(entry), chat,undefined,true,capabilities));
      case 'next': return continueRecorded(root, message, capabilities, chat);
      case 'fetch-state': return fetchState(root, text(message.session) ? message.session : undefined, text(message.ref) ? message.ref : undefined);
      case 'next-state': return nextState(root, text(message.session) ? message.session : undefined, text(message.ref) ? message.ref : undefined, text(message.invocation) ? message.invocation : undefined);
      case 'design': return text(message.session) && text(message.path)
        ? resolveRecordedDelivery(root, deliver(presentNativeDesign(root, message.session, message.path, capabilities, questionWording(message.wording) ? message.wording : undefined, message.companions, message.selectedIdeaIds)), chat)
        : deliver(text(message.path) ? savedDesign(root, message.path) ?? discoveryRecovery(undefined, DESIGN_RECOVERY) : discoveryRecovery(undefined, DESIGN_RECOVERY));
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

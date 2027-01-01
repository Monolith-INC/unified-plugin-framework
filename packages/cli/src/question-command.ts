import { discoveryTransition } from "./discovery-progress.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { sha256 } from "@agent-plugins/compiler";
import { readyRequirementsView } from "./discovery-ready-requirements.js";
import { isDiscoveryChoiceScope, isDiscoveryWork, isSelection, isSkillEvidence, nextDiscovery, stageNativeDesign, normalizeQuestionAnswer, prepareQuestion, resolveDraftTree, type DecisionContext, type DiscoveryEvent, type DiscoveryState, type Question, type QuestionCapabilities, type QuestionResponse, type QuestionWording } from "@agent-plugins/workflows";

import { DESIGN_RECOVERY, discoveryRecovery, openDiscovery, checkpointDraftTree, resumePreviewHandoff, recordRequirements, verifiedRequirements, readLocalApproval, readSavedDiscovery, reviewRecord, savedDesign, saveDiscovery, verifyCompanions, verifyDesign, type OpenSession } from "./question-session.js";
import { FORGE_RECORD_RECOVERY, hasCompletedForgeRecord } from "./question-forge-record.js";

type RecordValue = Readonly<Record<string, unknown>>;
const record = (value: unknown): value is RecordValue => typeof value === "object" && value !== null && !Array.isArray(value);
const strings = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every((item) => typeof item === "string");
const optionalStrings = (value: unknown): boolean => value === undefined || strings(value);
const optionalString = (value: unknown): boolean => value === undefined || typeof value === "string";
const optionalBoolean = (value: unknown): boolean => value === undefined || typeof value === "boolean";
const stringMap = (value: unknown): boolean => record(value) && Object.values(value).every((item) => typeof item === 'string');
const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
const nonemptyStringMap = (value: unknown): boolean => record(value) && Object.values(value).every(nonempty);
const channel = (value: unknown): boolean => value === "native" || value === "canvas" || value === "text" || value === "needs-input";
const option = (value: unknown): boolean => record(value) && typeof value.label === "string" && optionalString(value.key)
  && optionalString(value.description) && optionalString(value.group) && optionalBoolean(value.recommended);
const publication = (value: unknown): boolean => record(value) && typeof value.approvalDigest === 'string'
  && /^sha256:[a-f0-9]{64}$/u.test(value.approvalDigest) && record(value.destination)
  && nonempty(value.destination.project) && nonempty(value.destination.board) && Array.isArray(value.items)
  && value.items.length > 0 && value.items.length <= 256 && value.items.every((item,index,items) => record(item)
    && nonempty(item.ref) && !items.slice(0,index).some(previous=>record(previous)&&previous.ref===item.ref)
    && (item.parent === null || nonempty(item.parent)&&items.slice(0,index).some(previous=>record(previous)&&previous.ref===item.parent)) && nonempty(item.title)
    && ['epic','feature','user_story','task','bug'].includes(String(item.kind)));
export const question = (value: unknown): value is Question => record(value) && typeof value.explanation === "string" && optionalString(value.language) && (
  value.kind === "confirm"
    ? typeof value.acceptLabel === "string" && typeof value.declineLabel === "string" && value.safeDefault === "decline" && (value.publication === undefined || publication(value.publication))
    : (value.kind === "single" || value.kind === "several" && optionalBoolean(value.allowNone) && optionalString(value.continueLabel)) && value.allowOther === true && Array.isArray(value.options)
      && value.options.length > 0 && value.options.every(option));
const context = (value: unknown): value is DecisionContext => record(value) && typeof value.instance === "string"
  && question(value.question) && strings(value.displayedKeys) && typeof value.answered === "boolean" && channel(value.channel)
  && optionalBoolean(value.allowNone) && optionalBoolean(value.numberedNone) && optionalStrings(value.pendingCustomKeys) && optionalString(value.acceptKey);
const capability = (value: unknown): boolean => value === null || record(value) && [value.single, value.several, value.consent, value.custom].every((item) => typeof item === "boolean") && optionalBoolean(value.optionalOnly);
const capabilities = (value: unknown): value is QuestionCapabilities => record(value) && capability(value.native) && capability(value.canvas) && typeof value.reply === "boolean";
export { capabilities as questionCapabilities };
export const questionResponse = (value: unknown): value is QuestionResponse => record(value) && typeof value.instance === "string" && (
  value.channel === "dismissed" || value.channel === "text" && typeof value.value === "string"
  || (value.channel === "native" || value.channel === "canvas") && strings(value.keys) && optionalString(value.custom));
const elicitationState = (value: unknown): boolean => value === undefined || record(value) && (
  value.kind === "done" || value.kind === "selecting" && strings(value.methods)
  || (value.kind === "running" || value.kind === "reviewing") && strings(value.methods) && strings(value.selected));
const elicitationAction = (value: unknown): boolean => record(value) && (
  (value.kind === "offer" || value.kind === "choose") && strings(value.methods)
  || value.kind === "review" || value.kind === "apply" || value.kind === "reject" || value.kind === "proceed");
const decisionAnswer = (value: unknown): boolean => value === undefined || record(value) && isDiscoveryChoiceScope(value.scope) && record(value.answer)
  && value.answer.kind === "answer" && typeof value.answer.instance === "string" && strings(value.answer.keys)
  && (value.answer.custom === null || typeof value.answer.custom === "string")
  && (value.answer.consent === null || value.answer.consent === "accepted" || value.answer.consent === "declined");
const ideaGroup = (value: unknown): boolean => record(value) && typeof value.id === 'string' && value.id.trim() !== ''
  && typeof value.designRevision === 'string' && value.designRevision.trim() !== '' && nonemptyStringMap(value.companions)
  && record(value.dependencies) && Object.values(value.dependencies).every((items) => strings(items) && items.every(nonempty));
const recordedDecision = (value: unknown, session: string): boolean => record(value) && value.session === session
  && optionalString(value.project) && typeof value.node === 'string' && optionalString(value.revision) && typeof value.instance === 'string'
  && question(value.question) && strings(value.displayedKeys) && channel(value.channel) && questionResponse(value.response)
  && value.response.instance === value.instance && value.response.channel === value.channel && record(value.answer)
  && value.answer.kind === 'answer' && value.answer.instance === value.instance && strings(value.answer.keys)
  && (value.answer.custom === null || typeof value.answer.custom === 'string')
  && (value.answer.consent === null || value.answer.consent === 'accepted' || value.answer.consent === 'declined')
  && (value.ideaGroup === undefined || ideaGroup(value.ideaGroup)) && (value.comments === undefined || stringMap(value.comments))
  && optionalStrings(value.selectedIdeas) && optionalStrings(value.rejectedIdeas);
const researchState = (value: unknown): boolean => record(value) && researchPlan(value) && Number.isSafeInteger(value.spent)
  && typeof value.spent === 'number' && value.spent >= 0 && typeof value.budget === 'number' && value.spent <= value.budget
  && Array.isArray(value.passes) && value.passes.every((pass: unknown) => record(pass) && Number.isSafeInteger(pass.cost)
    && typeof pass.cost === 'number' && pass.cost > 0 && typeof pass.verification === 'boolean')
  && value.passes.reduce((total: number, pass: { readonly cost: number }) => total + pass.cost, 0) === value.spent;
const activeState = (value: RecordValue): boolean => typeof value.session === "string" && Number.isSafeInteger(value.occurrence)
  && (value.work === undefined || isDiscoveryWork(value.work)) && typeof value.node === "string" && optionalString(value.revision) && optionalString(value.material) && optionalString(value.approvedInstance) && elicitationState(value.elicitation) && optionalStrings(value.elicitationEvents) && decisionAnswer(value.decisionAnswer)
  && optionalString(value.project) && (value.approvedOccurrence === undefined || Number.isSafeInteger(value.approvedOccurrence))
  && (value.decisions === undefined || Array.isArray(value.decisions) && value.decisions.every((item: unknown) => recordedDecision(item, value.session as string)))
  && (value.ideaGroup === undefined || ideaGroup(value.ideaGroup)) && optionalStrings(value.staleGroups) && optionalStrings(value.selectedIdeaIds)
  && (value.companions === undefined || stringMap(value.companions)) && (value.research === undefined || researchState(value.research))
  && (value.evidence === undefined || Array.isArray(value.evidence) && value.evidence.every(researchEvidence));
const pending = (value: unknown): boolean => record(value) && channel(value.kind) && typeof value.instance === "string"
  && question(value.question) && strings(value.displayedKeys) && strings(value.answerForms) && context(value.continuation)
  && value.instance === value.continuation.instance && value.kind === value.continuation.channel
  && isDeepStrictEqual(value.question, value.continuation.question) && isDeepStrictEqual(value.displayedKeys, value.continuation.displayedKeys);
export const questionWording = (value: unknown): value is QuestionWording => record(value) && typeof value.explanation === "string"
  && record(value.labels) && Object.values(value.labels).every((item) => typeof item === "string");
const facts = (value: unknown): boolean => record(value) && Object.entries(value).every(([key, item]) => ["clear", "discuss", "small", "design"].includes(key) && typeof item === "boolean");
const reviewStage = (value: RecordValue): boolean => [value.step, value.revision, value.material, value.checkerVersion, value.scope, value.evidence].every((item) => typeof item === 'string' && item.trim() !== '')
  && strings(value.sources) && Array.isArray(value.claims) && value.claims.every((claim: unknown) => record(claim)
    && typeof claim.claim === 'string' && typeof claim.source === 'string' && ['supported', 'contradicted', 'unknown-freshness', 'unverified'].includes(String(claim.assessment)))
  && record(value.companions) && Object.values(value.companions).every((item) => typeof item === 'string');
const researchPlan = (value: unknown): boolean => record(value) && strings(value.sources) && value.sources.length > 0
  && value.sources.every(nonempty) && [value.method, value.workspace, value.decisionRecord].every(nonempty)
  && Number.isSafeInteger(value.budget) && typeof value.budget === 'number' && value.budget >= 0;
const researchEvidence = (value: unknown): boolean => record(value) && [value.id, value.finding, value.source].every(nonempty)
  && ['supported', 'provisional', 'contradicted'].includes(String(value.status));
export const discoveryState = (value: unknown): value is DiscoveryState => record(value) && (
  value.phase === "paused" ? record(value.previous) && value.previous.phase !== "paused" && discoveryState(value.previous)
    : activeState(value) && (value.phase === "active" || value.phase === "waiting" && optionalString(value.clarification)
      && (value.choiceScope === undefined || isDiscoveryChoiceScope(value.choiceScope)) && pending(value.pending)));
const discoveryEvent = (value: unknown): value is DiscoveryEvent => record(value) && (
  (value.kind === "ask" || value.kind === "connect") && capabilities(value.capabilities) && optionalString(value.language) && (value.wording === undefined || questionWording(value.wording))
  || value.kind === "ask-choice" && capabilities(value.capabilities) && question(value.question) && isDiscoveryChoiceScope(value.scope) && optionalString(value.acceptKey) && optionalStrings(value.requiresEvidence) && (value.ideaGroup === undefined || ideaGroup(value.ideaGroup))
  || value.kind === "select-skills" && isSelection(value)
  || value.kind === "skill-result" && isSkillEvidence(value)
  || value.kind === "stage-review" && reviewStage(value)
  || value.kind === "research-plan" && researchPlan(value.plan) && typeof value.approvalInstance === 'string'
  || value.kind === "research-pass" && typeof value.cost === 'number' && typeof value.verification === 'boolean'
  || value.kind === "research-evidence" && researchEvidence(value.evidence)
  || value.kind === "answer" && questionResponse(value.response) && optionalString(value.revision) && (value.comments === undefined || stringMap(value.comments))
  || value.kind === "recover-input" && typeof value.instance === "string" && typeof value.reply === "boolean"
  || value.kind === "facts" && facts(value.facts) && optionalString(value.context)
  || value.kind === "advance" && optionalString(value.revision) && optionalString(value.material) && optionalString(value.designPath) && optionalStrings(value.selectedIdeaIds) && (value.companions === undefined || stringMap(value.companions))
  || value.kind === "review-revision" && typeof value.revision === "string" && typeof value.material === "string" && optionalString(value.designPath) && optionalStrings(value.changedDependencies) && optionalStrings(value.selectedIdeaIds) && (value.companions === undefined || stringMap(value.companions))
  || value.kind === "elicitation" && typeof value.session === "string" && Number.isSafeInteger(value.occurrence) && typeof value.eventId === "string" && elicitationAction(value.action)
  || value.kind === "pause" || value.kind === "resume" || value.kind === "retry");

type SkillResult = Extract<DiscoveryEvent, { kind: "skill-result" }>;
const verifiedResult = (root: string, result: Omit<SkillResult, "kind">): boolean =>
  result.step !== "bmad-forge-idea" || result.status !== "completed" || hasCompletedForgeRecord(root, result.sessionRecord);
const verifiedState = (root: string, state: DiscoveryState): boolean =>
  state.phase === "paused" ? verifiedState(root, state.previous)
    : state.work?.results.every((result) => verifiedResult(root, result)) ?? true;
const verifiedEvent = (root: string, event: DiscoveryEvent | undefined): DiscoveryEvent | undefined =>
  event?.kind === "skill-result" && !verifiedResult(root, event)
    ? { ...event, status: "failed", evidence: "The Forge completion artifacts could not be verified.", recovery: FORGE_RECORD_RECOVERY }
    : event;
const sessionOf = (state: DiscoveryState): string => state.phase === "paused" ? state.previous.session : state.session;
const designEvent = (state: DiscoveryState, event: DiscoveryEvent | undefined) =>
  event?.kind === "review-revision" && state.phase !== "paused" && (state.node === "review" || state.node === "complete") ? event
    : event?.kind === "advance" && state.phase === "active" && state.node === "design" ? event : undefined;
type DiscoveryVisit = Exclude<DiscoveryState, { readonly phase: "paused" }>;
const invalidateApproval = (visit: DiscoveryVisit): DiscoveryVisit => {
  if (visit.phase !== "waiting") return visit;
  const retry = nextDiscovery(visit, { kind: "retry" }).state;
  return discoveryState(retry) && retry.phase === "active" ? retry : visit;
};
const recoverDesign = (opened: OpenSession, resume = false) => {
  const { state } = opened.record;
  const visit = invalidateApproval(state.phase === "paused" ? state.previous : state);
  const next: DiscoveryState = state.phase === "paused" && !resume ? { ...state, previous: visit } : visit;
  return saveDiscovery(opened, reviewRecord(next, opened.record), discoveryState) ?? discoveryRecovery(next, DESIGN_RECOVERY);
};
const nextFromDisk = (root: string, session: string | undefined, supplied: DiscoveryState | undefined, event: DiscoveryEvent | undefined): unknown => {
  if (session === undefined || session.trim().length === 0 || supplied !== undefined && sessionOf(supplied) !== session)
    return discoveryRecovery(undefined, "Supply the current Discovery session ID or start a session at context.");
  const opened = openDiscovery(root, discoveryState, session, supplied);
  if ("kind" in opened) return opened;
  const { state } = opened.record;
  const entry = opened.record.entry;
  if (entry !== undefined && entry.step !== "selected")
    return discoveryRecovery(state, "Resume the recorded entry decision with question entry before proceeding.");
  if (!verifiedState(root, state)) return discoveryRecovery(state, FORGE_RECORD_RECOVERY);
  const proposal = designEvent(state, event);
  const design = proposal?.designPath === undefined ? undefined : savedDesign(root, proposal.designPath);
  if (proposal !== undefined && (design === undefined || proposal.revision !== design.revision || proposal.material !== design.material
    || !verifyCompanions(root, proposal.companions)))
    return verifyDesign(root, opened.record) ? discoveryRecovery(state, DESIGN_RECOVERY) : recoverDesign(opened);
  if (proposal === undefined && !verifyDesign(root, opened.record)) return recoverDesign(opened, event?.kind === "resume");
  if (event?.kind === "ask-choice" && !verifyCompanions(root, event.ideaGroup?.companions)) return discoveryRecovery(state, DESIGN_RECOVERY);
  const result = nextDiscovery(state, verifiedEvent(root, event));
  const next = discoveryState(result.state) ? reviewRecord(result.state, opened.record, design ?? opened.record.design) : opened.record;
  if (!verifyDesign(root, next)) return recoverDesign(opened);
  const saved = saveDiscovery(opened, next, discoveryState);
  if (saved !== undefined) return saved;
  const progress = result.kind === "invalid-event" || result.kind === "interaction-failure" || result.kind === "recovery"
    ? null : discoveryTransition(state, next.state);
  const delivered = progress === null ? result : { ...result, progress };
  if (result.kind !== "ready" || next.state.phase !== "active" || next.state.node !== "complete" || next.design === undefined) return delivered;
  const approved = readLocalApproval(root, next);
  return approved === undefined ? discoveryRecovery(next.state, DESIGN_RECOVERY) : { ...delivered, ...resumePreviewHandoff(root, approved, next) };
};

/** A real project file, not an agent-constructed progress receipt, opens the native design review. */
export function presentNativeDesign(root: string, session: string, path: string, host: QuestionCapabilities, wording?: QuestionWording, companions?: unknown, selectedIdeaIds?: unknown): unknown {
  const opened = readSavedDiscovery(root, session, discoveryState);
  const design = savedDesign(root, path);
  if (opened === undefined) return discoveryRecovery(undefined, 'Restore the selected Discovery session before presenting its design.');
  switch (true) {
    case design === undefined: return discoveryRecovery(opened.record.state, 'Save a readable design file inside the current project and retry design with its path and the same session.');
    case opened.record.entry?.step !== 'selected': return discoveryRecovery(opened.record.state, 'Finish selecting the Discovery mode before presenting its output.');
    case opened.record.publication !== undefined: return discoveryRecovery(opened.record.state, 'Resume the existing published work; never replace its approved design implicitly.');
    case !verifiedState(root, opened.record.state): return discoveryRecovery(opened.record.state, FORGE_RECORD_RECOVERY);
    case companions !== undefined && (!stringMap(companions) || !verifyCompanions(root, companions as Readonly<Record<string, string>>)): return discoveryRecovery(opened.record.state, 'Supply verified project-relative companion paths and actual SHA-256 digests; retry the same design request.');
    case !optionalStrings(selectedIdeaIds): return discoveryRecovery(opened.record.state, 'Supply selectedIdeaIds as the recorded stable idea keys; retry the same design request.');
    default: {
      const staged = stageNativeDesign(opened.record.state, { revision: design.revision, material: design.material, ...(companions === undefined ? {} : { companions: companions as Readonly<Record<string, string>> }), ...(selectedIdeaIds === undefined ? {} : { selectedIdeaIds: selectedIdeaIds as readonly string[] }) });
      if (staged.kind !== 'ready' && staged.kind !== 'waiting' && staged.kind !== 'needs-input' && staged.kind !== 'needs-custom') return staged;
      const next = reviewRecord(staged.state, opened.record, design);
      if (!verifyDesign(root, next)) return discoveryRecovery(opened.record.state, DESIGN_RECOVERY);
      const rejected = saveDiscovery(opened, next, discoveryState);
      if (rejected !== undefined) return rejected;
      if (staged.state.phase === 'waiting') return staged;
      const language = opened.record.entry.language;
      const localized = /^pt(?:-BR)?$/i.test(language) ? { explanation: 'Você aprova este projeto?', labels: { design: 'Revisar o projeto', complete: 'Aprovar este projeto' } } : wording;
      const result = nextFromDisk(root, session, undefined, { kind: 'ask', capabilities: host, language, ...(localized === undefined ? {} : { wording: localized }) });
      return record(result) && result.kind === 'recovery' ? { ...result, design, retry: { tool: 'upf_discovery_entry', project: root, operation: 'design', session, path: design.designPath, ...(companions === undefined ? {} : { companions }), ...(selectedIdeaIds === undefined ? {} : { selectedIdeaIds }), ...(wording === undefined ? {} : { wording }) },
        instruction: `${String(result.instruction)} Retry the same design request after completing that work. For a localized review without authored wording, supply wording with explanation and labels for design and complete.` } : result;
    }
  }
}

/** Reject malformed direction wording without changing any recorded decisions. */
const invalidRecordedInput = (event: unknown) => {
  if (record(event) && event.kind === 'skill-result') return event.step === 'brainstorming'
    ? { kind: 'invalid-input', reason: 'brainstorming-design-required', instruction: 'Do not construct a brainstorming completion receipt. Present the actual saved design through upf_discovery_entry with operation design, project, session and path.' }
    : { kind: 'invalid-input', reason: 'invalid-skill-result', instruction: 'Retry next for the same session with kind skill-result, the exact selected step, status completed or failed, and nonempty evidence of the actual native result. Written BMad steps require the staged design revision and material; other steps omit both. A failed result requires recovery; a completed Forge result requires its completed sessionRecord. Do not invent evidence.' };
  if (!record(event) || (event.kind !== "ask" && event.kind !== "connect")
      || event.wording === undefined || questionWording(event.wording))
    return { kind: "invalid-input", instruction: "Supply a saved session and a valid Discovery event." };
  const english = typeof event.language === "string" && /^en(?:-|$)/i.test(event.language);
  const failure = { kind: "invalid-input", reason: "invalid-direction-wording" } as const;
  return english
    ? { ...failure, instruction: "Invalid direction wording: expected an object with explanation and labels, not a plain string. Retry next in the same project, chat and session with retryEvent; English uses the default wording.",
      retryEvent: { kind: event.kind, language: event.language, ...(capabilities(event.capabilities) ? { capabilities: event.capabilities } : {}) } }
    : { ...failure, instruction: "Direction wording must be an object with a localized explanation string and labels mapping each offered direction target key to a localized label string. Retry next in the same project, chat and session with the corrected wording object. For English only, omit wording." };
};

/** Parse one recorded-runtime request with capabilities selected by the host adapter. */
export const recordedRequest = (root: string, message: RecordValue, host?: QuestionCapabilities): unknown => {
  const { session, state, event } = message;
  if (record(event) && event.kind === "requirements-complete" && typeof session === "string"
      && typeof event.path === "string" && typeof event.revision === "string") {
    const opened = readSavedDiscovery(root, session, discoveryState);
    return opened === undefined ? discoveryRecovery(undefined, DESIGN_RECOVERY)
      : recordRequirements(root, opened, event.path, event.revision, discoveryState);
  }
  const supplied = record(event) && host !== undefined && (event.kind === "ask" || event.kind === "connect" || event.kind === "ask-choice")
    ? { ...event, capabilities: host } : event;
  return (session === undefined || typeof session === "string") && (state === undefined || discoveryState(state))
    && (supplied === undefined || discoveryEvent(supplied))
    ? nextFromDisk(root, session ?? (state === undefined ? undefined : sessionOf(state)), state, supplied)
    : invalidRecordedInput(event);
};

/** Bind one draft proposal to the active verified design without invoking the toolkit or tracker. */
export const draftTreeRequest = (root: string, value: unknown) => {
  if (!record(value) || typeof value.session !== "string" || value.session.trim() === ""
    || typeof value.revision !== "string" || typeof value.instance !== "string") {
    return { kind: "invalid-input", instruction: "Supply the saved Discovery session, approval instance, revision, and draft items." };
  }
  const saved = readSavedDiscovery(root, value.session, discoveryState);
  const approved = saved === undefined || !verifiedState(root, saved.record.state) ? undefined : readLocalApproval(root, saved.record);
  if (approved === undefined || approved.approval.session !== value.session
    || approved.approval.instance !== value.instance || approved.revision !== value.revision) {
    return { kind: "recovery", instruction: DESIGN_RECOVERY };
  }
  if (saved !== undefined && saved.record.publication === undefined && verifiedRequirements(root, saved.record) === undefined)
    return { kind: "recovery", instruction: "Complete the native BMad requirements handoff before drafting the backlog. Resume the approved design." };
  const tree = resolveDraftTree(value.items);
  return tree.ok ? { kind: "draft-tree-checked" as const, revision: approved.revision, approval: approved.approval,
    nodes: tree.nodes, nativeValidation: "not-run", publication: "not-authorized" }
    : { kind: "invalid-draft-tree", ...tree };
};

/** Record only the explicit checked proposal, without invoking native validation or tracker transport. */
export const recordDraftTreeRequest = (root: string, value: unknown, file: string) => {
  const checked = draftTreeRequest(root, value);
  if (checked.kind !== "draft-tree-checked" || checked.approval === undefined || checked.nodes === undefined) return checked;
  const saved = readSavedDiscovery(root, checked.approval.session, discoveryState);
  const approved = saved === undefined ? undefined : readLocalApproval(root, saved.record);
  return saved === undefined || approved === undefined || approved.revision !== checked.revision
    || !isDeepStrictEqual(approved.approval, checked.approval)
    ? discoveryRecovery(undefined, DESIGN_RECOVERY)
    : checkpointDraftTree(root, saved, approved, file, value, checked.nodes, discoveryState) ?? checked;
};

type Input = { readonly ok: true; readonly value: unknown } | { readonly ok: false };
const parse = (text: string): Input => {
  try { return { ok: true, value: JSON.parse(text) as unknown }; }
  catch { return { ok: false }; }
};
type Io = { readonly out: (line: string) => void; readonly err: (line: string) => void; readonly cwd: () => string };
const HELP = `Usage: agent-plugin question prepare|answer|entry|next|design|requirements <json>

Pass JSON as one argument with safe shell quoting; never interpolate user text into a shell command.

prepare accepts {"context": ..., "capabilities": ..., "required": true|false}.
The context contains instance, question, displayedKeys, answered, and channel (use "needs-input" initially).
For optional multi-select, pass required: false. In text, print the returned numbered rows verbatim, including Continue without extra steps. Submit the original number or literal "none". Set question.continueLabel when localizing the Continue row.
Choice questions use kind "single" or "several", explanation, options with key and label, and allowOther: true.
Confirmations use kind "confirm", explanation, acceptLabel, declineLabel, safeDefault: "decline", and context.acceptKey.
Capabilities contain native and canvas (null or {single, several, consent, custom, optionalOnly?} booleans) and reply (boolean).
answer accepts {"context": <continuation>, "response": ...}. Responses contain instance and channel:
text uses value; native or canvas use keys and optional custom; dismissed has no answer fields.
For needs-custom, set continuation.pendingCustomKeys to the returned keys before submitting the literal custom text.
After one answer, set continuation.answered to true; resume needs-input by preparing again with current capabilities.

entry accepts {"ref":<current project tracker key>,"mode":<explicit approach, optional>}.
Use the returned entry decision and {"session":<ID>,"response":...} to record an actual answer. Use only the available
host decision channel and present text numbered rows as returned. Restore a pending choice with {"session":<ID>}.
If the UI is unavailable, use {"session":<ID>,"fallback":<pending decision instance>} to replace it with numbered text.
Only a selected result starts Discovery. Keep its state and carry any recorded custom request into the discussion.

next accepts {"state": ..., "event": ...}. Read a saved session with {"session":<session ID>}. Start a discovery session with state
{"session":"<unique session>","occurrence":0,"node":"context","phase":"active"}.
Record the operation and normalized optional catalog keys with {"kind":"select-skills","mode":"discover-quick","selected":[]}.
For each executed skill send {"kind":"skill-result","step":<skill key>,"status":"completed","evidence":<observed outcome or artifact>}.
On failure send status "failed", the observed failure as evidence, and the next action as recovery.
Completed Forge requires sessionRecord, the project-local .memlog.md with status complete and its adjacent forge-report.html.
Record each selected review lens separately with the exact revision and material it reviewed and its findings or explicit empty result. Keep revision and material from the state given to the lens so a late result cannot apply to a changed design.
Read without an event; send {"kind":"ask","capabilities":...} to prepare a decision.
Explicit facts can resolve context ({clear, discuss}) and sizing ({small, design}) when exactly one direction applies. Include relevant context in the event; missing or conflicting facts return recovery.
Pass the project's saved language in the ask event. English uses the authored wording; for another language, supply wording {explanation, labels: {<direction key>: <localized label>}} without changing the stable direction keys.
The project record owns the current state. Continue with the returned state or read it by session ID. Do not construct replacement nodes or occurrences. Use pending.question, pending.numbered and pending.continuation.
For needs-input, reconnect with {"kind":"connect","capabilities":...}; then send
{"kind":"answer","response":...,"revision":...} with the matching decision instance and reviewed revision. For an idea group, include optional comments as {"<idea key>": "<comment>"} in the answer event; keep the same keys in numbered fallback.
If native input fails, send {"kind":"recover-input","instance":<pending instance>,"reply":true|false}.
Use the returned replacement decision for text or unattended recovery; the old instance cannot answer it.
Use advance for a single available direction. For design review, call question design with {"path":<saved project file>}.
Show its material link and content revision in chat. Include the returned designPath, material and revision in the advance event, then ask. Use the returned decision to record the actual answer. Completion is recorded in the session. Keep the approved file intact.
If the file changes during review, show the new design receipt and pass its fields with review-revision before asking again. Use pause/resume to suspend or restore.
After clarifying a custom answer, use retry to create a fresh decision before asking again.
At elicitation, send {"kind":"elicitation","session":...,"occurrence":...,"eventId":...,"action":...}, using a fresh event ID for each new action and the same ID for a retry.
Actions are offer or choose with methods (stable method IDs), review, apply, reject, and proceed.
Obtain method IDs from the existing elicitation catalog and normalize the user's selection through the shared question contract. Run and show the selected work at the host boundary; only an explicit apply or reject event records that choice.`;
const invalid = (io: Io): number => (io.err(JSON.stringify({ kind: "invalid-input", message: "Provide a valid question request as one JSON argument." })), 2);
const output = (io: Io, value: unknown): number => (io.out(JSON.stringify(value)), 0);
const executeRecord = (io: Io, operation: string | undefined, value: RecordValue): number => {
  switch (true) {
    case operation === "requirements" && typeof value.path === "string" && strings(value.ids): {
      const source = savedDesign(io.cwd(), value.path);
      if (source === undefined) return output(io, discoveryRecovery(undefined, "Read a confined, regular requirements file inside the project."));
      try {
        const bytes = readFileSync(join(io.cwd(), source.designPath));
        const body = bytes.toString("utf8");
        return bytes.equals(Buffer.from(body, "utf8")) && source.revision === `sha256:${sha256(bytes)}`
          ? output(io, { ...readyRequirementsView(body, value.ids), sourcePath: source.designPath })
          : output(io, discoveryRecovery(undefined, "The requirements source changed or is not UTF-8. Reopen it before rendering."));
      } catch { return output(io, discoveryRecovery(undefined, "The requirements source could not be read. Preserve it and retry.")); }
    }
    case operation === "prepare" && context(value.context) && capabilities(value.capabilities) && typeof value.required === "boolean":
      return output(io, prepareQuestion(value.context, value.capabilities, value.required));
    case operation === "answer" && context(value.context) && questionResponse(value.response):
      return output(io, normalizeQuestionAnswer(value.context, value.response));
    case operation === "design" && typeof value.path === "string":
      return output(io, savedDesign(io.cwd(), value.path) ?? discoveryRecovery(undefined, DESIGN_RECOVERY));
    default: return invalid(io);
  }
};
const execute = (io: Io, operation: string | undefined, value: unknown): number =>
  record(value) ? executeRecord(io, operation, value) : invalid(io);

/** CLI boundary for the shared host decision and recorded Discovery contract. */
export const runQuestion = (io: Io, args: readonly string[]): number => {
  const [operation, input, ...rest] = args;
  const parsed = input === undefined ? { ok: false } as const : parse(input);
  return (operation === "--help" || operation === "help") && input === undefined ? (io.out(HELP), 0)
    : rest.length > 0 || !parsed.ok ? invalid(io) : execute(io, operation, parsed.value);
};

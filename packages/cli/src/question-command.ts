import type { DiscoveryRecorder, RecordedNative } from "@agent-plugins/adapter-codex";
import { isDiscoveryChoiceScope, isDiscoveryWork, isSelection, isSkillEvidence, nextDiscovery, normalizeQuestionAnswer, prepareQuestion, type DecisionContext, type DiscoveryEvent, type DiscoveryState, type Question, type QuestionCapabilities, type QuestionResponse, type QuestionWording } from "@agent-plugins/workflows";

import { DESIGN_RECOVERY, discoveryRecovery, openDiscovery, reviewRecord, savedDesign, saveDiscovery, verifyDesign, type OpenSession } from "./question-session.js";
import { FORGE_RECORD_RECOVERY, hasCompletedForgeRecord } from "./question-forge-record.js";

type RecordValue = Readonly<Record<string, unknown>>;
const record = (value: unknown): value is RecordValue => typeof value === "object" && value !== null && !Array.isArray(value);
const strings = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every((item) => typeof item === "string");
const optionalStrings = (value: unknown): boolean => value === undefined || strings(value);
const optionalString = (value: unknown): boolean => value === undefined || typeof value === "string";
const optionalBoolean = (value: unknown): boolean => value === undefined || typeof value === "boolean";
const channel = (value: unknown): boolean => value === "native" || value === "canvas" || value === "text" || value === "needs-input";
const option = (value: unknown): boolean => record(value) && typeof value.label === "string" && optionalString(value.key);
const question = (value: unknown): value is Question => record(value) && typeof value.explanation === "string" && (
  value.kind === "confirm"
    ? typeof value.acceptLabel === "string" && typeof value.declineLabel === "string" && value.safeDefault === "decline"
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
const activeState = (value: RecordValue): boolean => typeof value.session === "string" && Number.isSafeInteger(value.occurrence)
  && (value.work === undefined || isDiscoveryWork(value.work)) && typeof value.node === "string" && optionalString(value.revision) && optionalString(value.material) && optionalString(value.approvedInstance) && elicitationState(value.elicitation) && optionalStrings(value.elicitationEvents) && decisionAnswer(value.decisionAnswer);
const pending = (value: unknown): boolean => record(value) && channel(value.kind) && typeof value.instance === "string"
  && question(value.question) && strings(value.displayedKeys) && strings(value.answerForms) && context(value.continuation)
  && value.instance === value.continuation.instance && value.kind === value.continuation.channel;
export const questionWording = (value: unknown): value is QuestionWording => record(value) && typeof value.explanation === "string"
  && record(value.labels) && Object.values(value.labels).every((item) => typeof item === "string");
const facts = (value: unknown): boolean => record(value) && Object.entries(value).every(([key, item]) => ["clear", "discuss", "small", "design"].includes(key) && typeof item === "boolean");
export const discoveryState = (value: unknown): value is DiscoveryState => record(value) && (
  value.phase === "paused" ? record(value.previous) && value.previous.phase !== "paused" && discoveryState(value.previous)
    : activeState(value) && (value.phase === "active" || value.phase === "waiting" && optionalString(value.clarification)
      && (value.choiceScope === undefined || isDiscoveryChoiceScope(value.choiceScope)) && pending(value.pending)));
const discoveryEvent = (value: unknown): value is DiscoveryEvent => record(value) && (
  (value.kind === "ask" || value.kind === "connect") && capabilities(value.capabilities) && optionalString(value.language) && (value.wording === undefined || questionWording(value.wording))
  || value.kind === "ask-choice" && capabilities(value.capabilities) && question(value.question) && isDiscoveryChoiceScope(value.scope) && optionalString(value.acceptKey)
  || value.kind === "select-skills" && isSelection(value)
  || value.kind === "skill-result" && isSkillEvidence(value)
  || value.kind === "answer" && questionResponse(value.response) && optionalString(value.revision)
  || value.kind === "recover-input" && typeof value.instance === "string" && typeof value.reply === "boolean"
  || value.kind === "facts" && facts(value.facts) && optionalString(value.context)
  || value.kind === "advance" && optionalString(value.revision) && optionalString(value.material) && optionalString(value.designPath)
  || value.kind === "review-revision" && typeof value.revision === "string" && typeof value.material === "string" && optionalString(value.designPath)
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
  event?.kind === "review-revision" && state.phase !== "paused" && state.node === "review" ? event
    : event?.kind === "advance" && state.phase === "active" && state.node === "design" ? event : undefined;
type DiscoveryVisit = Exclude<DiscoveryState, { readonly phase: "paused" }>;
const invalidateApproval = (visit: DiscoveryVisit): DiscoveryVisit => {
  if (visit.phase !== "waiting" || visit.node !== "review") return visit;
  const retry = nextDiscovery(visit, { kind: "retry" }).state;
  return discoveryState(retry) && retry.phase === "active" ? retry : visit;
};
const recoverDesign = (opened: OpenSession, resume = false) => {
  const { state } = opened.record;
  const visit = invalidateApproval(state.phase === "paused" ? state.previous : state);
  const next: DiscoveryState = state.phase === "paused" && !resume ? { ...state, previous: visit } : visit;
  const instruction = visit.node === "complete" ? "The approved design has changed. Start a new Discovery session to review the new file." : DESIGN_RECOVERY;
  return saveDiscovery(opened, reviewRecord(next, opened.record), discoveryState) ?? discoveryRecovery(next, instruction);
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
  if (proposal !== undefined && (design === undefined || proposal.revision !== design.revision || proposal.material !== design.material))
    return verifyDesign(root, opened.record) ? discoveryRecovery(state, DESIGN_RECOVERY) : recoverDesign(opened);
  if (proposal === undefined && !verifyDesign(root, opened.record)) return recoverDesign(opened, event?.kind === "resume");
  const result = nextDiscovery(state, verifiedEvent(root, event));
  const next = discoveryState(result.state) ? reviewRecord(result.state, opened.record, design ?? opened.record.design) : opened.record;
  if (!verifyDesign(root, next)) return recoverDesign(opened);
  return saveDiscovery(opened, next, discoveryState) ?? result;
};

/** Parse one recorded-runtime request with capabilities selected by the host adapter. */
export const recordedRequest = (root: string, message: RecordValue, host?: QuestionCapabilities): unknown => {
  const { session, state, event } = message;
  const supplied = record(event) && host !== undefined && (event.kind === "ask" || event.kind === "connect" || event.kind === "ask-choice")
    ? { ...event, capabilities: host } : event;
  return (session === undefined || typeof session === "string") && (state === undefined || discoveryState(state))
    && (supplied === undefined || discoveryEvent(supplied))
    ? nextFromDisk(root, session ?? (state === undefined ? undefined : sessionOf(state)), state, supplied)
    : { kind: 'invalid-input', instruction: 'Supply a saved session and a valid Discovery event.' };
};

/** Record the displayed form before eliciting input and validate its recorded material before every write. */
const nativeRecorder = (root: string, opened: OpenSession): DiscoveryRecorder => (state) => {
  if (!verifyDesign(root, opened.record)) return recoverDesign(opened);
  if (!verifiedState(root, opened.record.state)) return discoveryRecovery(opened.record.state, FORGE_RECORD_RECOVERY);
  if (!discoveryState(state)) return discoveryRecovery(opened.record.state, "Restore the recorded Discovery decision before continuing.");
  const next = reviewRecord(state, opened.record);
  const rejected = saveDiscovery(opened, next, discoveryState);
  if (rejected !== undefined) return rejected;
  const saved = openDiscovery(root, discoveryState, sessionOf(state), state);
  return "kind" in saved ? saved : { kind: "recorded", record: nativeRecorder(root, saved) };
};
export const recordedNative = (root: string): RecordedNative => async (supplied, perform) => {
  const opened = openDiscovery(root, discoveryState, sessionOf(supplied), supplied);
  if ("kind" in opened) return opened;
  const { state } = opened.record;
  const entry = opened.record.entry;
  if (entry !== undefined && entry.step !== "selected")
    return discoveryRecovery(state, "Resume the recorded entry decision with question entry before proceeding.");
  if (!verifyDesign(root, opened.record)) return recoverDesign(opened);
  if (!verifiedState(root, state)) return discoveryRecovery(state, FORGE_RECORD_RECOVERY);
  return perform(state, nativeRecorder(root, opened));
};

type Input = { readonly ok: true; readonly value: unknown } | { readonly ok: false };
const parse = (text: string): Input => {
  try { return { ok: true, value: JSON.parse(text) as unknown }; }
  catch { return { ok: false }; }
};
type Io = { readonly out: (line: string) => void; readonly err: (line: string) => void; readonly cwd: () => string };
const HELP = `Usage: agent-plugin question prepare|answer|entry|next|design <json>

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
{"kind":"answer","response":...,"revision":...} with the matching decision instance and reviewed revision.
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

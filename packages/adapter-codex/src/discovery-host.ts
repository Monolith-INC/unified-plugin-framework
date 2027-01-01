import { randomUUID } from 'node:crypto';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { CallToolRequestSchema, ListResourcesRequestSchema, ListToolsRequestSchema, ReadResourceRequestSchema, type ClientCapabilities, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { bindChoice, choiceBlueprint, questionRecoveryUnit, reviewHeading, type DiscoveryDelivery, type DiscoveryMessage, type DiscoveryRuntime, type QuestionCapabilities, type QuestionRecoveryLookup } from '@agent-plugins/workflows';
import { choiceApp, choiceHtml, choiceMime, choiceUri, entryTool, showChoiceTool, submitTool } from './discovery-choice-view.js';
import { codexQuestionPort, formControls, formLabels, legacyQuestionTool } from './question-host.js';

const uiKey = 'io.modelcontextprotocol/ui';
const legacyTool = 'upf_discovery_question';
const resource = { uri: choiceUri, name: 'UPF Discovery chooser', mimeType: choiceMime };
const object = (value: unknown): value is DiscoveryMessage => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
const strings = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every(text);
const tool = {
  name: entryTool,
  description: 'Start fresh UPF project work with operation entry; use fetch-state only to resume existing work. Follow the returned native-discovery handoff. To present a saved design call operation design with session and path; it verifies the real file and opens review without intermediate events. If the result contains showChoice, call its display tool before replying; do not replace a canvas with text. For select-story, call next with the same session and the exact canonical Story ID in the top-level story field, without an event.',
  inputSchema: {
    type: 'object', required: ['project'], properties: {
      project: { type: 'string' }, operation: { enum: ['entry', 'next', 'design', 'fetch-state', 'next-state'] }, ref: { type: 'string' }, title: { type: 'string' }, mode: { type: 'string' }, draftPath: { type: 'string' }, comments: { type: 'object', additionalProperties: { type: 'string' } },
      session: { type: 'string' }, chat: { type: 'string' }, story: { type: 'string' }, state: { type: 'object' }, event: { type: 'object', description: 'Recorded Discovery event. For an English direction use {kind: "ask", language: "en"} with no wording. For other languages wording is an object with explanation (string) and labels (map of direction target keys to localized strings), never a string. On invalid-direction-wording retry the same session using retryEvent when provided.' }, path: { type: 'string' }, language: { type: 'string' }, wording: { type: 'object', properties: { explanation: { type: 'string' }, labels: { type: 'object', additionalProperties: { type: 'string' } } }, required: ['explanation', 'labels'] },
      companions: { type: 'object', additionalProperties: { type: 'string' } }, selectedIdeaIds: { type: 'array', items: { type: 'string' } }, approvedRevision: { type: 'string' }, fallback: { type: 'string' }, response: { type: 'object' },
      hostRead: { type: 'object', properties: { id: { type: 'string' }, result: { type: 'object' }, failure: { enum: ['timeout', 'unavailable'] } }, required: ['id'] },
      restartHostRead: { type: 'boolean' },
    },
  },
} satisfies Tool;
const submit = {
  name: submitTool, description: 'Submit the displayed decision through the Discovery adapter.',
  _meta: { ui: { visibility: ['app'] } }, inputSchema: { type: 'object', required: ['session', 'instance', 'keys'],
    properties: { session: { type: 'string' }, chat: { type: 'string' }, instance: { type: 'string' }, keys: { type: 'array', items: { type: 'string' } }, custom: { type: 'string' }, comments: { type: 'object', additionalProperties: { type: 'string' } } } },
} satisfies Tool;
const showChoice = {
  name: showChoiceTool, description: 'Show a pending Discovery decision. Call only with showChoice from the latest UPF result.',
  _meta: { ui: { resourceUri: choiceUri } },
  inputSchema: { type: 'object', required: ['project', 'session', 'instance'],
    properties: { project: { type: 'string' }, session: { type: 'string' }, instance: { type: 'string' }, chat: { type: 'string' } } },
} satisfies Tool;
const supportsUi = (client: ClientCapabilities | undefined): boolean => {
  const ui = client?.extensions?.[uiKey];
  return object(ui) && Array.isArray(ui.mimeTypes) && ui.mimeTypes.includes(choiceMime);
};
const capabilities = (client?: ClientCapabilities): QuestionCapabilities => {
  const canvas = supportsUi(client);
  return { canvas: canvas ? { single: true, several: true, consent: true, custom: true } : null,
    native: !canvas && client?.elicitation?.form !== undefined ? { single: true, several: false, consent: false, custom: true } : null, reply: true };
};
const mapDelivery = (result: ReturnType<DiscoveryRuntime['dispatch']>,
  transform: (delivery: DiscoveryDelivery) => ReturnType<DiscoveryRuntime['dispatch']>) =>
  result instanceof Promise ? result.then(transform) : transform(result);

const resumePresentation = (runtime: DiscoveryRuntime, message: DiscoveryMessage, host: QuestionCapabilities, delivery: DiscoveryDelivery) => {
  const { state, decision } = delivery;
  const read = message.event === undefined || object(message.event) && message.event.kind === 'resume';
  if (!read || message.response !== undefined || message.fallback !== undefined
    || state === undefined || state.phase === 'paused' || decision === undefined
    || (message.session === undefined && message.state === undefined && message.chat === undefined)) return delivery;
  const session = state.session;
  if (message.operation === 'next' && decision.kind === 'needs-input' && delivery.message.kind === 'needs-input'
    && (host.reply || host.native !== null || host.canvas !== null))
    return runtime.dispatch({ project: message.project, operation: 'next', session, chat: message.chat, event: { kind: 'connect' } }, host);
  const unavailable = decision.kind === 'canvas' && host.canvas === null || decision.kind === 'native' && host.native === null;
  if (!unavailable) return delivery;
  return mapDelivery(runtime.dispatch({ project: message.project, session, chat: message.chat, fallback: decision.instance, reply: host.reply }, host),
    (replacement) => replacement.decision === undefined ? replacement
      : { ...replacement, message: { ...replacement.message, reason: 'unavailable' } });
};

/** CLI and host use this dispatcher. The CLI supplies its capabilities through the compatibility command only. */
export const dispatchCodexDiscovery = (runtime: DiscoveryRuntime, message: DiscoveryMessage, negotiated = capabilities()) => {
  const host = message.reply === false ? { ...negotiated, reply: false } : negotiated;
  const describe = (delivery: DiscoveryDelivery): DiscoveryDelivery => {
    const diagnostic = delivery.decision === undefined ? undefined : presentationFor(delivery.decision, host, message.fallback !== undefined);
    return diagnostic === undefined ? delivery : { ...delivery, message: { ...delivery.message, presentation: { channel: 'text', diagnostic } } };
  };
  const resumed = mapDelivery(runtime.dispatch(message, host), (delivery) => resumePresentation(runtime, message, host, delivery));
  return mapDelivery(resumed, describe);
};

const presentationFor = (decision: NonNullable<DiscoveryDelivery['decision']>, host: QuestionCapabilities, fallback: boolean) => {
  switch (true) {
    case decision.kind !== 'text': return undefined;
    case fallback: return { code: 'interactive-unavailable', detail: 'The recorded interactive decision was replaced through the adapter.' };
    case host.canvas !== null: return { code: 'text-decision-pending', detail: 'This decision already has a recorded numbered channel.' };
    case decision.question.kind === 'several' && host.native !== null && !host.native.several:
      return { code: 'native-single-only', detail: 'MCP Apps was unavailable and the native control cannot represent multiple selections.' };
    default: return { code: 'interactive-capability-unavailable', detail: 'The host did not negotiate an interactive channel that can represent this choice.' };
  }
};
type Presentation = 'entry' | 'shown' | 'submitted';
const envelope = ({ message, decision, state }: DiscoveryDelivery, presentation: Presentation = 'entry', chat?: string) => {
  const bound = decision?.kind === 'canvas' ? bindChoice(decision) : null;
  const question = decision?.question;
  const view = bound === null || question === undefined || question.kind === 'confirm' ? bound : { ...bound,
    options: bound.options.map((option) => ({ ...option,
      group: question.options.find((row) => row.key === option.key)?.group })) };
  const accepted = presentation === 'submitted' && (message.kind === 'selected' || message.kind === 'ready' || message.kind === 'needs-clarification');
  const reviewing = state?.phase === 'waiting' && state.node === 'review' && state.choiceScope === undefined
    && state.material !== undefined && state.revision !== undefined && view?.title.startsWith(reviewHeading(state));
  const display = view === null ? null : reviewing
    ? { ...view, title: view.title.slice(reviewHeading(state).length), review: { material: state.material, revision: state.revision } }
    : state?.phase === 'waiting' && state.choiceScope === 'elicitation-methods' ? { ...view, continueLabel: 'Run selected methods' } : view;
  const action = display !== null && state !== undefined && presentation === 'entry'
    ? { showChoice: { tool: showChoiceTool, project: state.phase === 'paused' ? state.previous.project : state.project, session: sessionId(state), instance: display.instance, ...(chat === undefined ? {} : { chat }) },
      instruction: 'Display the pending canvas by calling showChoice.tool with the returned project, session, instance and chat before replying. Do not present the options as text; wait for the canvas answer.' +
        (text(message.instruction) ? ' ' + message.instruction : '') } : null;
  const textPublication = decision?.kind === 'text' && decision.question.kind === 'confirm' && decision.question.publication !== undefined;
  const announced = action === null ? textPublication ? { ...message, decision,
    instruction: 'Present the exact destination and work-item hierarchy in the recorded question and its numbered options. Record only the user’s explicit numbered decision for this instance. No further publication approval is required.' } : message
    : { ...action, ...message, instruction: action.instruction };
  return { content: [{ type: 'text' as const, text: JSON.stringify(announced) }],
    structuredContent: { ...announced, ...(display === null ? {} : {
      ...choiceApp.present(choiceBlueprint, { ...display, ...(state?.phase === 'waiting' && state.ideaGroup !== undefined ? { ideaGroup: true } : {}), ...(chat === undefined ? {} : { chat }) }),
    }), ...(accepted ? { answerRecorded: true } : {}) } };
};
const invalid = () => ({ ...envelope({ message: { kind: 'invalid-input' } }), isError: true });
const publicResponse = (response: unknown): boolean => response === undefined || object(response) && (response.channel === 'text' || response.channel === 'dismissed');
const publicEvent = (event: unknown): boolean => {
  if (!object(event)) return event === undefined;
  switch (event.kind) {
    case 'answer': return publicResponse(event.response);
    case 'elicitation': return object(event.action) && event.action.kind === 'review';
    default: return true;
  }
};
const publicMessage = (message: DiscoveryMessage): boolean => publicResponse(message.response) && publicEvent(message.event);
export const dispatchCodexClientMessage = (runtime: DiscoveryRuntime, message: DiscoveryMessage, negotiated = capabilities()) =>
  publicMessage(message) ? dispatchCodexDiscovery(runtime, message, negotiated) : { message: { kind: 'invalid-input' } };
const sessionId = (state: NonNullable<DiscoveryDelivery['state']>) => state.phase === 'paused' ? state.previous.session : state.session;

const nativeDelivery = async (dispatch: (message: DiscoveryMessage) => Promise<DiscoveryDelivery>, server: Server,
  delivery: DiscoveryDelivery, signal: AbortSignal, labels: ReturnType<typeof formLabels>, timeoutMs: number): Promise<DiscoveryDelivery> => {
  const { state, decision } = delivery;
  if (decision?.kind !== 'native' || state === undefined) return delivery;
  const session = sessionId(state);
  const port = codexQuestionPort((form, requestSignal) => server.elicitInput(form, { signal: requestSignal }),
    decision.question.language === undefined ? labels : formLabels({ language: decision.question.language }) ?? formLabels({}));
  const timeout = AbortSignal.timeout(timeoutMs);
  const response = await port.ask(decision, AbortSignal.any([signal, timeout]))();
  if (response === null || response.channel === 'dismissed') {
    const replacement = await dispatch({ session, fallback: decision.instance });
    const reason = response?.channel === 'dismissed' ? 'dismissed' : signal.aborted ? 'disconnect' : timeout.aborted ? 'timeout' : 'unavailable';
    return { ...replacement, message: { ...replacement.message, reason, recoveryUnit: questionRecoveryUnit(reason) } };
  }
  const next = await dispatch({ session, response });
  return next.decision?.instance === decision.instance ? next : nativeDelivery(dispatch, server, next, signal, labels, timeoutMs);
};

/** The Codex adapter owns tool registration, presentation and both reply transports. */
export const serveCodexDiscovery = async (runtime: DiscoveryRuntime, project: string, transport: Transport = new StdioServerTransport(),
  compatibility = false, lookup?: QuestionRecoveryLookup, timeoutMs = 60_000): Promise<number> => {
  const transportScope = transport.sessionId ?? randomUUID(); // transport-local identity; reconnect relies on the saved stage receipt.
  const server = new Server({ name: 'upf-discovery', version: '1.0.0' }, { capabilities: { tools: {}, resources: {} } });
  const host = () => capabilities(server.getClientCapabilities());
  const forwarded = (message: DiscoveryMessage, negotiated = host()) => Promise.resolve(dispatchCodexDiscovery(runtime, message, negotiated));
  const openNative = new Map<string, { readonly instance: string; readonly controller: AbortController }>();
  server.setRequestHandler(ListToolsRequestSchema, () => {
    if (compatibility) return { tools: [legacyQuestionTool] };
    const primary = tool;
    return { tools: supportsUi(server.getClientCapabilities()) ? [primary, showChoice, submit] : [primary] };
  });
  server.setRequestHandler(CallToolRequestSchema, async ({ params: { name, arguments: args = {} } }, { signal, requestId }) => {
    switch (name) {
      case entryTool:
      case legacyTool: {
        if (!publicMessage(args) || name !== (compatibility ? legacyTool : entryTool)) return invalid();
        if (compatibility && (!object(args.state) || args.reply !== undefined && typeof args.reply !== 'boolean'
          || args.language !== undefined && !text(args.language) || args.controls !== undefined && !formControls(args.controls))) return invalid();
        const language = object(args.event) ? args.event.language ?? args.language : args.language;
        const labels = formLabels({ ...(text(language) ? { language } : {}),
          ...(formControls(args.controls) ? { controls: args.controls } : {}) });
        const negotiated = compatibility
          ? { ...capabilities({ elicitation: server.getClientCapabilities()?.elicitation }), canvas: null,
            reply: args.reply !== false }
          : host();
        const selected = labels === undefined ? { ...negotiated, native: null } : negotiated;
        const message = compatibility ? { ...args, project, operation: 'next',
          ...(object(args.state) && args.state.phase === 'active' ? { event: { kind: 'ask', language: args.language, wording: args.wording } } : {}) }
          : args.operation === 'next-state' ? { ...args, invocation: JSON.stringify([transportScope, requestId]) } : args;
        const received = await forwarded(message, selected);
        const instance = received.decision?.kind === 'native' ? received.decision.instance : undefined;
        const session = received.state === undefined ? undefined : sessionId(received.state);
        const previous = session === undefined ? undefined : openNative.get(session);
        if (previous !== undefined && previous.instance === instance) return envelope(received, 'entry', text(args.chat) ? args.chat : undefined);
        const request = session !== undefined && instance !== undefined ? { instance, controller: new AbortController() } : undefined;
        if (request !== undefined && session !== undefined) {
          previous?.controller.abort();
          openNative.set(session, request);
        }
        const cancellation = request === undefined ? signal : AbortSignal.any([signal, request.controller.signal]);
        const result = await nativeDelivery((event) => forwarded({ ...event, project, chat: args.chat, reply: selected.reply }, selected), server, received, cancellation, labels, timeoutMs)
          .finally(() => { if (session !== undefined && openNative.get(session) === request) openNative.delete(session); });
        const reason = result.message.reason;
        const interrupted = reason === 'dismissed' || reason === 'timeout' || reason === 'disconnect' || reason === 'unavailable';
        const recoveryUnit = interrupted ? questionRecoveryUnit(reason)
          : compatibility && selected.native === null && (result.message.kind === 'waiting' || result.message.kind === 'needs-input')
            ? questionRecoveryUnit('unavailable') : undefined;
        const guidance = lookup === undefined || recoveryUnit === undefined ? null : await lookup(recoveryUnit)().catch(() => null);
        const delivered = { ...result, message: { ...result.message,
          ...(compatibility && interrupted ? { kind: reason === 'dismissed' ? 'dismissed' : 'host-unavailable' } : {}),
          ...(recoveryUnit === undefined ? {} : { recoveryUnit }), ...(guidance === null ? {} : { recoveryGuidance: guidance }) } };
        return envelope(delivered, 'entry', text(args.chat) ? args.chat : undefined);
      }
      case showChoiceTool: {
        if (!supportsUi(server.getClientCapabilities()) || !text(args.project) || !text(args.session) || !text(args.instance)) return invalid();
        const request = { project: args.project, session: args.session, chat: args.chat };
        const recorded = await forwarded({ ...request, operation: 'next' });
        const result = recorded.message.kind === 'recovery' ? await forwarded({ ...request, operation: 'entry' }) : recorded;
        return result.decision?.kind === 'canvas' && result.decision.instance === args.instance
          ? envelope(result, 'shown', text(args.chat) ? args.chat : undefined) : invalid();
      }
      case submitTool: {
        if (!supportsUi(server.getClientCapabilities()) || !text(args.session) || !text(args.instance) || !strings(args.keys)
          || args.custom !== undefined && !text(args.custom)
          || args.comments !== undefined && (!object(args.comments) || !Object.values(args.comments).every(text))) return invalid();
        return envelope(await forwarded({ project, chat: args.chat, session: args.session, response: { channel: 'canvas', instance: args.instance,
          keys: args.keys, ...(args.custom === undefined ? {} : { custom: args.custom }) },
          ...(args.comments === undefined ? {} : { comments: args.comments }) }), 'submitted', text(args.chat) ? args.chat : undefined);
      }
      default: return invalid();
    }
  });
  server.setRequestHandler(ListResourcesRequestSchema, () => ({ resources: [resource] }));
  server.setRequestHandler(ReadResourceRequestSchema, ({ params }) => {
    if (params.uri !== choiceUri) throw new Error('Unknown Discovery UI resource.');
    return { contents: [{ ...resource, text: choiceHtml }] };
  });
  const closed = new Promise<number>((resolve) => { server.onclose = () => resolve(0); });
  await server.connect(transport);
  return closed;
};

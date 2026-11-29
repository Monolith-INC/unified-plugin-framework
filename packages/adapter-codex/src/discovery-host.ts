import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { CallToolRequestSchema, ListResourcesRequestSchema, ListToolsRequestSchema, ReadResourceRequestSchema, type ClientCapabilities, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { bindChoice, choiceBlueprint, questionRecoveryUnit, reviewHeading, type DiscoveryDelivery, type DiscoveryMessage, type DiscoveryRuntime, type QuestionCapabilities, type QuestionRecoveryLookup } from '@agent-plugins/workflows';
import { choiceApp, choiceHtml, choiceMime, choiceUri, entryTool, submitTool } from './discovery-choice-view.js';
import { codexQuestionPort, formControls, formLabels, legacyQuestionTool } from './question-host.js';

const uiKey = 'io.modelcontextprotocol/ui';
const legacyTool = 'upf_discovery_question';
const resource = { uri: choiceUri, name: 'UPF Discovery chooser', mimeType: choiceMime };
const object = (value: unknown): value is DiscoveryMessage => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
const strings = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every(text);
const tool = {
  name: entryTool,
  description: 'Route Discovery entry, recorded events, questions, answers and design receipts for the active project.',
  inputSchema: {
    type: 'object', required: ['project'], properties: {
      project: { type: 'string' }, operation: { enum: ['entry', 'next', 'design'] }, ref: { type: 'string' }, title: { type: 'string' }, mode: { type: 'string' },
      session: { type: 'string' }, state: { type: 'object' }, event: { type: 'object' }, path: { type: 'string' }, language: { type: 'string' },
      fallback: { type: 'string' }, response: { type: 'object' },
    },
  },
} satisfies Tool;
const submit = {
  name: submitTool, description: 'Submit the displayed decision through the Discovery adapter.',
  _meta: { ui: { visibility: ['app'] } }, inputSchema: { type: 'object', required: ['session', 'instance', 'keys'],
    properties: { session: { type: 'string' }, instance: { type: 'string' }, keys: { type: 'array', items: { type: 'string' } }, custom: { type: 'string' } } },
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

/** CLI and host use this dispatcher. The CLI supplies its capabilities through the compatibility command only. */
export const dispatchCodexDiscovery = (runtime: DiscoveryRuntime, message: DiscoveryMessage, negotiated = capabilities()) => {
  const describe = (delivery: DiscoveryDelivery): DiscoveryDelivery => {
    const diagnostic = delivery.decision === undefined ? undefined : presentationFor(delivery.decision, negotiated, message.fallback !== undefined);
    return diagnostic === undefined ? delivery : { ...delivery, message: { ...delivery.message, presentation: { channel: 'text', diagnostic } } };
  };
  const result = runtime.dispatch(message, negotiated);
  return result instanceof Promise ? result.then(describe) : describe(result);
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
const envelope = ({ message, decision, state }: DiscoveryDelivery, submitted = false) => {
  const view = decision?.kind === 'canvas' ? bindChoice(decision) : null;
  const accepted = submitted && (message.kind === 'selected' || message.kind === 'ready' || message.kind === 'needs-clarification');
  const reviewing = state?.phase === 'waiting' && state.node === 'review' && state.choiceScope === undefined
    && state.material !== undefined && state.revision !== undefined && view?.title.startsWith(reviewHeading(state));
  const display = view === null ? null : reviewing
    ? { ...view, title: view.title.slice(reviewHeading(state).length), review: { material: state.material, revision: state.revision } }
    : state?.phase === 'waiting' && state.choiceScope === 'elicitation-methods' ? { ...view, continueLabel: 'Run selected methods' } : view;
  return { content: [{ type: 'text' as const, text: JSON.stringify(message) }],
    structuredContent: { ...message, ...(display === null ? {} : choiceApp.present(choiceBlueprint, display)), ...(accepted ? { answerRecorded: true } : {}) } };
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
  delivery: DiscoveryDelivery, signal: AbortSignal, labels: ReturnType<typeof formLabels>): Promise<DiscoveryDelivery> => {
  const { state, decision } = delivery;
  if (decision?.kind !== 'native' || state === undefined) return delivery;
  const session = sessionId(state);
  const port = codexQuestionPort((form, requestSignal) => server.elicitInput(form, { signal: requestSignal }), labels);
  const timeout = AbortSignal.timeout(60_000);
  const response = await port.ask(decision, AbortSignal.any([signal, timeout]))();
  if (response === null || response.channel === 'dismissed') {
    const replacement = await dispatch({ session, fallback: decision.instance });
    const reason = response?.channel === 'dismissed' ? 'dismissed' : signal.aborted ? 'disconnect' : timeout.aborted ? 'timeout' : 'unavailable';
    return { ...replacement, message: { ...replacement.message, reason, recoveryUnit: questionRecoveryUnit(reason) } };
  }
  const next = await dispatch({ session, response });
  return next.decision?.instance === decision.instance ? next : nativeDelivery(dispatch, server, next, signal, labels);
};

/** The Codex adapter owns tool registration, presentation and both reply transports. */
export const serveCodexDiscovery = async (runtime: DiscoveryRuntime, project: string, transport: Transport = new StdioServerTransport(),
  compatibility = false, lookup?: QuestionRecoveryLookup): Promise<number> => {
  const server = new Server({ name: 'upf-discovery', version: '1.0.0' }, { capabilities: { tools: {}, resources: {} } });
  const host = () => capabilities(server.getClientCapabilities());
  const forwarded = (message: DiscoveryMessage, negotiated = host()) => Promise.resolve(dispatchCodexDiscovery(runtime, message, negotiated));
  const openNative = new Set<string>(); // Connection-local transport handles, never workflow state.
  server.setRequestHandler(ListToolsRequestSchema, () => {
    if (compatibility) return { tools: [legacyQuestionTool] };
    const primary = tool;
    return { tools: supportsUi(server.getClientCapabilities()) ? [{ ...primary, _meta: { ui: { resourceUri: choiceUri } } }, submit] : [primary] };
  });
  server.setRequestHandler(CallToolRequestSchema, async ({ params: { name, arguments: args = {} } }, { signal }) => {
    switch (name) {
      case entryTool:
      case legacyTool: {
        if (!publicMessage(args) || name !== (compatibility ? legacyTool : entryTool)) return invalid();
        if (compatibility && (!object(args.state) || args.reply !== undefined && typeof args.reply !== 'boolean'
          || args.language !== undefined && !text(args.language) || args.controls !== undefined && !formControls(args.controls))) return invalid();
        const labels = formLabels({ ...(text(args.language) ? { language: args.language } : {}),
          ...(formControls(args.controls) ? { controls: args.controls } : {}) });
        const negotiated = compatibility
          ? { ...capabilities({ elicitation: server.getClientCapabilities()?.elicitation }), canvas: null,
            reply: args.reply !== false }
          : host();
        const selected = compatibility && labels === undefined ? { ...negotiated, native: null } : negotiated;
        const message = compatibility ? { ...args, project, operation: 'next',
          ...(object(args.state) && args.state.phase === 'active' ? { event: { kind: 'ask', language: args.language, wording: args.wording } } : {}) } : args;
        const received = await forwarded(message, selected);
        const instance = received.decision?.kind === 'native' ? received.decision.instance : undefined;
        if (instance !== undefined && openNative.has(instance)) return envelope(received);
        if (instance !== undefined) openNative.add(instance);
        const result = await nativeDelivery((request) => forwarded({ ...request, project, reply: selected.reply }, selected), server, received, signal, labels)
          .finally(() => { if (instance !== undefined) openNative.delete(instance); });
        const reason = result.message.reason;
        const interrupted = reason === 'dismissed' || reason === 'timeout' || reason === 'disconnect' || reason === 'unavailable';
        const recoveryUnit = interrupted ? questionRecoveryUnit(reason)
          : compatibility && selected.native === null && (result.message.kind === 'waiting' || result.message.kind === 'needs-input')
            ? questionRecoveryUnit('unavailable') : undefined;
        const guidance = lookup === undefined || recoveryUnit === undefined ? null : await lookup(recoveryUnit)().catch(() => null);
        const delivered = { ...result, message: { ...result.message,
          ...(compatibility && interrupted ? { kind: reason === 'dismissed' ? 'dismissed' : 'host-unavailable' } : {}),
          ...(recoveryUnit === undefined ? {} : { recoveryUnit }), ...(guidance === null ? {} : { recoveryGuidance: guidance }) } };
        return envelope(delivered);
      }
      case submitTool: {
        if (!supportsUi(server.getClientCapabilities()) || !text(args.session) || !text(args.instance) || !strings(args.keys)
          || args.custom !== undefined && !text(args.custom)) return invalid();
        return envelope(await forwarded({ project, session: args.session, response: { channel: 'canvas', instance: args.instance,
          keys: args.keys, ...(args.custom === undefined ? {} : { custom: args.custom }) } }), true);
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

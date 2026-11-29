import { realpathSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { CallToolRequestSchema, ListResourcesRequestSchema, ListToolsRequestSchema, ReadResourceRequestSchema, type ClientCapabilities, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { object, text } from '@agent-plugins/project';
import { bindChoice, choiceBlueprint } from '@agent-plugins/workflows';
import { canvasEntry, continueEntry, entryRequest, textEntry } from './discovery-entry.js';
import { choiceApp, choiceHtml, choiceMime, choiceUri, entryTool, submitTool } from './discovery-choice-view.js';

const uiKey = 'io.modelcontextprotocol/ui';
const entry = { name: entryTool, description: 'Start or resume Discovery using the active project and its tracker. Present choices and record the user response.',
  inputSchema: { type: 'object', required: ['project'], properties: { project: { type: 'string' }, ref: { type: 'string' }, mode: { type: 'string' }, session: { type: 'string' },
    fallback: { type: 'string' }, response: { type: 'object' } } } } satisfies Tool;
const submit = { name: submitTool, description: 'Submit the displayed choice from the UPF Discovery view.',
  _meta: { ui: { visibility: ['app'] } }, inputSchema: { type: 'object', required: ['session', 'instance', 'keys'],
    properties: { session: { type: 'string' }, instance: { type: 'string' }, keys: { type: 'array', items: { type: 'string' } }, custom: { type: 'string' } } } } satisfies Tool;
const uiEntry: Tool = { ...entry, _meta: { ui: { resourceUri: choiceUri } } };
const resource = { uri: choiceUri, name: 'UPF Discovery chooser', mimeType: choiceMime };
const supportsUi = (capabilities: ClientCapabilities | undefined): boolean => {
  const ui = capabilities?.extensions?.[uiKey];
  return object(ui) && Array.isArray(ui.mimeTypes) && ui.mimeTypes.includes(choiceMime);
};
const envelope = (result: Awaited<ReturnType<typeof entryRequest>>) => {
  const view = 'kind' in result && result.kind === 'entry-choice' && result.entry.decision.kind === 'canvas' ? bindChoice(result.entry.decision) : null;
  return { content: [{ type: 'text' as const, text: JSON.stringify(result) }],
    structuredContent: { ...result, ...(view === null ? {} : choiceApp.present(choiceBlueprint, view)) } };
};
const strings = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every(text);

const scoped = (root: string, input: unknown): boolean => {
  if (!object(input) || !text(input.project) || !isAbsolute(input.project)) return false;
  try { return realpathSync(root) === realpathSync(input.project); }
  catch { return false; }
};
const scopeError = () => envelope({ kind: 'recovery',
  instruction: 'This MCP server belongs to a different project or the project could not be verified. Use the current project launcher with question entry.' });

export const attachEntryHost = (server: Server, root: string) => ({
  tools: () => supportsUi(server.getClientCapabilities()) ? [uiEntry, submit] : [entry],
  run: async (name: string, args: unknown) => {
    const ui = supportsUi(server.getClientCapabilities());
    if (name === entryTool) return scoped(root, args) ? envelope(await entryRequest(root, args, ui ? canvasEntry : textEntry)) : scopeError();
    if (name === submitTool && ui && object(args) && text(args.session) && text(args.instance) && strings(args.keys)
      && (args.custom === undefined || text(args.custom))) return envelope(continueEntry(root, args.session, {
      response: { channel: 'canvas', instance: args.instance, keys: args.keys, ...(args.custom === undefined ? {} : { custom: args.custom }) },
    }));
    return { isError: true, content: [{ type: 'text' as const, text: 'Invalid or unavailable Discovery UI operation.' }] };
  },
});

export const serveEntryHost = async (root: string, transport: Transport = new StdioServerTransport()): Promise<number> => {
  const server = new Server({ name: 'upf-discovery-entry', version: '1.0.0' }, { capabilities: { tools: {}, resources: {} } });
  const host = attachEntryHost(server, root);
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: host.tools() }));
  server.setRequestHandler(CallToolRequestSchema, ({ params }) => host.run(params.name, params.arguments));
  server.setRequestHandler(ListResourcesRequestSchema, () => ({ resources: [resource] }));
  server.setRequestHandler(ReadResourceRequestSchema, ({ params }) => {
    if (params.uri !== choiceUri) throw new Error('Unknown Discovery UI resource.');
    return { contents: [{ ...resource, text: choiceHtml }] };
  });
  const closed = new Promise<number>((resolve) => { server.onclose = () => resolve(0); });
  await server.connect(transport);
  return closed;
};

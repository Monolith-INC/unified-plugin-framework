import { randomUUID } from 'node:crypto';
import { fail, flatMap, nodeProjectIO, object, parseSettings, trackerCapabilities, text, type Result, type Task, type JsonObject } from '@agent-plugins/project';
import type { DiscoveryMessage, QuestionCapabilities } from '@agent-plugins/workflows';
import { entryRequest } from './discovery-entry.js';

type Tool = { readonly name:string; readonly arguments:JsonObject };
type Invoke = (tool:Tool, write:boolean)=>Task<unknown>;
type Pending = { readonly token: string; readonly tool: Tool };
type Run = { readonly request: DiscoveryMessage; readonly chat: string; readonly scope: string;
  readonly replies: Map<string, unknown>; pending: Pending | undefined; busy: boolean };
const unavailable = () => fail('host-read-required', 'The host must complete the requested tracker read.', 'Continue the same request through the configured host connector.');
const key = (tool: Tool): string => JSON.stringify(tool);
const currentPending = (run: Run): Pending | undefined => run.pending;

/** Owns the suspended read at the host boundary; no connector or write is started here. */
export const hostDiscoveryReads = (root: string) => {
  const runs = new Map<string, Run>();
  const starting = new Set<string>();
  const execute = (run: Run): Invoke => (tool, write) => async () => {
    if (write) return fail('unsupported-operation', 'Discovery cannot write to the tracker.', 'Keep the same read-only request.');
    const cached = run.replies.get(key(tool));
    if (cached !== undefined) return {ok:true,value:cached};
    run.pending ??= { token: randomUUID(), tool };
    return unavailable();
  };
  const drive = async (run: Run, capabilities: QuestionCapabilities): Promise<unknown> => {
    const base = nodeProjectIO(root);
    const settings = flatMap(await base.readSettings(), parseSettings);
    if (!settings.ok || JSON.stringify(settings.value.tracker) !== run.scope) { runs.delete(run.chat); return { kind: 'recovery', reason: 'tracker-changed', instruction: 'Restore the original tracker and restart the same request.' }; }
    const binding = trackerCapabilities(settings.value.tracker.adapter).hostDiscovery;
    if (binding === undefined) { runs.delete(run.chat); return {kind:'recovery',reason:'tracker-changed',instruction:'Restore the original tracker.'}; }
    const project = binding.bind(base, settings.value.tracker, execute(run));
    run.pending = undefined;
    const result = await entryRequest(root, run.request, capabilities, project);
    const pending = currentPending(run);
    if (pending !== undefined) return { kind: 'host-read', request: { id: pending.token, ...pending.tool },
      instruction: 'Call the configured host tracker tool with these arguments and return its full result using hostRead.' };
    runs.delete(run.chat);
    return result;
  };
  const start = async (request: DiscoveryMessage, chat: string | undefined, capabilities: QuestionCapabilities): Promise<unknown> => {
    if (chat !== undefined && request.restartHostRead === true && runs.get(chat)?.busy === false) runs.delete(chat);
    if (chat !== undefined && (runs.has(chat) || starting.has(chat))) return {kind:'recovery',reason:'host-read-pending',instruction:'Complete the pending host read before starting another entry.'};
    if (chat !== undefined) starting.add(chat);
    try {
    const base = nodeProjectIO(root);
    const settings = flatMap(await base.readSettings(), parseSettings);
    if (!settings.ok || trackerCapabilities(settings.value.tracker.adapter).hostDiscovery === undefined) return entryRequest(root, request, capabilities);
    if (chat === undefined) return {kind:'recovery',reason:'missing-chat',instruction:'The host must identify the current chat before a tracker read.'};
    if (runs.has(chat)) return { kind: 'recovery', reason: 'host-read-pending', instruction: 'Complete the pending host read before starting another entry.' };
    const run: Run = { request, chat, scope: JSON.stringify(settings.value.tracker), replies: new Map(), pending: undefined, busy: true };
    runs.set(chat, run);
    try { return await drive(run, capabilities); } finally { run.busy = false; }
    } finally { if (chat !== undefined) starting.delete(chat); }
  };
  const resume = async (request: DiscoveryMessage, chat: string, capabilities: QuestionCapabilities): Promise<unknown> => {
    const run = runs.get(chat);
    const input = request.hostRead;
    if (run === undefined || run.busy || !object(input) || !text(input.id) || input.id !== run.pending?.token)
      return { kind: 'recovery', reason: 'stale-host-read', instruction: 'Use the current pending host request.' };
    if ((request.ref !== undefined && request.ref !== run.request.ref) || (request.operation !== undefined && request.operation !== 'entry'))
      return {kind:'recovery',reason:'stale-host-read',instruction:'Continue the original request without changing its reference or operation.'};
    if ((input.failure === 'timeout' || input.failure === 'unavailable') && input.result === undefined)
      return {kind:'recovery',reason:input.failure,instruction:'Retry the same read through the configured host connector.',request:{id:run.pending.token,...run.pending.tool}};
    if (!object(input.result)) return { kind: 'recovery', reason: 'invalid-reply', instruction: 'Return the complete host tool result for the same request.' };
    const pending = run.pending;
    run.busy = true;
    try {
      const settings = flatMap(await nodeProjectIO(root).readSettings(), parseSettings);
      const binding = settings.ok && JSON.stringify(settings.value.tracker) === run.scope ? trackerCapabilities(settings.value.tracker.adapter).hostDiscovery : undefined;
      if (binding === undefined) { runs.delete(chat); return {kind:'recovery',reason:'tracker-changed',instruction:'Restore the original tracker.'}; }
      const decoded: Result<unknown> = binding.decode(input.result);
      if (!decoded.ok) return { kind: 'recovery', reason: decoded.error.code, instruction: decoded.error.recovery, request: { id: pending.token, ...pending.tool } };
      run.replies.set(key(pending.tool), input.result);
      const outcome=await drive(run, capabilities);
      if (object(outcome) && outcome.kind==='recovery' && ['invalid-reply','invalid-json','outside-project'].includes(String(outcome.reason))) {
        run.replies.delete(key(pending.tool));
        run.pending={token:randomUUID(),tool:pending.tool};
        runs.set(chat,run);
        return {...outcome,instruction:'Retry the same read through the registered host connector.',request:{id:run.pending.token,...pending.tool}};
      }
      return outcome;
    } finally { run.busy = false; }
  };
  return { start, resume };
};

import { realpathSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { dispatchCodexClientMessage, dispatchCodexDiscovery, serveCodexDiscovery } from '@agent-plugins/adapter-codex';
import { object, text } from '@agent-plugins/project';
import type { DiscoveryDelivery, DiscoveryMessage, DiscoveryRuntime, QuestionCapabilities, QuestionRecoveryLookup } from '@agent-plugins/workflows';
import { continueEntry, entryRequest } from './discovery-entry.js';
import { isDiscoveryEntry } from './discovery-entry-state.js';
import { discoveryState, questionCapabilities, questionResponse, recordedRequest } from './question-command.js';
import { DESIGN_RECOVERY, discoveryRecovery, openDiscovery, savedDesign } from './question-session.js';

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

const next = (root: string, message: DiscoveryMessage, capabilities: QuestionCapabilities, recoverChannels: boolean) => {
  const current = recordedRequest(root, message, capabilities);
  if (!recoverChannels || message.event !== undefined || !object(current)
    || !discoveryState(current.state) || current.state.phase !== 'waiting') return current;
  const { state } = current;
  if (current.kind === 'needs-input') return recordedRequest(root, { session: state.session, event: { kind: 'connect' } }, capabilities);
  if (current.kind !== 'waiting') return current;
  const unavailable = state.pending.kind === 'canvas' && capabilities.canvas === null
    || state.pending.kind === 'native' && capabilities.native === null;
  if (!unavailable) return current;
  const replacement = reply(root, state.session, { fallback: state.pending.instance, reply: capabilities.reply });
  return object(replacement) && (replacement.kind === 'waiting' || replacement.kind === 'needs-input')
    ? { ...replacement, reason: 'unavailable' } : replacement;
};

/** Connect a Discovery adapter to the project runtime. */
const projectRuntime = (root: string, recoverChannels = true): DiscoveryRuntime => ({
  dispatch: (message, capabilities) => {
    if (!scoped(root, message.project)) return deliver(discoveryRecovery(undefined, 'Use the Discovery adapter registered for the current project.'));
    if (text(message.session) && (message.response !== undefined || message.fallback !== undefined))
      return deliver(reply(root, message.session, message));
    switch (message.operation) {
      case undefined:
      case 'entry': return Promise.resolve(entryRequest(root, message, capabilities)).then(deliver);
      case 'next': return deliver(next(root, message, capabilities, recoverChannels));
      case 'design': return deliver(text(message.path) ? savedDesign(root, message.path) ?? discoveryRecovery(undefined, DESIGN_RECOVERY)
        : discoveryRecovery(undefined, DESIGN_RECOVERY));
      default: return deliver({ kind: 'invalid-input' });
    }
  },
});

export const serveEntryHost = (root: string, compatibility = false, lookup?: QuestionRecoveryLookup) =>
  serveCodexDiscovery(projectRuntime(root), root, undefined, compatibility, lookup);
export const dispatchDiscoveryCommand = (root: string, operation: string, message: unknown) => object(message)
  ? (operation === 'route' ? dispatchCodexClientMessage : dispatchCodexDiscovery)(projectRuntime(root, operation === 'route'),
    { ...message, project: message.project ?? root, ...(operation === 'route' ? {} : { operation }) },
    // Compatibility callers may supply capabilities for offline workflow fixtures.
    operation === 'next' && object(message.event) && questionCapabilities(message.event.capabilities)
      ? message.event.capabilities : undefined)
  : deliver({ kind: 'invalid-input' });

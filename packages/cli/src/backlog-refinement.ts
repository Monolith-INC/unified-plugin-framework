import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { sha256 } from '@agent-plugins/compiler';
import { object, text } from '@agent-plugins/project';
import { entryChoice, normalizeQuestionAnswer, type DiscoveryDelivery, type QuestionCapabilities, type QuestionResponse } from '@agent-plugins/workflows';
import { question } from './question-command.js';
import { safePath } from './tooling-files.js';
import { savePlanningSelection } from './discovery-continuity.js';
import type { PublicationRef, RefinementReceipt } from './question-session.js';

export const refinementEvent = (event: unknown): boolean => object(event) &&
  (event.kind === 'refinement-task-selection' || event.kind === 'refinement-complete');

const planRevision = async (root: string, path: string, story: string): Promise<string | undefined> => {
  const file = resolve(root, path);
  const body = await safePath(root, file) ? await readFile(file, 'utf8').catch(() => undefined) : undefined;
  const frontmatter = body?.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u)?.[1];
  return body !== undefined && frontmatter?.split(/\r?\n/u).some(line => line.trim() === 'story: ' + story)
    ? 'sha256:' + sha256(body) : undefined;
};
type Rows = (story: string) => Promise<readonly unknown[] | null>;

/** Record native Agile's decision and verified output; never generate or persist a Task here. */
export const resumeBacklogRefinement = async (root: string, original: DiscoveryDelivery, marker: PublicationRef,
    capabilities: QuestionCapabilities, pages: Rows, event?: unknown, response?: QuestionResponse, fallback?: string): Promise<DiscoveryDelivery> => {
  const recover = (instruction: string): DiscoveryDelivery => ({ ...original, message: { kind: 'recovery', state: original.state, instruction } });
  const planning = marker.planning;
  const saved = planning?.refinement;
  const currentStory = saved?.story ?? (object(event) && text(event.story) ? event.story : undefined);
  if (planning === undefined || currentStory === undefined || !planning.selected?.includes(currentStory) || planning.selected.length !== 1)
    return recover('Select exactly one existing published Story for this refinement handoff. Multi-Story refinement needs a separate qualification.');
  const store = (refinement: RefinementReceipt) => savePlanningSelection(root, marker, { ...planning, refinement });
  const present = (receipt: RefinementReceipt): DiscoveryDelivery => ({
    ...original,
    ...(receipt.selected === undefined ? { decision: receipt.choice } : {}),
    message: { kind: receipt.selected === undefined ? receipt.choice.kind === 'needs-input' ? 'needs-input' : 'waiting' : 'ready', state: original.state,
      workflow: { step: receipt.tasks === undefined ? 'backlog-refinement' : 'implementation-planning',
        next: receipt.tasks !== undefined ? 'plan-implementation' : receipt.selected === undefined ? 'select-refinement-tasks' : 'persist-refinement-tasks',
        id: receipt.story, planPath: receipt.planPath, planRevision: receipt.planRevision,
        ...(receipt.selected === undefined ? {} : { selected: receipt.selected, taskOptions: receipt.choice.question.kind === 'several'
          ? receipt.choice.question.options.filter(option => receipt.selected?.includes(option.key ?? '')) : [] }),
        ...(receipt.tasks === undefined ? {} : { tasks: receipt.tasks }),
        instruction: receipt.tasks !== undefined ? 'Use the verified existing Story and Tasks for implementation planning. Preserve the native plan as input; do not create replacement Tasks. This does not authorize implementation.'
          : receipt.selected === undefined ? 'Present the saved native Agile task selection; wait for the user. Discovery is complete.'
          : 'Resume native Agile breakdown at persistence with these exact selected options and saved plan. Follow its native instructions; use the configured tracker and existing authorization for writes, not another planning approval. Return actual tracker Task IDs keyed by selected option to event {kind:"refinement-complete",story,tasks}. Do not claim completion from local drafts alone.',
      } },
  });
  if (saved === undefined) {
    if (!object(event) || event.kind !== 'refinement-task-selection' || !text(event.planPath) || !question(event.question)
      || event.question.kind !== 'several' || !event.question.options.every(option => text(option.key) && text(option.label))
      || new Set(event.question.options.map(option => option.key)).size !== event.question.options.length)
      return recover('Use native Agile to prepare the task list from the saved plan. Submit refinement-task-selection with story, planPath and its several-choice question.');
    const revision = await planRevision(root, event.planPath, currentStory);
    const choice = entryChoice(event.question, randomUUID(), capabilities);
    if (revision === undefined || choice === null) return recover('Restore the plan bound to the selected Story and a valid native Task list.');
    const receipt = { story: currentStory, planPath: relative(root, resolve(root, event.planPath)), planRevision: revision, choice };
    return store(receipt) === undefined ? recover('The refinement receipt changed; read the current saved state.') : present(receipt);
  }
  if (await planRevision(root, saved.planPath, saved.story) !== saved.planRevision)
    return recover('The saved native plan changed. Reconcile this exact plan and task selection before proceeding.');
  if (object(event) && event.kind === 'refinement-task-selection' && (event.story !== saved.story
    || typeof event.planPath !== 'string' || relative(root, resolve(root, event.planPath)) !== saved.planPath
    || !isDeepStrictEqual(event.question, saved.choice.question))) return recover('The native Task proposal changed. Reconcile the recorded plan and choice before selecting again.');
  const complete = object(event) && event.kind === 'refinement-complete' ? event.tasks ?? null : saved.tasks;
  if (complete !== undefined) {
    if (saved.selected === undefined || !object(complete) || Object.keys(complete).length !== saved.selected.length
      || !saved.selected.every(key => text(complete[key])) || new Set(Object.values(complete)).size !== saved.selected.length
      || object(event) && event.kind === 'refinement-complete' && event.story !== saved.story
      || saved.tasks !== undefined && !isDeepStrictEqual(saved.tasks, complete)) return recover('The native receipt does not identify the exact selected Tasks of the saved Story.');
    const rows = await pages(saved.story);
    const options = saved.choice.question.kind === 'several' ? saved.choice.question.options : [];
    const matches = saved.selected.every(key => rows?.some(row => object(row) && row.id === complete[key]
      && row.kind === 'task' && row.parent === saved.story && row.title === options.find(option => option.key === key)?.label));
    if (!matches || saved.selected.length === 0) return recover('Verify the actual selected Task IDs, titles and parent in the configured tracker before advancing.');
    const receipt = { ...saved, tasks: complete as Readonly<Record<string, string>> };
    return saved.tasks !== undefined || store(receipt) !== undefined ? present(receipt) : recover('The refinement receipt changed; read the saved state.');
  }
  if (saved.selected !== undefined) return response !== undefined || fallback !== undefined
    ? { ...original, message: { kind: 'ignored', state: original.state } } : present(saved);
  if (fallback !== undefined) {
    const replacement = fallback === saved.choice.instance ? entryChoice(saved.choice.question, fallback, { native: null, canvas: null, reply: true }) : null;
    return replacement !== null && store({ ...saved, choice: replacement }) !== undefined
      ? present({ ...saved, choice: replacement }) : recover('Restore the recorded task selection.');
  }
  if (response !== undefined) {
    const answer = normalizeQuestionAnswer(saved.choice.continuation, response);
    if (answer.kind !== 'answer') return { ...present(saved), message: { kind: answer.kind, state: original.state } };
    if (answer.custom !== null) return recover('Resolve the custom Task request in native Agile and reconcile the saved Task proposal before continuing.');
    const selected = answer.keys.includes('all') ? saved.choice.displayedKeys.filter(key => key !== 'all') : answer.keys;
    const receipt = { ...saved, selected };
    return selected.length > 0 && store(receipt) !== undefined ? present(receipt) : recover('Select the required native Tasks before continuing.');
  }
  return present(saved);
};

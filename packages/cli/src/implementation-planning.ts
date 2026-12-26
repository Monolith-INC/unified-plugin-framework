import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { sha256 } from '@agent-plugins/compiler';
import { isArtifact, object, text, operate, type Artifact, type ProjectIO } from '@agent-plugins/project';
import { safePath, writeText } from './tooling-files.js';
import { callNativeWorkflow } from './native-workflow-client.js';
import { nativeTaskDone } from './refinement-publication.js';
import { NATIVE_CODEX_RELEASE } from './native-codex-pin.js';
import type { PlanReviewReceipt, RefinementReceipt } from './question-session.js';

const revision = (body: string) => 'sha256:' + sha256(body);
const artifactOf = (receipt: PlanReviewReceipt): Artifact => ({
  kind: 'implementation-plan', title: 'Implementation Plan', content: receipt.content, revision: receipt.revision,
});
export const planningEvent = (event: unknown): boolean => object(event) && event.kind === 'implementation-plan-review';
type Store = (receipt: RefinementReceipt) => boolean;
type Inputs = { readonly story: { readonly id: string; readonly description: string }; readonly tasks: readonly unknown[]; readonly artifacts: readonly Artifact[] };
type Outcome = { readonly kind: 'ready'; readonly receipt: RefinementReceipt; readonly artifacts: readonly Artifact[] }
  | { readonly kind: 'recovery'; readonly instruction: string };
const recover = (instruction: string): Outcome => ({ kind: 'recovery', instruction });
const exactArtifact = (row: Artifact, expected: Artifact | undefined) => expected !== undefined && isDeepStrictEqual(row, expected);
const inputDigest = (root: string, receipt: RefinementReceipt, inputs: Inputs, existing: readonly Artifact[]) =>
  revision(JSON.stringify([root, receipt.story, receipt.planPath, receipt.planRevision, receipt.tasks, receipt.drafts,
    inputs.story, inputs.tasks, existing]));
// Dev.9 could record the native Done Task as Backlog. Match only that historical
// publication state for an already accepted plan, never an unrelated state change.
const priorPublicationInputs = (inputs: Inputs): Inputs => ({ ...inputs, tasks: inputs.tasks.map(row =>
  object(row) && row.state === 'done' && typeof row.description === 'string' && nativeTaskDone(row.description)
    ? { ...row, state: 'backlog' } : row) });
const trackingEnabled = async (root: string): Promise<boolean> => {
  const result = await callNativeWorkflow(root, 'workflow_tracking_status', {});
  return result.ok && object(result.value) && result.value.enabled === true;
};
const readPlan = async (root: string, path: string) => await safePath(root, path)
  ? readFile(path, 'utf8').catch(() => undefined) : undefined;

/** The native orchestrator reviews these exact normalized bytes in the same call.
 * A caller cannot submit an acceptance flag, task ID, or fabricated review result. */
export const reviewNativePlan = async (root: string, story: string, content: string, source: string, kinds: readonly string[]) => {
  const result = await callNativeWorkflow(root, 'write-spec', { ticket_id: story, spec_kind: 'implementation-plan',
    draft_content: content, source_text: source, existing_artifacts: kinds }, 'agentic-orchestrator');
  const value = result.ok && object(result.value) ? result.value : undefined;
  const output = object(value?.output) ? value.output : undefined;
  return value?.status === 'completed' && text(value.task_id) && output?.ticket_id === story
    && output.spec_kind === 'implementation-plan' && output.artifact_scope === 'tracker'
    && output.mode === 'completed' && output.critiques === ''
    ? { kind: 'accepted' as const, task: value.task_id }
    : { kind: 'rejected' as const, instruction: text(output?.critiques) ? output.critiques
      : result.ok ? 'Native write-spec did not accept the submitted content.' : result.error.message };
};

const snapshot = async (io: ProjectIO, story: string, tasks: () => Promise<readonly unknown[] | null>, artifacts: () => Promise<readonly unknown[] | null>): Promise<Inputs | undefined> => {
  const result = await operate(io, { operation: 'get_work_item', ref: story })();
  const item = result.ok && result.value.status === 'completed' ? result.value.value : undefined;
  const [rows, children] = await Promise.all([artifacts(), tasks()]);
  return object(item) && item.id === story && item.kind === 'user_story' && item.state === 'backlog'
    && typeof item.description === 'string' && rows !== null && rows.every(isArtifact) && children !== null
    ? { story: { id: story, description: item.description }, tasks: children, artifacts: rows } : undefined;
};
const sourceText = (inputs: Inputs, original: string) => [inputs.story.description,
  ...inputs.artifacts.map(row => [row.kind,row.title,row.revision,row.content].join('\n')), original,
  ...inputs.tasks.map(row => object(row) ? [row.id,row.title,row.description].join('\n') : '')].join('\n\n');
const reviewInput = (event: unknown, story: string): string | undefined =>
  object(event) && event.kind === 'implementation-plan-review' && event.story === story && text(event.content)
    && event.content.length <= 250_000 ? event.content.replace(/^[\p{White_Space}\u001c-\u001f\uFEFF]+|[\p{White_Space}\u001c-\u001f\uFEFF]+$/gu, '') : undefined;

/** Commit one accepted revision. Existing receipt is the sole authority for replay. */
export const resumeImplementationPlan = async (root: string, io: ProjectIO, receipt: RefinementReceipt,
    tasks: () => Promise<readonly unknown[] | null>, artifacts: () => Promise<readonly unknown[] | null>,
    current: () => Promise<boolean>, store: Store, event?: unknown): Promise<Outcome> => {
  const path = resolve(root, receipt.planPath);
  const inputs = await snapshot(io, receipt.story, tasks, artifacts);
  const live = await readPlan(root, path);
  const saved = receipt.implementationPlan;
  if (inputs === undefined || live === undefined) return recover('Restore the exact Story, linked artifacts and canonical plan.');
  const content = reviewInput(event, receipt.story);
  if (event !== undefined && planningEvent(event) && content === undefined) return recover('Submit the complete native plan candidate for the same Story.');
  const expected = saved === undefined ? undefined : artifactOf(saved);
  const existing = inputs.artifacts.filter(row => !exactArtifact(row, expected));
  const matches = inputs.artifacts.filter(row => exactArtifact(row, expected));
  const digest = inputDigest(root, receipt, inputs, existing);
  if (existing.some(row => row.kind === 'implementation-plan') || matches.length > 1
    || saved !== undefined && ((digest !== saved.inputDigest && inputDigest(root, receipt, priorPublicationInputs(inputs), existing) !== saved.inputDigest) || saved.nativeVersion !== NATIVE_CODEX_RELEASE.version
      || content !== undefined && content !== saved.content || live !== saved.original && live !== saved.content))
    return recover('The plan revision, linked inputs or tracker artifact changed. Preserve and reconcile the exact recorded revision.');
  if (saved === undefined) {
    if (revision(live) !== receipt.planRevision) return recover('Restore the original Agile plan at its saved path.');
    if (content === undefined) return { kind: 'ready', receipt, artifacts: existing };
    if (content === live.trim()) return recover('Return the refined native Codex Workflows plan, not the unchanged Agile draft.');
    if (!await trackingEnabled(root)) return recover('Restore native workflow tracking before planning publication.');
    const reviewed = await reviewNativePlan(root, receipt.story, content, sourceText(inputs, live), existing.map(row => row.kind));
    if (reviewed.kind !== 'accepted') return recover(reviewed.instruction + ' Revise the same candidate and resubmit it through implementation-plan-review.');
    const accepted = { ...receipt, implementationPlan: { original: live, content, revision: revision(content),
      inputDigest: digest, nativeTask: reviewed.task, nativeVersion: NATIVE_CODEX_RELEASE.version } };
    const checked = await snapshot(io, receipt.story, tasks, artifacts);
    return checked !== undefined && inputDigest(root, receipt, checked, checked.artifacts) === digest
      && await readPlan(root, path) === live && await current() && store(accepted)
      ? { kind: 'ready', receipt: accepted, artifacts: existing }
      : recover('The planning receipt changed before acceptance could be saved. Resume the same Story.');
  }
  if (saved.complete === true) return live === saved.content && matches.length === 1
    ? { kind: 'ready', receipt, artifacts: existing }
    : recover('The completed plan no longer matches both verified surfaces. Reconcile without replacing it.');
  if (!await current() || !await trackingEnabled(root)) return recover('Restore the saved planning receipt and enabled native tracking.');
  const written = live === saved.content || (await writeText(root, path, saved.content, saved.original, 'python3', true)).ok;
  if (!written || !await current() || await readPlan(root, path) !== saved.content)
    return recover('The canonical plan changed or could not be saved. Preserve the accepted revision and resume.');
  const afterWrite = await snapshot(io, receipt.story, tasks, artifacts);
  if (afterWrite === undefined || !await current()
    || inputDigest(root, receipt, afterWrite, afterWrite.artifacts.filter(row => !exactArtifact(row, expected))) !== digest
    || afterWrite.artifacts.filter(row => exactArtifact(row, expected)).length > 1)
    return recover('The linked tracker artifacts changed during planning publication.');
  const artifact = artifactOf(saved);
  if (!afterWrite.artifacts.some(row => exactArtifact(row, artifact))) {
    const published = await io.local({ operation: 'publish_artifact', ref: receipt.story, artifact, expectedArtifacts: afterWrite.artifacts })();
    if (!published.ok) return recover('Plan publication was not confirmed. Resume the same accepted revision.');
  }
  const readback = await snapshot(io, receipt.story, tasks, artifacts);
  const final = readback?.artifacts.filter(row => exactArtifact(row, artifact));
  const complete = { ...receipt, implementationPlan: { ...saved, complete: true as const } };
  return readback !== undefined && final?.length === 1
    && inputDigest(root, receipt, readback, readback.artifacts.filter(row => !exactArtifact(row, artifact))) === digest
    && await readPlan(root, path) === saved.content && await current() && store(complete)
    ? { kind: 'ready', receipt: complete, artifacts: existing }
    : recover('Plan read-back or completion receipt failed. Resume the accepted revision without replanning.');
};

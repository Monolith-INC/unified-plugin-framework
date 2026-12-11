import { execFile, spawn } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fail, nodeProjectIO, object, operate, parseSettings, type Result, type WorkItem } from '@agent-plugins/project';
import { safePath } from './tooling-files.js';
import { collectReconciliationSources, type SourceCollection } from './reconciliation-sources.js';
import type { Progress } from './reconciliation-evidence.js';

const bridge = fileURLToPath(new URL('../scripts/reconcile-journal.py', import.meta.url));
const script = '.upf-tools/plugins/agent-continuity/source/skills/session-continue/scripts/session.py';
const processJson = (executable: string, args: readonly string[], cwd: string, input: unknown): Promise<unknown> => new Promise((resolve) => {
  const child = spawn(executable, args, { cwd, stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  const chunks: Buffer[] = [];
  let size = 0;
  const timer = setTimeout(() => child.kill('SIGKILL'), 30_000);
  child.stdout.on('data', (chunk: Buffer) => { size += chunk.length; if (size > 8 * 1024 * 1024) child.kill('SIGKILL'); else chunks.push(chunk); });
  child.on('error', () => { clearTimeout(timer); resolve(null); });
  child.stdin.on('error', () => { clearTimeout(timer); child.kill(); resolve(null); });
  child.on('close', (code) => { clearTimeout(timer); try { resolve(code !== null && size <= 8 * 1024 * 1024 ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null); } catch { resolve(null); } });
  child.stdin.end(JSON.stringify(input));
});
export interface RuntimeSettings { readonly journalRoot: string; readonly sourceRoots: readonly string[] }
export interface JournalView { readonly revision: string; readonly progress: Progress; readonly bad: readonly string[] }
export interface PreviewRuntime {
  readonly checkout: () => Promise<string | null>;
  readonly settings: (checkout: string) => Promise<RuntimeSettings | null>;
  readonly sources: (checkout: string, settings: RuntimeSettings, notes: readonly string[], python: string) => Promise<SourceCollection>;
  readonly revision: (checkout: string, settings: RuntimeSettings, chat: string, python: string) => Promise<string | null>;
  readonly journal: (checkout: string, chat: string, sources: SourceCollection, python: string) => Promise<JournalView | null>;
  readonly workItem: (checkout: string, ref: string) => Promise<Result<WorkItem>>;
  readonly commit: (checkout: string, ref: string) => Promise<boolean | null>;
}
const settings = async (checkout: string): Promise<RuntimeSettings | null> => {
  const raw = await nodeProjectIO(checkout).readSettings();
  if (!raw.ok || !parseSettings(raw.value).ok || !object(raw.value) || !object(raw.value.continuity)) return null;
  const value = raw.value.continuity;
  return typeof value.journalRoot === 'string' && value.journalRoot !== '' && (value.sourceRoots === undefined || Array.isArray(value.sourceRoots) && value.sourceRoots.every((item: unknown) => typeof item === 'string'))
    ? { journalRoot: value.journalRoot, sourceRoots: (value.sourceRoots ?? []) as readonly string[] } : null;
};
const runtimePath = async (checkout: string): Promise<string | null> => {
  const path = join(checkout, script);
  return await safePath(checkout, path) ? await realpath(path).catch(() => null) : null;
};
/** Invoke the existing project-local Agent Continuity runtime through its guarded transport. */
export const runContinuity = async (checkout: string, config: RuntimeSettings, python: string, input: unknown): Promise<unknown> => {
  const path = await runtimePath(checkout);
  return path === null || !await safePath(checkout, join(checkout, config.journalRoot)) ? null
    : processJson(python, ['-E', '-s', '-X', 'utf8', '-B', path, '--project', checkout, '--root', config.journalRoot], checkout, input);
};
const revision = async (checkout: string, config: RuntimeSettings, chat: string, python: string): Promise<string | null> => {
  const path = await runtimePath(checkout);
  if (path === null || !await safePath(checkout, join(checkout, config.journalRoot))) return null;
  const result = await processJson(python, ['-E', '-s', '-X', 'utf8', path, '--project', checkout, '--root', config.journalRoot], checkout, { operation: 'revision', chat, checkout });
  return object(result) && result.ok === true && typeof result.revision === 'string' && /^[a-f0-9]{64}$/.test(result.revision) ? result.revision : null;
};
const inspectJournal = async (checkout: string, chat: string, sources: SourceCollection, python: string, checkpoint?: unknown): Promise<unknown> => {
  const path = await runtimePath(checkout);
  if (path === null) return null;
  return processJson(python, ['-E', '-s', '-X', 'utf8', '-B', bridge, dirname(path)], checkout,
    { checkout, chat, files: sources.files.filter((file) => file.kind === 'journal'), checkpoint });
};
const journal = async (checkout: string, chat: string, sources: SourceCollection, python: string): Promise<JournalView | null> => {
  const result = await inspectJournal(checkout, chat, sources, python);
  return object(result) && typeof result.revision === 'string' && Array.isArray(result.bad) && result.bad.every((x: unknown) => typeof x === 'string') && object(result.progress)
    && ['orientation', 'decisions', 'evidence', 'unfinished'].every((key) => Array.isArray((result.progress as Record<string, unknown>)[key]) && ((result.progress as Record<string, unknown>)[key] as unknown[]).every((x) => typeof x === 'string')) ? result as unknown as JournalView : null;
};
const workItem = async (checkout: string, ref: string): Promise<Result<WorkItem>> => {
  const result = await operate(nodeProjectIO(checkout), { operation: 'get_work_item', ref })();
  return result.ok && result.value.status === 'completed' && object(result.value.value) && result.value.value.id === ref
    ? { ok: true, value: result.value.value as unknown as WorkItem } : fail('unavailable', 'Status unavailable.', 'Check the selected tracker.');
};
const git = (checkout: string, args: readonly string[]): Promise<{ readonly code: number; readonly output: string } | null> => new Promise((resolve) => {
  execFile('git', [...args], { cwd: checkout, timeout: 10_000, maxBuffer: 64 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }, (error, output) => {
    const code = error === null ? 0 : typeof error.code === 'number' ? error.code : -1;
    resolve(code < 0 ? null : { code, output: output.trim() });
  });
});
const commit = async (checkout: string, ref: string): Promise<boolean | null> => {
  const history = await git(checkout, ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD']);
  if (history?.code !== 0 || !history.output.startsWith('refs/remotes/origin/')) return null;
  const type = await git(checkout, ['cat-file', '-t', ref]);
  if (type?.code !== 0 || type.output !== 'commit') return null;
  const member = await git(checkout, ['merge-base', '--is-ancestor', ref, history.output]);
  return member?.code === 0 ? true : null;
};
export const nodePreviewRuntime = (cwd: string): PreviewRuntime => ({ checkout: () => realpath(cwd).catch(() => null), settings,
  sources: (checkout, config, notes, python) => collectReconciliationSources({ checkout, ...config, notes, python }), revision, journal, workItem,
  commit });

const reconciliationRequest = (checkout: string, chat: string, revision: string, approvalId: string, progress: Progress) =>
  ({ operation: 'checkpoint', chat, checkout, expectedRevision: revision,
    event: { id: `reconcile:${approvalId}`, kind: 'task', outcome: 'succeeded', progress } });

/** Look up an exact recorded event in already-confined bytes without acquiring a writer lock. */
export const readReconciliationReplay = async (checkout: string, chat: string, sources: SourceCollection, revision: string,
  approvalId: string, progress: Progress, python: string): Promise<string | null> => {
  const result = await inspectJournal(checkout, chat, sources, python, reconciliationRequest(checkout, chat, revision, approvalId, progress));
  return object(result) && typeof result.sessionId === 'string' && result.sessionId !== '' ? result.sessionId : null;
};

/** The installed runtime owns locking and conditional checkpointing. */
export const checkpointReconciliation = async (checkout: string, config: RuntimeSettings, chat: string, revisionToken: string, approvalId: string, progress: Progress, python = 'python3'): Promise<unknown> => {
  const path = await runtimePath(checkout);
  if (path === null || !await safePath(checkout, join(checkout, config.journalRoot))) return null;
  const args = ['-E', '-s', '-X', 'utf8', path, '--project', checkout, '--root', config.journalRoot];
  const probe = await processJson(python, args, checkout, { operation: 'revision', chat, checkout, expectedRevision: revisionToken });
  if (!object(probe) || probe.ok !== false || probe.code !== 'invalid-revision') return null;
  return processJson(python, args, checkout,
    reconciliationRequest(checkout, chat, revisionToken, approvalId, progress));
};

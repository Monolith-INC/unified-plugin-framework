import { join } from 'node:path';
import { sha256 } from '@agent-plugins/compiler';
import { fail, nodeProjectFiles, object, ok, parseJson, text, type Result } from '@agent-plugins/project';
import type { CliIo } from './index.js';
import { directory, safePath } from './tooling-files.js';

const USAGE = 'Usage: agent-plugin review-walkthrough offer|answer <json> with provider, repository, ref and revision. The answer action also requires accepted or declined.';

type Answer = 'accepted' | 'declined';
type Operation = { readonly kind: 'offer' } | { readonly kind: 'answer'; readonly answer: Answer };
type Request = Operation & { readonly provider: string; readonly repository: string; readonly ref: string; readonly revision: string };
type Receipt = { readonly revision: string; readonly status: 'offered' | Answer };
type Outcome = { readonly kind: 'offer' | 'pending' | Answer | 'review-changed' | 'not-offered' | 'already-decided' };
type Transition = { readonly outcome: Outcome; readonly write?: Receipt };
const invalid = () => fail('invalid-walkthrough-request', USAGE, 'Use the pull request identity and exact revision from the completed review.');
const isAnswer = (value: unknown): value is Answer => value === 'accepted' || value === 'declined';
const receipt = (value: unknown): value is Receipt => object(value) && text(value.revision)
  && (value.status === 'offered' || isAnswer(value.status));

const parseRequest = ([action, raw, ...extra]: readonly string[]): Result<Request> => {
  const parsed = raw === undefined ? invalid() : parseJson(raw);
  const value = parsed.ok ? parsed.value : undefined;
  if (!object(value) || !text(value.provider) || !text(value.repository) || !text(value.ref) || !text(value.revision) || extra.length > 0) return invalid();
  const identity = { provider: value.provider, repository: value.repository, ref: value.ref, revision: value.revision };
  switch (action) {
    case 'offer': return ok({ ...identity, kind: 'offer' });
    case 'answer': return isAnswer(value.answer) ? ok({ ...identity, kind: 'answer', answer: value.answer }) : invalid();
    default: return invalid();
  }
};

const offer = (revision: string, prior: Receipt | null): Transition => {
  const priorStatus = prior?.status ?? 'offered';
  const kind = prior === null ? 'offer' : priorStatus === 'offered' ? 'pending' : priorStatus;
  return { outcome: { kind }, ...(prior?.revision === revision ? {} : { write: { revision, status: priorStatus } }) };
};

const respond = (revision: string, answer: Answer, prior: Receipt): Transition => {
  switch (true) {
    case prior.revision !== revision: return { outcome: { kind: 'review-changed' } };
    case prior.status === answer: return { outcome: { kind: answer } };
    case isAnswer(prior.status): return { outcome: { kind: 'already-decided' } };
    default: return { outcome: { kind: answer }, write: { revision, status: answer } };
  }
};

const transition = (request: Request, prior: Receipt | null): Transition => {
  switch (request.kind) {
    case 'offer': return offer(request.revision, prior);
    case 'answer': return prior === null ? { outcome: { kind: 'not-offered' } } : respond(request.revision, request.answer, prior);
  }
};

const decide = async (root: string, request: Request): Promise<Result<Outcome>> => {
  const destination = await directory(root, join(root, '.upf-tools', 'review-walkthrough'));
  if (!destination.ok) return destination;
  const path = join(destination.value, `${sha256(JSON.stringify([request.provider, request.repository, request.ref]))}.json`);
  if (!(await safePath(root, path))) return fail('unsafe-walkthrough-record', 'The review receipt follows a link.', 'Preserve the receipt and reconcile its project path before continuing.');
  const raw = await nodeProjectFiles.read(path)();
  if (!raw.ok) return raw;
  if (raw.value !== null && !receipt(raw.value)) return fail('invalid-walkthrough-record', 'The review receipt is unreadable.', 'Preserve the receipt and reconcile it before asking again.');
  const next = transition(request, raw.value);
  if (next.write === undefined) return ok(next.outcome);
  const saved = await nodeProjectFiles.write(path, next.write, raw.value)();
  return saved.ok ? ok(next.outcome) : saved;
};

export const runReviewWalkthrough = async (args: readonly string[], io: CliIo): Promise<number> => {
  const parsed = parseRequest(args);
  const result = parsed.ok ? await decide(io.cwd(), parsed.value) : parsed;
  switch (result.ok) {
    case true: io.out(JSON.stringify(result.value)); return 0;
    case false: io.err(JSON.stringify(result.error)); return parsed.ok ? 1 : 2;
  }
};

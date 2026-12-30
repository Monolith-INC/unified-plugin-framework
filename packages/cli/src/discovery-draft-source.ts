import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, opendirSync, readSync, realpathSync, type Dir } from 'node:fs';
import { join, resolve } from 'node:path';

export type DraftSource = { readonly project: string; readonly path: string; readonly revision: string; readonly status: 'unpublished'; readonly candidateSet: string };
export type DraftCandidate = { readonly key: string; readonly title: string; readonly description: string; readonly draft: DraftSource };
type DraftResult = { readonly kind: 'complete'; readonly candidates: readonly DraftCandidate[] } | { readonly kind: 'incomplete'; readonly reason: string };
type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: string };
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const invalid = (reason: string): Result<never> => ({ ok: false, reason });
const limit = 256 * 1024;
const digest = (content: string) => `sha256:${createHash('sha256').update(content).digest('hex')}`;
export const validDraftKey = (key: string) => /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/u.test(key);
const matches = (name: string, key: string) => name === `${key}.md` || name.startsWith(`${key}-`) && name.endsWith('.md');
const matchingNames = (dir: Dir, key: string, count = 0, found: readonly string[] = []): Result<readonly string[]> => {
  const entry = dir.readSync();
  if (entry === null) return ok(found);
  if (count >= 1000) return invalid('Backlog directory exceeds the search limit.');
  const next = matches(entry.name, key) ? [...found, entry.name] : found;
  if (next.length > 20) return invalid('Too many matching drafts.');
  return matchingNames(dir, key, count + 1, next);
};
const readBounded = (path: string): Result<string> => {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > limit || (stat.mode & 0o444) === 0) return invalid('Source is not a readable bounded regular file.');
    const buffer = Buffer.alloc(limit + 1);
    const length = readSync(fd, buffer, 0, buffer.length, 0);
    return length > limit || length !== stat.size ? invalid('Source changed or exceeds the size limit.') : ok(buffer.toString('utf8', 0, length));
  } finally { closeSync(fd); }
};
const draftHeading = (description: string) => description.match(/^#[ \t]+(.+)$/mu)?.[1]?.trim();
const draftHeadingKey = (heading: string | undefined) => heading?.match(/^([A-Za-z0-9]+(?:-[A-Za-z0-9]+)+)(?=\s|[:—–]|$)/u)?.[1];
const readCandidate = (project: string, name: string, key: string): Result<Omit<DraftCandidate, 'draft'> & { readonly draft: Omit<DraftSource, 'candidateSet'> }> => {
  const path = join(project, 'backlog', name);
  const content = readBounded(path);
  if (!content.ok) return content;
  const description = content.value;
  const heading = draftHeading(description);
  const headingKey = draftHeadingKey(heading);
  if ((name !== key + '.md' || headingKey !== undefined) && headingKey !== key)
    return invalid('A suffixed draft filename needs a heading with the exact indexed key.');
  const title = heading?.replace(new RegExp('^' + key + '\\s*[:—–-]\\s*', 'u'), '').trim();
  return !title ? invalid('Draft has no readable title.') : ok({ key, title, description, draft: { project, path: 'backlog/' + name, revision: digest(description), status: 'unpublished' } });
};
const indexKeys = (content: string): Result<readonly string[]> => {
  const rows = content.split(/\r?\n/u).filter((line) => /^\s*\|/u.test(line));
  const cells = rows.map((row) => row.trim().split('|').slice(1, -1).map((cell) => cell.trim()));
  if (cells.length < 2 || cells[0]?.[0] !== 'ID' || !cells[1]?.every((cell) => /^:?-{3,}:?$/u.test(cell))) return invalid('Draft index is malformed.');
  const data = cells.slice(2);
  if (data.some((row) => row.length !== cells[0]?.length || !validDraftKey(row[0] ?? ''))) return invalid('Draft index is malformed.');
  return ok(data.map((row) => row[0] ?? ''));
};
/** Read only the project's conventional, non-recursive backlog directory for indexed draft intake. */
export const findDraftSources = (root: string, key: string): DraftResult => {
  if (!validDraftKey(key)) return { kind: 'incomplete', reason: 'The reference is not a safe whole draft key.' };
  try {
    const project = realpathSync(resolve(root));
    const folder = join(project, 'backlog');
    try { if (!lstatSync(folder).isDirectory()) return { kind: 'incomplete', reason: 'Backlog is not a directory.' }; }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { kind: 'complete', candidates: [] }; throw error; }
    const dir = opendirSync(folder);
    try {
      const selected = matchingNames(dir, key);
      if (!selected.ok) return { kind: 'incomplete', reason: selected.reason };
      const indexPath = join(folder, 'README.md');
      const index = (() => { try { return readBounded(indexPath); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return ok(null); throw error; } })();
      if (!index.ok) return { kind: 'incomplete', reason: index.reason };
      const indexed = index.value === null ? ok(null) : indexKeys(index.value);
      // A readable but unrelated malformed index cannot identify this reference
      // as a local draft when the complete bounded filename scan found none.
      if (!indexed.ok) return selected.value.length === 0 && index.value !== null && !index.value.includes(key)
        ? { kind: 'complete', candidates: [] } : { kind: 'incomplete', reason: indexed.reason };
      if (selected.value.length === 0 && !indexed.value?.includes(key)) return { kind: 'complete', candidates: [] };
      if (indexed.value === null || indexed.value.filter(item => item === key).length !== 1)
        return { kind: 'incomplete', reason: 'Confirm the exact key once in backlog/README.md before opening the draft.' };
      if (selected.value.length === 0) return { kind: 'incomplete', reason: 'Indexed draft has no matching file.' };
      const candidates = selected.value.map((name) => readCandidate(project, name, key));
      const failed = candidates.find((candidate) => !candidate.ok);
      if (failed !== undefined && !failed.ok) return { kind: 'incomplete', reason: failed.reason };
      const verified = candidates.flatMap((candidate) => candidate.ok ? [candidate.value] : []);
      const candidateSet = digest(JSON.stringify([index.value, verified.map(({ draft }) => [draft.path, draft.revision]).sort()]));
      return { kind: 'complete', candidates: verified.map((candidate) => ({ ...candidate, draft: { ...candidate.draft, candidateSet } })) };
    } finally { dir.closeSync(); }
  } catch (error) { return { kind: 'incomplete', reason: error instanceof Error ? error.message : 'Draft search failed.' }; }
};
/** Convert an explicitly named direct backlog file to its indexed key and verify it using the same finder. */
export const findDraftPath = (root: string, path: string): DraftResult => {
  const name = /^backlog\/([^/\\]+\.md)$/u.exec(path)?.[1];
  if (name === undefined || name === 'README.md') return { kind: 'incomplete', reason: 'Use an exact direct backlog Markdown file.' };
  try {
    const project = realpathSync(resolve(root));
    const folder = join(project, 'backlog');
    if (!lstatSync(folder).isDirectory()) return { kind: 'incomplete', reason: 'Backlog is not a directory.' };
    const content = readBounded(join(folder, name));
    if (!content.ok) return { kind: 'incomplete', reason: content.reason };
    const key = draftHeadingKey(draftHeading(content.value)) ?? name.slice(0, -3);
    if (!validDraftKey(key)) return { kind: 'incomplete', reason: 'The draft needs its exact indexed key.' };
    const result = findDraftSources(project, key);
    if (result.kind === 'incomplete') return result;
    const candidates = result.candidates.filter(({ draft }) => draft.path === path);
    return candidates.length === 1 ? { kind: 'complete', candidates } : { kind: 'incomplete', reason: 'The exact draft is not indexed.' };
  } catch (error) { return { kind: 'incomplete', reason: error instanceof Error ? error.message : 'Draft path lookup failed.' }; }
};
/** Re-read the exact recorded source and reject a changed project, source, or candidate set. */
export const verifyDraftSource = (root: string, key: string, saved: DraftSource): boolean => {
  const result = findDraftSources(root, key);
  return result.kind === 'complete' && result.candidates.some(({ draft }) =>
    draft.project === saved.project && draft.path === saved.path && draft.revision === saved.revision && draft.status === saved.status && draft.candidateSet === saved.candidateSet);
};

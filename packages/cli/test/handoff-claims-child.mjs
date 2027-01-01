import childProcess from 'node:child_process';
import {appendFile, readFile} from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {join} from 'node:path';

const [project, state, mode, boundary, side] = process.argv.slice(2);
const cut = (point, when) => {
  if (point === boundary && when === side) process.exit(42);
};
const execFile = childProcess.execFile;
childProcess.execFile = (program, args, options, callback) => {
  const writesClaim = args[3]?.endsWith('-review-setup.json');
  const point = mode === 'finish' ? 'completion' : 'claim';
  if (writesClaim) cut(point, 'before');
  // Unknown writer failure before any publication: must not be recovered as success.
  if (writesClaim && point === boundary && side === 'unknown-before')
    return execFile(program, ['-I', '-c', 'raise SystemExit(17)'], options, callback);
  return execFile(program, args, options, (...result) => {
    if (writesClaim) cut(point, 'after');
    // A real successful atomic write, followed by a lost writer response.
    if (writesClaim && point === boundary && result[0] === null && result[1].trim() === 'written') {
      if (side === 'lost-response') return callback(new Error('Writer response lost after publishing bytes'), '', '');
      // A writer may report denial after replacement (e.g., final lease cleanup).
      if (side === 'denied-after') return callback(null, 'write-denied', '');
    }
    callback(...result);
  });
};
syncBuiltinESMExports();

const {manageHandoffs, recordHandoffs} = await import('../dist/tooling-handoffs.js');
const {parseBootstrap} = await import('../dist/tooling-input.js');
const task = 'review-setup';
const plan = parseBootstrap({host: 'codex', python: 'python3', workflows: ['implementation'], pluginRoots: [],
  knowledge: {knowledgeRoot: 'knowledge', documentMode: 'shared', docsRoot: 'docs', vaultRoot: 'docs'}}).value;
const probes = join(project, 'probes');
const effects = join(project, 'effects');
const tokens = join(project, 'tokens');
const ready = async () => {
  await appendFile(probes, 'probe\n');
  return readFile(effects, 'utf8').then(text => text !== '', () => false);
};
const call = (action, now = 0) => manageHandoffs(project, state, {...action, task}, ready, now);
const run = async () => {
  if (mode === 'setup') return recordHandoffs(project, state, plan, [task]);
  if (mode === 'list') return call({kind: 'list'});
  if (mode === 'active' || mode === 'expired') return call({kind: 'claim'}, mode === 'active' ? 1 : 2_000_000);
  if (mode === 'finish') return call({kind: 'finish', token: await readFile(tokens, 'utf8')}, 2);
  const claim = await call({kind: 'claim'});
  if (!claim.ok || claim.value.status !== 'claimed') return claim;
  await appendFile(tokens, claim.value.token);
  cut('effect', 'before');
  await appendFile(effects, 'effect\n');
  cut('effect', 'after');
  return claim;
};
console.log(JSON.stringify(await run()));

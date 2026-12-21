import childProcess from 'node:child_process';
import { writeFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';

const [project, state, upgrades, operation, boundary, side] = process.argv.slice(2);
const pending = join(project, '.upf-tools', 'pending-tasks.json');
const execFile = childProcess.execFile;
childProcess.execFile = (file, args, options, callback) => {
  const hit = boundary === 'manifest' && args[3] === pending;
  if (hit && side === 'edit') writeFileSync(pending, '{"user":"edit"}');
  if (hit && side === 'before') process.exit(42);
  return execFile(file, args, options, (...result) => {
    if (hit && side === 'after') process.exit(42);
    callback(...result);
  });
};
const rename = fs.rename;
fs.rename = async (source, target) => {
  const hit = boundary === 'receipt' && target.startsWith(state)
    || boundary === 'restore-direction' && target.startsWith(upgrades) && source.endsWith('.handoff')
    || boundary === 'complete' && target.startsWith(upgrades) && source.endsWith('.complete');
  if (hit && side === 'before') process.exit(42);
  await rename(source, target);
  if (hit && side === 'after') process.exit(42);
};
syncBuiltinESMExports();

const { parseBootstrap } = await import('../dist/tooling-input.js');
const { manageHandoffs, recordHandoffs, recoverHandoffs } = await import('../dist/tooling-handoffs.js');
const {inspectLegacyHandoff, verifyPublishedHandoff} = await import('../dist/tooling-handoff-transaction.js');
const { openUpgradeJournal, releaseIdentity } = await import('../dist/tooling-upgrade-journal.js');
const task = 'review-setup';
const plan = parseBootstrap({host: 'codex', python: 'python3', workflows: ['discovery'], pluginRoots: [],
  knowledge: {knowledgeRoot: 'knowledge', documentMode: 'shared', docsRoot: 'docs', vaultRoot: 'docs'}}).value;
const run = async () => {
  if (operation === 'claim') {
    const calls = [];
    const checked = await manageHandoffs(project, state, {kind: 'claim', task}, async kind => {
      calls.push(kind);
      return true;
    });
    return { checked, calls };
  }
  if (operation === 'baseline') return recordHandoffs(project, state, plan, ['knowledge-discovery']);
  const accepted = operation === 'changed-plan' ? { ...plan, python: 'different-python' } : plan;
  const opened = await openUpgradeJournal(project, upgrades, accepted, releaseIdentity('handoff fixture'), true);
  if (!opened.ok) return opened;
  const journal = opened.value;
  const complete = () => journal.complete(intent => verifyPublishedHandoff(project, state, intent));
  if (operation === 'complete') return complete();
  const recovered = await recoverHandoffs(project, state, plan, journal);
  if (!recovered.ok || journal.phase === 'complete' || operation === 'recover') return recovered;
  const legacy = operation === 'legacy-install' ? await inspectLegacyHandoff(project, state, plan) : {ok: true, value: null};
  if (!legacy.ok) return legacy;
  const published = await recordHandoffs(project, state, plan, [task], journal, legacy.value ?? undefined);
  return published.ok ? complete() : published;
};
console.log(JSON.stringify(await run()));

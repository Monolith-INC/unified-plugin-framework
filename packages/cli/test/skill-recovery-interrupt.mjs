import fs from 'node:fs/promises';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

const boundary = process.env.UPF_TEST_SKILL_BOUNDARY;
const timing = process.env.UPF_TEST_SKILL_TIMING;
const exit = () => process.exit(97);
const rename = fs.rename;
const cp = fs.cp;
const execFile = childProcess.execFile;

fs.cp = async (source, target, options) => {
  const interrupt = boundary === 'stage' && target.includes('/staging/') && source.includes('/plugins/');
  if (interrupt && timing === 'before') exit();
  const result = await cp(source, target, options);
  if (boundary === 'edit-during-staging' && target.includes('/staging/') && source.includes('/plugins/')) {
    await fs.writeFile(new URL('.codex/skills/skill/notes.txt', `file://${process.argv[2]}/`), 'local during stage\n');
  }
  if (interrupt && timing === 'after') exit();
  return result;
};
fs.rename = async (source, target) => {
  const interrupt = boundary === 'backup' ? target.includes('/retired-skills/')
    : boundary === 'restore' ? source.endsWith('/restore') && target.endsWith('/.codex/skills/skill')
      : boundary === 'promote' && source.includes('/staging/') && target.endsWith('/.codex/skills/skill');
  if (interrupt && timing === 'before') exit();
  const result = await rename(source, target);
  if (interrupt && timing === 'after') exit();
  return result;
};
childProcess.execFile = (file, args, options, callback) => {
  if (boundary !== 'complete' || !args[3]?.includes('/skill-upgrades/') || args.includes('--read'))
    return execFile(file, args, options, callback);
  let completion = false;
  const child = execFile(file, args, options, (error, output, diagnostics) => {
    if (completion && !error && output.trim() === 'written' && timing === 'after') exit();
    callback(error, output, diagnostics);
  });
  const end = child.stdin.end.bind(child.stdin);
  child.stdin.end = input => {
    completion = JSON.parse(JSON.parse(input).content).phase === 'complete';
    if (completion && timing === 'before') exit();
    return end(input);
  };
  return child;
};
syncBuiltinESMExports();

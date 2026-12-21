import childProcess from 'node:child_process';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';

const [project, boundary] = process.argv.slice(2);
const manifest = join(project, '.upf-tools', 'pending-tasks.json');
const receipt = join(process.env.XDG_STATE_HOME, 'unified-plugin-framework', 'handoffs');
const execFile = childProcess.execFile;
childProcess.execFile = (file, args, options, callback) => execFile(file, args, options, (...result) => {
  if (boundary === 'manifest' && args[3] === manifest && args.length === 4 && result[0] === null) process.exit(42);
  callback(...result);
});
const rename = fs.rename;
fs.rename = async (source, target) => {
  await rename(source, target);
  if (boundary === 'receipt' && target.startsWith(receipt)) process.exit(42);
};
syncBuiltinESMExports();

const { run } = await import('../dist/index.js');
process.exitCode = await run(['project', 'bootstrap', '--apply', '--input', 'setup.json', '--project', project]);

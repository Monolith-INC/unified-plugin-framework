import fs from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {basename, join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';

const {UPF_TEST_GATE: gate, UPF_TEST_ROLE: role, XDG_STATE_HOME: state} = process.env;
const rename = fs.rename;
const stat = fs.stat;
const release = join(gate, 'release');

fs.rename = async (from, to) => {
  if (role === 'recovering' && to.startsWith(join(state, 'unified-plugin-framework', 'handoffs'))) {
    await fs.writeFile(join(gate, 'recovering'), String(process.pid));
    while (!await stat(release).then(() => true, () => false)) await wait(25);
  }
  return rename(from, to);
};
fs.stat = async (...args) => {
  const result = await stat(...args);
  if (['contender', 'direct'].includes(role) && basename(String(args[0])) === 'installer.lock')
    await fs.writeFile(join(gate, role), String(process.pid));
  return result;
};
syncBuiltinESMExports();

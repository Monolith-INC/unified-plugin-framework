import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, readdirSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

export const cli = fileURLToPath(new URL('../dist/index.js', import.meta.url));

export const discoveryTestProject = (test, prefix) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  const clients = [];
  test.after(async () => {
    await Promise.all(clients.map((client) => client.close()));
    await rm(root, { recursive: true, force: true });
  });
  const connect = async (capabilities, command = 'serve-entry') => {
    const client = new Client({ name: 'discovery-test', version: '1.0.0' }, { capabilities });
    const location = command === 'serve-entry'
      ? { args: [cli, 'question', command, '--project', root] }
      : { args: [cli, 'question', command], cwd: root };
    clients.push(client);
    await client.connect(new StdioClientTransport({ command: process.execPath, ...location, stderr: 'pipe' }));
    return client;
  };
  return { root, connect };
};

export const latestDiscoveryRecord = (root) => {
  const records = join(root, '.upf-tools', 'discovery-sessions');
  const [directory] = readdirSync(records);
  const folder = join(records, directory);
  const latest = readdirSync(folder).filter((name) => /^\d{12}\.json$/.test(name)).sort().at(-1);
  return JSON.parse(readFileSync(join(folder, latest), 'utf8'));
};

export const waitForForm = (prompt, result) => Promise.race([
  prompt,
  result.then((reply) => assert.fail(`Expected a native form before ${JSON.stringify(reply)}`)),
]);

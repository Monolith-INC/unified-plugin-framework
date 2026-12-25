import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readRegistrationSources } from '../dist/tooling-registration-sources.js';
const testPython=process.platform==='win32'?'python':'python3.12';

test('reads confined host inputs without writing', async () => {
  const root = await mkdtemp(join(tmpdir(), 'registration-sources-'));
  try {
    await mkdir(join(root, '.codex'));
    await mkdir(join(root, '.claude'));
    await writeFile(join(root, '.codex/hooks.json'), '{"hooks":[]}');
    await writeFile(join(root, '.codex/config.toml'), '[mcp_servers.example]\ncommand = "x"\n');
    await writeFile(join(root, '.claude/settings.json'), '{bad');
    await writeFile(join(root, '.mcp.json'), '{"servers":{}}');
    const before = await Promise.all(['.codex/hooks.json', '.codex/config.toml', '.claude/settings.json', '.mcp.json'].map(p => readFile(join(root, p), 'utf8')));
    const codex = await readRegistrationSources(root, 'codex', testPython);
    const claude = await readRegistrationSources(root, 'claude', testPython);
    assert.deepEqual(codex.map(x => x.status), ['parsed', 'parsed']);
    assert.equal(codex[1].value.mcp_servers.example.command, 'x');
    assert.deepEqual(claude.map(x => x.status), ['failure', 'absent', 'parsed']);
    assert.equal(claude[0].reason, 'malformed');
    assert.deepEqual(await Promise.all(['.codex/hooks.json', '.codex/config.toml', '.claude/settings.json', '.mcp.json'].map(p => readFile(join(root, p), 'utf8'))), before);
    assert.deepEqual((await readdir(join(root, '.claude'))).sort(), ['settings.json']);
  } finally { await rm(root, { recursive: true, force: true }); }
});

import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtemp, mkdir, realpath, rm } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { sweepSetupWrites, writeText } from '../dist/tooling-files.js';

test('a no-input sweep waits for the native result without touching the closed stdin', async t => {
  const project = await realpath(await mkdtemp(join(tmpdir(), 'upf-writer-transport-')));
  t.after(() => rm(project, { recursive: true, force: true }));
  await mkdir(join(project, '.upf-tools', 'write-locks'), { recursive: true, mode: 0o700 });
  const writes = [];
  const calls = [];
  const outputs = [
    [null, 'written\n', ''],
    [null, 'write-denied\n', ''],
    [new Error('native writer failed'), '', 'native failure diagnostic'],
    [null, 'written\n', ''],
  ];
  t.mock.method(childProcess, 'execFile', (_file, args, _options, callback) => {
    calls.push(args.at(-1));
    const result = outputs.shift();
    const stdin = new EventEmitter();
    // Reproduce the host race: the fast no-input child already exited and
    // any attempt to end its stdin raises EPIPE before the child callback.
    stdin.end = input => {
      writes.push(input);
      stdin.emit('error', Object.assign(new Error('EPIPE'), { code: 'EPIPE' }));
    };
    queueMicrotask(() => callback(...result));
    return { stdin };
  });
  syncBuiltinESMExports();
  try {
    assert.deepEqual(await sweepSetupWrites(project, 'python3'), { ok: true, value: '--sweep' });
    assert.equal((await sweepSetupWrites(project, 'python3')).error.code, 'write-denied');
    const crashed = await sweepSetupWrites(project, 'python3');
    assert.equal(crashed.ok, false);
    assert.match(crashed.error.message, /native failure diagnostic/);
    assert.deepEqual(writes, []);
    // Ordinary writes really have a payload and must still report input
    // transport failure rather than accepting a misleading later callback.
    const failed = await writeText(project, join(project, 'settings.json'), 'content', null, 'python3');
    assert.equal(failed.ok, false);
    assert.match(failed.error.message, /could not accept its input/);
    assert.equal(writes.length, 1);
    assert.deepEqual(JSON.parse(writes[0]), { content: 'content', previous: null, preserveMode: false });
    assert.deepEqual(calls, ['--sweep', '--sweep', '--sweep', join(project, 'settings.json')]);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

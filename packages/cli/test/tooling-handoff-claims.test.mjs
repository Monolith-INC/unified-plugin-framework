import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp, mkdir, readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

for (const boundary of ['claim', 'effect', 'completion']) {
  for (const side of ['before', 'after']) {
    test(`I8 resumes in fresh processes after ${side} task ${boundary}`, {skip: process.platform === 'win32'}, async () => {
      const root = await mkdtemp(join(tmpdir(), 'upf-claim-'));
      const project = join(root, 'project');
      await mkdir(project);
      const state = join(root, 'state');
      const child = fileURLToPath(new URL('./handoff-claims-child.mjs', import.meta.url));
      const run = (...args) => spawnSync(process.execPath, [child, project, state, ...args], {encoding: 'utf8'});
      const result = (...args) => {
        const observed = run(...args);
        assert.equal(observed.status, 0, observed.stderr || observed.error?.message);
        return JSON.parse(observed.stdout);
      };
      const count = async path => readFile(join(project, path), 'utf8').then(text => text.trim().split('\n').length, () => 0);
      assert.equal(result('setup').ok, true);
      if (boundary === 'completion') assert.equal(result('work').value.status, 'claimed');
      assert.equal(run(boundary === 'completion' ? 'finish' : 'work', boundary, side).status, 42);

      const noClaim = boundary === 'claim' && side === 'before';
      const didEffect = boundary === 'completion' || boundary === 'effect' && side === 'after';
      const completed = boundary === 'completion' && side === 'after';
      assert.equal(await count('effects'), didEffect ? 1 : 0);
      assert.deepEqual(result('list').value.tasks, completed ? [] : ['review-setup']);
      const before = await count('probes');
      if (noClaim) {
        assert.equal(result('work').value.status, 'claimed');
        assert.equal(result('finish').value.status, 'done');
      } else {
        assert.equal(result('active').value.status, completed ? 'ready' : 'busy');
        assert.equal(await count('probes'), before);
      }
      for (const attempt of [1, 2]) {
        const retry = result('expired');
        if (didEffect || noClaim) assert.equal(retry.value.status, 'ready');
        if (!didEffect && !noClaim) assert.equal(retry.error.code, 'handoff-task-uncertain');
        assert.equal(await count('probes'), before + (noClaim ? 2 : completed ? 0 : didEffect ? 1 : attempt));
        assert.equal(await count('effects'), didEffect || noClaim ? 1 : 0);
      }
    });
  }
}

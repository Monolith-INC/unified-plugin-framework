import assert from 'node:assert/strict';
import test from 'node:test';
import { trackerDiagnostics } from '../tracker-boundary.mjs';

test('shared tracker workflows may use capabilities without naming transport or provider', () => {
  assert.deepEqual(trackerDiagnostics('shared.ts', 'const mode = trackerCapabilities(settings.tracker.adapter).nativeStart;'), []);
});
test('the tracker boundary rejects imports, connector tool calls, and provider branches', () => {
  const violations = trackerDiagnostics('shared.ts', [
    'import { withAzureBrowserSession } from "@agent-plugins/project";',
    'const remote = config.adapter === "azure_devops";',
    'const tool = "repo_pull_request";',
  ].join('\n'));
  assert.deepEqual(violations.map(row=>[row.ruleId,row.line]), [['FIT-003',1],['FIT-003',2],['FIT-003',3]]);
});

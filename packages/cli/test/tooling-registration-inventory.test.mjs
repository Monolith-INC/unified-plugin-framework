import { test } from 'node:test';
import { deepStrictEqual } from 'node:assert';
import { inventoryRegistrations } from '../dist/tooling-registration-inventory.js';

test('classifies corroborated, edited and uncertain registrations without exposing definitions', () => {
  const identity = (name, host = 'codex', format = 'json') => ({ host, layer: 'project', kind: 'hook', name, format });
  const entry = (name, definition, provenance, host, format) => ({ identity: identity(name, host, format), definition, provenance });
  const proof = (owner, definition, receipt = true) => ({ owner, definition, receipt });
  const entries = [entry('a', 'secret', [proof('upf', 'secret')]), entry('b', 'owner-secret', [proof('owner', 'owner-secret')], 'claude'), entry('c', 'edited', [proof('upf', 'old')]), entry('d', 'x', []), entry('e', 'x', [proof('upf', 'x'), proof('owner', 'x')]), entry('f', 'x', [proof('upf', 'x', false)]), entry('a', 'secret', [proof('upf', 'secret')]), entry('g', 'x', [], 'codex', 'toml')];
  const before = structuredClone(entries);
  const result = inventoryRegistrations(entries, [identity('a'), identity('missing')]);
  deepStrictEqual(result.registrations.map(({ decision, reason }) => [decision, reason]), [['upf', 'verified'], ['owner', 'verified'], ['modified', 'changed-definition'], ['uncertain', 'missing-provenance'], ['uncertain', 'conflicting-provenance'], ['uncertain', 'missing-provenance'], ['upf', 'verified'], ['uncertain', 'missing-provenance']]);
  deepStrictEqual(result.missingExpectedIndexes, [1]);
  deepStrictEqual(result.duplicateIndexes, [[0, 6]]);
  deepStrictEqual(result.competingHookFormatIndexes, [[0, 2, 3, 4, 5, 6, 7]]);
  deepStrictEqual(entries, before);
});

test('duplicates use hook definitions and MCP names within a host layer', () => {
  const entry = (kind, definition, host = 'codex', layer = 'project') => ({ identity: { host, layer, kind, name: 'event', format: 'json' }, definition, provenance: [] });
  const result = inventoryRegistrations([entry('hook', 'matcher-a handler-1'), entry('hook', 'matcher-a handler-2'), entry('hook', 'matcher-a handler-1'), entry('hook', 'matcher-b handler-1'), entry('mcp', 'one'), entry('mcp', 'two'), entry('mcp', 'one', 'claude'), entry('mcp', 'one', 'codex', 'local')], []);
  deepStrictEqual(result.duplicateIndexes, [[0, 2], [4, 5]]);
});

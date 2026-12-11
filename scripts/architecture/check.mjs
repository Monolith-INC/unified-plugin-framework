import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { declaredWorkflows, loadPluginRoot } from '../../packages/core/dist/index.js';
import {
  adapterPlugins, bindingPins, LOCK_FILE, mappingDigest, parseLock, parseRange, pinFor, satisfies, WORKFLOWS,
} from '../../packages/workflows/dist/index.js';
import { analyzeDependencies } from './dependencies.mjs';
import { checkPureModules } from './functional-rules.mjs';
import { checkWorkspaceImports } from './imports.mjs';
import { checkTrackerBoundary } from './tracker-boundary.mjs';
import { readArchitecturePolicy, readWorkspaceManifests } from './policy.mjs';

const policyPath = 'docs/architecture/policy.json';
const baselinePath = 'docs/architecture/generated/baseline-inventory.json';
const requiredRules = ['FIT-001', 'FIT-002', 'FIT-003', 'FIT-004', 'FIT-005', 'FIT-006', 'FIT-008'];
const finding = (ruleId, path, message) => ({ ruleId, path, message });

const checkOperation = (name, operation, mapping, path) =>
  Array.isArray(mapping[operation]) && mapping[operation].length > 0 ? []
    : [finding('FIT-005', path, `${name} operation ${operation} requires a nonempty fulfillment.`)];

const checkAdapter = (name, actual, expected) => {
  if (actual === undefined || expected === undefined) {
    return [finding('FIT-005', baselinePath, `Workflow ${name} is missing from the registry or approved baseline.`)];
  }
  const path = expected.source;
  const version = actual.contractVersion === expected.version ? []
    : [finding('FIT-005', path, `${name} contract version changed from ${expected.version} to ${actual.contractVersion}.`)];
  const mapping = actual.fulfil ?? {};
  const unexpected = Object.keys(mapping).sort().filter(operation => !expected.operations.includes(operation))
    .map(operation => finding('FIT-005', path, `${name} has an unapproved operation ${operation}.`));
  return [...version, ...expected.operations.flatMap(operation => checkOperation(name, operation, mapping, path)), ...unexpected];
};

const checkBinding = (workflow, adapter, plugin, declarations, lock) => {
  const declared = declarations.find(entry => entry.name === plugin && declaredWorkflows(entry).includes(workflow));
  const pin = pinFor(lock, plugin, workflow);
  if (declared === undefined || pin === undefined) {
    return [finding('FIT-008', LOCK_FILE, `${workflow} requires declared plugin ${plugin} and its exact lock binding.`)];
  }
  const range = parseRange(declared.version);
  if (range === undefined || !satisfies(pin.version, range) || pin.contractVersion !== adapter.contractVersion
    || pin.mappingDigest !== mappingDigest(adapter)) {
    return [finding('FIT-008', LOCK_FILE, `Binding for ${plugin} in ${workflow} is stale or outside its declared range. Review and re-pin it.`)];
  }
  return [];
};

const checkBindings = (workflows, declarations, input) => {
  const parsed = parseLock(input);
  if (!parsed.ok) return [finding('FIT-008', LOCK_FILE, parsed.message)];
  const expected = Object.keys(workflows).sort().flatMap(workflow => adapterPlugins(workflows[workflow])
    .flatMap(plugin => checkBinding(workflow, workflows[workflow], plugin, declarations, parsed.lock)));
  const stale = parsed.lock.plugins.flatMap(pin => bindingPins(pin).filter(({ adapter }) =>
    !Object.hasOwn(workflows, adapter) || !adapterPlugins(workflows[adapter]).includes(pin.plugin))
    .map(({ adapter }) => finding('FIT-008', LOCK_FILE, `Unexpected binding for ${pin.plugin} in ${adapter}.`)));
  return [...expected, ...stale];
};

export const checkWorkflowContracts = ({ workflows, baseline, lock, declarations }) => {
  if (baseline === undefined || !Object.values(baseline).every(entry => Array.isArray(entry?.operations))) {
    return [finding('FIT-005', baselinePath, 'The approved workflow catalog must list operations for each workflow.')];
  }
  const names = [...new Set([...Object.keys(workflows), ...Object.keys(baseline)])].sort();
  const issues = names.flatMap(name => checkAdapter(name, workflows[name], baseline[name]));
  if (issues.length > 0) return issues;
  return checkBindings(workflows, declarations ?? [], lock);
};

const suites = [
  { name: 'Type-level workflow fulfillment', args: ['node_modules/typescript/bin/tsc', '-p', 'packages/workflows/test/tsconfig.json'] },
  { name: 'Compiler and workflow contract and law tests', args: ['--test', 'packages/compiler/test/**/*.test.mjs',
    'packages/workflows/test/**/*.test.mjs'] },
  { name: 'Architecture policy tests', args: ['--test', 'scripts/architecture/test/*.test.mjs'] },
];

const failureText = ({ error, stderr, stdout, status, signal }) => {
  const failed = (stdout ?? '').split(/\r?\n/).filter(line => /not ok|error TS/i.test(line)).slice(-8);
  return [error?.message, stderr?.trim(), ...failed].filter(Boolean).join('\n')
    || `Process ended with ${signal ?? `status ${status}`}.`;
};

export const runVerificationSuites = execute => suites.flatMap(({ name, args }) => {
  const result = execute(args);
  return result.status === 0 ? [] : [finding('FIT-005', args.at(-1), `${name} failed. ${failureText(result)}`)];
});

const readJson = async (root, path) => JSON.parse(await readFile(join(root, path), 'utf8'));
const checkInstalledContracts = async root => {
  const [baseline, lock] = await Promise.all([readJson(root, baselinePath), readJson(root, LOCK_FILE)]);
  return checkWorkflowContracts({ workflows: WORKFLOWS, baseline: baseline.workflows, lock,
    declarations: loadPluginRoot(root).onboardedPlugins });
};

const checkStatic = async (root, today) => {
  const manifests = await readWorkspaceManifests(root);
  const decoded = await readArchitecturePolicy(root, manifests, today);
  if (decoded.kind === 'invalid') return [finding('FIT-002', policyPath, decoded.message)];
  const policy = decoded.policy;
  const omitted = requiredRules.filter(id => !policy.ruleIds.includes(id));
  if (omitted.length > 0) return [finding('FIT-002', policyPath, `Policy is missing required rules: ${omitted.join(', ')}.`)];
  const dependencies = analyzeDependencies(manifests, policy);
  if (dependencies.kind === 'invalid') return [dependencies];
  const results = await Promise.all([
    checkWorkspaceImports(root, manifests, policy), checkPureModules(root, policy), checkInstalledContracts(root), checkTrackerBoundary(root),
  ]);
  return results.flat();
};

const run = async root => {
  const diagnostics = await checkStatic(root, new Date().toISOString().slice(0, 10));
  if (diagnostics.length > 0) return diagnostics;
  return runVerificationSuites(args => spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }));
};

const format = ({ ruleId, path, line, column, message }) => {
  const location = line === undefined ? path : `${path}:${line}:${column}`;
  return [ruleId, location, message].filter(Boolean).join(' ');
};

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  const diagnostics = await run(root).catch(error => [finding('FIT-005', 'scripts/architecture/check.mjs', error.message)]);
  const ok = diagnostics.length === 0;
  if (process.argv.includes('--json')) console.log(JSON.stringify({ ok, diagnostics }));
  if (!process.argv.includes('--json') && ok) console.log('Architecture policy, dependencies, boundaries and workflow contracts passed.');
  if (!process.argv.includes('--json') && !ok) console.error(diagnostics.map(format).join('\n'));
  process.exitCode = ok ? 0 : 1;
}

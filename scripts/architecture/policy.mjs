import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const POLICY_PATH = 'docs/architecture/policy.json';
const POLICY_FIELDS = ['schemaVersion', 'packages', 'ruleIds', 'pureModules', 'forbiddenImports', 'exceptions'];
const EXCEPTION_FIELDS = ['ruleId', 'path', 'fingerprint', 'rationale', 'owner', 'expiresOn', 'workItemRef'];
const pkgName = value => typeof value === 'string' && /^(?:@[a-z\d][a-z\d._-]*\/)?[a-z\d][a-z\d._-]*$/.test(value);
const text = value => typeof value === 'string' && value.trim().length > 0;
const record = value => typeof value === 'object' && value !== null && !Array.isArray(value);
const shape = (value, keys) => record(value) && Object.keys(value).length === keys.length
  && keys.every(key => Object.hasOwn(value, key));
const unique = values => new Set(values).size === values.length;
const list = (value, check) => Array.isArray(value) && value.every(check);
const exactFile = value => typeof value === 'string'
  && /^(?:[a-z\d_][a-z\d._-]*\/)*[a-z\d_][a-z\d._-]*\.[a-z\d]+$/i.test(value);
const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const ruleId = value => typeof value === 'string' && /^FIT-\d{3}$/.test(value);
const missingPackage = (expected, declared) => expected.find(id => !declared.includes(id));
const unknownPackage = (expected, declared) => declared.find(id => !expected.includes(id));
const duplicatePackage = ids => ids.find((id, index) => ids.indexOf(id) !== index);
const invalid = message => ({ kind: 'invalid', message });

const checkAllowance = (entry, key, known) => {
  const ids = entry[key];
  return list(ids, id => known.includes(id)) && unique(ids) ? undefined
    : `${entry.id}.${key} must list known workspace packages without duplicates.`;
};

const checkPackage = (entry, known) => checkAllowance(entry, 'production', known)
  ?? checkAllowance(entry, 'development', known);

const checkPackages = (packages, known) => {
  if (!list(packages, value => record(value) && pkgName(value.id))) return 'packages must contain exact package IDs.';
  const ids = packages.map(({ id }) => id);
  const duplicate = duplicatePackage(ids);
  if (duplicate !== undefined) return `Duplicate workspace package ${duplicate}.`;
  const unknown = unknownPackage(known, ids);
  if (unknown !== undefined) return `Unknown workspace package ${unknown}.`;
  const missing = missingPackage(known, ids);
  if (missing !== undefined) return `Missing workspace package ${missing}.`;
  return packages.map(entry => checkPackage(entry, known)
    ?? (shape(entry, ['id', 'production', 'development']) ? undefined : `Unexpected fields for ${entry.id}.`))
    .find(message => message !== undefined);
};

const importRule = (entry, known, rules) => shape(entry, ['ruleId', 'from', 'imports'])
  && rules.includes(entry.ruleId) && known.includes(entry.from)
  && list(entry.imports, pkgName) && entry.imports.length > 0 && unique(entry.imports);

const exceptionChecks = (rules, today) => ({
  ruleId: value => rules.includes(value),
  path: exactFile,
  fingerprint: value => typeof value === 'string' && /^sha256:[a-f\d]{64}$/.test(value),
  rationale: text,
  owner: text,
  expiresOn: date,
  workItemRef: value => typeof value === 'string' && /^[A-Z][A-Z\d]*-\d+$/.test(value),
});

const checkException = (entry, checks, today, index) => {
  if (!record(entry)) return `exceptions[${index}] must be an object.`;
  const field = EXCEPTION_FIELDS.find(key => !Object.hasOwn(entry, key) || !checks[key](entry[key]));
  if (field !== undefined) return `Invalid exceptions[${index}].${field}.`;
  if (!shape(entry, EXCEPTION_FIELDS)) return `Unexpected fields in exceptions[${index}].`;
  return entry.expiresOn <= today ? `Exception ${entry.ruleId} for ${entry.path} expired on ${entry.expiresOn}.` : undefined;
};

const checkRules = (policy, known) => {
  if (!list(policy.ruleIds, ruleId) || !policy.ruleIds.length || !unique(policy.ruleIds)) return 'ruleIds must be a nonempty list of unique FIT rule IDs.';
  if (!list(policy.pureModules, exactFile) || !unique(policy.pureModules)) return 'pureModules must list unique repository-relative source files.';
  if (!list(policy.forbiddenImports, entry => importRule(entry, known, policy.ruleIds))) return 'forbiddenImports must list a known rule, a workspace package and exact import names.';
  return undefined;
};

const checkExceptions = ({ exceptions, ruleIds }, today) => {
  if (!Array.isArray(exceptions)) return 'exceptions must be an array.';
  const checks = exceptionChecks(ruleIds, today);
  const message = exceptions.map((entry, index) => checkException(entry, checks, today, index))
    .find(value => value !== undefined);
  if (message !== undefined) return message;
  const keys = exceptions.map(({ ruleId, path, fingerprint }) => JSON.stringify([ruleId, path, fingerprint]));
  return unique(keys) ? undefined : 'Duplicate exception for the same rule, file and fingerprint.';
};

export const validatePolicy = (policy, workspacePackages, today) => {
  if (!shape(policy, POLICY_FIELDS)) return invalid('Policy must contain exactly the required fields.');
  if (policy.schemaVersion !== 1) return invalid('Unsupported schemaVersion. Expected 1.');
  if (!list(workspacePackages, pkgName) || workspacePackages.length === 0 || !unique(workspacePackages)) {
    return invalid('Workspace manifests must have unique, valid package names.');
  }
  if (!date(today)) return invalid('Validation date must be a real UTC date (YYYY-MM-DD).');
  const issue = checkPackages(policy.packages, workspacePackages) ?? checkRules(policy, workspacePackages)
    ?? checkExceptions(policy, today);
  return issue === undefined ? { kind: 'valid', policy } : invalid(issue);
};

const readJson = async path => JSON.parse(await readFile(path, 'utf8'));

const readManifest = async (root, name) => {
  const path = `packages/${name}/package.json`;
  try {
    return { path, manifest: await readJson(join(root, path)) };
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error(`${path}: ${error.message}`, { cause: error });
  }
};

// pnpm-workspace.yaml includes the immediate children of packages/.
export const readWorkspaceManifests = async root => {
  const dirs = await readdir(join(root, 'packages'), { withFileTypes: true });
  const names = dirs.filter(entry => entry.isDirectory() && !entry.name.startsWith('.')).map(entry => entry.name).sort();
  const manifests = await Promise.all(names.map(name => readManifest(root, name)));
  return manifests.filter(entry => entry !== null);
};

export const readArchitecturePolicy = async (root, manifests, today) => {
  try {
    const policy = await readJson(join(root, POLICY_PATH));
    return validatePolicy(policy, manifests.map(({ manifest }) => manifest?.name), today);
  } catch (error) {
    return invalid(error.message);
  }
};

const run = async () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  const manifests = await readWorkspaceManifests(root);
  const result = await readArchitecturePolicy(root, manifests, new Date().toISOString().slice(0, 10));
  switch (result.kind) {
    case 'valid':
      console.log(`Architecture policy covers ${manifests.length} workspace packages.`);
      return 0;
    case 'invalid':
      console.error(`${POLICY_PATH}: ${result.message}`);
      return 1;
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await run().catch(error => {
    console.error(error.message);
    return 1;
  });
}

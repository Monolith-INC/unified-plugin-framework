import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';

const codeFile = /\.[cm]?[jt]sx?$/i;
const productionFields = ['dependencies', 'optionalDependencies', 'peerDependencies'];
const fieldsFor = scope => scope === 'production' ? productionFields : [...productionFields, 'devDependencies'];
const packageHas = (specifier, id) => specifier === id || specifier.startsWith(`${id}/`);
const portable = (root, path) => relative(root, path).split(sep).join('/');
const inDirectory = (dir, path) => {
  const child = relative(dir, path);
  return child !== '..' && !child.startsWith(`..${sep}`) && !isAbsolute(child);
};

const childNodes = (node, source) => node.getChildren(source);
export const selectNodes = (source, select, node = source) => [
  ...select(node),
  ...childNodes(node, source).flatMap(child => selectNodes(source, select, child)),
];

const isRequireCall = node => ts.isCallExpression(node) && ts.isIdentifier(node.expression)
  && node.expression.text === 'require';

const specifierOf = node => {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier;
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) return node.argument.literal;
  if (ts.isExternalModuleReference(node)) return node.expression;
  if (!ts.isCallExpression(node)) return undefined;
  return isRequireCall(node) || node.expression.kind === ts.SyntaxKind.ImportKeyword ? node.arguments[0] : undefined;
};

export const importReferences = source => selectNodes(source, node => {
  const argument = specifierOf(node);
  return argument === undefined ? [] : [{ node: argument, value: ts.isStringLiteralLike(argument) ? argument.text : null }];
});

export const sourceDiagnostic = (root, source, node, ruleId, message) => {
  const path = portable(root, source.fileName);
  const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
  const fingerprint = 'sha256:' + createHash('sha256')
    .update(JSON.stringify([ruleId, path, line, character, message, source.text.replaceAll('\r\n', '\n')])).digest('hex');
  return { ruleId, path, line: line + 1, column: character + 1, fingerprint, message };
};

export const unwaived = (diagnostics, exceptions) => diagnostics.filter(diagnostic => !exceptions.some(exception =>
  exception.ruleId === diagnostic.ruleId && exception.path === diagnostic.path && exception.fingerprint === diagnostic.fingerprint));

const filesIn = async path => {
  try {
    const entries = await readdir(path, { recursive: true, withFileTypes: true });
    return entries.filter(entry => entry.isFile() && codeFile.test(entry.name))
      .map(entry => join(entry.parentPath, entry.name)).sort();
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
};

const optionsFor = (owner, folder) => {
  const config = [join(owner.dir, folder, 'tsconfig.json'), join(owner.dir, 'tsconfig.json')].find(ts.sys.fileExists);
  if (config === undefined) return { module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext };
  const input = ts.readConfigFile(config, ts.sys.readFile);
  if (input.error) throw new Error(`${config}: ${ts.flattenDiagnosticMessageText(input.error.messageText, '\n')}`);
  const parsed = ts.parseJsonConfigFileContent(input.config, ts.sys, dirname(config), undefined, config);
  const issue = parsed.errors.find(({ code }) => code !== 18003 && code !== 18002);
  if (issue) throw new Error(`${config}: ${ts.flattenDiagnosticMessageText(issue.messageText, '\n')}`);
  return parsed.options;
};

const pathOwners = (owners, path) => owners.find(owner => inDirectory(owner.dir, path));
const byName = (owners, value) => owners.find(owner => packageHas(value, owner.id));
const workspaceScope = (owners, value) => owners.some(({ id }) =>
  id.startsWith('@') && value.startsWith(id.slice(0, id.indexOf('/') + 1)));
const externalResolution = ({ value, node }, source, options, cache) => ts.resolveModuleName(
  value, source.fileName, options, ts.sys, cache, undefined, ts.getModeForUsageLocation(source, node, options),
).resolvedModule;

const pathHint = (value, source, options, owners) => {
  if (value.startsWith('.')) return pathOwners(owners, resolve(dirname(source.fileName), value));
  const entries = Object.entries(options.paths ?? {});
  return entries.flatMap(([pattern, targets]) => {
    const [before, after] = pattern.split('*');
    const expands = after !== undefined && value.startsWith(before) && value.endsWith(after)
      && value.length >= before.length + after.length;
    if (pattern !== value && !expands) return [];
    const match = value.slice(before.length, value.length - (after?.length ?? 0));
    return targets.map(target => pathOwners(owners,
      resolve(options.baseUrl ?? options.pathsBasePath ?? dirname(source.fileName), target.replace('*', match))));
  }).find(owner => owner !== undefined);
};

const forbiddenRule = (policy, owner, target, value) => policy.forbiddenImports.find(rule => rule.from === owner.id
  && rule.imports.some(id => packageHas(value, id) || target?.id === id));

const edgeError = (owner, target, value, scope, policy) => {
  const declared = fieldsFor(scope).some(field => Object.hasOwn(owner.manifest[field] ?? {}, target.id));
  if (!declared) return `${owner.id} has no declared ${scope} dependency on ${target.id} (import ${value}).`;
  const packagePolicy = policy.packages.find(entry => entry.id === owner.id);
  const allowed = packagePolicy.production.includes(target.id)
    || (scope === 'development' && packagePolicy.development.includes(target.id));
  return allowed ? undefined : `${owner.id} has no ${scope} policy allowance for ${target.id} (import ${value}).`;
};

const inspectReference = (reference, view) => {
  const { node, value } = reference;
  const { root, source, options, cache, owners, owner, scope, policy } = view;
  if (value === null) return [];
  const resolution = externalResolution(reference, source, options, cache);
  const target = resolution && pathOwners(owners, resolution.resolvedFileName);
  const hint = byName(owners, value) ?? pathHint(value, source, options, owners);
  const forbid = forbiddenRule(policy, owner, target ?? hint, value);
  if (forbid) return [sourceDiagnostic(root, source, node, forbid.ruleId, `Forbidden import ${value} in ${owner.id}.`)];
  if (!target && (hint || (!resolution && workspaceScope(owners, value)))) {
    return [sourceDiagnostic(root, source, node, 'FIT-003', `Unresolved workspace import ${value} in ${owner.id}.`)];
  }
  if (!target || target.id === owner.id) return [];
  const message = edgeError(owner, target, value, scope, policy);
  return message ? [sourceDiagnostic(root, source, node, 'FIT-003', message)] : [];
};

const scanFolder = async (root, owner, owners, folder, scope, policy) => {
  const files = await filesIn(join(owner.dir, folder));
  if (files.length === 0) return [];
  const options = optionsFor(owner, folder);
  const cache = ts.createModuleResolutionCache(owner.dir, ts.sys.useCaseSensitiveFileNames ? value => value : value => value.toLowerCase(), options);
  const diagnostics = await Promise.all(files.map(async file => {
    const impliedNodeFormat = ts.getImpliedNodeFormatForFile(file, cache.getPackageJsonInfoCache(), ts.sys, options);
    const source = ts.createSourceFile(file, await readFile(file, 'utf8'), { languageVersion: ts.ScriptTarget.Latest, impliedNodeFormat }, true);
    return importReferences(source).flatMap(reference => inspectReference(reference,
      { root, owner, owners, policy, source, scope, options, cache }));
  }));
  return diagnostics.flat();
};

export const checkWorkspaceImports = async (root, manifests, policy) => {
  const owners = manifests.map(({ path, manifest }) => ({ id: manifest.name, manifest, dir: resolve(root, dirname(path)) }));
  const scopes = [['src', 'production'], ['test', 'development']];
  const diagnostics = await Promise.all(owners.flatMap(owner => scopes.map(([folder, scope]) =>
    scanFolder(root, owner, owners, folder, scope, policy))));
  return unwaived(diagnostics.flat(), policy.exceptions);
};

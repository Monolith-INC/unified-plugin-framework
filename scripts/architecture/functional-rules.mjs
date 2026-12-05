import { readFile, realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import { importReferences, selectNodes, sourceDiagnostic, unwaived } from './imports.mjs';

const effectModules = new Set([
  'fs', 'net', 'tls', 'dns', 'dgram', 'http', 'https', 'http2', 'child_process', 'process', 'readline', 'repl',
  'worker_threads', 'cluster', 'timers', 'console', 'perf_hooks',
]);
const scopedGlobals = new Set(['fetch', 'console', 'process', 'setTimeout', 'setInterval', 'setImmediate']);
const ambientMembers = new Map([
  ['Date', new Set(['now'])],
  ['Math', new Set(['random'])],
  ['crypto', new Set(['getRandomValues', 'randomUUID'])],
]);
const namedMutators = new Set(['copyWithin', 'fill', 'pop', 'push', 'reverse', 'shift', 'sort', 'splice', 'unshift']);
const staticMutators = new Map([
  ['Object', new Set(['assign', 'defineProperty', 'defineProperties', 'setPrototypeOf'])],
  ['Reflect', new Set(['set', 'defineProperty', 'deleteProperty', 'setPrototypeOf'])],
]);

const access = node => {
  if (ts.isPropertyAccessExpression(node)) return { receiver: node.expression, member: node.name.text };
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
    return { receiver: node.expression, member: node.argumentExpression.text };
  }
  return undefined;
};

const importEffect = ({ value }) => {
  if (value === null) return 'Computed module loading requires an explicit effect boundary.';
  const builtin = value.replace(/^node:/, '').split('/')[0];
  return effectModules.has(builtin) ? `Effectful module ${value} is forbidden in a pure module.` : undefined;
};

const ambientParts = (node, checker) => {
  if (ts.isIdentifier(node)) return (checker.getSymbolAtLocation(node)?.declarations?.length ?? 0) === 0 ? [node.text] : [];
  const property = access(node);
  if (!property) return [];
  const parent = ambientParts(property.receiver, checker);
  return parent.length > 0 ? [...parent, property.member] : [];
};

const ambientName = (node, checker) => {
  const parts = ambientParts(node, checker);
  return parts[0] === 'globalThis' ? parts.slice(1) : parts;
};

const memberEffect = (node, checker) => {
  const parts = ambientName(node, checker);
  const [base, member] = parts;
  if (parts.length === 1 && scopedGlobals.has(base)) return `Ambient ${base} access requires an effect boundary.`;
  if (parts.length === 2 && (base === 'process' || base === 'console' || ambientMembers.get(base)?.has(member))) {
    return `Ambient ${base}.${member} access requires an effect boundary.`;
  }
  return undefined;
};

const expressionEffect = (node, checker) => {
  if (access(node)) return memberEffect(node, checker);
  if (!ts.isCallExpression(node) && !ts.isNewExpression(node)) return undefined;
  const [name, part] = ambientName(node.expression, checker);
  if (part !== undefined) return undefined;
  if (ts.isIdentifier(node.expression) && scopedGlobals.has(name)) return `Ambient ${name} requires an effect boundary.`;
  return name === 'Date' && (ts.isCallExpression(node) || (node.arguments?.length ?? 0) === 0)
    ? 'Reading the current time requires an effect boundary.' : undefined;
};

const updates = new Set([ts.SyntaxKind.PlusPlusToken, ts.SyntaxKind.MinusMinusToken]);
const mutation = (node, checker) => {
  if (ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.Let)) return 'Use an immutable binding instead of let.';
  if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
    && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) return 'Direct assignment is forbidden in a pure module.';
  if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) && updates.has(node.operator)) return 'Direct update is forbidden in a pure module.';
  if (ts.isDeleteExpression(node)) return 'Deleting a property mutates its object.';
  if (ts.isCatchClause(node) && node.block.statements.length === 0) return 'Handle the failure instead of using an empty catch.';
  if (!ts.isCallExpression(node)) return undefined;
  const property = access(node.expression);
  return property && (namedMutators.has(property.member) || staticMutators.get(ambientName(property.receiver, checker).join('.'))?.has(property.member))
    ? `Use an immutable alternative to ${property.member}.` : undefined;
};

const findingsFor = (root, source, node, checker) => {
  const effect = expressionEffect(node, checker);
  if (effect) return [sourceDiagnostic(root, source, node, 'FIT-004', effect)];
  const violation = mutation(node, checker);
  return violation ? [sourceDiagnostic(root, source, node, 'FIT-006', violation)] : [];
};

const bindingsFor = source => {
  const options = { noLib: true, noResolve: true };
  const host = ts.createCompilerHost(options);
  // Resolve lexical bindings within this file. Runtime globals intentionally remain unbound.
  const program = ts.createProgram([source.fileName], options, {
    ...host, getSourceFile: file => file === source.fileName ? source : undefined,
  });
  return program.getTypeChecker();
};

export const inspectPureModule = (root, path, text) => {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const imports = importReferences(source).flatMap(reference => {
    const issue = importEffect(reference);
    return issue ? [sourceDiagnostic(root, source, reference.node, 'FIT-004', issue)] : [];
  });
  const checker = bindingsFor(source);
  const notes = selectNodes(source, node => findingsFor(root, source, node, checker));
  return [...imports, ...notes].sort((a, b) => a.line - b.line || a.column - b.column);
};

const inspectFile = async (root, path) => {
  const file = resolve(root, path);
  try {
    const actualPath = await realpath(file);
    const child = relative(root, actualPath);
    if (child === '..' || child.startsWith(`..${sep}`) || isAbsolute(child)) {
      return [{ ruleId: 'FIT-004', path, message: 'Configured pure module resolves outside the workspace.' }];
    }
    return inspectPureModule(root, file, await readFile(actualPath, 'utf8'));
  } catch (error) {
    return [{ ruleId: 'FIT-004', path, message: `Cannot read configured pure module: ${error.message}` }];
  }
};

export const checkPureModules = async (root, policy) => {
  const base = await realpath(root);
  const diagnostics = await Promise.all([...policy.pureModules].sort().map(path => inspectFile(base, path)));
  return unwaived(diagnostics.flat(), policy.exceptions);
};

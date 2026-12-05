import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readArchitecturePolicy, readWorkspaceManifests } from './policy.mjs';

const compare = (a, b) => a < b ? -1 : Number(a > b);

const groups = [
  ['dependencies', 'production'], ['optionalDependencies', 'production'], ['peerDependencies', 'production'],
  ['devDependencies', 'development'],
];

const declaredEdges = (entry, known) => groups.flatMap(([field, scope]) =>
  Object.entries(entry.manifest[field] ?? {}).sort(([a], [b]) => compare(a, b))
    .filter(([id, version]) => known.includes(id) || String(version).startsWith('workspace:'))
    .map(([to]) => ({ from: entry.manifest.name, to, scope, field, path: entry.path })));

const graph = (packages, edges) => new Map(packages.map(id => [id, [...new Set(
  edges.filter(({ from }) => from === id).map(({ to }) => to),
)].sort()]));

const cycleAt = (id, path) => ({ kind: 'cycle', path: [...path.slice(path.indexOf(id)), id] });

const visit = (adjacency, id, path, visited) => {
  if (path.includes(id)) return cycleAt(id, path);
  if (visited.has(id)) return { kind: 'visited', visited };
  const descendants = walk(adjacency, adjacency.get(id), [...path, id], visited);
  switch (descendants.kind) {
    case 'cycle': return descendants;
    case 'visited': return { kind: 'visited', visited: new Set([...descendants.visited, id]) };
  }
};

const walk = (adjacency, ids, path, visited) => ids.reduce((state, id) => {
  switch (state.kind) {
    case 'cycle': return state;
    case 'visited': return visit(adjacency, id, path, state.visited);
  }
}, { kind: 'visited', visited });

const cycleIn = (adjacency, name) => {
  const result = walk(adjacency, [...adjacency.keys()], [], new Set());
  switch (result.kind) {
    case 'visited': return undefined;
    case 'cycle': return { kind: 'invalid', ruleId: 'FIT-001', graph: name, cycle: result.path,
      message: `Workspace dependency cycle (${name}): ${result.path.join(' -> ')}` };
  }
};

const dependencyViolation = (path, message) => ({ kind: 'invalid', ruleId: 'FIT-002', path, message });

const checkDeclared = (edges, known) => {
  const unknown = edges.find(({ to }) => !known.includes(to));
  if (unknown !== undefined) return dependencyViolation(unknown.path, `Unknown workspace package ${unknown.to} declared by ${unknown.from}.`);
  return undefined;
};

const checkAllowance = (edges, policy) => {
  const entries = new Map(policy.packages.map(entry => [entry.id, entry]));
  const edge = edges.find(({ from, scope, to }) => !entries.get(from)?.[scope]?.includes(to));
  return edge === undefined ? undefined : dependencyViolation(edge.path,
    `${edge.from} has no ${edge.scope} allowance for ${edge.to} (${edge.field}).`);
};

export const analyzeDependencies = (manifests, policy) => {
  const ordered = [...manifests].sort((a, b) => compare(a.manifest.name, b.manifest.name));
  const known = ordered.map(({ manifest }) => manifest.name);
  const edges = ordered.flatMap(entry => declaredEdges(entry, known));
  const unknown = checkDeclared(edges, known);
  if (unknown !== undefined) return unknown;
  const production = graph(known, edges.filter(({ scope }) => scope === 'production'));
  const combined = graph(known, edges);
  return cycleIn(production, 'production') ?? cycleIn(combined, 'combined') ?? checkAllowance(edges, policy)
    ?? { kind: 'valid', production, combined, edges };
};

const run = async root => {
  const manifests = await readWorkspaceManifests(root);
  const policy = await readArchitecturePolicy(root, manifests, new Date().toISOString().slice(0, 10));
  const result = policy.kind === 'valid' ? analyzeDependencies(manifests, policy.policy) : policy;
  switch (result.kind) {
    case 'valid':
      console.log(`Dependency graphs are acyclic for ${manifests.length} workspace packages.`);
      return 0;
    case 'invalid':
      console.error([result.ruleId, result.path, result.message].filter(Boolean).join(' '));
      return 1;
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve(process.argv[2] ?? resolve(dirname(fileURLToPath(import.meta.url)), '../..'));
  process.exitCode = await run(root).catch(error => {
    console.error(error.message);
    return 1;
  });
}

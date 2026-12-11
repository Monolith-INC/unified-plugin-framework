# Architecture invariants and fitness tests

> Approved governance; proposed executable implementation. Consultation baseline: `502b4c2d5b58c781f119bcae0cfb678155900c1f` (`upf-source.zip`).

The rules below formalize the approved architecture constraints. The M1 architecture fitness check covers the workspace policy, declared cycles, resolved imports, configured pure modules, and workflow contracts and lock bindings. Documentation regeneration and release capability qualification have their own roadmap milestones.

| ID | Invariant | Fitness mechanism / accountable boundary |
| --- | --- | --- |
| INV-001 | Portable core remains vendor-independent | FIT-002/003: resolved imports and manifest policy; permit portable filesystem edges |
| INV-002 | Workspace package graph remains acyclic | FIT-001: production and combined dev graph, plus resolved source import edges |
| INV-003 | Workflow adapters are immutable data | FIT-004/005: readonly types, frozen data checks, no I/O in designated pure contracts |
| INV-004 | Every workflow operation has total non-empty fulfillment | FIT-005: reuse `contract.typecheck.ts`, registry and skill assembly tests |
| INV-005 | Provider swap does not silently change a contract | FIT-005: compare contract version and operation list to baseline; review intentional version bump |
| INV-006 | Effects are isolated behind explicit boundaries | FIT-004/006: configured pure modules, effect imports, mutation/branching rules, law tests; review remaining obligations |
| INV-007 | Failures include actionable recovery | FIT-005: exhaustive result variants and focused error-path tests; review novel operations |
| INV-008 | Upstream plugin source remains unchanged | FIT-008: exact upstream source binding and digest comparisons; reuse lock checks |
| INV-009 | Release artifacts reproducible and verifiable | FIT-009: existing payload verification plus two independent normalized builds when qualifying |
| INV-010 | Agents execute skills; UPF governs contracts/transitions | Review and FIT-002: no general-purpose scheduler or mandatory infrastructure dependency |
| INV-011 | Generated docs match authoritative facts | FIT-007: in-memory deterministic regeneration versus committed bytes |
| INV-012 | Advertised capability claims have evidence | FIT-010: schema/coverage checks plus release qualification |

## Adapter and evidence review

- Shared commands, skills, and documentation describe capabilities and typed
  results. The selected adapter owns provider identity, authentication,
  settings, transport and proof rules. A provider-specific session or
  configuration key in shared orchestration is a review finding, even when
  the connector itself lives behind a port.
- Commit synthetic inputs and reproducible assertions, not consuming-project
  names, connector configurations, live IDs, private tracker links, logs, or
  machine-specific paths. Keep private trial evidence outside the repository.
  Check the PR body and historical references as well as changed source files.
- A sanitized branch tip does not erase older commits or published artifacts.
  Verify and handle historical exposure separately. The workspace fitness check catches named provider bindings in shared tracker commands. Broader coupling and evidence privacy still require review.

## Running the architecture fitness check

Run `pnpm install --frozen-lockfile` and `pnpm architecture:verify` from the source checkout. The command builds the workspace and runs the static checks and existing type, contract, and law tests. After building, run `node scripts/architecture/check.mjs --json` for machine-readable diagnostics. The GitHub **Architecture fitness** check runs the same command for pull requests, main, and the release workflow. It is required on protected main. See the [hosted verification evidence](../work-items/2026-12-05-architecture-fitness/protection-evidence.md).

## Policy and implementation

`docs/architecture/policy.json` holds a schemaVersion, an allowed production/development workspace dependency map, explicit pure module patterns and forbidden-import rules, baseline exceptions, and rule IDs. The [baseline inventory](generated/baseline-inventory.md) supplies the observed graph for initial review; it is not a live allow-list or executable policy.

The checker uses `scripts/architecture/check.mjs`, `dependencies.mjs`, `imports.mjs`, `functional-rules.mjs` and focused tests with the existing Node 22 / TypeScript 5.9 / pnpm 10.14.0 toolchain. Reuse TypeScript's installed compiler API to parse and resolve imports (including export-from, type-only imports, literal dynamic imports and require); report unresolved/internal ambiguous edges, not false success. Distinguish tests/dev-only edges from production. No new runtime dependency is needed.

Algorithm:

1. Discover workspace package manifests; validate unique names and referenced internal package names. Extract production/optional/peer/dev edges where present, retaining source file and edge category.
2. Parse production and test sources separately with the repository TS configuration. Resolve internal package aliases and relative paths crossing package boundaries; compare observed edges to declarations and policy. Flag nonliteral dynamic loads in designated restricted modules for review or an explicit exception.
3. Perform deterministic depth-first traversal (unvisited/visiting/done), returning the cycle path if a visiting node is encountered. Sort traversal inputs for reproducible reports. Compare each edge against the category-specific allow-list.
4. Inspect designated pure modules for forbidden Node filesystem/network/process imports, direct mutation, unapproved `let`, silent catches, and other mechanically identifiable FP rules. Do not ban all filesystem calls inside the entire portable core. Existing exceptions must be individually scoped.
5. Run/reuse contract, algebraic law, digest, reproducibility and evidence checks. Collect diagnostics with rule ID, path, line (where applicable), explanation and remedy.
6. Exit nonzero for a new violation, expired exception, invalid policy, unresolved required evidence, or generated drift. Emit stable JSON and human-readable diagnostics. CI check is required on protected `main`.

A baseline exception should carry `{ruleId, path, fingerprint, rationale, owner, expiresOn, workItemRef}`. It must not wildcard whole packages; an expired or changed fingerprint fails. Policy edits and exceptions require review. Do not claim automated proof of purity, total semantic correctness, or all invariants; record manual review obligations explicitly.

Example negative fixtures: `core` imports a host adapter; add `core -> workflows`; import via relative cross-package path; mutate readonly adapter data; remove a fulfillment; replace lock binding without requalification; edit generated inventory; advertise unqualified host capability.

Evidence anchors: `AGENTS.md`, `packages/workflows/test/contract.typecheck.ts`, `packages/workflows/src/adapter.ts`, `docs/quality-gates.md`, `.github/workflows/ci.yml`.

# AGE-251 implementation plan — Check package and pure-module boundaries

[Linear plan](https://linear.app/agentical-monolithics/document/age-251-implementation-plan-enforce-package-boundaries-and-designated-79c2906900de) · [Feature requirements](adr.md) · [Technical specification](spec.md)

AGE-251 follows the workspace policy and manifest graphs delivered in AGE-250. In Progress is the active Task lane and Done records accepted evidence.

1. AGE-253. Resolve production and test imports with TypeScript, compare declared categories and policy, and report forbidden or unresolved internal edges with their source locations. [FR-003](adr.md#fr-003) · [AC-FR-003-1](spec.md#ac-fr-003-1).
2. AGE-255. Check configured pure modules for prohibited effects and mutation. Match reviewed exceptions by exact rule, file and fingerprint. [FR-004](adr.md#fr-004) · [AC-FR-004-1](spec.md#ac-fr-004-1).

Review the combined result against both requirements and verify the current workspace. Keep filesystem boundaries outside designated pure modules available.

## File inventory

- `scripts/architecture/imports.mjs`, `scripts/architecture/test/imports.test.mjs`.
- `scripts/architecture/functional-rules.mjs`, `scripts/architecture/test/functional-rules.test.mjs`.
- `docs/architecture/policy.json`, `docs/architecture/invariants.md`.
- `docs/work-items/2026-12-05-architecture-fitness/boundary-plan.md`, `docs/work-items/2026-12-05-architecture-fitness/boundary-workflow.json`.

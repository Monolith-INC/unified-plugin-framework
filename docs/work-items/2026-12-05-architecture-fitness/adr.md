# Architecture fitness — decision and delivery requirements

[Linear requirements record](https://linear.app/agentical-monolithics/document/architecture-fitness-decision-and-delivery-requirements-5fbcdf432409)

| Field | Value |
| -- | -- |
| Status | Proposed delivery requirements for the accepted architecture decision |
| Source decision | [ADR-004](<https://github.com/Monolith-INC/unified-plugin-framework/blob/main/docs/adr/ADR-004-architecture-fitness.md>) |
| Related architecture | [Invariants](<https://github.com/Monolith-INC/unified-plugin-framework/blob/main/docs/architecture/invariants.md>) · [Roadmap M1](<https://github.com/Monolith-INC/unified-plugin-framework/blob/main/docs/architecture/implementation-roadmap.md#m1--architecture-fitness-p0-gap-001003>) |

## Context and decision outcome

Use the repository’s existing Node and TypeScript tooling to enforce the constraints approved in ADR-004. Keep exceptions specific, reviewed, assigned, and expiring. The policy and checks belong in the repository. ADR-004 records the decision and alternatives. This record supplies stable delivery requirements without revising that decision.

## Requirements

### FR-001

**Define and validate the architecture policy** (IMP-001). When the architecture policy is loaded, the validator shall check its schema, require each workspace package exactly once, distinguish production and development allowances, and reject unknown packages and incomplete, expired, or improperly scoped exception records.

### FR-002

**Detect workspace dependency cycles** (IMP-002). When workspace manifests are checked, the checker shall build deterministic production and combined dependency graphs, report the exact path for a cycle, and exit unsuccessfully.

### FR-003

**Check resolved imports against package boundaries** (IMP-003). When workspace sources are checked, the checker shall resolve internal imports and report undeclared edges, forbidden host imports, and mismatched dependency categories.

### FR-004

**Check designated pure modules for prohibited effects** (IMP-004). When a designated pure module is checked, the checker shall report configured forbidden effects and mechanically detectable mutations and respect reviewed, scoped exceptions.

### FR-005

**Compose existing contract and law checks into one fitness command** (IMP-005). When the architecture fitness command runs, it shall execute applicable existing type, law, contract, and binding checks alongside the new checks and report a failing invariant.

### FR-006

**Require the architecture fitness check on protected main** (IMP-006). When a pull request changes code covered by the fitness policy, the required GitHub check shall allow conforming changes and prevent merging with a new fitness violation or expired exception.

## Consequences and verification

A feature-level review must reconcile every requirement against accepted Stories and their completed Tasks, the technical specification, relevant invariants, and actual check evidence. Reviewers record uncovered criteria and keep the Feature open until they are resolved. Automated syntax checks support architectural review and cannot establish all forms of purity.

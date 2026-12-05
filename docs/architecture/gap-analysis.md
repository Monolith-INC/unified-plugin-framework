# Architectural gap register

> Architecture reference. Source baseline: `d844975a1c20ff6a6842a0c4159c0d4c84b799d3` (main after AGE-239).

The approved priorities below are design priorities, not issue states assigned in Linear. AGE-196 is complete for the Codex terminal path. Re-evaluate against the current default branch before creating tickets.

| ID | Evidence and present gap | Target / closure | Priority |
| --- | --- | --- | --- |
| GAP-001 | Manifest DAG is acyclic; `.github/workflows/ci.yml` has existing conformance, build and release checks, but a comprehensive allowed dependency policy was not found | FIT-001–003, FIT-005 etc. with negative fixtures and required check | P0 |
| GAP-002 | AGE-196 verified automatic native continuation in the Codex terminal | Qualify any additional host before advertising native continuation on it | P0 |
| GAP-003 | Mandatory functional rules in `AGENTS.md`; selected laws/type checks exist, but not every mechanical constraint is gated | Targeted syntax/import checks and law tests; explicitly mark nonmechanical review duties | P1 |
| GAP-004 | This delivery reconciles the seven pinned plugins and adds the `project` package to the architecture guide | Keep inventories synchronized with source | P1 |
| GAP-005 | `README.md`, `docs/workflows/tooling-bootstrap.md`, CI and test matrix describe different support dimensions | Version/platform/capability evidence matrix; no inference from payload compilation alone | P1 |
| GAP-006 | `adapter-codex` depends on workflows in production; Claude/Cursor in development only | Review seams; extract only if actual coupling obstructs a second implementation | P1 |
| GAP-007 | Installation and artifact checks do not prove actual host interaction | Separate live-session qualification and precise release claims | P1 |
| GAP-008 | Existing release document traversal is not a full architecture inventory generator | Versioned deterministic source-backed machine-readable catalog | P2 |

## Risk and mitigation

- Native hosts may not expose an automatic response channel. Verify real host APIs first; keep unsupported hosts on safe text/needs-input fallbacks, never claim support from a simulated response.
- Durable local writes do not make remote effects atomic. Use a durable operation identity, reconciliation or an idempotent provider; otherwise stop with ambiguous state and request explicit recovery.
- Syntax checks cannot prove functional purity or business correctness. Annotate effect boundaries and test the actual state-transition/aggregation laws.
- A strict new gate can block every PR if legacy violations are extensive. Baseline specific existing exceptions with rationale, owner and expiry; reject new violations and remove exceptions incrementally.
- Generated inventories can create churn. Normalize sorting, path separators, schema/version fields and line endings; exclude volatile timestamps and self-referential commit hashes from continuously regenerated output.
- Release document packaging follows local Markdown links from README and CHANGELOG. Do not link source-only paths or diagram assets into the release closure until packaging supports them.

Source references: `AGENTS.md`, `.github/workflows/ci.yml`, `docs/quality-gates.md`, `packages/cli/scripts/release-documentation.mjs`, all package manifests and the AGE-196 ticket files. No complete import-level audit or live qualification has been run.

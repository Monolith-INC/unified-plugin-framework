# AS-IS architecture

> Architecture reference. Source baseline: `d844975a1c20ff6a6842a0c4159c0d4c84b799d3` (main after AGE-239).

> **Tracker ownership update:** The baseline below remains historical. The current source still has a UPF-owned local bridge; [ADR-012](../adr/ADR-012-codex-workflows-tracker-ownership.md) records the intended Codex Workflows ownership and the conditions for replacing it.

## 1. Context and ownership

UPF is a local-first companion for AI coding agents, forked from Agent Plugins Toolkit. Its own public skills describe stable workflow operations; adapters compose specialist plugins while the host and human execute and approve work. UPF is not a resident general-purpose workflow engine. Six workflows are named by the contract, not six necessarily distinct plugins.

See the [system context](diagrams/system-context.puml), [components](diagrams/components.puml), and [package dependencies](diagrams/package-dependencies.puml).

## 2. Component inventory

| Package | Responsibility | Key source |
| --- | --- | --- |
| core | Portable Agent Plugins v1.0.0 manifest/skill/MCP inspection, diagnostics and path containment; some explicit filesystem boundaries | `packages/core/src/index.ts` |
| compiler | Canonical model, stable serialization, hashes, vendor adapter registry, bundle verification and install plan validation | `packages/compiler/src/index.ts` |
| workflows | Immutable workflow adapters, readiness, lock bindings, skill assembly, Discovery state transitions | `packages/workflows/src/adapter.ts`, `packages/workflows/src/index.ts` |
| project | Typed project requests, settings, adapter routing and injected effects | `packages/project/src/service.ts`, `packages/project/src/model.ts` |
| installer | Lock/staging/journal/commit/verify/rollback of a verified vendor bundle | `packages/installer/src/index.ts` |
| adapter-claude | Claude payloads and host tooling | `packages/adapter-claude/src/index.ts` |
| adapter-codex | Codex payloads, Discovery presentation and host question handling | `packages/adapter-codex/src/index.ts`, `packages/adapter-codex/src/discovery-host.ts`, `packages/adapter-codex/src/question-host.ts` |
| adapter-cursor | Cursor payload adapter | `packages/adapter-cursor/src/index.ts` |
| cli | Commands, artifact acquisition, setup, runtime dispatch, filesystem and host boundaries | `packages/cli/src/index.ts` |
| testing | Shared fixtures/helpers | `packages/testing/package.json` |

| Package | Production workspace dependencies | Development workspace dependencies | External runtime dependencies |
| --- | --- | --- | --- |
| adapter-claude | compiler, core | testing, workflows | None |
| adapter-codex | compiler, core, workflows | testing | @modelcontextprotocol/sdk 1.32.2 |
| adapter-cursor | compiler, core | testing, workflows | None |
| cli | adapter-claude, adapter-codex, adapter-cursor, compiler, core, installer, project, workflows | None | @modelcontextprotocol/sdk 1.32.2 |
| compiler | core | None | None |
| core | None | None | None |
| installer | compiler, core | None | None |
| project | None | None | @modelcontextprotocol/sdk 1.32.2 |
| testing | compiler, core | None | None |
| workflows | compiler, core | None | None |


The portable core has no declared runtime package dependencies but does perform boundary filesystem I/O. Functional Core, Imperative Shell is a design constraint, not an assertion that the entirety of `core` is pure. The modular monorepo is not a distributed service architecture. Codex's production dependency on workflows is intentional in the current graph; the other vendor adapters refer to workflows as a development dependency.

## 3. Workflows and provider composition

| Workflow | Contract | Composition | Operations |
| --- | --- | --- | --- |
| discovery | 1.0.0 | lead-and-layers | `discover-quick`, `discover-thorough`, `discover-comprehensive`, `discover-research` |
| project-tracking | 1.0.0 | native Agile for decomposition, enrichment, validation and breakdown; compatibility content-view entries remain | `track-from-design`, `track-enrich`, `track-validate`, `track-decompose`, `track-split`, `track-breakdown`, `track-amend` |
| implementation | 1.0.0 | content-view | `implement-work`, `implement-verify` |
| code-review | 1.0.0 | one-of | `review-task`, `review-story`, `review-feature` |
| continuity | 1.0.0 | one-of | `continuity-continue`, `continuity-checkpoint`, `continuity-recover` |
| knowledge | 1.0.0 | one-of | `knowledge-setup`, `knowledge-discover`, `knowledge-query`, `knowledge-refresh`, `knowledge-ingest`, `knowledge-publish` |


`WorkflowAdapter<Operation>` uses a total non-empty `fulfil` mapping, contract version, composition strategy, optional catalog/support skills, knowledge-store declarations and reviewed content views. The active adapters are registered in `packages/workflows/src/index.ts`. Type-level negative tests (`packages/workflows/test/contract.typecheck.ts`) exercise missing and invalid operations.

- `one-of`: choose the appropriate delegated skill; code review distinguishes before and after a pull request. After story postflight it offers the optional walkthrough once for that pull request. A receipt under `.upf-tools/review-walkthrough/` retains the decision across chats. Core readiness checks the review toolkit and project knowledge. The walkthrough, when accepted, checks the pinned PR Review Canvas files and renders local output from the configured provider’s review evidence.
- `lead-and-layers`: a lead skill with mode-dependent additional guidance, used by Discovery.
- `content-view`: use reviewed upstream content with source path and digest evidence; project tracking and implementation retain ownership of provider effects.

`checkAdapterReadiness` and `checkPluginBinding` evaluate declared, installed and bound facts. The binding covers the adapter mapping digest and required source evidence. Missing required dependencies cause recovery within the selected scope. Core review and an explicitly requested companion are checked separately. The lock records separate bindings where one source serves multiple workflows. A version range in the manifest is distinct from the exact locked source identity. See [ADR-001](../adr/ADR-001-workflow-adapter-interface.md) and the [inventory](generated/baseline-inventory.md).

## 4. Release, installation and runtime

**Release:** Source templates and immutable adapters are assembled into a temporary portable source, normalized by the compiler and emitted as vendor-specific bundles. Stable serialization and digest checks bind source, payload and files. CI packs assets and complete distributions; generated vendor payloads are not committed. Provenance and checksums serve different purposes: integrity checks do not alone authenticate origin.

**Install:** CLI owns downloads and verifies digests; installer applies a verified bundle and adapter-provided plan transactionally, with locking, journal, rollback and installed records. Local development installs compile from source in a temporary staging directory. Complete release setup also coordinates project configuration, dependency staging, host registration and project knowledge setup. The distribution includes seven pinned plugins. The walkthrough companion is bundled and verified on demand. See `docs/vendor-payload-installation.md`.

**Runtime:** Agents load installed framework skills, inspect project settings/knowledge, check readiness, execute approved work and delegate through the adapter instructions. The CLI supports operations and deterministic decisions. It is not a general execution scheduler. Host session execution is distinct from build and installation qualification. Continuity skills are explicit; install does not enable universal background session capture.

## 5. Persistence and schemas (AS-IS)

No mandatory database server exists. The principal local formats are:

| Location / format | Purpose | Authority |
| --- | --- | --- |
| `.unified-plugin-framework.json` | Project settings; schemaVersion 1, language, artifactsPath, tracker.adapter, tracker.values, optional connection URL/tokenEnv | `packages/project/src/settings.ts` |
| `.unified-plugin-framework/items.json` | Local tracker array of work items with id/title/description/kind/state/parent/url and artifacts | `packages/project/src/node.ts`, `packages/project/src/local.ts`, `packages/project/src/model.ts` |
| `io.github.monolith-inc.upf/onboarded.lock.json` | Lock v2: plugin, exact version, checksum, per-workflow contract version/mapping digest and optional file digests; v1 compatibility described by ADR-001 | `packages/workflows/src/lock.ts` |
| `.agent-plugins/` | Transaction and installed-bundle metadata | `packages/installer/src/index.ts`, `packages/compiler/src/index.ts` |
| `.upf-tools/discovery-sessions/<sha256(session)>/<12-digit version>.json` | Immutable Discovery session records | `packages/cli/src/question-session.ts` |
| `project-knowledge.json`, default `Project_Knowledge/` | Knowledge locator/store, as described by the integrated dependency; legacy locator read compatibility | `docs/knowledge/README.md` |

Settings preserve unrelated keys. The configured adapter validates its own scope and connection settings. Shared settings do not store credentials. The local work-item parent validation checks missing parents and cycles; publication logic recognizes existing artifacts. Do not edit the storage manually to circumvent adapter invariants.

The existing `SessionRecord` contains `state: DiscoveryState` plus optional `design` (`designPath`, `revision`, `material`) and optional `entry`. `DiscoveryState` has active, waiting and paused variants; a waiting state carries the prepared question. `openDiscovery` validates the latest numbered file. `saveDiscovery` compares the recorded version and uses an exclusive temporary file followed by hard-link publication; a competing writer cannot publish the same next version. New directories/files request modes 0700/0600 on creation; this is not a guarantee of equivalent ACLs on every platform or of pre-existing permissions. Current corrupt-head behavior returns recovery rather than silently accepting older records. This is not a transaction with external host/tracker effects.

[AGE-239](../work-items/2026-12-05-workflow-handoffs/spec.md) resolves approval when opening a backlog ticket using project-local evidence and tracker-linked receipts. Local approvals bind the saved record to the exact, contained design file and its verified content revision. Identical revisions count once. For multiple valid revisions, Discovery asks which one to resume. When an explicitly selected revision expires, it offers a remaining verified revision or explains how to restart. Discovery approach and extras menus use the configured project language and preserve the decision keys.

## 6. Interaction and failure recovery

`question-channel.ts` defines `DecisionContext`, `QuestionResponse`, `QuestionAnswer`, `NativeQuestionPort`, channel selection and normalization. Channel order is capable native, capable canvas, text reply, then `needs-input`. Capability selection must preserve the whole decision (including custom input where required). Decision instances bind session/occurrence and design revision/material; `discovery-next.ts` applies pure transitions. `packages/cli/src/discovery-runtime.ts` connects the project-scoped host runtime, validates project scope and checks matching pending identity. The CLI binds saved design evidence to a contained path and SHA-256 content revision.

[AGE-196 terminal evidence](../work-items/bug-196-connect-codex-native-question-responses-to-workflow-decision/age-202-live-handoff-evidence.md) records the native Codex form returning a stable answer and the production runtime advancing Discovery without manual answer translation. [Question recovery](../knowledge/question-recovery.md) explains the fallback behavior. Claude Code and Cursor need separate evidence before claiming equivalent continuation.

## 7. Host support and trust boundaries

| Capability | Claude Code | Codex | Cursor |
| --- | --- | --- | --- |
| Vendor adapter/payload code | Implemented | Implemented | Implemented |
| Complete interactive setup | Linux documented | Linux documented | Not documented as complete setup |
| Native response continuation | Unverified for this delivery | Verified in the recorded AGE-196 terminal sessions | Unverified |
| Live installation/session qualification | Separate evidence required | Separate evidence required | Separate evidence required |

The CI matrix spans Linux, macOS and Windows; that does not prove full host setup on all three. README explicitly defers macOS qualification. Use `docs/workflows/tooling-bootstrap.md` and `docs/test-matrix.md` for existing recorded scope.

Treat portable plugins, upstream source and host/tracker replies as external input. Validate data and paths, respect approved plans, preserve upstream source, isolate credential access and verify effects before reporting completion. Never silently substitute a missing or modified bundled dependency. No mandatory centralized telemetry or server is assumed in the approved target.

## 8. Scope of verification

The inventory and source paths reflect the stated revision. The linked work-item evidence covers the observed Codex terminal runs. Pull request #57 records the automated checks for the AGE-239 baseline.

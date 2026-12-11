# Implementation roadmap

> Approved roadmap; proposed work items and preliminary effort. Source baseline: `d844975a1c20ff6a6842a0c4159c0d4c84b799d3` (main after AGE-239).

## Delivery model

One ticket at a time in the UPF local tracker, following `AGENTS.md`. The Linear project P-AGE-6 and the IMP identifiers below retain the historical plans and evidence; they are not the active tracker or new tickets. Check the current ticket, branch, and PR before starting work. Each delivery needs requirements, verification, and linked delivery evidence.

## Current delivery: checkpointed native workflow

[UPF-5](../work-items/Tickets/Ready/UPF-5-checkpointed-delivery.md) carries one request from native bootstrap through approval, drafting, same-ticket start, verified implementation, review, delivery, and read-back of closeout. [ADR-009](../adr/ADR-009-checkpointed-native-delivery.md) and the [main-session checkpoints](delivery-checkpoints.md) record the accepted direction; the [one-ticket implementation plan](../work-items/Implementation_Plans/UPF-5-checkpointed-delivery.md) sequences the work. [v0.12.0](https://github.com/Monolith-INC/unified-plugin-framework/releases/tag/v0.12.0) shipped UPF-5. Its Linux/Codex local-tracker fixture verified same-item Start recovery and approved local closeout. The public installer was verified separately; the DAY-003 workflow run was assisted. This evidence does not qualify unattended operation, Claude-only native Start in v0.12.0, or GitHub squash delivery. v0.11.0 remains the historical DAY-001 baseline. [UPF-6](../work-items/Tickets/Ready/UPF-6-claude-code-parity.md) tracks Claude wiring and qualification.

## M1 — Architecture fitness (P0, GAP-001/003)

| ID | Work | Acceptance |
| --- | --- | --- |
| IMP-001 | Author `docs/architecture/policy.json`; review observed dependency inventory and allowed effects | Schema validation rejects missing/unknown/duplicate package IDs; approved exceptions are individually scoped |
| IMP-002 | `scripts/architecture/dependencies.mjs` builds deterministic production/dev graphs | Positive snapshot passes; artificial cycle returns exact path and nonzero exit |
| IMP-003 | Check resolved imports, relative cross-package edges, forbidden host imports | Forbidden import and undeclared dependency fixtures fail with file/rule diagnostic |
| IMP-004 | `functional-rules.mjs` inspects designated pure modules | Negative fixtures for prohibited effects/mutations; no blanket core I/O ban; review nonmechanical rules |
| IMP-005 | `check.mjs` orchestrates existing type/law/contract checks and new checks | Negative fulfillment, law, version and binding scenarios exercise expected gate; no duplicate implementation |
| IMP-006 | Add `architecture:verify`, CI job and required branch check | Deliberate new violation blocks a PR; valid changes pass; exceptions reviewed and expire |

Depends on the baseline graph, approved invariants and existing CI. Completion is gated on executable negative tests, not just policy text.

## M2 — Native interaction (P0, GAP-002/006)

The Codex terminal scope was delivered in [pull request #45](https://github.com/Monolith-INC/unified-plugin-framework/pull/45). The [live evidence](../work-items/bug-196-connect-codex-native-question-responses-to-workflow-decision/age-202-live-handoff-evidence.md) verifies stable key handoff and automatic continuation. Qualify Claude Code, Cursor, or additional Codex surfaces separately before advertising automatic continuation there. Coordinate new durability requirements with M3.

## M3 — Durable continuity (P1)

Extend `packages/cli/src/question-session.ts`, existing state validation in `question-command.ts` and corresponding tests. See [target schema and algorithm](to-be.md#4-durable-workflow-continuation).

| ID | Work | Acceptance |
| --- | --- | --- |
| IMP-007 | Document existing session path/record/atomic publication semantics | AS-IS matches decoder and actual record shapes |
| IMP-008 | Versioned backward-compatible envelope | Legacy decode and new write tested; unsupported schema fails closed |
| IMP-009 | Race, interruption and crash tests | Concurrent writer has a single successful record; unpublished temp is ignored; corrupted head requires recovery |
| IMP-010 | Recoverable operation receipts and migration | Crash after external call cannot silently retry; idempotent/read-back paths verify effect; unknown remains uncertain |
| IMP-011 | Confidentiality and retention rules | No credential payloads; restricted records; no deletion of unresolved receipts; owner-approved retention |
| IMP-012 | Reuse only for workflows with actual durable requirements | New durable path uses same guarantees; ordinary interactions remain session-scoped |

Done: supported durable workflows resume from recorded state without silently replaying protected effects. Discovery already persists versioned local records. M3 adds broader recovery and protected-effect qualification.

## M4 — Docs-as-Code (P1, GAP-004/008)

| ID | Work | Acceptance |
| --- | --- | --- |
| IMP-013 | Generate package/edge inventory | Output agrees with manifests/resolved graph |
| IMP-014 | Generate plugin catalog | Each declaration has exact binding and version; missing pin fails |
| IMP-015 | Generate workflow catalog from registry and skill roots | Every operation, composition and version has traceable source |
| IMP-016 | Generate PlantUML package diagram and maintain explanatory diagrams | Diagram dependency edges match inventory; render in approved local/CI toolchain |
| IMP-017 | Versioned JSON inventory | Stable schema, source references, no volatile timestamps or secret values |
| IMP-018 | Implement generation/diff check | Edit manifest or generated output alone, verification fails; regenerate passes |
| IMP-019 | Reconcile docs and release navigation | Initial reconciliation is included here. Maintain the count and package guide and keep release-document closure checks passing |

Do not modify vendor payload commit policy. The included static baseline inventory is input/evidence, not a replacement for the continuous generator.

## M5 — Host qualification (P1, GAP-005/007)

| ID | Work | Acceptance |
| --- | --- | --- |
| IMP-020 | Implement capability evidence schema | Unique host/version/platform/capability keys; no empty verified evidence |
| IMP-021 | Capability scenario runners/fixtures | Distinguish payload, installation, native controls and continuation |
| IMP-022 | Record actual supported host sessions | Evidence records real host versions, platform, source commit and outcome; no manual key injection for native success |
| IMP-023 | Generate compatibility matrix | Verified, unsupported and unverified are distinct |
| IMP-024 | Bind release gate to advertised capabilities | Required missing/stale evidence rejects release claim |

## M6 — Integration and release

Run existing full checks in the primary checkout or a source export without Git metadata, as prescribed by `AGENTS.md`, plus new fitness, drift and release qualification. Use the designated existing fixture for install, upgrade and end-to-end checks. Do not run the installer against the UPF source checkout. Generate the verification report, confirm the release scope, review and deliver each ticket through the protected main branch. Close out ticket state via existing ticket-flow helper; do not create or close tickets solely from this document.

## Milestone dependencies and preliminary effort

| Milestone | Dependency | Estimated engineer-days |
| --- | --- | ---: |
| M1 architecture fitness | Baseline | 3–5 |
| M2 native interaction | M1; durability slice if needed | 5–10 |
| M3 durable continuity | M1 and M2 seam | 3–5 |
| M4 Docs-as-Code | M1 | 4–6 |
| M5 host qualification | M2 and M4; durable capabilities also require M3 | 3–5 |
| M6 integration/release | M1–M5 | 2–3 |
| Total | Engineering effort, not elapsed duration | 20–34 |

These are consultation estimates, not commitments, measured productivity or an execution schedule. Host API feasibility is the largest uncertainty. The technical dependency graph permits independent work; actual delivery follows the repo's one-ticket-at-a-time discipline. See `diagrams/milestones.puml`.

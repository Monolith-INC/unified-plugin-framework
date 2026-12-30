# STORY-0004 · Discovery continuity to selected Stories — technical specification

**Parent:** FEATURE-0003, “Guide a named backlog item to selected Stories for planning.”
**Requirements:** `AI_Codex/Agent_Reports/UPF-discovery-story/requirements.md`
**Approved split:** `AI_Codex/Agent_Reports/FEATURE-0003-story-split.html`
**Design:** `AI_Codex/Agent_Reports/UPF-discovery-design.md`
**Qualification:** `AI_Codex/Agent_Reports/UPF-CWP-qualification.md`

This spec defines one Story and one PR. It covers the complete route from named-item intake through evidence-backed Discovery, Agile-owned draft gates, qualified publication, resume, and explicit Story selection for planning. It creates no child work items and authorizes no implementation, tracker write, or change to installed/vendor sources.

## Existing behavior and compatibility baseline

- UPF Discovery contract remains v1.0.0 with four modes: `discover-quick`, `discover-thorough`, `discover-comprehensive`, `discover-research`. The existing reducer starts at `context`; do not rename modes to match the storyboard labels or replace the saved graph with a second workflow.
- Current code routes `startEntry` through the configured project operation, records the tracker source and scope, stores session state under `.upf-tools/discovery-sessions`, and binds approval to the saved design revision. The host adapter supports native/canvas choices where available and a numbered text fallback.
- UPF currently pins Codex Workflows release 0.5.32 (`packages/cli/src/native-codex-pin.ts`). The fixture's installed 0.5.32 config has local tracker reads and guarded checkpoint/delivery bindings, but no keyed create/find-create or artifact-publication binding. This is config evidence, not live write qualification.
- UPF currently pins Agile Backlog Toolkit 0.13.0 (`plugin.json`, `io.github.monolith-inc.upf/onboarded.lock.json`). Its projected draft skill routes content creation to the pinned Toolkit and returns drafts to UPF; do not invoke upstream create phases during this handoff or edit dependency source. Toolkit retains content and approval timing.
- `packages/cli/src/draft-publication.ts` currently writes local publications through `io.local`, backed by `.unified-plugin-framework/items.json`, with durable request keys, read-back and artifact checks. Keep this existing writer for its supported scope until the exact CWP operation and destination pass qualification. Never dual-write or silently fall back between writers.
- Host UI is optional. Keep the current question/answer protocol and text fallback. Do not rely on browser local storage, card closure, display mode, or resize as persistence/consent. Existing project session files remain the authority.

## Ownership and flow

| Boundary | Owner and contract |
| --- | --- |
| Project intake, Discovery route, displayed choices, progress, session/decision references, approval receipts, and handoffs | UPF. Resolve through the configured project operation; carry source provenance and exact revisions; do not make product/content choices for the user. |
| Research, brainstorming, UX mockups, and review findings | Selected native skills own their content and evidence. UPF records the outcome and links it to the exact revision; it does not impersonate research or claim an unrun review. |
| Work-item content, templates, validation/decomposition content, and when each content gate occurs | Pinned Agile Backlog Toolkit owns these. Show complete material at its gates. No parallel UPF content rules or independent create sequence. |
| Tracker lifecycle, persistence, and provider adapters | Codex Workflows is the target owner per ADR-012. UPF invokes only installed, supported, project-scoped gateway capabilities. Keep the current UPF writer until the exact operation/scope is qualified. |
| Ready, Start, implementation, delivery | Separate Codex Workflows lifecycle boundaries. Story selection starts planning only and never grants a state transition or implementation authority. |

Sequence: setup/recovery → one source lookup → grounded mode/extras decision → research/challenge and selected ideas → visual alternatives → decision-scoped design review → Agile Feature draft/review/publication → approved split/reviewed Story bodies/publication → canonical child read-back → explicit selected IDs for planning. Parent publication is a runtime gate before Story drafting. Each Story body has its own required approval before its write. If the host or installed adapter cannot perform the next permitted operation, preserve the current checkpoint and report the precise recovery.

## Requirements-to-code/test map

“Existing” paths are source files to inspect/extend. “New” paths are exact proposed files. Tests in this table are planned; none were run for this spec.

| Requirement | Concrete implementation paths | Acceptance test paths |
| --- | --- | --- |
| **DISC-B01** | Existing: `packages/cli/src/tooling-bootstrap.ts`, `packages/cli/src/tooling-orientation.ts`, `packages/cli/src/tooling-recovery.ts` | Existing: `packages/cli/test/tooling-bootstrap.test.mjs`, `packages/cli/test/tooling-orientation.test.mjs`, `packages/cli/test/tooling-recovery.test.mjs` |
| **DISC-E01** | Existing: `skills/project-operations/SKILL.md`, `skills/using-upf/SKILL.md`, `packages/cli/src/discovery-entry.ts`, `packages/project/src/service.ts` | Existing: `packages/cli/test/discovery-entry.test.mjs`, `packages/project/test/project.test.mjs` |
| **DISC-E02** | New: `packages/cli/src/discovery-draft-source.ts`; extend existing `packages/cli/src/discovery-entry.ts` and `packages/cli/src/discovery-entry-state.ts` | New: `packages/cli/test/discovery-draft-source.test.mjs`; extend existing `packages/cli/test/discovery-entry.test.mjs` |
| **DISC-E03** | Existing: `packages/workflows/src/discovery-entry.ts`, `packages/workflows/src/question-catalog.ts`, `packages/adapter-codex/src/discovery-choice-view.ts`, `packages/adapter-codex/src/discovery-host.ts` | Existing: `packages/workflows/test/discovery.test.mjs`, `packages/workflows/test/question-catalog.test.mjs`, `packages/adapter-codex/test/question-host.test.mjs` |
| **DISC-S01** | Existing: `packages/workflows/src/discovery-storyboard.ts`, `packages/workflows/src/discovery-next.ts`, `packages/cli/src/discovery-progress.ts` | Existing: `packages/workflows/test/discovery-storyboard.test.mjs`, `packages/workflows/test/discovery-next.test.mjs`, `packages/cli/test/discovery-progress.test.mjs` |
| **DISC-A01** | Existing: `packages/cli/src/question-session.ts`, `packages/cli/src/question-command.ts`, `packages/cli/src/discovery-runtime.ts`, `packages/adapter-codex/src/discovery-host.ts` | Existing: `packages/cli/test/question-command.test.mjs`, `packages/cli/test/discovery-entry.test.mjs`, `packages/adapter-codex/test/question-host.test.mjs` |
| **DISC-A02** | New: `packages/workflows/src/discovery-decisions.ts`; extend existing `packages/workflows/src/discovery-next.ts` and `packages/cli/src/question-session.ts` | New: `packages/workflows/test/discovery-decisions.test.mjs`; extend existing `packages/workflows/test/discovery-next.test.mjs`, `packages/cli/test/question-command.test.mjs` |
| **DISC-S02** | Existing: `packages/adapter-codex/src/discovery-choice-view.ts`, `packages/adapter-codex/src/discovery-host.ts`, `packages/adapter-codex/src/question-host.ts` | Existing: `packages/adapter-codex/test/question-host.test.mjs`, `packages/adapter-codex/test/tooling.test.mjs` |
| **DISC-R01** | Existing: `packages/workflows/src/discovery.ts`, `packages/workflows/src/discovery-work.ts`, `packages/workflows/src/discovery-next.ts`, `docs/workflows/discovery.md` | Existing: `packages/workflows/test/discovery.test.mjs`, `packages/workflows/test/discovery-next.test.mjs` |
| **DISC-R02** | Existing: `packages/workflows/src/discovery-work.ts`, `packages/workflows/src/discovery-next.ts`, `packages/cli/src/discovery-runtime.ts`, `packages/cli/src/question-session.ts` | Existing: `packages/workflows/test/discovery-next.test.mjs`, `packages/cli/test/discovery-entry.test.mjs`, `packages/cli/test/discovery-host-read.test.mjs` |
| **DISC-T01** | Existing: `packages/cli/src/tooling-backlog-projection.ts`, `packages/workflows/src/project-tracking.ts`, `packages/workflows/src/tracking-content.ts`, `packages/cli/src/draft-publication.ts` | Existing: `packages/workflows/test/project-tracking.test.mjs`, `packages/cli/test/draft-publication.test.mjs` |
| **DISC-T02** | Existing: `packages/cli/src/draft-publication.ts`, `packages/cli/src/question-session.ts`, `packages/cli/src/discovery-continuity.ts` | Existing: `packages/cli/test/draft-publication.test.mjs`, `packages/cli/test/discovery-entry.test.mjs` |
| **DISC-T03** | New: `packages/cli/src/codex-workflow-publication.ts`; extend existing `packages/cli/src/tooling-native-codex.ts`, `packages/cli/src/native-workflow-client.ts`, `packages/cli/src/draft-publication.ts`. Do not add an UPF tracker writer or vendor adapter. | New: `packages/cli/test/codex-workflow-publication.test.mjs`; extend existing `packages/cli/test/tooling-native-codex.test.mjs`, `packages/cli/test/draft-publication.test.mjs`. End-to-end qualification uses the existing fixture and installed runtime, not mocks alone. |
| **DISC-C01** | Existing: `packages/cli/src/discovery-continuity.ts`, `packages/cli/src/discovery-runtime.ts`, `packages/cli/src/draft-publication.ts` | Existing: `packages/cli/test/draft-publication.test.mjs`, `packages/cli/test/discovery-entry.test.mjs`, `packages/cli/test/discovery-legacy-checkpoints.test.mjs` |
| **DISC-C02** | Existing: `packages/cli/src/discovery-continuity.ts`, `packages/cli/src/discovery-runtime.ts`, `packages/cli/src/question-session.ts`, `packages/adapter-codex/src/discovery-choice-view.ts` | Existing: `packages/cli/test/draft-publication.test.mjs`, `packages/adapter-codex/test/question-host.test.mjs` |

## Ready-compatible requirement identifiers

The original requirements use stable IDs such as `DISC-E01`. The installed CWP 0.5.32 Story Ready policy parses identifiers matching `^\s*(?:[-*]\s+)?([A-Z][A-Z0-9-]+-[0-9]+)\s*:`; thus the original IDs do not match because their number is not separated from the final hyphen-delimited prefix. Do not change `requirements.md` or edit the CWP policy. The proposed Ready-compatible view is `AI_Codex/Agent_Reports/STORY-0004-ready-requirements.md`; it contains 15 verified aliases, with publication pending. Preserve the exact meaning and scope:

| Canonical ID | Ready-view ID |
| --- | --- |
| `DISC-B01` | `DISC-B-01` |
| `DISC-E01` | `DISC-E-01` |
| `DISC-E02` | `DISC-E-02` |
| `DISC-E03` | `DISC-E-03` |
| `DISC-S01` | `DISC-S-01` |
| `DISC-A01` | `DISC-A-01` |
| `DISC-A02` | `DISC-A-02` |
| `DISC-S02` | `DISC-S-02` |
| `DISC-R01` | `DISC-R-01` |
| `DISC-R02` | `DISC-R-02` |
| `DISC-T01` | `DISC-T-01` |
| `DISC-T02` | `DISC-T-02` |
| `DISC-T03` | `DISC-T-03` |
| `DISC-C01` | `DISC-C-01` |
| `DISC-C02` | `DISC-C-02` |

The approved compatibility artifact is `AI_Codex/Agent_Reports/STORY-0004-ready-requirements.md` and already contains 15 verified aliases. Keep it as the Ready-compatible rendering of the canonical requirements; do not edit `UPF-discovery-story/requirements.md` or duplicate/change scope. The renderer must preserve paragraph/body bytes except for the leading ID token, reject unknown/duplicate IDs, and record the canonical source revision. The alias view is a format-compatible projection, not another requirement set or scope expansion. If the installed CWP owner contract has another supported compatibility mechanism, use it only after confirming it produces the same IDs and scope; do not patch vendor policy.

## CWP bridge permission and writer switch

1. Continue routing through the exact installed `workflow-integrations` registration generated by `packages/cli/src/tooling-native-codex.ts` and called through `packages/cli/src/native-workflow-client.ts`. Confirm project root, installed release, registration, `tracker.adapter`, configured root and destination before any write.
2. The fixture config at `.upf-tools/native-codex-workflows/0.5.32/upf-integrations.json` currently binds reads and guarded checkpoint/delivery operations only. Keyed creation/find-create/artifact publication are absent. A read or `commit_checkpoint` grant is not permission or evidence for those writes. CWP must expose an owner-supported, explicitly scoped operation contract; UPF may bind to it, but must not implement its persistence behavior in a parallel adapter.
3. The required capability set is narrowly scoped to the Story: resolve/reconcile a stable create key, create the approved body under the verified parent, read the canonical item and artifact, and return scoped receipts/recovery. Duplicate request with same key and same payload must return the same ID; changed payload under the same key must conflict; cross-scope keys must not alias.
4. Before switching a publication operation, pass all eight checks in `UPF-CWP-qualification.md`: fresh install; upgrade preservation; destination mismatch; one writer/keyed create; item/hierarchy/artifact/revision read-back; interrupted-response recovery; applicable guarded lifecycle; selected-host setup/recovery. Capture exact version, host, project and backing-store path.
5. Switch only the qualified operation/scope. Until then, retain `draft-publication.ts`'s existing local path. No dual-write, shadow writes, automatic migration, new tracker store, key replacement, direct connector substitution, or claim that CWP 0.5.32 supports an unbound operation. If the bridge lacks a capability or scope evidence, fail closed, preserve confirmed IDs/checkpoint, and report the missing contract.

## Failure and recovery contract

- **Setup, host, or tracker read failure:** preserve original request/project/chat; report the actual typed failure; run project bootstrap only for setup-needed; do not reinterpret transport/auth failures as a missing item or draft.
- **Draft intake failure:** resolve a fresh indexed backlog key or exact direct Markdown path before contacting the tracker (see [BUG-0019](../bug-0019-fresh-discovery-intake/README.md)). A malformed index, bounds hit, permission error, path escape or incomplete read is unresolved search, never no-match. One verified source continues read-only without tracker access; zero for a bare key permits selected-tracker lookup, zero for an explicit draft path gives focused recovery; several requires explicit selection. Preserve original key, path, digest and unpublished status. Never fabricate provider IDs.
- **Choice/session failure:** accept an answer only for the current instance and exact displayed keys. Reopen current state after interruption; consume a trusted answer once. On storage corruption/stale version, return recovery to the last verified record; no empty default or duplicate approval. Host denial stops the effect. Text fallback uses the same instance/options; no reply is approval.
- **Research/review failure:** retain immutable output references, checker/source revisions, unsupported claims and unknown freshness. A changed design/companion invalidates dependent decisions only. Keep unaffected choices; re-open only decisions whose dependencies changed. Never claim an unrun skill or checker completed.
- **Agile content/publication failure:** preserve Toolkit gate order and exact approved digest/destination. Changed body/split/parent requires the affected review again. Before retrying uncertain write, reconcile with the original key through the same adapter. Keep confirmed IDs and mark the batch incomplete on mismatch; never duplicate or switch tracker silently.
- **CWP unavailable/unqualified:** leave the operation on the current supported writer, or fail closed if no supported operation exists. No CWP write is attempted without installed capability and same-scope evidence. A read-only configuration cannot pass publication or lifecycle qualification.
- **Resume/selection failure:** recover from the authoritative session and publication receipt, verify every existing ID and parent. Empty children cannot become a Story checkpoint. Missing/changed candidates invalidate old selection. Planning selection cannot produce Ready, Start, or implementation.

## Qualification and verification limits

Use the existing fixture checkout in place and the project's fixture workflow. Test source changes first; then run the eight CWP scenarios only against an arranged disposable fixture record through the installed host. Include tracker-backed and draft-only entry, setup in the same chat, missing/ambiguous/error paths, answer replay, evidence ordering, exact approval invalidation, parent/child/artifact reconciliation, and selected/unselected Story resume. Record returned IDs, scope, revisions and files. Do not substitute simulated connector tests for installed-host evidence. Fresh install and upgrade evidence are per pinned package/version/host; no inference to Linear, Azure, another project, another host, or unsupported CWP release.

Existing source tests provide narrow prior coverage for UPF-local publication and mocked/native handoff, but this spec run did not execute tests and does not claim the CWP writer is qualified. The final PR's focused/full checks and one installed end-to-end replay must be recorded before delivery. If CWP 0.5.32 or a later supported release does not expose the required write contract within this Story's scope, report that exact external dependency and keep the switch blocked; do not edit or vendor CWP implementation to force a pass.

## Explicit file inventory

No directory paths, globs, fixture tracker files, or third-party source files are in the change inventory. All listed current source/test files must be confirmed present before implementation. New paths are labeled. Feature/report source artifacts under ignored `AI_Codex` are planning inputs, not PR code changes.

**Existing UPF files to modify, if required by implementation:**

- `packages/cli/src/tooling-bootstrap.ts`
- `packages/cli/src/tooling-orientation.ts`
- `packages/cli/src/tooling-recovery.ts`
- `packages/cli/src/discovery-entry.ts`
- `packages/cli/src/discovery-entry-state.ts`
- `packages/cli/src/question-session.ts`
- `packages/cli/src/question-command.ts`
- `packages/cli/src/discovery-progress.ts`
- `packages/cli/src/discovery-continuity.ts`
- `packages/cli/src/discovery-runtime.ts`
- `packages/cli/src/draft-publication.ts`
- `packages/cli/src/tooling-native-codex.ts`
- `packages/cli/src/native-workflow-client.ts`
- `packages/workflows/src/discovery-entry.ts`
- `packages/workflows/src/discovery-storyboard.ts`
- `packages/workflows/src/discovery-next.ts`
- `packages/workflows/src/discovery-work.ts`
- `packages/workflows/src/question-catalog.ts`
- `packages/workflows/src/project-tracking.ts`
- `packages/workflows/src/tracking-content.ts`
- `packages/adapter-codex/src/discovery-choice-view.ts`
- `packages/adapter-codex/src/discovery-host.ts`
- `packages/adapter-codex/src/question-host.ts`
- `packages/project/src/service.ts`

**Existing UPF tests to modify, if required by implementation:**

- `packages/cli/test/tooling-bootstrap.test.mjs`
- `packages/cli/test/tooling-orientation.test.mjs`
- `packages/cli/test/tooling-recovery.test.mjs`
- `packages/cli/test/discovery-entry.test.mjs`
- `packages/cli/test/question-command.test.mjs`
- `packages/cli/test/discovery-progress.test.mjs`
- `packages/cli/test/discovery-legacy-checkpoints.test.mjs`
- `packages/cli/test/draft-publication.test.mjs`
- `packages/cli/test/tooling-native-codex.test.mjs`
- `packages/workflows/test/discovery.test.mjs`
- `packages/workflows/test/discovery-next.test.mjs`
- `packages/workflows/test/discovery-storyboard.test.mjs`
- `packages/workflows/test/question-catalog.test.mjs`
- `packages/workflows/test/project-tracking.test.mjs`
- `packages/adapter-codex/test/question-host.test.mjs`
- `packages/adapter-codex/test/tooling.test.mjs`
- `packages/project/test/project.test.mjs`

**New UPF files, only where an existing contract cannot express this behavior:**

- `packages/cli/src/discovery-draft-source.ts`
- `packages/cli/test/discovery-draft-source.test.mjs`
- `packages/workflows/src/discovery-decisions.ts`
- `packages/workflows/test/discovery-decisions.test.mjs`
- `packages/workflows/src/discovery-requirement-ids.ts`
- `packages/workflows/test/discovery-requirement-ids.test.mjs`
- `packages/cli/src/discovery-ready-requirements.ts`
- `packages/cli/test/discovery-ready-requirements.test.mjs`
- `packages/cli/src/codex-workflow-publication.ts`
- `packages/cli/test/codex-workflow-publication.test.mjs`

**Read-only owner/evidence paths (not edited):**

- `docs/adr/ADR-012-codex-workflows-tracker-ownership.md`
- `docs/workflows/project-tracking.md`
- `skills/project-operations/SKILL.md`
- `skills/using-upf/SKILL.md`
- `skills/track-from-design/SKILL.md`
- `scripts/build-tracking-content.mjs`
- `packages/cli/src/tooling-backlog-projection.ts`
- `packages/cli/src/local-tracker-reader.ts`
- `packages/workflows/src/discovery.ts`
- `packages/workflows/src/tracking-protocol.ts`
- `packages/cli/test/discovery-host-read.test.mjs`
- `packages/workflows/test/tracking-draft-tree.test.mjs`
- `AI_Codex/Agent_Reports/STORY-0004-ready-requirements.md` (proposed local compatibility view; 15 verified aliases; publication pending)
- `.upf-tools/native-codex-workflows/0.5.32/upf-integrations.json` in the existing fixture project
- `.upf-tools/native-codex-workflows/0.5.32/scripts/policy/story_readiness.py` in the existing fixture project
- `.upf-tools/codex-workflows-dev/0.5.32/scripts/policy/story_readiness.py` in this checkout
- `native-dependencies/codex-workflows-plugin-0.5.32.zip`
- Toolkit 0.13.0 pinned source files referenced by the existing reviewed snapshot; no Toolkit source is modified.

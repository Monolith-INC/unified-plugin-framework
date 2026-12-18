---
type: implementation-plan
feature: FEATURE-0003
story: STORY-0004
skill: generate-breakdown-work-items
language: en
destination: filesystem
status: approved
created: 2026-12-18
---

# Implementation plan: Guide a named backlog item to selected Stories for planning

STORY-0004, a child of FEATURE-0003, covers one continuous Discovery journey from named intake to the selection of verified Stories for planning. The approved split calls for one Story, one planned pull request and one requirements review. Its 8-point estimate exceeds the default five-point ceiling by explicit user decision; one-sprint fit is unproven. The repository files `AI_Codex/Agent_Reports/UPF-discovery-story/requirements.md`, `AI_Codex/Agent_Reports/UPF-discovery-design.md` and `AI_Codex/Agent_Reports/UPF-CWP-qualification.md` supply the detailed boundaries and evidence cases. This plan does not authorize implementation, publication, Ready or Start.

## Acceptance criteria and coverage

The following six criteria are copied verbatim from the current Story. Step references identify planned work, not completed evidence.

1. **- [ ] A named tracker item or uniquely verified project draft enters Discovery with the correct project and provenance. Missing, ambiguous, inaccessible and failed lookups have distinct safe outcomes; no unintended write occurs, and setup and capability status are accurate.** — Step 1: DISC-B01 and DISC-E01–E03; exercise configured tracker, bounded draft lookup, typed failures and same-chat setup.
2. **- [ ] Users see progress, evidence and alternatives before dependent choices. Accessible choices retain trusted answer identity across interruption; a material change reopens affected decisions while unrelated approvals remain intact.** — Step 1: DISC-S01–S02, DISC-A01–A02 and DISC-R01–R02; exercise ordering, native/text choices, session recovery and dependency invalidation.
3. **- [ ] Agile-owned gates present complete Feature and Story drafts and the Story split. Approval binds exact bodies, destination and evidence; read-back verifies published content, artifacts and hierarchy.** — Step 2: DISC-T01–T02; exercise owner handoff, distinct review gates, frozen approvals, duplicate prevention and verified receipts.
4. **- [ ] Installed Codex Workflows is qualified for the exact operation and same scoped local store, covering guarded keyed create and recovery, artifact publication and read-back, revisions, hierarchy, fresh installation, upgrade and applicable lifecycle guards. The existing writer remains until each operation qualifies; no second store or writer is introduced, and unsupported operations keep their existing path.** — Step 3: DISC-T03 and all eight qualification scenarios; record installed evidence per operation and retain the current writer for any unqualified operation.
5. **- [ ] Resume uses verified publication facts and presents actual child Stories. Only explicitly selected canonical IDs enter planning; changed candidates and stale approvals require reconsideration.** — Step 2: DISC-C01–C02; test empty and populated batches, candidate identity and scoped selection.
6. **- [ ] Targeted checks and an installed end-to-end host replay substantiate the journey and record limitations. One requirements review covers the completed change.** — All steps use focused checks; Step 3 completes the full check run, fixture replay and single requirements review with evidence and limits.

## Delivery steps

Each step is a self-contained, testable unit of work; commits may follow these boundaries within the one planned PR. Preserve unrelated local work, keep pure decisions separate from effects, and do not edit original dependency sources.

### 1. Discovery and continuity

- In `skills/project-operations/SKILL.md`, `skills/using-upf/SKILL.md`, `packages/cli/src/discovery-entry.ts`, `discovery-entry-state.ts` and `packages/project/src/service.ts`, route the named request once through the configured project operation. On a confirmed miss only, match exact keys against bounded configured/indexed project drafts; confine and revalidate source paths and preserve source key, title, digest, scope and unpublished status separately from provider identity. Treat ambiguity, unreadable input, size limits, transport and authorization distinctly.
- In `packages/workflows/src/discovery.ts`, `discovery-next.ts`, `discovery-work.ts`, `discovery-storyboard.ts`, `packages/cli/src/question-session.ts`, `discovery-continuity.ts`, `discovery-progress.ts` and `packages/adapter-codex/src/discovery-choice-view.ts` / `discovery-host.ts`, ground choices before presentation, group extras, show progress, bind answers to the displayed instance and preserve selected ideas, revisions, dependencies and scoped approvals. Keep numbered text fallback and confirmed submitted state when a host cannot dismiss a view. Reopen only materially affected decisions; never infer consent from a stale or unpaired reply. Preserve backward-compatible valid session records without inventing absent proof.
- Use research and visual skill handoffs for evidence, theme inspection, alternatives and recommendations before dependent decisions. Record source, verification scope and uncertainty; preserve immutable result references and exact companion revisions. Keep provisional findings and unavailable capabilities explicit.
- Focused checks: `packages/cli/test/discovery-entry.test.mjs`, `discovery-progress.test.mjs`, `discovery-host-read.test.mjs`, `question-command.test.mjs`; `packages/workflows/test/discovery.test.mjs`, `discovery-next.test.mjs`, `discovery-storyboard.test.mjs`; `packages/adapter-codex/test/question-host.test.mjs`. Cover exact/multiple/missing draft matches, traversal and symlink escape, unreadable/oversized inputs, separate projects, stale answers, host denial, text fallback, selected ideas and targeted invalidation. Build only touched packages and run relevant compiled JavaScript tests without combined type checking.

### 2. Agile gates and planning handoff

- In `skills/track-from-design/SKILL.md`, `packages/workflows/src/tracking-content.ts`, `project-tracking.ts`, `tracking-protocol.ts` and `packages/cli/src/draft-publication.ts`, route content work to the pinned Agile Toolkit: show raw and refined Feature, obtain the corresponding publication approval, verify its parent record, then show and approve the split before Story drafting and show complete Story bodies at their gates. Do not reproduce Agile's drafting or validation rules in a parallel engine.
- Bind review to exact bodies, destination, hierarchy and evidence revisions. Search the configured destination with supported capabilities and fail closed on unresolved duplicate risk; retain keyed recovery, one governed write path and read-back of body, parent, artifacts and receipts. Distinguish text, hierarchy, sizing and coverage checks. Preserve confirmed IDs when outcomes are uncertain.
- In `packages/cli/src/discovery-continuity.ts` and `discovery-runtime.ts`, derive continuation from verified receipts and child count. Present actual verified Story IDs, dependencies and a recommendation; persist explicit subset/all/none with project, parent and candidate revision. Reconsider stale approvals or changed candidate sets. Planning does not imply Ready, Start or implementation authorization.
- Focused checks: `packages/workflows/test/project-tracking.test.mjs`, `tracking-draft-tree.test.mjs`, `packages/cli/test/draft-publication.test.mjs`, `discovery-legacy-checkpoints.test.mjs` and relevant continuity tests. Exercise changed body/destination, duplicate and interrupted create, parent and artifact mismatch, empty/changed child batch and selection resume.

### 3. Codex Workflows qualification and replay

- Identify the installed Codex Workflows package/version, host, configured project, adapter, operation and exact local store. Through supported owner contracts and `packages/cli/src/tooling-native-codex.ts` / `native-workflow-client.ts`, enable or request the missing guarded keyed create/find-create and artifact publication/read-back bindings needed for qualification. Do not edit dependency source files or introduce a second store or parallel writer. A missing owner capability is a recorded blocker, not permission to substitute a different route.
- Execute the eight scenarios in `AI_Codex/Agent_Reports/UPF-CWP-qualification.md`: fresh install/identity, in-place upgrade, scope mismatch, one writer/keyed create, read-back/hierarchy/artifacts, interrupted save, applicable lifecycle guards, and normal host/recovery. Capture exact installed versions, scope, calls, approvals, IDs, revisions and persistent results. Switch only an individually qualified caller/operation against the same store; leave each unqualified or unsupported operation on its existing path. No automatic migration or unverified key replacement.
- Run full repository checks once after implementation and before push: frozen install, build, typecheck, tests, payload verification and required hook tests. Run TypeScript tests without type checking in the same process; run the separately required typecheck independently. Re-run full checks only if code changes afterward.
- Qualify the installed end-to-end host journey in the existing fixture using `bash scripts/dev-hooks/fixture-test.sh start user-story/0004-discovery-continuity`, `bash scripts/dev-hooks/fixture-test.sh run -- <command>`, and `bash scripts/dev-hooks/fixture-test.sh finish`. Start only from clean fixture `develop`; save evidence outside it, preserve dirty or unmerged work, and never force branch deletion. If cleanup or the branch deletion guard requires authorization, stop and report rather than bypass it. Record first-call routing, grounded draft and tracker paths, displayed decisions, approvals, read-back, resume and Story selection; distinguish simulated tests from observed host behavior.
- Perform one requirements review for the completed change against the Story and linked DISC requirements; record pass/fail evidence, open blockers and host limitations. Do not add a second overlapping review or extra ceremony.

## Publication scope

The proposed Task selection is separate from publication. Publish only explicitly selected Tasks under STORY-0004 after the appropriate approval; their creation does not authorize implementation, Ready or Start.

# STORY-0007: Remaining managed workflows and installed experience

- **Tracker ID:** STORY-0007; parent FEATURE-0005; follows STORY-0006.
- **Design and acceptance criteria:** [MAMT](../architecture/mamt.md) and the local tracker item.

## Evidence and limits

`packages/cli/test/management-workflow-handoffs.test.mjs` exercises the CLI route for Discovery, Tracking, Implementation, Review, Continuity and Knowledge and prepares a native handoff for each on both Codex and Claude. It checks route-specific evidence, the selected role and no-delegation instructions. The test passes after the CLI build. The host calls are returned proposals, not live dispatches; the supplied profile, permissions and read classification are test observations. The CLI does not itself verify bindings, start agents or confirm checkpoint evidence.

A separate disposable non-Git project was exercised directly with the pinned Knowledge dependency runtime 0.4.1: setup, ingestion of a people-owned passage, source-backed curation, fetch, manual source edits, a second fingerprint refresh detecting the changed source, and re-ingestion preserving both edits. Publication preview refused an unmarked document with `no_regions`. A marked local-only document produced a `patch_ready` result, and a qualified local test apply preserved surrounding manual prose. A later manual edit inside the generated region caused both publication and ingestion to return `frozen_external_edit`, preserving the edit. This is dependency-runtime evidence, not proof that an installed UPF binding invoked those operations or targeted the bound project. No live document was published.

The existing `management-journey.test.mjs` passed both tests with the pinned Continuity 0.13.0 runtime outside the sandbox, including checkpoint and continue of an interrupted assignment in a temporary project. The sandboxed attempt hung and was interrupted. This verifies the dependency runtime in isolation, not a live installed UPF session or the separate recover operation. [Fixture verification](STORY-0007-fixture.md) covers installation, repeat installation, upgrade, installed handoffs and adapter readiness, with the stated setup limitations. Live host execution, bound Knowledge operations and Continuity recovery still need separate evidence. Do not treat routing checks as completion of those acceptance criteria.

Codex inherits the parent sandbox and the adapter describes read-only and no-delegation restrictions as instruction-only. Claude role settings expose tool restrictions, but exclusion alone cannot establish an indirect delegation boundary. Both hosts require actual capability and profile verification before use.

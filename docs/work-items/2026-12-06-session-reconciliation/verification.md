# AGE-235 staging evidence

The initial staging tree was `d66208d8516debd33365c54a2e89ca24413b2091`. The initial local archive was `unified-plugin-framework-0.0.0-dev.tar.gz` with SHA-256 `8546a627a4e474d5ea7608e254e3a958f43f73ce3c45954e5b3d6dcc0e2b5cdb`. The final fixture changes affect the test runner, which is external to the installed archive.

| Requirement | Result | Reviewed evidence |
| --- | --- | --- |
| [FR-001](decision.md#fr-001) | Pass | [Evidence tests](../../../packages/cli/test/reconciliation-evidence.test.mjs) cover a sourced decision, verified stale work, uncertain status, unsafe paths, and preserved sources. |
| [FR-002](decision.md#fr-002) | Pass | [Preview tests](../../../packages/cli/test/reconciliation-preview.test.mjs) and the [distribution check](../../../packages/cli/scripts/check-distribution.mjs) cover missing, populated, and moving journal state, source citations, unresolved evidence, and a byte-for-byte unchanged checkout on installed preview. |
| [FR-003](decision.md#fr-003) | Pass | [Apply tests](../../../packages/cli/test/reconciliation-apply.test.mjs), pinned runtime qualification, and the [distribution check](../../../packages/cli/scripts/check-distribution.mjs) cover exact approval, source drift, concurrent checkpoints, replay, preserved progress, and separate chats. |
| [FR-004](decision.md#fr-004) | Pass | [Host inventory test](../../../packages/cli/test/install-shipped.test.mjs) verified the skill in Codex, Claude Code, and Cursor. The Linux distribution check used the installed launcher and actual Agent Continuity 0.14.0 to preview, apply, replay and resume. |
| [FR-005](decision.md#fr-005) | Pass | [Handoff tests](../../../packages/cli/test/tooling-handoffs.test.mjs) and the [distribution check](../../../packages/cli/scripts/check-distribution.mjs) verify a full installer plan with and without evidence, once-only offering, skip and preview with no journal, and later on-demand access. |

Local verification passed on Linux with Node 22, Python 3.12 and the Claude Code validator pinned by CI. It covered locked install, type checking, build, tests, architecture fitness, plugin validation, host specs, payload verification, hook tests, release assets and the installed distribution.

Hosted checks are required on the implementation pull request before merge. The installed trial called the packaged launcher and pinned journal runtime directly. The host inventories were checked separately from interactive host behavior.

## Review record

The evidence, preview, checkpoint, packaging, and onboarding changes were reviewed on their exact staged trees before being committed. The integrated requirement review covers all five results above and the recovery instructions in the [Continuity guide](../../workflows/continuity.md). The review found that a reopened ticket could be removed using stale tracker status. Apply now binds and rechecks the tracker and Git statuses used for proposed work changes. A previously recorded exact retry returns its receipt through a read-only journal check. The regression test exercises a reopened ticket and a retry after later journal progress in [the Apply tests](../../../packages/cli/test/reconciliation-apply.test.mjs). The build, automated checks, host payloads, and installed distribution were rerun against the fix. Hosted checks run on the pull request. The final diff is reviewed before merge.

The [final review fix](https://linear.app/agentical-monolithics/issue/AGE-272) checks that a work-item or commit reference identifies the unfinished claim before using its status. A regression investigation that mentions a landed commit remains unfinished, while an explicit request to land the same commit can be superseded. See the [preview regression test](../../../packages/cli/test/reconciliation-preview.test.mjs).

The first hosted Windows run found that setup receipts never passed the Unix mode check on Windows. The Windows check now verifies the file owner and access rules before trusting a receipt. The onboarding claim test checks that the installer issued a receipt before exercising the claim.

The [Windows follow-up](https://linear.app/agentical-monolithics/issue/AGE-273) reads the permission descriptor directly and exercises the handoff in the Windows user profile. The ownership and write-access checks remain in force.

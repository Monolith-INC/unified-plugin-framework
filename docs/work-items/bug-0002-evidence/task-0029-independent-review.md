# TASK-0029 independent reviewer reports

These are the two final reports from the independent acceptance reviewer.
They are reproduced with local file paths replaced by links to the portable
evidence summaries. The wording and sequence of the reports are preserved.

- Reviewer session `01a29b10-2748-7610-88ed-f152dd278b28`, assignment `bug0002_t2_acceptance`.
- Local provenance `rollout-2026-12-21T21-04-16-01a29b10-2748-7610-88ed-f152dd278b28.jsonl`, assistant final reports at records 46 and 78.
- Delivery receipt revision `411bd8cfe8bb0493a628a4cd3400fd28979886f20888b8a7b31c0ec5e2bd0980`. See [what the formal advance covered](task-0029-qualification.md).

## Initial assessment

**assignmentId:** bug0002_t2_acceptance

**revision:** BUG-0002-plan-r1-TASK-0029

**status:** Partial qualification; insufficient evidence for an unconditional pass.

**Criterion evidence**

- **Artifacts, checksums and layouts — partial.** The receipt and `digests.txt` agree on seven asset hashes, and the receipt lists relevant layouts. I did not independently recompute the hashes or establish checksum provenance. The receipt’s self-hash was excluded.
- **Owner operations — partial.** C1 records repeated install and uninstall, but does not establish separate inspection, upgrade, repair or adoption APIs. C2 records install, inspect, upgrade, repair and remove for both hosts. C3 records install, verify, adopt, repair and uninstall for both hosts; damaged repair is demonstrated for Codex, while Claude’s recorded repair starts with an intact configuration. C4 records verification and uninstall, and its damaged-repair logs report restoration and sentinel preservation for both host and knowledge adapters on both hosts.
- **Direct adoption — partial.** C3 demonstrates its adoption operation on the recorded configurations. Eligibility of existing installations requires an exact comparison and is not established by the fixture alone.
- **Runtime paths and host restrictions — partial.** The evidence identifies owner runtime paths and explicitly requires host trust or connection checks. It does not establish live hook execution or MCP connectivity.
- **Controlled fresh installation — pass for the recorded fixture cases.** The evidence records fresh owner installation for C1–C4; this is configuration evidence, not proof of live operation.
- **Missing capabilities — partial.** C1’s distinct operations are not demonstrated by the retained command log. Absence from that log alone does not prove the owner lacks those capabilities.
- **Existing pins unchanged — unverified.** The reviewed excerpts do not independently establish this.

**Constraints for T3 and migration:** Wait for BUG-0008 verification before changing existing installations. Back up configurations and receipts; compare historical and current definitions; adopt only exact eligible matches through the owner; preserve disputed or modified entries and unrelated settings. Keep owner runtimes at stable paths. Treat trust, live execution and connectivity as separate checks.

**Sources:** Approved T2 and migration-plan owner sections; retained evidence at [archive bundle](task-0029-qualification.md#seven-verified-release-archives), [C1 logs](task-0029-qualification.md#controlled-owner-trials), [C2 result](task-0029-qualification.md#controlled-owner-trials), [C3 result](task-0029-qualification.md#controlled-owner-trials), and [C4 logs](task-0029-qualification.md#controlled-owner-trials).

**Effects and checks:** Read-only evidence inspection. No writes, owner execution, fixture reruns or publication. The initial assessment was sent to the manager before any implementer conclusions.

**Uncertainty and next action:** Compare the implementer’s conclusions and any fuller qualification record with these gaps before accepting T2. The reviewed receipt agrees with the recorded asset digests, subject to the verification limits above.

## Supplemental assessment

**Assignment:** bug0002_t2_acceptance

**Revision:** BUG-0002-plan-r1-TASK-0029

**Verdict:** The supplemental evidence resolves the Claude repair gap. I found no remaining T2 blocker in the qualified owner operations, provided their limitations are recorded. I could not independently verify the recorded distribution and runtime version locations.

All seven retained archives passed a fresh hash check against `digests.txt`. The supplemental C3 evidence shows that Claude repair restored the missing server while preserving the other server and sentinel.

The Knowledge installer’s documented arguments provide installation and uninstall, but no separate inspect, adopt, upgrade or repair flags. Repeated installation can replace a changed matcher or timeout, so migration must preserve and assess edits before invoking it. C2’s unmanaged adoption and cross-version upgrade remain unverified.

The fixture was clean on `develop`. The inspected source changes against `e9fcd4d5fda6a2d382ec1ad117dbc8799aad37ac` did not show pin changes, but that does not establish the original distribution and runtime versions.

**Evidence:** [archive digest list](task-0029-qualification.md#seven-verified-release-archives), [C3 Claude damaged-repair result](task-0029-qualification.md#controlled-owner-trials), and the retained Knowledge installer argument cases. Live host trust, hook execution and MCP connectivity remain later checks. No writes or owner operations were performed.

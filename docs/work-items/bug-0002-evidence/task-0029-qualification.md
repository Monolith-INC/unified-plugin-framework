# TASK-0029 owner contract qualification

The original [independent assessment](task-0029-independent-review.md)
first found partial qualification. Its supplement independently verified
all seven retained archive digests and closed the Claude damaged-repair gap.
It found no remaining blocker within the qualified owner operations, subject
to the limitations below. The tracker records TASK-0029 as Done.

The delivery receipt is `TASK-0029 owner contract qualification`, artifact
kind `delivery_receipt`, revision
`sha256:411bd8cfe8bb0493a628a4cd3400fd28979886f20888b8a7b31c0ec5e2bd0980`.
The revision matches the retained `digests.txt` byte-for-byte by SHA-256.
The formal advance covered the archive assignment
`bug0002_t2_artifact_check`. The C1–C4 trials and the separate reviewer
reports carry the broader qualification evidence. This handoff reuses the
original controlled trials.

## Seven verified release archives

The filenames are the retained bundle labels. The release pages resolve
to the recorded upstream versions. The retained Knowledge archive also
matches the upstream published checksum list. Archive layout evidence and
asset IDs were recorded in `receipt.txt` and `sources.txt`.
The seven files passed the independent comparison with `digests.txt` and
were checked again during this handoff.

| Owner release | Tagged commit | Bundle file | SHA-256 |
| --- | --- | --- | --- |
| [Knowledge Store 0.4.2](https://github.com/Monolith-INC/monolithic-agent-knowledge-store/releases/tag/v0.4.2) | `b277ee3b2045e265a22713382afbf9cbd067f8fa` | `knowledge.zip` | `54aa416d01bce16dfb35d3868d5953951d56c47e5fe59c520452aaa3ff37c0fa` |
| [Agent Continuity 0.15.0](https://github.com/Monolith-INC/agent-continuity/releases/tag/v0.15.0) | `1804a1957d7866a112c320f7c0067ea56b6cad13` | `continuity-claude.zip` | `893fd297c010b6b3419d8b59e84154e01ad0ace98ed3a155ae80f40a8289fa23` |
| [Agent Continuity 0.15.0](https://github.com/Monolith-INC/agent-continuity/releases/tag/v0.15.0) | `1804a1957d7866a112c320f7c0067ea56b6cad13` | `continuity-codex.zip` | `8efa2402e3cbb456c783de768b62046cd530d79217e0857d63562c87f8b653bb` |
| [Codex Workflows 0.5.34](https://github.com/Monolith-INC/codex-workflows-plugin/releases/tag/v0.5.34) | `da4c58745110ab00c49882071c5a8102533c7015` | `workflows.zip` | `63f3e42cc6035d646f047eb4147fdb2757b7bfdc7930457edea839e49541be6e` |
| [Review Toolkit 0.6.1](https://github.com/Monolith-INC/monolithic-code-review-toolkit/releases/tag/v0.6.1) | `cedddd5b14e0dca4e56d90b967ef0a8804968971` | `review-codex.tar.gz` | `9c38271e5f1bd6b1a064808e6a002739cc25eba94aa7933fd444ecd257dea499` |
| [Review Toolkit 0.6.1](https://github.com/Monolith-INC/monolithic-code-review-toolkit/releases/tag/v0.6.1) | `cedddd5b14e0dca4e56d90b967ef0a8804968971` | `review-claude.tar.gz` | `7a45ee0ee3a4be2d3f3f5f81012afe4d032f51e13d9eaa9c8976b18cee22c494` |
| [Review Toolkit 0.6.1](https://github.com/Monolith-INC/monolithic-code-review-toolkit/releases/tag/v0.6.1) | `cedddd5b14e0dca4e56d90b967ef0a8804968971` | `review-knowledge.tar.gz` | `311330020dcb670dd7e9ee155ed2a308fd2577c34268e5a9a895ae9ac42a4b46` |

## Controlled owner trials

| Scenario | Passed in the retained trials | Limits and retained evidence |
| --- | --- | --- |
| C1 — Knowledge Store | Both hosts. Hooks-only fresh install, repeat, reinstall to restore a missing registration, remove and reinstall. Four events and unrelated sentinel preserved. Reinstall replaced a changed matcher or timeout. | No durable per-entry receipt observed. Documented installer arguments expose install and uninstall. Distinct inspect, adopt, upgrade and repair commands were absent from the reviewed contract. Assess edits before invoking reinstall. Evidence `bug0002-t2-evidence/c1` command and before/after case logs. |
| C2 — Agent Continuity | Both hosts. Fresh install, inspect, repeat, missing-entry repair, remove and reinstall. Same-version upgrade. | Unmanaged adoption and cross-version upgrade unverified. Evidence `bug0002-c2-evidence/results.json`. |
| C3 — Codex Workflows | Both hosts. Two MCP servers installed, verified, repeated, adopted, repaired and removed. Damaged Codex and supplemental damaged Claude cases restored the missing server and preserved the other server and unrelated sentinel. | Adoption was verified on exact fixture matches. Existing registrations require their own exact comparison. Live provider, connection and trust were deferred. The controlled trial used inspected write scope because OS sandbox confinement was unavailable. Evidence `c3-task0029-evidence.json` and `c3-claude-repair-evidence.json`. |
| C4 — Review Toolkit | Four cells, host and knowledge adapters for Codex and Claude. Fresh install, verify, repeat, missing-file repair and uninstall, preserving sentinels. | The host installer driver came from the official tagged source because the payload lacked that driver. Live knowledge-root semantics, provider, hold and trust behavior remain unverified. Evidence `bug0002-c4-results`, including `damaged-repair`. |

Runtime layouts and restrictions were documented in the receipt, review
and [migration plan](migration_plan--Plugin-registration-migration-plan--r1.md).
Evidence labels above identify local case files. The Git handoff carries
the recorded outcomes and the reviewer reports.

## Status against the original criteria

| Original criterion | Status at handoff |
| --- | --- |
| 1 — Artifacts, checksums and layouts | Passed for seven retained archives and recorded release layouts. Reuse the digests above. |
| 2 — Owner lifecycle operations | Passed for the operations and failure cases in C1–C4. C1 separate operation limits and C2 cross-version gap remain. |
| 3 — Direct adoption | Exact C3 controlled matches passed. Adoption eligibility for live installations and unmanaged C2 adoption remain unverified. |
| 4 — Runtime paths and restrictions | Documented. The original reviewer could not independently verify the original distribution and native runtime locations. Current fixture readback confirms UPF `0.14.10`, Workflows `0.5.33`, Knowledge Store `0.4.1`, Continuity `0.14.0` and Review `0.6.0` at their project runtime or distribution locations. Live invocation, trust and connectivity remain unverified. |
| 5 — Controlled fresh installation | Passed in C1–C4 for the recorded configuration cases. |
| 6 — Missing capabilities | Documented for the reviewed contracts. Keep unsupported or unproven operations out of the migration implementation until the owner supports them. |
| 7 — Existing pins unchanged | The receipt records unchanged installed pins. The candidate has no change to the two source pin files against `e9fcd4d5fda6a2d382ec1ad117dbc8799aad37ac`. Current fixture versions agree with the receipt. Independent before-and-after runtime bytes from the original qualification were unavailable. |


## 24 December foundation acceptance and scope transfer

The independent reviewer confirmed the supported owner-operation qualification is satisfactory and named the remaining second native-host restart matrix as the sole T2 coverage gap. At 20:10 Recife on 24 December, project owner Théo approved transferring the remaining second-restart checks to TASK-0037/TASK-0038, not waiving any proof.

The published Review Toolkit 0.6.1 release also contains two separate review-orchestrator archives with owner drivers and supporting runtime. Actual SHA-256 values: Codex 445b28aec831dc9e92a7cff7028e74c45a9df21fe340228a24bd5f550444cb74, Claude 1901c6e30f838ad4cf4a9746d1bdc8524c1ac776bed3b675e432f820afc843fa. Both match release metadata and every extracted file matches tagged source. Knowledge archive also matches source. Tag-source upstream installer tests (15 Codex, 30 Claude, 22 knowledge) passed. Exact published owner drivers returned 34 expected outcomes across four controlled configuration cells (fresh, verify, repeat, detected missing file/entry, repair, remove, reinstall). Unrelated sentinels survived. Isolated read-only root, writable case, network disabled, no real host trust modifications.

C2 released owner repair was followed by two actual Codex app-server restarts using isolated HOME/CODEX_HOME. SessionStart and Stop were enabled, listed at identical hashes, with no errors/warnings, but both untrusted. Owner receipt and hook registry stayed identical. This proves restart discovery, not journal callback execution. Real fixture scoped fingerprints unchanged.

T2 acceptance is for the seven requirements of controlled contract qualification and documented gaps, including C1 unsupported distinct operations, C2 lower-version unmanaged adoption/upgrade, and exact-match C3 adoption eligibility only. Live target migration eligibility, full activation, native restart matrix, callback execution, and provider/service verification remain requirements in later tasks. No unsupported capability is inferred. No real installed pins changed during qualification. The durable detailed reports are retained under the owner's AI_Codex/Agent_Reports/2026-12-24-BUG-0002-review-owner-qualification.md and 2026-12-24-BUG-0002-corrected-isolation/README.md.

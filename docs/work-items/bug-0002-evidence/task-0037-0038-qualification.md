# TASK-0037 / TASK-0038 — Integrated registration qualification

24–25 December 2026. Candidate build 0.14.11-rc.3, with reviewed behavioral changes at commit `75a676355998d44526db1544ba2678e4a7168b88`. T10/T11 use the prior accepted focused evidence rather than repeat all 50 tests. This is a qualification record, not a live-host readiness claim.

## Owner publication and installation boundaries

| Native owner | Verified release |
| --- | --- |
| MAKS | [0.4.3](https://github.com/Monolith-INC/monolithic-agent-knowledge-store/releases/tag/v0.4.3); Linux/Windows owner CI passed, delayed macOS explicitly deferred |
| Agent Continuity | [0.15.1](https://github.com/Monolith-INC/agent-continuity/releases/tag/v0.15.1) |
| Codex Workflows | [0.5.34](https://github.com/Monolith-INC/codex-workflows-plugin/releases/tag/v0.5.34), local provider qualification |
| Review Toolkit | [0.6.2](https://github.com/Monolith-INC/monolithic-code-review-toolkit/releases/tag/v0.6.2); [PR #14](https://github.com/Monolith-INC/monolithic-code-review-toolkit/pull/14), all five checks green; exact merge tree and all six release archives verified against tagged source |

Review Toolkit owns the project-scoped seven-day quota choice at setup. UPF asks for the native setup only when the choice is missing, before writing bindings or host registrations; no UPF default or alternative quota policy. Test-selected 73.5% and actual fixture's saved 95% each pass the exact used/remaining boundary. An explicit conflicting choice cannot overwrite a saved choice. This is not a Codex account-exhaustion or five-hour quota fix.

## Scenario traceability

Evidence links identify the accepted scope. **Controlled** means real owner code or a deterministic fixture under controlled conditions, not live trusted agent dispatch. **Fixture** means the existing UPF 0.14.10 designated checkout. **Limited** explicitly records what the native host does not expose or what trust prevents. No unrestricted external-owner or nonlocal Workflows readiness is inferred.

| ID | Result and evidence |
| --- | --- |
| O1 | Controlled: genuine UPF groups classified with exact writer proof; [T1](task-0028-foundation-acceptance.md). |
| O2 | Controlled: native receipt and exact definition verified; [T1](task-0028-foundation-acceptance.md). |
| O3 | Controlled: edited groups preserved; actual custom Review role only replaced under explicit exact operator approval; [T1](task-0028-foundation-acceptance.md), fixture below. |
| O4 | Controlled: ambiguous or forged ownership denied; [T1](task-0028-foundation-acceptance.md), [T8](task-0035-review-owner.md). |
| O5 | Controlled: competing registries and duplicate entries action required; actual duplicate safely reconciled; [T1](task-0028-foundation-acceptance.md). |
| C1 | Controlled: MAKS exact four native hooks, both formats and hosts, repeat/repair/removal; [T5](task-0032-knowledge-owner.md). |
| C2 | Controlled: Continuity exact native two hooks, both hosts, receipt and journal; [T6](task-0033-continuity-owner.md). |
| C3 | Controlled: native two MCP services, local provider supported on both configurations; [T7](task-0034-workflows-owner.md). |
| C4 | Controlled: Review native role/guard and single knowledge adapter, both hosts; [T8](task-0035-review-owner.md), final 0.6.2 checks below. |
| L1 | Controlled: native owner fresh installations and normal composition; [T2](task-0029-qualification.md), [T9](task-0036-retired-writers.md); packaged fresh check remains a separate gate. |
| L2 | Controlled: repeated setup converges byte-for-byte; [T9](task-0036-retired-writers.md); 0.6.2 composition repeat passed. |
| L3 | Controlled: Review-first Codex TOML, UPF-first Claude JSON; [T9](task-0036-retired-writers.md). Project-confined owner provenance only. |
| L4 | Controlled: missing eligible owner entries repaired; compared complete owner composition and post-repair restart. Ambiguous partial marked MAKS or competing Review event is preserved, not speculatively repaired. |
| L5 | Controlled: native remove/reinstall by owner, knowledge/journal/held review preserved; [T5](task-0032-knowledge-owner.md), [T6](task-0033-continuity-owner.md), [T7](task-0034-workflows-owner.md), [T8](task-0035-review-owner.md). |
| R1 | Controlled: before-retirement interruption; [T4](task-0031-recovery-foundation.md). |
| R2 | Controlled: after-retirement interruption; [T4](task-0031-recovery-foundation.md). |
| R3 | Controlled: lost completion acknowledgement reconciled by owner readback; [T4](task-0031-recovery-foundation.md), [T7](task-0034-workflows-owner.md). |
| R4 | Controlled and fixture: failed owner operation restored exact registry/receipt baseline; [T4](task-0031-recovery-foundation.md), actual first Review attempt. |
| R5 | Controlled: concurrent configuration/receipt changes preserved; [T4](task-0031-recovery-foundation.md). |
| R6 | Controlled: absent, forged or invalid provenance blocks; [T4](task-0031-recovery-foundation.md), [T8](task-0035-review-owner.md). |
| R7 | Controlled and fixture: repeated recovery does not duplicate owner effects; [T4](task-0031-recovery-foundation.md), successful RC2 resume prior to RC3. |
| K1 | Controlled: native orientation invoked from recorded command once; [T5](task-0032-knowledge-owner.md). |
| K2 | Controlled: native knowledge injection invoked from recorded command once; [T5](task-0032-knowledge-owner.md). |
| K3 | Controlled: exact matcher and gate decision; [T5](task-0032-knowledge-owner.md). |
| K4 | Controlled: native Stop reminder; [T5](task-0032-knowledge-owner.md). |
| K5 | Controlled: store survives native uninstall/reinstall; [T5](task-0032-knowledge-owner.md). |
| A1 | Controlled: startup restores existing synthetic journal; [T6](task-0033-continuity-owner.md). |
| A2 | Controlled: resume preserves chain; [T6](task-0033-continuity-owner.md). |
| A3 | Controlled: eligible Stop checkpoint deduplicates; [T6](task-0033-continuity-owner.md). |
| A4 | Controlled: incomplete progress safely skips; [T6](task-0033-continuity-owner.md). |
| A5 | Controlled and fixture: native Continuity replaces approved bridge, no overlap; [T6](task-0033-continuity-owner.md). |
| A6 | Controlled and fixture: journals survive owner upgrade and removal controls; [T6](task-0033-continuity-owner.md). |
| W1 | Controlled: two native servers initialize, no model; [T7](task-0034-workflows-owner.md). |
| W2 | Controlled: expected tools listed; [T7](task-0034-workflows-owner.md). |
| W3 | Controlled and fixture: exact selected tracker/project identity preserved; [T7](task-0034-workflows-owner.md). |
| W4 | Controlled and fixture: exact known item and four children compared before retirement; [T7](task-0034-workflows-owner.md). |
| W5 | Controlled: SCM config and synthetic GitHub routing; live remote authentication/SCM operation unqualified; [T7](task-0034-workflows-owner.md). |
| W6 | Controlled: native checkpoint save/recovery with original identity; [T7](task-0034-workflows-owner.md). |
| W7 | Controlled and fixture: exact old gateway retirement, new native services; [T7](task-0034-workflows-owner.md). |
| M1 | Limited: native role/skill files and receipt verified; Codex native skill list includes mcrt-review. No supported custom-agent-loading readback in the installed app-server interface, no trusted live model invocation. [T8](task-0035-review-owner.md), final restart matrix. |
| M2 | Controlled: both native guards refuse proposed unapproved posting without performing it; [T8](task-0035-review-owner.md). |
| M3 | Controlled: native MCP resolves selected MAKS catalog root; [T8](task-0035-review-owner.md). |
| M4 | Controlled and fixture: exact dual MCP reconciliation, native Claude uninstall then Codex native registration; selected host Codex. |
| M5 | Controlled: held-review identity and paused checkpoint survive lifecycle; [T8](task-0035-review-owner.md). Actual existing held-review data fingerprint preserved. |
| M6 | Controlled and fixture: unrelated hooks/configuration preserved; [T8](task-0035-review-owner.md). |
| D1 | Controlled: native UPF discovery entry and selected host capability tests; [T9](task-0036-retired-writers.md). |
| D2 | Controlled: two UPF orientation callbacks; actual direct SessionStart orientation output on both host configurations; [T9](task-0036-retired-writers.md). |
| D3 | Controlled and fixture: repeated setup does not recreate old bridge/gateway; [T9](task-0036-retired-writers.md). |
| D4 | Controlled: missing/unqualified owner capability fails closed, actionable; [T9](task-0036-retired-writers.md). |
| D5 | Limited: native restart reports one Codex hook registry and stable exact hashes, Claude native MCP list stable. Native trust prevents callbacks; Claude equivalent native hook-registry introspection not exposed. |

## C1–C4 restart matrix

On the earlier all-owner composition, removed supported missing registration groups, then verified a second independent restart. On 0.6.2 composition, injected a missing Codex Review PreToolUse group among competing groups; native repair blocked (preservation control). Restored exact synthetic baseline, removed the unambiguous Codex Review PostToolUse and Claude Review PreToolUse groups, then verified native repair and repeat. Both independent native restarts used a read-only project, isolated home and no network.

| Host | Native readback twice | Trust and execution |
| --- | --- | --- |
| Codex app-server | Same 10 hooks (MAKS 4, Continuity 2, Review 2, UPF 2), single TOML path, same keys/hashes; review skill listed. No competing registry warning observed. | All callbacks untrusted. Native skill discovery is not custom-agent loading. |
| Claude CLI | Both Workflows service names and exact commands stable; all 26 scoped configuration/role/receipt fingerprints across both hosts unchanged. | MCP approval pending. CLI lacks equivalent native hook-list readback. Direct native callbacks tested under controlled configuration, not trusted live dispatch. |

## Existing fixture

The existing registered issue branch started from clean develop. All four owner migrations used the exact operator-approved scope. MAKS and Continuity migrated sequentially with renewed exact snapshots; Workflows old/new item and child reads matched. Review attempted with the old pinned release and restored exact relocated-hook baseline on native refusal. After verified 0.6.2, the operator-approved custom guard/role (95% setting) was replaced through native repair, with frozen old role/guard proof and backups. Native Claude knowledge was removed, then the exact duplicate Codex entry retired through the journal and native Codex owner installed. No ordinary product provenance was weakened. Saved bindings byte-identical, prior 37 data fingerprints matched before final RC3.

RC2 full installation first stopped on Agile Toolkit wrapper provenance: 28 generated Python bytecode cache files, no source missing/changed. Verified fix retains the entire exact prior wrapper including caches and publishes clean incoming source; unrelated extras, cache without matching released Python source, and changed source fail closed. An attempted RC3 upgrade correctly refused while RC2 journal was unfinished. The exact reviewed wrapper repair allowed the original RC2 installer to resume and report setup checks passed; final RC3 official installer then reported setup checks passed. The installed RC3 readback verified both native Workflows services and the native Review receipt; exact known tracker item and four children read, and native Review MCP returned the accepted shared-root catalog. All 37 original data fingerprints matched again after these reads. Exact actual Codex counts: MAKS 4, Continuity 2, Review 2, UPF 2, and four MCP entries (two Workflows, discovery, one Review knowledge). No competing hook format and no legacy bridges. Native 0.6.2 configuration and quota state unchanged. The generated Continuity receipt was retained and excluded only from the fixture local Git status. Fixture returned to clean develop at its original commit; issue branch preserved. Artifact-only RC3 qualification also passed after correcting the stale test expectation that confused a legacy single-host selection with a two-host selection.

The artifact-only RC2 check also identified a previous spelling assumption in the UPF MAKS launcher: native 0.4.3 emits an absolute Python interpreter and query script. Only the structured hint to the exact staged query script is normalized to the existing UPF launcher; decision, snippets, other script paths and status remain unchanged. The corrected focused tests passed.

Raw before/after inventories, exact native responses, journal/held-review fingerprints, approval references and controlled transcripts are retained privately in the project owner's AI_Codex qualification report and fixture evidence bundle. No live model requests, host trust changes or external provider writes were performed.

**Status:** T10/T11 accepted. Existing fixture RC3 setup, packaged native readback and complete artifact-only regression passed. Local typecheck, architecture and payload checks passed; the package test sweep had stale synthetic pin assertions (37 targeted rechecks passed) and two elapsed-time failures (9 serial launcher checks passed). Final PR CI and T12 acceptance remain pending.

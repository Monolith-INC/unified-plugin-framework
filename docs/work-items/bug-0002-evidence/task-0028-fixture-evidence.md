# TASK-0028 fixture ownership evidence

- Designated fixture repository [Monolith-INC/fixture-test-project](https://github.com/Monolith-INC/fixture-test-project)
- Readback branch `develop`, commit `5ee8ef7f0c2108d4e05a4f7c952c65dbeb4225d3`, clean Git status
- Source implementation `536df691dab94f9f95f3c375e717a441b6063f04`

The comparison isolated five manifest records for this fixture before it
opened any paired recovery copy. Each original matched its recorded
pre-mitigation SHA-256. Configuration comparisons used complete parsed
registration definitions, including handler order, arguments, matcher,
timeout and environment where present. The table records match outcomes.
Git status establishes the tracked fixture baseline. The compared host
configurations include ignored files that can differ independently.

## Recovery matches

| Fixture-relative path | Verified recovery match | Current match |
| --- | --- | --- |
| `.codex/hooks.json` | Original matched. The quarantine is a subset. All four quarantined Knowledge Store groups match full original definitions. Post-mitigation state recorded as absent. | Present, with a different file hash. Eight full groups match the original at the corresponding events. |
| `.codex/config.toml` | Original matched. The current Review receipt retained embedded historical post-mitigation TOML bytes that match the manifest's after hash. | Current file matches neither digest. It has no TOML hook registry. |
| `.codex/mcrt-codex-review-adapter-install.json` | Original matched. The before/after TOML delta recorded by it agrees with the delta represented by the retained post-mitigation config. The post-mitigation outer receipt file has no verified surviving copy. | Current receipt matches neither manifest digest. Its embedded after TOML matches the historical config's after hash. |
| `.upf-tools/native-codex-workflows/0.5.33/upf-integrations.json` | Original and quarantine match the before hash. Post-mitigation state recorded as absent. | Present and byte-identical to the original. |
| `.upf-tools/native-codex-workflows/0.5.33/upf-integrations.json.last-good` | Original and quarantine match the before hash. Post-mitigation state recorded as absent. | Present and byte-identical to the original. |

## Registration-level attribution

Hook group positions below are zero-based within each current event. The
two historical Review TOML groups are listed separately from the live JSON
groups.

| Current or historical entry | Match and ownership evidence |
| --- | --- |
| Codex JSON UPF orientation, `SessionStart[0]` and `UserPromptSubmit[0]` | Both match the original JSON and UPF's project-scoped orientation definitions. The same two original groups also match the verified post-mitigation TOML. Supports UPF attribution. |
| Codex JSON legacy Continuity bridge, `SessionStart[2]` and `Stop[1]` | Both match the original JSON and the project-scoped UPF bridge definitions. Supports UPF bridge attribution. |
| Codex JSON Knowledge Store, `SessionStart[1]`, `UserPromptSubmit[1]`, `PreToolUse[1]` and `Stop[0]` | All four match the original and quarantine definitions. No per-entry writer evidence survives in these records. Ownership remains uncertain. |
| Codex historical TOML Review, `PreToolUse` and `PostToolUse` | The original Review installer receipt's added definitions match both historical TOML states. The receipt's original after bytes match the original config. Owner-managed in the historical TOML. |
| Codex current JSON Review, `PreToolUse[0]` and `PostToolUse[0]` | Neither full definition matches the historical receipt delta or the original JSON. Handler commands also differ from the receipt. Ownership and reason for change remain uncertain. |
| Codex MCP `upf_discovery` in `.codex/config.toml` | Matches original and verified post-mitigation definitions and UPF's Discovery definition with the project launcher. Supports UPF attribution. |
| Codex MCP `workflow-integrations` in `.codex/config.toml` | Matches original, was absent after mitigation, and matches UPF's gateway definition. The gateway settings and last-good paths also match the original recovery rows. Supports UPF attribution. |
| Codex MCP `agentic-orchestrator` in `.codex/config.toml` | Matches original and UPF's native runtime definition, and was absent after mitigation. This supports the historical UPF association. A similar owner registration is possible, and no per-entry installation receipt establishes the current writer. |
| Codex MCP `mcrt-knowledge` in `.codex/config.toml` | Current only in the compared TOML states. The corresponding Codex MCP owner receipt or historical matching definition is unavailable. Ownership remains uncertain. |
| Claude MCP `mcrt-knowledge` in `.mcp.json` | The current definition matches the installed Review Toolkit's Knowledge installer definition and its schema-1 receipt at `.claude/mcrt-knowledge-adapter-install.json`. The receipt targets this registry and the entry point exists. This supports current owner attribution. No recovery row or historical comparison covers it. |
| Claude hooks | Neither `.claude/settings.json` nor `.claude/settings.local.json` is present. No Claude recovery row covers these inputs. Live host registrations remain unverified. |

## Acceptance gaps

The original independent review of the earlier worktree found TASK-0028
acceptance unmet. Its report was `bug0002_t1_acceptance`, revision
`BUG-0002-plan-r1-TASK-0028`, session
`01a29b07-80ef-7511-8907-976f00fefc22`, final report at record 60. The
review predates the pushed WIP. It found O4 conservative, O1 unmet and
O2, O3 and O5 partial at that revision. It found partial inventory, detail
and per-entry decisions, and inferred preservation from read-only source.

| Original criterion | Current evidence and missing verification |
| --- | --- |
| 1 — Inventory both hosts | Project files were compared locally. Effective host scopes, runtime registry behavior and additional host-level entries remain unverified. |
| 2 — Capture registration detail | Recovery comparison checked definitions locally. A verified post-mitigation outer Review receipt and comprehensive preview of receipts and safe runtime details are still missing. |
| 3 — Classify per entry | The table supplies exact matches and limits for O1–O4. The preview still needs identity-scoped legacy evidence. Knowledge Store writer evidence and receipt evidence for the changed Review JSON groups and current Codex Knowledge MCP are missing. Classify those as uncertain. |
| 4 — Conflicts and duplicates | Historical TOML and JSON coexisted. Verify competing input handling, including an empty registry and duplicates, against the finished preview for O5. |
| 5 — Preserve selections | The evidence work was read-only on the fixture. The final preview's effective tracker, SCM, knowledge and trust preservation remains to be verified. |
| 6 — Decision for every affected registration | The WIP supplies a preview and has partial missing-entry expectations. Verify complete read-only decisions on the final revision against O1–O5 before acceptance. |

The source checks recorded for the WIP include frozen install, build, separate
type check, payload verification and three hook checks. Its first compiled
suite reported 926 tests, with 912 passed, 11 skipped and three cancelled
under the installer-launcher timeout. The isolated installer-launcher file
then passed 13 of 13. These are source and synthetic checks. Full independent
acceptance at the pushed WIP is still pending.

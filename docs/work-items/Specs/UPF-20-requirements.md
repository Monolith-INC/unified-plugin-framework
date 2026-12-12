# UPF-20 · Requirements
Status: Approved on 2026-12-12

## Outcome
During an ordinary install, a developer can tell what is happening, whether they need to act, and how to continue after setup. A plain final report replaces the per-plugin evidence dump. Readiness decisions and diagnostics remain available and unchanged.

## Requirements
| ID | Priority | Requirement | Verification |
|---|---|---|---|
| R1 | Must | While a terminal can redraw safely, use one status region, one heading per visible group, and one stable row per check. State or timing changes update that row; identical events do not repaint. | AC1, AC5 |
| R2 | Must | When timing is useful, show elapsed time once for the active work and estimates only when supported by a comparable observation. Omit unavailable, zero, and unchanged fields. Label a time limit separately, only when it explains an action. | AC2, AC5 |
| R3 | Must | When setup ends, show one result, configured hosts when known, the actual unmet requirement if any, the next action if applicable, and a link or path to details. Summarize exceptions by consequence instead of dumping plugin-by-plugin status. | AC3, AC5 |
| R4 | Must | When redraw is unsupported or output is redirected, emit plain text without animation or heartbeat noise. Preserve actionable prompts, machine-readable output, receipts, logs, and exit semantics. | AC4 |
| R5 | Must | When a check retries, waits for the user, fails, or setup is interrupted, preserve the correct state of prior and unrun checks, leave the terminal usable, and avoid a misleading success message. | AC1, AC3, AC4 |
| R6 | Must | Qualify the display with observed terminal captures from the real interactive installer and compare its outcome with the underlying receipt. | AC5 |

## Guardrails
Do not change installation, authentication, host routing, verification scope, installer exit policy, or plugin contracts. Do not claim that a live workflow passed merely because setup did. Do not introduce a second setup path, a new reporting service, or a new command-line flag in this Story. Use the existing non-interactive interface and diagnostic path.

## Scope of proof
The supplied v0.14.6 transcript is the baseline. The prototype shows synthetic scenarios only. It does not qualify the real terminal or change UPF-19.

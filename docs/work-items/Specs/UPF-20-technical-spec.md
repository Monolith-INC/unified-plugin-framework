# UPF-20 · Technical specification
Status: Approved on 2026-12-12

## Existing seams
- `scripts/install-release.mjs`: interactive entry point, launcher stages and worker process boundary.
- `packages/cli/src/tooling-progress.ts`: worker progress observation, timers, retries, and typed outcomes.
- `packages/cli/scripts/install-report.mjs`: final human report, instructions, and exit classification.
- Existing bootstrap result, machine output, and persisted log are authoritative. The new presentation derives from these, never the reverse.

## Event and state contract
The presenter receives validated events with run ID, stable step key, group, event kind, monotonic observed time, and a descriptive label or user action where available. An attempt ID distinguishes retry events. Treat text from tools as data: strip control sequences and break unsafe line content before display.

| From | Event | To | Visible effect |
|---|---|---|---|
| Queued | start | Running | Existing row becomes active. Blank timing on short work. |
| Running | eligible time tick | Running | Replace the same timing field. No repaint until a displayed value changes. |
| Running | real user action needed | Action needed | Keep current row; show one instruction. Resume after an observed continuation. |
| Running | retry | Retrying | Same row, new attempt. Progress time resets for that attempt. |
| Retrying / Action needed | attempt begins / action complete | Running | Reuse the same key and clear stale action or timing. |
| Running | verified check | Ready | Final state for that attempt. No timer keeps running. |
| Running / Action needed | deferred outcome | Deferred | Refer to the single final next action. |
| Running / Retrying | unrecoverable failure | Stopped | Record the outcome and render the appropriate recovery. |
| Active | interruption | Interrupted | End redraw and restore cursor. Unstarted work is Not run. |
| Any | old run, old attempt, duplicate event | No change | Do not replay an obsolete state. Keep the technical log separate. |

## Presentation and transport
Keep a single owner of interactive terminal writes, ideally the launcher. Convert existing observer events and launcher stages at the display boundary; any child-to-parent change needs an explicit, versioned private event shape and an integration test. Keep final machine data on its existing channel. Do not scrape human worker lines to reconstruct state. Keep worker diagnostics in the current log; external output that needs the terminal must be coordinated through the presenter.

Select the mode once using terminal capabilities, unless a resize requires a deliberate fallback. In redraw mode, reserve a bounded region and rewrite only owned rows; preserve unrelated scrollback and restore cursor state in a finally path and on handled interruption. Before native prompts, release the region; resume it once the handoff is complete. If rows no longer fit, collapse completed detail without changing group identity or switch to plain output at a safe boundary. Do not clear the whole screen or use an alternate screen.

Default timing proposal: expose elapsed time only from 5 whole seconds on the active check. An ETA is optional and must come from a comparable successful observation with no retries in the same run; false precision is worse than omitting it. Show total elapsed only once in the header. Repaint only when text changes and cap tick frequency. Preserve existing timeout and exit policy exactly.

In plain mode emit a start, meaningful stop or user action when necessary, and one final result. Use ASCII and no cursor motion. Structured and non-interactive interfaces retain their existing byte-level contracts except where the existing interface already classifies human text separately.

## Failure and compatibility
Keep exit 0, 2, or 1 under existing setup policy and strict-mode rules. Use existing interrupt handling; do not encode a new terminal-derived exit policy. A rendering problem can fall back to a plain summary only; it must not cancel, rerun, or report success for the install. Signed distribution and release machinery are out of scope.

# UPF-20 · Design brief
Status: Approved on 2026-12-12

## Design choice
One presenter should own everything the human sees after accepting installation. The outer installer and the setup worker supply progress and outcomes; neither should independently append human progress. Keep machine output and detailed receipts on their existing path.

## Layout hierarchy
1. **Header:** setup title, project and selected hosts. A single elapsed counter is optional and silent for a fast install.
2. **Groups:** Setup, Project, then enabled hosts in selection order. Headings are named once. Each check has a permanent identifier and readable label, one state word, and an optional right-aligned timing field.
3. **Action strip:** a single current action for browser sign-in, retry, or failure. No repeated instructions. If setup hands control to a native prompt, suspend redraw until the prompt returns.
4. **Final report:** result, the upshot in a sentence, one next action, and the diagnostics location. Keep the result and detail link distinct. Do not print the old diagnostic matrix by default.

Use a neutral rail, light text, subtle divisions, green readiness, blue work in progress, amber attention, and red stopped. State words carry the meaning on monochrome terminals; icons are optional and have an ASCII fallback. Timing and diagnostics are visually secondary. Keep the view usable with a narrow terminal and no Unicode glyphs.

## Copy and feedback
- Ready: “Codex and Claude Code are configured for this project. Setup checks passed. Live workflows were not tested.”
- Waiting: “Complete sign-in in your browser. Setup will continue here.” Show only when sign-in is actually requested.
- Deferred: identify the feature left to configure and give the next-session instruction.
- Stopped: “Could not verify the tracker connection. Host setup did not run.” Follow with a real recovery step.
- Interrupted: name the unfinished check. Do not assume rollback or mark untouched steps successful.

## Alternatives
An append-only event stream works as a technical log, but is too noisy for ordinary installs. An alternate-screen dashboard would hide terminal history and add complexity. A bounded in-place region keeps output calm and leaves a useful final result in scrollback.

## Review
Check row labels, summary copy, and the amount of detail left visible. The HTML prototype replays success, sign-in, deferred setup, retry, failure, and interruption. The PDF captures the layouts and interaction rules for review. Neither is production code.

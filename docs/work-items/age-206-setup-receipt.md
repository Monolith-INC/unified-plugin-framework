# AGE-206: Interactive setup receipt

Render the same bootstrap result that determines the installer's exit code. Interactive runs display one receipt and do not append JSON. Accepted plan runs retain the JSON response on stdout, and runs without a plan or terminal retain the resumable needs-input result. Strictness changes the exit code but not the output format. The launcher still owns writes, consent, diagnostics and process exits.

Verified setup is not evidence of a live session. Distinguish hosts whose installation checks passed from incomplete or partial checks. Collapse saved first-session handoffs into one sentence. Show the recovery for blockers, including known preserved configuration paths, and the local troubleshooting log when available.

## Verification

- Test complete and partial reports, the review handoff, mixed hosts, preserved files, and saved versus unsaved handoffs.
- Run the shipped launcher and archive with isolated temporary projects. Test scripted input, non-TTY continuation, interactive output, and strict exit handling.
- In a fresh Daybook trial with a signed-in host, install locally and follow the last receipt instruction. Capture the terminal receipt and the first agent response separately; do not substitute a file check for this trial.

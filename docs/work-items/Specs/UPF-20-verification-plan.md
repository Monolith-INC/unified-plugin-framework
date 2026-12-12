# UPF-20 · Verification plan
Status: Approved verification procedure; gate outcomes must be recorded separately.

| Gate | Run and evidence | Pass condition |
|---|---|---|
| V1 / R1, R2, R5 | Deterministic driver: start, same-tick heartbeat, 4s and 5s elapsed, unknown/eligible ETA, retry, finish, and a late event. Capture writes and reducer snapshots. | One row and no duplicate headings. Only text changes are painted. No unavailable, 0s, or stale attempt text. |
| V2 / R3, R5 | Outcome fixtures for all ready, deferred, blocked, and interrupted. Compare the human contents against the recorded outcome. | Correct state, one result, truthful host/readiness claim, meaningful next action, and details path. No per-plugin dump. |
| V3 / R4 | TTY, redirected, dumb/no-color, narrow and resized widths; prompt handoff and interrupt in a PTY. Verify machine JSON, logs, output streams, and exit codes including strict mode. | No ANSI in plain mode, no duplicate completion, prompt remains usable, terminal state restored, machine output unchanged. |
| V4 / R1–R6 | Run the normal interactive installer in the repository-designated fixture on a fast successful setup and one slow/retry or action-required case. Record terminal video or PTY frames plus the final receipt. | The real screen matches the agreed behavior through complete outcomes. A component test or HTML replay cannot substitute. |
| V5 / R4–R6 | Review exact implementation diff and full required CI; qualify the release asset through the normal entry point before closing the Story. | Review references the exact snapshot; candidate evidence and final receipts agree. No unrelated install changes. |

Use synthetic data and a controlled test harness for the failure and latency conditions; do not fault real credentials. Do not use the active UPF-19 consumer fixture for this new Story. Redact project identifiers and secrets from shared screens and logs.

## Local qualification receipt

The checked implementation is `5cb4496`. The designated fixture ran the
packaged interactive installer from a checksum-verified development
distribution. A first install with pending knowledge and review returned
exit 2; a second run with synthetic fixture data returned exit 0. Both
terminal captures showed one heading per group and a compact result, and
both matched the corresponding structured receipt. The detailed plugin
checks stayed in the diagnostics log. The test fixture returned to clean
`develop` after its evidence was saved.

The local build, type checks, package tests, payload checks, host-spec checks,
and architecture check passed. This receipt does not establish tagged release
qualification or the UPF-19 live Desktop outcome.

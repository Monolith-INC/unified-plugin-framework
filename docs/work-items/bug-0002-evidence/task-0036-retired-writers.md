# TASK-0036 — Retire overlapping UPF registration writers

## Owner boundaries

| Capability | Authoritative setup / repair | Retired UPF path |
| --- | --- | --- |
| MAKS callbacks | Verified native hooks-only owner | Historical hook shapes retained for explicitly approved retirement and readback only |
| Continuity journal lifecycle | Verified native project-hooks owner | Old `codex-continuity.py` bridge is a test-only historical fixture, not part of the distribution |
| Workflows services and binding | Native MCP owner and integration configuration | Generic Codex/Claude MCP writers and gateway adapter removed; old gateway is test-only, exact legacy recognition remains |
| Review agents, hooks and knowledge | Three verified native owner installers | No independent UPF review-hook, agent or knowledge registry writer |
| UPF discovery and orientation | UPF only | Retained, with the discovery TOML writer restricted to `upf_discovery` |

The removed generic host writers had no production callers after T5–T8. Their
old Azure credential-passthrough edit is no longer reachable: preserve any
existing provider configuration unless the operator approves a proven legacy
retirement. The two historical executables remain test fixtures for authentic
old installation/migration controls. The distribution excludes them and the
retired compiled modules even if incremental TypeScript output was stale.
The packaged artifact check now asserts these exclusions.

Installer bootstrap, resume, and repair use the same native owner sequence.
Review hand-off saves provider bindings and resumes the already accepted
bootstrap plan, not a second registration mechanism. Project launchers have
one executable-setup path; exact bytes without executable permission cannot
satisfy readiness. A partial launcher's mode can be repaired without replacing
an unowned or edited file.

Unqualified Workflows platform/provider selection returns actionable
`workflows-owner-unqualified` (action required), not successful native
configuration. Existing remote tracker bindings and registrations are retained.
MAKS missing native source reports its owner-specific recovery. Preview
distinguishes registration presence from proof of owner configuration:
legacy-shaped groups are not owner-verified without actual owner evidence.
Workflows requires valid local settings, the verified pinned runtime,
interpreter binding and exact provider binding before reading the native
receipt states as owner-verified. This is configuration evidence, not proof
of host-dispatched execution.

## Verification

- CLI build and 30 targeted bootstrap, discovery, native runtime, recovery and
  plugin evidence checks passed. Discovery leaves an existing Workflows
  entry, old credential passthrough and unrelated MCP entry byte-preserved;
  Claude host registration leaves its MCP document unchanged.
- Five targeted preview/readback/provider controls passed (Azure, Linear,
  exact historical gateway retained with a nonlocal tracker, expected MCP and
  hook presence). Unqualified selections require action while preserving the
  old gateway and never installing a new native local runtime.
- CLI owned launcher/mode repair and UPF discovery boundaries passed two
  targeted tests; MAKS launcher mode repair passed separately.
- Actual combined test, using the previously verified pinned releases of all
  four owners: Codex had native Review first using TOML, Claude had UPF
  orientation first using JSON. Normal bootstrap initialized and verified
  both native Workflows services, MAKS/Continuity/Review hooks, native review
  roles and the one Review knowledge MCP registration. Repeating bootstrap
  left both registry formats and MCP configuration byte-identical. Exactly
  two UPF orientation, four MAKS and two Continuity callbacks per host;
  one native Review handler per applicable event, no old bridge/gateway.
  Actual controlled SessionStart orientation returned context on both
  hosts; discovery MCP entry remained present. Invalidating only the native
  Workflows provider binding left all four expected server entries present
  but ownerVerified=false, and no registry bytes changed. All controlled
  data was disposable, no external review, model, tracker or live trust call.
- Scope: D1–D4, L2/L3 combined owner-order verification. Actual host restart
  and dispatch D5/M1 are retained in the final T10/T11 qualification matrix,
  not marked verified here. Full release distribution check remains the
  final T12 gate. Actual historical fixture remains unchanged, including its
  discrepant Review receipt and dual knowledge entries; human-approved exact
  reconciliation is required before cutover.

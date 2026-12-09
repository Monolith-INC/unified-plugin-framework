# UPF main-session delivery checkpoints

**Status: accepted design; runtime implementation and end-to-end qualification pending.** Follow [ADR-009](../adr/ADR-009-checkpointed-native-delivery.md) and the [single UPF-5 implementation plan](../work-items/Implementation_Plans/UPF-5-checkpointed-delivery.md). This describes the target workflow, not what v0.11.0 already enforces.

## How the main session advances

The existing [Discovery storyboard](../../packages/workflows/src/discovery-storyboard.ts) governs Discovery and ends at approval of a saved design. Its terminal `complete` state means **Discovery complete**, not **work delivered**. Reuse the verified revision and approval from that record; do not make a new Discovery graph or restart Discovery after the handoff. For later stages, resolve checkpoints against the native resources that own the facts. The agent invokes the named native action; UPF does not execute skills for it.

At SessionStart, inject a small orientation directing the agent to this workflow when applicable. Honor an explicitly selected mode or stage. A ready ticket may enter at implementation after validating its saved facts; an approved design may enter at drafting. Startup orientation and Continuity may report what can resume, but neither authorizes a tracker write, creates a ticket, runs a skill, or starts implementation.

Record the lifecycle and checkpoint identifiers, status (`passed`, `waiting`, `blocked`, or `fixture-assisted`), exact inputs, verified outcome, evidence reference, and next permitted action. Include the source revision and approval instance when relevant, and the canonical provider ID after publication. Keep immutable records or references to them, not new copies of native state. Never store authentication data or reusable grants. On resume, read back uncertain effects before retrying; a late or stale approval cannot advance a changed review target. A fixture-assisted checkpoint is not a passing release-path result.

## Checkpoints and evidence

| Checkpoint | What the main session must verify before advancing |
| --- | --- |
| **Bootstrap ready** | The selected native tools actually work on the selected host, one tracker is bound, and hooks coexist with normal trust. A registration by itself is not verification. |
| **Design approved** | The existing Discovery record links the shown revision and exact approval. Design approval authorizes neither tracker publication nor implementation. |
| **Draft validated** | The applicable tree has typed draft links, linked requirements, Task coverage, and a native critic result. No tracker writes. A required draft parent may be provisional. |
| **Publication approved and Story Ready** | The exact proposal and destination are approved. Read back real IDs, parent links, accepted specifications, requirements and file inventory. The tracker identifies one existing Ready Story. |
| **Start approved and same Story In Progress** | Recheck key, UUID, branch, artifacts and approval. Pass the existing ticket to native start, grant only the approved transition, and read back the same ID and new state. No duplicate item or lasting grant. |
| **Implementation verified** | Show the exact change within the approved file inventory, the requirements it covers, focused checks and any failures or environmental workarounds. Verification is not review or delivery. |
| **Reviewed** | Requirements review applies to the exact revision intended for delivery. Blocking findings return to implementation on the same ticket; revisions get the appropriate fresh verification and review. |
| **Delivered and closed** | Verify the authorized delivery actually occurred through the configured SCM or a documented authorized local route; keep the exact revision and delivery evidence. Only then close the same tracker item and verify the read-back. A draft PR, a planned merge, and green tests do not establish delivery. |

Every required setup, identity, requirement or approval failure has a stop or recovery path. Preserve the last verified checkpoint; do not silently swap the tracker, create a replacement ticket, repeat a successful effect, or mark Done to clear a slot. If review or delivery is not supported in the current environment, leave that checkpoint blocked. When the owner asks to stop and retain a fixture, leave the work and unclosed state in place.

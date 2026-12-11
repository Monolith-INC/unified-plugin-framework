# UPF main-session delivery checkpoints

**Release status:** See the [implementation roadmap](implementation-roadmap.md#current-delivery-checkpointed-native-workflow) for what shipped and was verified. [ADR-009](../adr/ADR-009-checkpointed-native-delivery.md) defines the contract.

## How the main session advances

The existing Discovery storyboard (`packages/workflows/src/discovery-storyboard.ts` in the source checkout) governs Discovery and ends at approval of a saved design. Its terminal `complete` state means **Discovery complete**, not **work delivered**. Reuse the verified revision and approval from that record; do not make a new Discovery graph or restart Discovery after the handoff. For later stages, resolve checkpoints against the native resources that own the facts. The agent invokes the named native action; UPF does not execute skills for it.

## SessionStart orientation

The existing SessionStart hook injects the complete [Using UPF introduction](../../skills/using-upf/SKILL.md) for ready projects. The introduction is the authoritative action table. It separates fresh reference-based entry from Continuity resume, routes to the installed native skills, and never grants approval. Pending setup still takes precedence.

Record the lifecycle and checkpoint identifiers, status (`passed`, `waiting`, `blocked`, or `fixture-assisted`), exact inputs, verified outcome, evidence reference, and next permitted action. Include the source revision and approval instance when relevant, and the canonical provider ID after publication. Keep immutable records or references to them, not new copies of native state. Never store authentication data or reusable grants. On resume, read back uncertain effects before retrying; a late or stale approval cannot advance a changed review target. A fixture-assisted checkpoint is not a passing release-path result.

## Returning to a saved step

On a related request in a fresh Codex chat, pass that host's chat ID to UPF
`next`; it asks the installed Agent Continuity runtime for the last checkpoint
and rechecks the referenced source. An unpaused Discovery session accepts a
resume as a read, including at approved design. A formally paused session
resumes at its saved node. The existing reducer still needs a legal event to
advance; Continuity cannot approve work. Completed hardening reviews are
checkpoint evidence for their exact design revision, not a second storyboard.
The approved Discovery record links only the checked proposal and verified
tracker IDs. If Continuity recovers an older copy, `next` follows that latest
link in the same Discovery record and rechecks the tracker rather than asking
to draft or publish again. Before the first approved tracker write, UPF records the original proposal’s
path, approval digest, item keys, and proof digests in the existing Discovery
record. It checks the proposal again at each write. After an interruption,
UPF can recover the existing IDs and check their specs without writing to the
tracker, even if the editable proposal file has moved.

After design approval, return to Agile drafting, enrichment and validation.
Only Tasks require parents. Existing links must still match the expected
type. Native validation, approved publication and later Story checkpoints
are read back through the configured project adapter. A changed draft or an
unverifiable ticket stops at that step. Do not ask to choose another tracker
or invoke outside technical refinement in place of the next UPF step. Native
tracker capabilities and existing approval boundaries still apply.

## Checkpoints and evidence

| Checkpoint | What the main session must verify before advancing |
| --- | --- |
| **Bootstrap ready** | The selected native tools actually work on the selected host, one tracker is bound, and hooks coexist with normal trust. A registration by itself is not verification. |
| **Design approved** | The existing Discovery record links the shown revision and exact approval. Design approval authorizes neither tracker publication nor implementation. |
| **Draft validated** | The applicable tree has typed draft links, linked requirements, Task coverage, and a native critic result. No tracker writes. A required draft parent may be provisional. |
| **Publication approved and Story Ready** | The exact proposal and destination are approved. Read back real IDs, parent links, accepted specifications, requirements and file inventory. The tracker identifies one existing Ready Story. |
| **Start approved and same Story In Progress** | Recheck canonical item ID, branch, artifacts and approval. Pass the existing ticket to native start, grant only the approved transition, and read back the same ID and new state. No duplicate item or lasting grant. |
| **Implementation verified** | Show the exact change within the approved file inventory, the requirements it covers, focused checks and any failures or environmental workarounds. Verification is not review or delivery. |
| **Reviewed** | Requirements review applies to the exact revision intended for delivery. Blocking findings return to implementation on the same ticket; revisions get the appropriate fresh verification and review. |
| **Delivered and closed** | Verify the authorized delivery actually occurred through the configured SCM or a documented authorized local route; keep the exact revision and delivery evidence. Only then close the same tracker item and verify the read-back. A draft PR, a planned merge, and green tests do not establish delivery. |

Every required setup, identity, requirement or approval failure has a stop or recovery path. Preserve the last verified checkpoint; do not silently swap the tracker, create a replacement ticket, repeat a successful effect, or mark Done to clear a slot. If review or delivery is not supported in the current environment, leave that checkpoint blocked. When the owner asks to stop and retain a fixture, leave the work and unclosed state in place.


When the adapter records Ready on the current Backlog state instead of a distinct provider state, the checkpoint must match the current state occurrence. An older checkpoint does not make a returned Backlog item Ready. Start still requires the exact Story, current Ready evidence, approval and a valid branch.

## Verified local closeout

For a project with an explicitly agreed local delivery ref, record the
passing `implementation-verification` and accepted `requirements-review`
as JSON artifacts on the same In Progress Story. Both name the exact Story
`id` and reviewed commit `revision`. Verification records `result: "passed"`;
review records `decision: "accepted"` and its exact `verification` artifact
digest. The latest requirements review must be the accepted one.

After the reviewed commit actually lands, run
`project closeout-local-delivery --input <delivery.json>` with the Story ID,
`review` and `verification` digests, `reviewedSha`, `landedSha`, `baseSha`, and the
approved Git `destination` under `refs/upf-fixture-delivery/` (not the issue
branch). The ref must record a move from the approved base to the landed
commit, with reflog subject `upf-delivery:<review digest>`. Preview checks the
ref, event and ancestry without writing. Only apply with the accepted `--approve-digest`;
the command records the delivery evidence and verifies Done on the same ID.
A dry run does not touch Git or the tracker. Do not use this ancestry check
as proof of a remote squash merge: that route requires provider-confirmed
delivery of the reviewed PR head.

Local Ready and closeout commit the tracker state and its checkpoint in a
single store transaction. A changed Story, missing evidence, or superseded
review does not leave an orphan checkpoint. A stopped publication reports
already confirmed refs and real IDs, the ref where it stopped, and whether
that ref needs reconciliation before retrying.

## Verified closeout through a configured adapter

Use `project closeout-delivery --input <delivery.json>` with the same Story ID,
review and verification revisions, exact reviewed and landed commits, base and
approved destination. The command delegates landing verification to the
configured adapter. The adapter establishes scope, supported proof and recovery;
the shared workflow never interprets a connector’s raw response.

A squash requires independent evidence tying the completed delivery to the
reviewed change and the same Story. Ancestry alone, a PR title, or a proposed
merge is not proof. The adapter must establish that the authorized target
contains the landed change. Stop when proof is missing or does not match.

Preview is read-only. Apply only with the accepted `--approve-digest`. Verify
the same Story’s Done state and matching delivery receipt after the adapter
writes. On an uncertain response, read back through the same adapter before
considering another write.

Where supported, draft-only cleanup between review and delivery requires an
explicit project policy supplied to the configured adapter. It is not a shared
workflow convention. Missing policy does not authorize a difference.

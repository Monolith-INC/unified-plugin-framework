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
| **Start approved and same Story In Progress** | Recheck key, UUID, branch, artifacts and approval. Pass the existing ticket to native start, grant only the approved transition, and read back the same ID and new state. No duplicate item or lasting grant. |
| **Implementation verified** | Show the exact change within the approved file inventory, the requirements it covers, focused checks and any failures or environmental workarounds. Verification is not review or delivery. |
| **Reviewed** | Requirements review applies to the exact revision intended for delivery. Blocking findings return to implementation on the same ticket; revisions get the appropriate fresh verification and review. |
| **Delivered and closed** | Verify the authorized delivery actually occurred through the configured SCM or a documented authorized local route; keep the exact revision and delivery evidence. Only then close the same tracker item and verify the read-back. A draft PR, a planned merge, and green tests do not establish delivery. |

Every required setup, identity, requirement or approval failure has a stop or recovery path. Preserve the last verified checkpoint; do not silently swap the tracker, create a replacement ticket, repeat a successful effect, or mark Done to clear a slot. If review or delivery is not supported in the current environment, leave that checkpoint blocked. When the owner asks to stop and retain a fixture, leave the work and unclosed state in place.


On Azure Boards, a project can explicitly map a distinct Ready state. Without
that mapping, Ready is a UPF checkpoint on the same Backlog item; UPF does not
write a provider state such as Approved. If the item leaves Backlog and later
returns to it, a prior checkpoint does not make the new Backlog state Ready.
The approved Start still requires the exact Story, current Ready evidence and
valid implementation branch.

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
as proof of a GitHub squash merge: that route requires provider-confirmed
delivery of the reviewed PR head.

Local Ready and closeout commit the tracker state and its checkpoint in a
single store transaction. A changed Story, missing evidence, or superseded
review does not leave an orphan checkpoint. A stopped publication reports
already confirmed refs and real IDs, the ref where it stopped, and whether
that ref needs reconciliation before retrying.

## Verified Azure closeout

The shared closeout command delegates landing verification to the configured
tracker adapter. The Azure adapter owns repository scope, PR evidence and
squash verification. The command handles approval and checkpoint orchestration;
it does not interpret Azure responses.

Attach the JSON evidence to the **same** Azure Story using the existing Azure
connector. Name the files `implementation-verification.json` and
`requirements-review.json`. Their JSON and SHA-256 digests use the Story ID,
exact reviewed Git revision, verification result, and review decision described
above. Use UTF-8 content. Competing attachments of either name stop verification;
keep one current artifact of each kind. Check attachment read-back before
continuing.

Run `project closeout-delivery --input <delivery.json>` with the fields described
above and the exact numeric Azure Story ID as a JSON string (for example,
`"id": "1042"`). An Azure `origin` must match the
tracker's organization and project; use the approved `refs/heads/main`,
`refs/heads/master`, or `refs/heads/develop` destination. The read-only preview
verifies that the current origin branch contains the landed commit and that the
landed commit contains the reviewed revision. Squash and rebase delivery need
independent provider proof and aren't inferred from ancestry or a PR title.
A fixture may instead use the explicitly approved `refs/upf-fixture-delivery/`
route and matching reflog event above; this never pushes to origin.

Only apply with the preview's accepted `--approve-digest`. The Azure adapter
uses the existing connector to update the exact current item revision, writing
its mapped Done state and delivery receipt together. Then it independently
reads back the same ID, state, and exact receipt. An inconclusive reply is not a
successful delivery or authorization to write again: check the Story and its
receipt first. `closeout-local-delivery` remains local-only for compatibility.

The Linux/Codex bootstrap can configure read-only native review against the
same tracker for a local project without Git remotes. Its review setup declares
PR operations and direct parent fetch unsupported; it does not create a second
tracker or grant a write operation. Projects with remotes and projects with an
existing review configuration retain their explicit review setup.

The native Azure creation handoff includes a publication reference for each
draft. Link a provider attachment named `upf-publication.json` containing
`publicationRef` and the returned `id` (strings), in addition to the exact
`draft-spec.md`. Read-back pins the resulting draft-to-ID map; a later receipt
cannot replace an already accepted map. Stop and reconcile uncertain creates.

Azure local fixture closeout must be enabled for the exact ref via
`tracker.values["delivery.fixtureRef"]` in the fixture's local settings. It
does not apply to production remote branches. Azure closeout also compares the
reviewed and landed trees; an ancestor relationship alone cannot prove a
reverted change shipped. The Azure squash path below also requires the landed tree to match the verified PR source.

For an Azure squash PR, use the same closeout command, add
`"pullRequest": {"id": "<numeric PR ID>", "sourceRef": "refs/heads/<approved-scope-branch>"}`
to the delivery input, and set `baseSha` to the PR's target commit at merge.
The approval and receipt bind the scoped completed PR, exact Story link,
source ref, destination ref (which can be a Feature branch), and exact target
and landed commits. The live destination must still contain the landed commit.
The landed tree must match the verified PR source. If Aplicatudo removes
branch-added framework drafts after review, the only permitted change from
review to PR tip is deletion of files beneath the target commit's
`.ci/framework-paths`, and only when those files are absent from the target
tree. A different edit, unqualified merge result, or local squash without a
completed Azure PR remains open for manual verification.

# UPF-5 implementation plan: Checkpointed delivery through native workflows

**Scope:** One ticket, one source branch, one ordered delivery. The stages below are checkpoints in UPF-5, not subtickets.
**Direction:** [ADR-009](../../adr/ADR-009-checkpointed-native-delivery.md) · [Main-session playbook](../../architecture/delivery-checkpoints.md) · [Requirements, tests, and DAY-001 evidence](../Specs/UPF-5-checkpointed-delivery.md)

The main session owns the run from entry to closeout. Do not start another ticket to work around a failed checkpoint. Keep the preserved Daybook run intact. Before starting runtime implementation, read the active branch/session and record the exact source files to modify or create; the module references below are inspection and planning boundaries, not a blanket edit grant.

## First implementation slice: approved Discovery → native drafting

Change only `packages/cli/src/question-session.ts`,
`packages/cli/src/question-command.ts`, `packages/cli/src/discovery-entry.ts`
and `packages/cli/test/discovery-entry.test.mjs`, plus this plan. Reuse the
existing saved Discovery record and preview handoff. Expose the next native
action and the local approval reference; do not persist a new state file or
invoke the skill from the CLI. A stale local approval must route to review
on its existing session even if an old linked receipt is still available.

Source verification: CLI build and 32 focused tests passed. The CLI and a
fresh MCP server returned the same revision-bound drafting handoff without
changing the synthetic tracker. Paused or changed designs returned no handoff;
fresh approval restored it for the new revision. This verifies the handoff,
not actual skill invocation, bootstrap, or closeout.

Installed fixture trial: Linux, Codex CLI 0.175.0, Agile Backlog Toolkit 0.12.1,
and local candidate `0.11.1-upf5.local` (runtime `fd12477`, distribution repair
`44e815e`, archive SHA-256
`1069ae8005394bc32e2f3407e4d560cbf7614c1495185c850f8c5b89522e81b3`).
The checksum-verified installer installed Codex support and verified the local
tracker, but reported knowledge and review setup still needed. The native
toolkit artifacts path was unset; the fixture used the toolkit's own
`config --set artifacts_path=docs/work-items` before draft execution.

A fresh installed CLI process resumed the approved Discovery revision, refused
to hand off changed bytes, and resumed only after fresh approval. The first
Codex attempt passed a relative project path and got recovery. With the project
field omitted in the fixture root, Codex opened the pinned native generator.
It wrote a local parentless Epic and spec only after distinguishing raw draft
validation from enrichment. The spec links the approved revision. The pinned
raw validator rejected English headings; in a separate check, the same English
body passed when only the two structural heading labels were changed to
`Requisitos` and `Critérios de Aceite`. The original failed draft was preserved
and the tracker fingerprint did not change. This is fixture-assisted evidence,
not a clean-install or end-to-end pass. Verify the clarified installed skill
without prompting these repairs when the bootstrap step is implemented.

## Bootstrap slice: one artifacts folder

The approved UPF setting feeds the native toolkit's project-local
`artifacts_path`. Implement this in `packages/cli/src/tooling-backlog.ts` and
`packages/cli/src/tooling-node.ts`; cover it in
`packages/cli/test/tooling.test.mjs`. Register preserve-on-conflict recovery in
`packages/cli/src/tooling-recovery.ts` and its existing test. Preserve unrelated native settings and
stop on a conflicting path or environment override. This does not configure a
second tracker or change the native provider.

Fresh Linux/Codex fixture: checksum-verified local candidate
`0.11.1-upf5.bootstrap` (SHA-256
`c7bcc976f71ef8cba1a4908327cc8955cc0e854c7fa29f6f057644c5163aba22`)
created only the native artifacts binding. The native toolkit read
`docs/work-items` without a manual set, and a second install left that config
byte-for-byte unchanged. The installed Discovery launcher again rejected a
changed revision and accepted fresh approval without a tracker write. The
installer still reported project-knowledge and code-review handoffs; the
first installed drafting attempt stopped on the missing knowledge catalog.
This verifies the artifacts-folder bootstrap, not full bootstrap readiness.

Completing the ordinary first-session knowledge handoff in the same candidate
built eight catalog entries with passing lineage and freshness checks. A
separate install with a temporary XDG state root had hidden the private
handoff receipt from the Codex shell; the standard state location resolved
that test-environment problem. Codex then resumed the saved approval and
wrote a native raw Epic and spec with the correct structural headings. The
full native validator rejected its five-word title. A fixture-only
clarification to “Show active and completed Daybook task totals” retained the
same scope; the independent recheck used the saved native artifacts config,
without environment overrides, and returned 9 passed, 0 failed, 1 warning.
The warning was the expected lack of provider identity on an unpublished
draft; this is not hierarchy qualification. The spec linked the exact approved
revision; no tracker writes occurred. Code-review setup remains pending.

## Draft hierarchy slice: typed provisional identities

Use `packages/workflows/src/tracking-draft-tree.ts` and its public export for
pure local parent resolution. Implement the `project draft-tree` edge in
`packages/cli/src/project.ts`, reusing the read-only Discovery receipt in
`question-command.ts` and `question-session.ts`. Extend the installed
`skills/track-from-design/SKILL.md` and test the pure contract and CLI resumption.

A `draft:<slug>` reference identifies an unpublished proposal, never a provider
ID. The check returns a typed parent and parent-first order from the saved
approved design, with no automatic publication or native validation. The
pinned generator and decomposer still look up provider parents. Do not feed
them fake IDs or pretend a checked tree qualifies a native skill that has not
accepted draft context. The declared UPF draft-only handoff supplies the verified local parent context
without changing the native generator or its document checks.

Verified the packaged CLI on the designated fixture using candidate
`0.11.1-upf5.hierarchy` (archive SHA-256
`9b5872826e4401de550f9d7a395fcaf79578ac82d0dc454a2b53fb79960f804f`).
It returned Epic → Feature → Story → Task in parent-first order for the
same saved approval, rejected a stale approval instance and missing or
wrong-type parents, and left tracker and Discovery bytes unchanged.
This proves the local reference contract, not native child drafting.

A stock-only Codex run stopped at the pinned generator’s Phase 0/1 provider
parent prerequisite. A separate fixture run supplied the checked local Epic as
explicit draft-only context, replacing only that lookup. The original
generator wrote one local Feature and spec. An independent native validator
run with the saved artifacts configuration and no environment override
reported 9 passed, 0 failed, 1 warning (published hierarchy unavailable).
The spec links both draft refs and the exact approved design revision;
neither draft supplied a published provider ID and the one tracker was
unchanged. This qualifies the Feature-under-draft-Epic exercise with the
declared fixture context, not authorized publication.

The next guarded fixture run installed `0.11.1-upf5.context` (archive
SHA-256 `37037238f3cb1467ec288bb5d7b37cc27394b50ec5748d4d6169130307a75e17`)
and used the installed local-parent guidance to produce the Story under
the unpublished Feature, then the Task under that Story. Both passed native
raw-format checks. The Story needed a fixture-only title clarification to
satisfy the pinned validator’s more-than-five-words rule. An independent
recheck reported 9/9/9/10 passes for Epic/Feature/Story/Task, zero failures,
and one warning per draft for missing published hierarchy. The specs kept
the exact design revision and the provisional links; the tracker stayed
unchanged. This is targeted drafting evidence, not a publication pass.

## Publication recovery slice: retry one local creation

Implement optional create retry identity through the existing project adapter
in `packages/project/src/{model,local,node,linear}.ts`. Record the key and
digest atomically with the item under the existing store lock. The same key
and exact original input can recover one provider UUID; a changed request,
ambiguous matches, or a changed record must stop. Leave ordinary creates
unchanged; reject keyed creates on adapters without proven support. Cover
this in the project tests and setup recovery table. This is a primitive
for approved publication, not authorization to publish. The adapter tests
cover a discarded first reply followed by same-UUID recovery, changed-input
and changed-record rejection, ambiguous receipts, and remote rejection.

## Publication slice: review the exact local batch, then apply it

Add a bounded CLI command in `packages/cli/src/draft-publication.ts` and
`packages/cli/src/project.ts`. Reuse the Discovery-bound proposal and existing
project operations; add dedicated CLI tests. A dry run fingerprints the
actual draft/spec bytes, intended destination and approval. Require explicit
acceptance of that fingerprint before using the existing tracker operations.
Bind retry keys to the design approval and draft reference, confirm the
same typed item and real parent by read-back before using its ID for
children, and attach the checked spec. Keep items in Backlog until all Ready
prerequisites are separately verified. No alternative tracker or writer.

The checksum-verified local candidate `0.11.1-upf5.publication` (archive
SHA-256 `9f9b2cbc616af8e0442a187ee834ac1ba6a5d76b20bb29c0485515ae0206fde4`)
reran the genuine native draft checks in the designated fixture. Preview
wrote nothing; a wrong approval digest and a changed spec both stopped
before writes. The accepted batch created four real local IDs in parent-first
order and read back the real hierarchy and attached specs. Replaying the
same approval returned those IDs with byte-identical tracker storage.
No remote tracker was used. The Story remains in Backlog, not Ready.

## Ready slice: one published Story and its verified prerequisites

Add a local `project story-readiness` preview and explicitly approved
transition in `packages/cli/src/story-readiness.ts` and the project CLI.
Read back the exact Story, its Tasks and the named artifact revisions.
Check requirement-to-Task coverage and a confined file inventory.
Record the approved Ready evidence and use the existing conditional
transition; Ready does not start work or grant a native transition.

The designated fixture ran installed candidate `0.11.1-upf5.ready` (archive
SHA-256 `1ffa58c4a7366f3605f6c98f14a2dd8155e4f7abcc4c94c996fd6945a3c63143`).
The already-published Story and its real child Task were reused. A missing
named spec or wrong approval produced no writes. After the three exact
named artifacts, requirement coverage and bounded file inventory were
linked, the same Story moved Backlog → Ready and the stored evidence was
read back. Replay left storage byte-identical. No implementation grant or
In Progress state was issued.

## Start slice: verify the specific Ready evidence before the native write

Connect the read-only Story prerequisites to the existing scoped provider
in `packages/cli/src/{project,story-readiness,local-tracker-reader}.ts`. Support
a `--ready-digest` guard only alongside the explicitly approved existing
Story ID. Recheck the stored Ready evidence and exact named artifacts before
the same conditional transition. Keep the legacy UPF-4 path separate until
the narrowed installed route is qualified.

The installed `0.11.1-upf5.start` candidate (archive SHA-256
`8fb6137160c2423f8f6511b3a322bb6c7768a5067704c9d8ee7ddfb63d3fce58`) used the
same published Story, exact Ready evidence and native Codex Workflows
0.5.26. The project key and issue branch were prepared in the fixture, and
the pinned native installer was run separately. The stock orchestrator
returned its start plan; the stock gateway fetched the named artifacts and
read back the same UUID in In Progress after the scoped transition.
Without approval, with a wrong evidence digest or ID, and upon replay, the
gateway made no tracker writes. The successful operation changed only
state and left the lasting binding read-only. This is fixture-assisted
start evidence; it does not qualify automatic native setup, branch
creation, lost-checkpoint recovery or closeout.

## Startup slice: guidance from the canonical checkpoint playbook

Add a Codex SessionStart hook via `packages/cli/src/tooling-orientation.ts`,
`tooling-node.ts`, and `packages/cli/scripts/codex-orientation.py`. Package the
script beside the existing Continuity script. Read the orientation section
from the release playbook rather than duplicating the routing table.
Preserve existing hook order; startup or resume adds guidance and nothing
else. Keep the normal host trust requirement. Verify install, re-entry and
event filtering separately from live interactive approval.

The installed candidate `0.11.1-upf5.orientation` (archive SHA-256
`edb7d559c577963cab93f9c18016b7f7064ff5cfdcdfebfcbef1c4a8aa2bff75`) added one
SessionStart group while preserving the existing stock native enforcement
hook. Running the installed hook command emitted the playbook on startup
and resume, emitted nothing for compaction and fork, and left the tracker
unchanged. This checks registration and hook output, not an interactive
Codex trust approval or context injection.

## Start recovery slice: reject superseded Ready approvals

Keep Ready history for audit but accept only the latest explicitly approved
Ready checkpoint. Recheck its exact bytes, specifications, Story and child
identities under the same tracker lock as the conditional state transition.
Tests distinguish superseded receipts from byte tampering and transition
replay. The existing provider remains the writer. An actual scoped
provider test approved A, preserved it in history, then approved B with a
new named spec. A stopped with unchanged store bytes and B started the
same Story. The transaction also rejected a changed child or description.

## Start recovery receipt: resume without another start

Bind the approved issue branch in the scoped start invocation. Write an
immutable start receipt together with the conditional transition in the
same local store. A read-only recovery command reconciles the receipt,
current branch, Story UUID and Ready artifacts; In Progress alone does
not authorize resuming. The isolated MCP/CLI test starts one approved
Story, discards the initiating context, then recovers in a new process
from the atomic receipt without another tracker mutation. A superseded
receipt, wrong branch and missing start proof all stop. This tests the
documented recovery contract; the earlier fixture transition predates
the atomic start receipt.

## Local delivery and Done slice

Add a read-only delivery preview and separately approved closeout using
`packages/cli/src/delivery-closeout.ts` and the project CLI. Bind verification,
the accepted exact review, actual landed Git ref and the existing tracker
ID. The first supported route is documented local fast-forward delivery;
GitHub squash verification remains separate, not inferred from ancestry.
Reject stale reviews, wrong targets and undelivered revisions. Preserve a
verified closeout receipt and read the same Story back in Done.

The designated fixture used `0.11.1-upf5.closeout` (archive SHA-256
`947797b562b790313a65847227ae7c0e83ca3dfec7d155218581f6931de60733`).
The same Story's two inventoried files were implemented on its issue
branch and recorded at `1f9d73e801bdd8145200bda63b80ab44e9ba2960`.
Flutter 3.44.0/Dart 3.12.0 resolved the original lockfile unchanged; five
tests and analysis passed. A read-only native MCRT 0.6.0 `review-task` run
reported no blocking findings on that commit. It read requirements through
an exported snapshot of the same local tracker, not a second writer.

The approved local ref `refs/upf-fixture-delivery/0005-daybook-task-totals`
was set to the reviewed commit without changing `develop` or pushing a
remote. Closeout refused the undelivered ref and wrong approval, then
read back the same Story in Done after actual local delivery. Replay was
byte-identical. Manual native binding, a restored knowledge catalog and
the review snapshot make this fixture-assisted; the product branch is
not shipped and the untouched install-to-delivery scenario is not qualified.

## Native runtime bootstrap slice

Include the pinned stock Codex Workflows release in the UPF distribution.
Use its runtime-only installation path and project-local native launchers,
not its initializer for a second tracker or uncontrolled other-host wiring.
On Linux/Codex projects selecting tracking and implementation, configure
a read-only binding to UPF’s one store and verify a scoped gateway read.
Preserve conflicting host entries. The scoped Start capability stays
separate from this installed binding.

A clean fixture installed `0.11.1-upf5.native-fixed` (archive SHA-256
`a5476b946c50cb6bc99dddec769e08492e4e5824801c7ef7550f68dc7eec8388`).
The pinned native runtime and both Codex MCP servers appeared without a
manual install, second tracker, other-host directories or persistent Start
permission. A scoped native read was verified during setup. Re-entry left
the integration JSON, TOML and hooks byte-identical. The first-session
knowledge and code-review handoffs still needed completion.

## Native Start command slice

Preview the actual native gateway read and stock start plan for the exact
Ready Story. Separate implementation approval covers the existing UUID,
canonical key, chosen issue branch and Ready digest. The applied command
uses a temporary per-call gateway config with one scoped transition, then
reads back the same UUID and reconciles the atomic receipt. It does not
create a ticket, regenerate accepted specs or save an executable grant.

A fixture with automatically bootstrapped Codex Workflows exercised the
UPF command against the stock gateway and native orchestrator. The stored
key receipt was prepared in the fixture and the approved branch was selected
separately. The wrong-branch attempt left tracker bytes unchanged. The
explicitly approved command transitioned the same UUID without changing the
installed binding. The installed `0.11.1-upf5.native-start` distribution
(archive SHA-256
`3e63d9800f867d9386406734a226462c7fc30114fd69d3021e92843226693dd4`)
then recovered the start receipt without another mutation. The native gateway
wraps original artifact bytes in provider data; the preflight compared those
bytes and exact revisions against the verified Ready evidence.

## Canonical key without a fixture sidecar

When an agreed key is supplied with the approved Ready evidence, keep it on
that Story’s reserved receipt. The local store rejects a conflicting key in
the same transaction as receipt publication. The existing native read
provider resolves the same UUID and key from the receipt; legacy versioned
ticket mappings still work but must not contradict it. Tests verify that the
native MCP reader resolves the key without a sidecar document and that a
duplicate key or an attempted change of an existing Story’s key is rejected.

## Order of work

1. **Define the durable handoff.** Reuse `packages/workflows/src/discovery-storyboard.ts` and the verified approval handoff in `packages/cli/src/question-command.ts`. Use the checkpoint contract and ADR-006 conventions to describe the portion after Discovery with typed transitions and explicit evidence. Define the canonical IDs, approval instances, pause/recovery results and native effects first. Use a shared record of references, not another Discovery graph, tracker, Continuity journal, or workflow execution engine. Test pause, stale evidence, retry, and crash/read-back behavior at the relevant write boundaries. (R5)
2. **Make bootstrap complete and non-destructive.** Inspect the release lock, host materialization and the installer handoffs. Add one supported native setup route for the selected host and pins. Reuse existing native setup for Agile Backlog Toolkit, Codex Workflows, and the applicable BMad, knowledge, review, and Continuity resources; verify installed entry points for resources with no separate initializer. Bind the native gateway to the existing UPF local tracker and keep the default read-only. Merge or normalize project-local Codex hook registrations into one supported representation, preserve native entries and host trust, and avoid deselected-host writes. Add the guidance-only `Using Unified Plugin Framework` orientation using the [next-action table](../../architecture/delivery-checkpoints.md#sessionstart-orientation). Use the same checkpoint facts at startup and after each handoff. Cover Discovery, drafting, enrichment, native start, implementation, review, delivery and closeout. Check fresh-session routing across those stages without rerunning completed work or granting approval. Verify actual native calls, setup re-entry, hook behavior and recovery before the receipt says ready. (R1, R2)
3. **Make the draft tree work on an empty tracker.** Trace the pinned generator and enricher at the parent resolution boundary. Prefer a pinned upstream draft-mode capability or a declared UPF context handoff that lets the upstream skills use typed draft references. Do not modify vendored sources, create a second validator, or default to remote lookup. Fix the generator/critic filename contract for local UUIDs and prepublication names without fake IDs. Bind requirements and task traceability to the approved revision. With separate approval of exact items and destination, publish top-down, map provisional parents to real provider IDs, and read back the verified tree and one Ready Story. (R3)
4. **Start, implement, review, deliver and close the same item.** Keep the ticket key, provider UUID and branch mapping consistent with project policy. Carry approved requirements, the accepted native artifact kinds and revisions, and an explicit file inventory; verify actual linked artifacts rather than allowing the ID-only native plan to duplicate them. Check all prerequisites before effects, then invoke native start and permit only the approved Ready-to-In Progress transition; verify the read-back and no persistent grant. Keep implementation, exact-revision review, actual authorized delivery, and tracker closeout as separate recorded checkpoints. Return unresolved findings to the same item. Do not infer delivery from green tests or a PR title. (R4, R5)
5. **Qualify and reconcile.** Use the exact published candidate and the designated existing fixture, from clean `develop` on an issue-numbered local test branch. Retain or arrange recovery of the preserved DAY-001 evidence before any reset; do not overwrite it. Record the matching Flutter SDK, lock hash, UPF SHA, plugin and host versions; run fixed dependency resolution without modifying the lockfile. Use a supported cache path in the fixture without disabling safeguards. Save results outside the fixture and use the guarded finish only when the test branch is disposable and safe to delete. Record ordinary and adverse cases separately and label any fixture-only recovery as not qualified. Reconcile the roadmap, installation support and ADR cross-references against the evidence; do not expand host claims or silently retire old paths. (R6)

## Verification and release sequence

- Run focused unit/contract checks for the changed boundaries. Include idempotent bootstrap, hook preservation, valid provisional parents and real-ID mapping, stale approval, missing native tool/spec/requirements, mismatched tracker, wrong/duplicate item, uncertain effect, review rejection, and unverified delivery. Keep the policy and effects separated. Run the full repository checks once on the candidate before push, using the project instructions.
- Build a candidate from the exact revision under review. Exercise the package locally before delivery. Reuse the authorized protected-main PR route; before advertising full support, prove the same behavior with the exact public installer and package that contain the accepted change. Fixture application verification is not evidence of UPF source delivery.
- For the end-to-end test follow the main-session playbook without a manually published parent, manual key/branch patch, fixture hook repair, hidden start grant, or lockfile change. Record separate approval for design, publication, implementation, and delivery. Verify the same item, final reviewed revision, actual delivery and tracker closeout. If the fixture cannot exercise an authorized delivery path, record the unmet checkpoint and qualify it separately rather than completing it by inference.
- Close UPF-5 only when accepted requirements and review evidence are linked and its own delivery is verified under `AGENTS.md`. This document authorizes neither a push nor a release.

## Release-candidate evidence

The unpublished Linux/Codex package `0.12.0-rc.1` installed the pinned
native plugins into a clean fixture without a second tracker or a manual
key file. From the preserved approved design revision, native drafting and
the critic accepted all four unpublished Epic, Feature, Story and Task
drafts. Publication, Ready, and native Start used the same Story ID. Git and
tracker read-backs confirmed the approved issue branch, and a fresh
process recovered the Start receipt without repeating the transition.

The qualification Story was implemented as fixture commit `2fbbb02e9670`.
Flutter 3.44.0 resolved the original lockfile unchanged; all six tests
passed and analysis reported no issues. The pinned native gateway
supplied the exact requirements read-only. The local review found no
requirement gaps. With the final closeout code, an approved, dedicated
local delivery ref moved from the fixture baseline to the reviewed commit.
Closeout read the same Story back as Done; a repeated request changed
nothing. The original Daybook evidence branch and fixture `develop` were
preserved. No fixture changes were pushed.

This combines a local package run with final source-level closeout. It
does not establish a single untouched run of the public installer, trusted
Codex hooks across every checkpoint or GitHub squash delivery. Qualify
those separately and do not describe them as passed based on this run.

# BUG-0002 cloud handoff

Resume at TASK-0028 on `feature/BUG-0002-plugin-registration-ownership`.
The implementation baseline is `536df691dab94f9f95f3c375e717a441b6063f04`.
The handoff adds evidence and leaves that implementation at its existing
work-in-progress state. Revision 3 of
`AI_Codex/Agent_Sessions/Agent_Briefs/BUG-0002-session-brief-r3.md` governs
resumption. Its verified SHA-256 is
`52939df26764fec92f9bbd8e3b8fa2a326ded829bfd01b868871b81c2cc48367`.
The approved plans and the relevant handoff decisions are portable below.

| Document | Use |
| --- | --- |
| [Implementation plan r1](implementation_plan--Plugin-registration-implementation-plan--r1.md) | Acceptance criteria, task order and 50 scenarios |
| [Migration plan r1](migration_plan--Plugin-registration-migration-plan--r1.md) | Owner boundaries, prerequisites, recovery and release evidence |
| [Release work order r2](release_plan--UPF-0.14.10-work-order-and-upstream-releases--r2.md) | Historical planning baseline. Use the target versions in the migration plan for BUG-0002. |
| [Tracker snapshot and reconnection](tracker-and-ticket-flow.md) | Original task IDs, acceptance criteria, status and binding requirements |
| [TASK-0028 fixture evidence](task-0028-fixture-evidence.md) | Verified recovery comparisons and remaining ownership questions |
| [TASK-0029 qualification and archive checks](task-0029-qualification.md) | C1–C4, seven verified digests and evidence limits |
| [TASK-0029 independent assessment](task-0029-independent-review.md) | Initial and supplemental reports with provenance |

The plan copies preserve the approved wording and revision. References to
local artifacts are identified as local or link to the corresponding portable
evidence. Repository links have been adjusted to this directory. The original
plan SHA-256 values are recorded below.

| Original plan | SHA-256 |
| --- | --- |
| Implementation r1 | `5e003255c269087e9bb53197e6d313fcbadc122b22c99be3f6fcac330624c18e` |
| Migration r1 | `0c4792aa0a30efd0746a447a0c7552e73df386b62929df793d9d2b21a987f274` |
| Release r2 | `9070219b2fd932c1d693960d3bb21e1505d26535482370541101eb992d0fb9ac` |

## Gates to resume

1. Reconnect or obtain read access to the authoritative tracker. Confirm the
   branch binding and the current TASK-0028 state. Preserve the existing IDs.
2. Complete the TASK-0028 preview with identity-scoped evidence. Keep
   uncertain and user-modified entries intact. Verify the six original
   criteria and O1–O5 against the final implementation on both hosts where
   applicable. The recovery comparisons are inputs to acceptance.
3. Reconcile TASK-0029 against its seven original criteria before starting
   TASK-0030. Carry forward the qualified C1–C4 results and their limits.
4. Verify the [BUG-0008](../BUG-0008.md) recovery prerequisite before
   TASK-0031–TASK-0039 and before applying pins or migrating existing installs.
   The tracker records BUG-0008 as Done. The migration gate requires the
   recovery evidence and verified behavior on the target.

The controlled fixture evidence concerns persisted registrations. Live host
trust, hook execution, MCP connectivity and provider bindings require their
own checks. The designated fixture, recovery data, tracker records and
original reports remain in the owner's environment.

# II · Agree on the smallest sufficient design

[Recovery plan](README.md) → [Assess](01-assessment.md) → **Decide** → [Replan](03-tracker-plan.md)

**Entry** — Use the accepted Phase I findings. Keep all proposals below open until the owner decides. Reuse existing capability whenever it passes the same acceptance test.

## How to evaluate a change

1. Name the required behavior, the observed failure and the affected user.
2. Compare retaining the current candidate, simplifying it and reusing the prior behavior. Apply the same tests to each option. Record costs in changed components, persistent data, recovery steps and proof required.
3. Select the least complex option that preserves the agreed behavior. Explain the consequence of rejecting each disputed mechanism.
4. Identify one decision owner, one path for effects, an observable test and a recovery path. Avoid redesigning unrelated modules.

## Decision worksheet

| Topic | Proposed boundary | Decisive question or test |
| --- | --- | --- |
| Branch association · AC1 | CWP owns identity and claims. Sharing stays opt-in. | Can a second writer overwrite a primary claim, or a tracker change erase the original identity? Keep shared coordination only where required. |
| Pause and recovery · AC2 | CWP restores the association. The checkout retains actual files and index. | Which data must be saved to detect a changed tip and recover after an outage? Avoid copying work into another store. |
| Setup and safeguards · AC3 | CWP evaluates project settings. UPF selects blocking for one-ticket work. | Do setup, upgrade and hosts apply the same choice? Keep data-integrity checks distinct from configurable warnings. |
| Ready, Start and Discovery · AC1–2 | CWP decides the next step. UPF validates the response and connects provider operations. | Trace one successful and one interrupted start. Identify duplicate decisions separately from necessary checks on identity and receipts. |
| Review and delivery · AC4–5 | CWP evaluates evidence. UPF supplies provider facts and performs guarded effects. | Can stale or reverted work close a ticket? Can a lost response create a second receipt? Keep the minimum evidence that prevents both failures. |
| Completion rules · AC4–5 | Use this story's agreed evidence and parent criteria. Keep general verification design in FEATURE-0002. | Which rules are needed to close this story and which would create a new verification system? |
| Folder migration · later direction | CWP owns layout and migration support. UPF adopts the verified configuration. | Separate runtime support from the live move. Decide whether the live move gates this story. Never merge same-name records by filename alone. |
| Thermos · TASK-0001 | Toolkit owns the verdict. Harness supplies session binding when enabled. | Check [issue 11](https://github.com/Monolith-INC/monolithic-code-review-toolkit/issues/11) and release availability. Can the current supported review path satisfy this story while adoption waits? If unresolved, show the blocker. Keep the required review. |

## Decision record to return

For each material finding record the source, chosen option, reason, rejected alternative, owner, affected files, test, recovery step and dated approval. Link related rows to the same decision. Put a proposed removal in its own row so the owner can assess data loss and authorization separately.

| Scope outcome | Findings and supporting decision | Effect on remaining work |
| --- | --- | --- |
| Retain without further implementation | Pending | Reuse valid evidence |
| Finish or simplify within STORY-0002 | Pending | Estimate only the gap |
| Defer to an identified owner or ticket | Pending | State why story acceptance remains possible |
| Unresolved dependency | Pending | State the exact event that unblocks it |

**Exit** — Return an agreed scope list, ownership changes and explicit exclusions. Name any unresolved gate. No new workflow features, generalized governance work or broad rewrites enter the plan without an owner decision.

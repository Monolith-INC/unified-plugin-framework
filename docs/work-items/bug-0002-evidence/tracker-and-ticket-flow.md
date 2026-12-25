# Tracker and Ticket Flow snapshot

The project-local tracker adapter returned these states when the handoff was
prepared. The original criterion text is reproduced below. The source tracker
checklists for both tasks remained unchecked at readback.

| ID | Parent | Tracker state | Scope |
| --- | --- | --- | --- |
| BUG-0002 | — | `in_progress` (Active) | Transfer registration ownership |
| TASK-0028 | BUG-0002 | `in_progress` (Active) | T1, parent AC3 and scenarios O1–O5 |
| TASK-0029 | BUG-0002 | `done` | T2, parent AC2 and scenarios C1–C4 |
| BUG-0008 | — | `done` | Recovery prerequisite for existing-installation migration. Verify its evidence separately. |

## TASK-0028 original acceptance criteria

1. Inventory hook and MCP settings for Codex and Claude Code.
2. Record commands, arguments, matchers, handler positions, runtime paths and installation receipts.
3. Distinguish UPF-generated, owner-managed, user-modified, missing and uncertain entries.
4. Detect conflicting hook formats and duplicates.
5. Preserve tracker, SCM, knowledge and trust selections.
6. Produce a read-only preview with a decision for every affected registration.

## TASK-0029 original acceptance criteria

1. Verify release artifacts, checksums and installation layouts for Knowledge Store 0.4.2, Agent Continuity 0.15.0, Codex Workflows 0.5.34 and Review Toolkit 0.6.1.
2. Qualify supported installation, inspection, upgrade, repair and removal operations.
3. Identify entries eligible for direct adoption.
4. Document required runtime paths and host restrictions.
5. Verify fresh installation in controlled tests.
6. Report missing owner capabilities without recreating them in UPF.
7. Leave existing installation pins unchanged during qualification.

## Reconnect the existing bindings

| Binding | Observed setting |
| --- | --- |
| SCM | GitHub via `origin`. Default branch `main`. |
| Delivery branch | `feature/BUG-0002-plugin-registration-ownership`, tracking the same branch on `origin` |
| Branch association | Local Ticket Flow state and association select primary `BUG-0002`. No child work item is selected in the branch session. |
| Tracker | `local_tracker` through the Codex Workflows gateway. Project-relative root `AI_Codex/Tickets`. Storage policy `ignored`. |
| Tracker lanes | `backlog → Backlog`, `canceled → Canceled`, `done → Done`, `in_progress → Active`, `ready → Ready`. Artifact lane `Artifacts`. |
| Project settings | `.codex-workflows/integrations.json`. Ticket Flow enabled, base `main`, plan path `AI_Codex/Implementation_Plans`. |
| Owner checkout developer runtime | `.upf-tools/codex-workflows-dev/current` resolved to `0.5.32`. Use the project's [developer runtime setup](../../guides/developer-guide.md#developer-workflow-runtime) for the receiving environment. |

The branch carries this read-only snapshot. The ignored tracker storage,
gateway configuration, host trust and local Git associations must be made
available through their owners. Reconnect to the original tracker records or
load an owner-approved transfer through the existing adapter. Preserve
`BUG-0002`, `TASK-0028` and `TASK-0029`, including parent links. Configure
the local tracker entry point `scripts/integrations/run_local_tracker.py`
from the verified developer runtime with the receiving project root and
the tracker and lane settings above. Connect GitHub through the configured
SCM adapter using the receiving environment's scoped authorization.

After validating the adapter and primary ticket, use the Ticket Flow
`resume --primary BUG-0002` operation from the existing feature branch if a
local association is missing. Confirm the selected ticket and branch through
Ticket Flow before further edits. If the authoritative tracker is unavailable,
keep the snapshot as evidence and record the missing binding.

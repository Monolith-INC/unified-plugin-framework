# UPF-12 implementation and verification

| Requirement | Implementation | Acceptance |
| --- | --- | --- |
| UPF-12-1 | Bind the existing native tools to the configured UPF provider. | Azure read-only binding advertises no transition; installer reports configuration, not a live Start. |
| UPF-12-2 | Reuse the shared Ready and native Start checks; route provider reads through Azure. | Evidence preview resolves the original ID, named artifacts and exact Tasks; no write. |
| UPF-12-3 | Allow only guarded checkpoint updates from the existing workflow; atomically test Azure item revision and record the phase marker with the state update. | Wrong approval, changed evidence, denied write and a concurrent provider edit fail closed. A successful Start issues one PATCH for the exact item. |
| UPF-12-4 | Read back the provider marker and state; keep unsupported operations blocked. | Lost Start response reconciles by read; unrelated In Progress state never confirms. |

The provider adapter owns Azure field mapping, attachment/relation reads and guarded Azure updates. The shared workflow owns approval and branch checks. The noninteractive installed binding stays read-only; Azure provider publication and closeout remain separate capabilities. Verify against Microsoft REST 7.1 and qualify in the designated fixture without writing to the consuming project.

## Verification record

In the designated Linux fixture, the packaged installer verified the native binding for both Codex and Claude Code with a synthetic read-only Azure credential. The native gateway and stock orchestrator then used synthetic Story 10012 and its original Task 10013. Ready and Start used separate approvals. The test exercised custom process labels, no-write preview, wrong approval and branch, a denied write, a stale revision, a lost response after the provider committed, read-only recovery, and Start replay. Only the Ready and Start checkpoints changed the simulated Story; no Local copy or new Azure item was created. This run used a deterministic REST substitute, not a write-capable credential or a real work item. Live Azure writes and model-driven Claude Code use remain unverified.

Provider contracts: [Azure work-item update](https://learn.microsoft.com/en-us/rest/api/azure/devops/wit/work-items/update?view=azure-devops-rest-7.1) and [work-item audit updates](https://learn.microsoft.com/en-us/rest/api/azure/devops/wit/updates/list?view=azure-devops-rest-7.1).

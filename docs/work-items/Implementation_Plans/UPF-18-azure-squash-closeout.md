# UPF-18: Implementation and verification

| Requirement | Work | Acceptance |
| --- | --- | --- |
| R1 | Keep squash verification in the Azure adapter and reuse its pinned MCP connection. | Accept only the configured repository, completed squash, exact refs and linked Story. Reject a mismatched PR or work item. |
| R2 | Bind the provider commits and confirm the local tree and live target. | Accept a landed squash without reviewed-commit ancestry. Reject a different parent, tree, landing or live ref. |
| R3 | Compare review to PR source against the trusted target's draft-directory list. | Accept only deletion of branch-added draft files; reject edits and deletions of target-owned files. |
| R4 | Include the proof in the existing preview digest and closeout receipt. | Preview is read-only; the matching approval closes the same fixture Story. Retry returns the existing receipt instead of writing again. |
| R5 | Keep existing routes and reconcile the user and developer guides. | Existing Local/Azure fixtures pass, and the docs reflect the current setup, connector and approval boundaries. |

Azure PR 835 was inspected read-only as a historical provider example: its completed squash had the reported target as its only parent and matched the source tree. It was not a live Story closeout or independent proof of the historical review. The automated fixture supplies controlled review and verification artifacts; no new or existing Azure work item was changed in the historical check.

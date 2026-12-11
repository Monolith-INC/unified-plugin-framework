# UPF-18: Delivery closeout through the configured adapter

| Step | Verification |
| --- | --- |
| Route setup and workflow operations through the selected adapter. | The architecture check rejects named provider calls in shared commands. Previously approved receipts remain readable. |
| Verify the exact pull request, linked Story, destination and landed commits. | Reject wrong scope, wrong work item, mismatched commits or a landing that no longer exists at the approved destination. |
| Check any allowed draft cleanup against the configured policy at the approved target revision. | Missing policy, unrelated changes and deletion of target-owned files all block closeout. |
| Bind the verified delivery to approval and close the same Story. | Preview makes no write. Read-back confirms the same Story and receipt; replay does not write again. |
| Check supported closeout paths with synthetic fixtures. | Existing paths pass, and unsupported adapters report the missing capability without switching trackers. |

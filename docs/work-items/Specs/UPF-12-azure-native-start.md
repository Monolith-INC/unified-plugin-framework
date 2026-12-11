# UPF-12: Azure Boards native Start

UPF-12-1: Install the native read-only tracker binding for Azure on the same supported hosts as Local. Keep a read-only credential sufficient for setup and preview, and never persist a token.

UPF-12-2: Prepare and start the same existing Azure Story through the current Ready and Start checkpoints. Read named Markdown attachments and exact child Tasks from the existing item. No Azure-specific storyboard, work-item copy, or implicit Start.

UPF-12-3: Only the separately approved Start may modify the Azure work item; recheck scope, evidence, approved branch and state. Use a revision-guarded update of the mapped state and the audit marker without bypassing Azure process rules. Commit the Ready checkpoint only at its own existing approval.

UPF-12-4: Recovery verifies the durable Azure Start marker and current item, with no repeated write. A provider-side failure, changed scope, stale revision or missing evidence must fail explicitly. Azure draft publication, arbitrary edits and closeout stay out of scope.

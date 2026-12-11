# UPF-18: Verify squash delivery at closeout

Squash delivery breaks reviewed-commit ancestry. Verify what landed through the configured adapter without changing the consuming project’s merge policy or closing another Story.

- **R1:** Read the completed squash PR through the existing configured adapter. Match the configured project and repository, approved source and destination refs, and exact linked Story.
- **R2:** Match the approved review and verification artifacts, PR source, target-at-merge and landed commits. The landed commit must have the reported target as its only parent, match the verified source tree, and still be on the live destination.
- **R3:** Permit only deletion of branch-added drafts under directories named by the repository’s target revision and its draft-cleanup policy between the reviewed revision and PR source. Reject unrelated edits and changes to files owned by the target.
- **R4:** Preview without writes. Bind the proof to the closeout approval and permit only the existing revision-checked state change for that Story. Preserve read-back and replay protections; keep the Story open when proof is incomplete.
- **R5:** Preserve existing merge and local-fixture closeout paths. Update setup and workflow guides to distinguish on-disk installation, readiness, live use, native publication and closeout.

- **R6:** Shared publication, Ready, Start and closeout select typed capabilities, never transport or tracker names. Older approved receipts remain readable. The architecture check rejects provider-specific effect or branch bindings in those shared commands.

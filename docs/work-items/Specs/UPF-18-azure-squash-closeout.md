# UPF-18: Azure squash closeout

Aplicatudo squashes a Story into its Feature or delivers directly to `develop`. A squash discards reviewed-commit ancestry. UPF must verify what landed without changing the project's merge policy or closing another Story.

- **R1:** Read the completed squash PR through the existing Azure OAuth connector. Match the configured project and repository, approved source and destination refs, and exact linked Story.
- **R2:** Match the approved review and verification artifacts, PR source, target-at-merge and landed commits. The landed commit must have the reported target as its only parent, match the verified source tree, and still be on the live destination.
- **R3:** Permit only deletion of branch-added drafts under directories named by the target commit's `.ci/framework-paths` between the reviewed revision and PR source. Reject unrelated edits and changes to files owned by the target.
- **R4:** Preview without writes. Bind the proof to the closeout approval and permit only the existing revision-checked state change for that Story. Preserve read-back and replay protections; keep the Story open when proof is incomplete.
- **R5:** Preserve existing merge and local-fixture closeout paths. Update setup and workflow guides to distinguish on-disk installation, readiness, live use, native publication and closeout.

# UPF-16: Resume Discovery by canonical tracker reference

A public v0.14.3 fixture replay opened an Azure Idea from a displayed reference, then falsely rejected a second accepted spelling in resume. Resuming by the bare ID worked. Entry and resume must use the same read-only adapter parser, while preserving project, session, and item identity.

- **R1:** The saved Azure checkout and canonical item ID remain the authority. An accepted equivalent spelling must recover the same saved session, whether requested by explicit session or by Continuity's chat checkpoint.
- **R2:** A different card or malformed reference must still return a reference mismatch and never replace, advance, or repeat the saved work. Non-Azure and older source-free records must not acquire numeric alias behavior.
- **R3:** Typed tracker reads and writes retain the exact-ID contract. Resume must not add a remote work item call or a tracker write to resolve spelling.

Verify the shared parser, prior v0.14.3 behavior, and exact same-session recovery on the existing reported fixture. This patch does not enable Azure publication or closeout; those require separate qualification.

## Fixture evidence

The original v0.14.3 replay accepted the displayed reference on entry but returned a mismatch on the alternate spelling. The candidate recovered the exact existing checkpoint from the same fixture using the bare ID, original spelling, alternate display spelling, and hash-prefixed ID with an explicit session. An explicit resume also reopened the pending entry choice rather than sending the agent back to a separate entry command. A different ID and malformed reference were rejected. The provider-command sentinel was not reached and the fixture's tracked diff remained byte-for-byte unchanged.

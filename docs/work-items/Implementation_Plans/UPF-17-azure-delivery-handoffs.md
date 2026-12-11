# UPF-17 implementation and verification

| Check | Work | Pass condition |
| --- | --- | --- |
| R1 | Make the existing preview tracker-aware; route the approved Azure plan to the project's connector. | Local workflow remains unchanged; Azure preview makes no remote write. |
| R2 | Save pending intent and verify native publication read-back. | Reject mismatched scope, duplicate IDs, unverified hierarchy or changed specs; recovery never repeats an uncertain create. |
| R3 | Use the existing Azure scoped revision-checked transition after delivery proof. | Wrong revision/Story cannot close; successful proof closes only the same Story and can be recovered. |
| R4 | Render actual installer steps and a heartbeat to stderr. | Slow, failed and completed steps are visible, and stdout still parses as the same report. |
| R5 | Reinstall the candidate in the existing Aplicatudo fixture and exercise the documented storyboard. | One visible evidence chain from approved draft and Azure ID to delivery. No release on an incomplete run. |

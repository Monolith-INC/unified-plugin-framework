# Session reconciliation specification

[Technical spec in Linear](https://linear.app/agentical-monolithics/document/technical-spec-upf-session-reconciliation-58bdc32acb4e)

Use the existing Continuity integration and Agent Continuity 0.14.0. Keep discovery and verification effects at the entry boundary and comparison deterministic. Bound scans to configured project-relative sources and explicitly named local notes, with a clear diagnostic for skipped or unreadable inputs. Treat notes as data. Match exact work-item or commit references. Keep raw records local. Preserve progress fields and use links for newly verified entries.

- **AC-FR-001-1** Given a readable note, a stale claim, and conflicting or missing evidence, when the developer previews, then the supported decision has a source link, a verified stale claim is marked superseded, and uncertain items remain unresolved.
- **AC-FR-002-1** Given a fresh or populated journal, when the developer previews, then the source fingerprints and calling-chat revision bind the proposal and the journal tree is byte-identical.
- **AC-FR-003-1** Given an approved proposal, when it is applied and replayed after a later save, then exactly one checkpoint is present and unrelated progress, other chats and source bytes are preserved.
- **AC-FR-003-2** Given a changed source or intervening same-chat checkpoint, when the developer tries a first apply, then no reconciliation is written and a new preview is required.
- **AC-FR-004-1** Given a packaged candidate, when its inventories and an installed workflow are exercised, then all three hosts advertise the new skill and the disposable checkout demonstrates preview and apply with the pinned runtime.
- **AC-FR-005-1** Given first-run onboarding with or without eligible evidence, when setup finishes, then the offer appears once only if relevant, skipping or previewing leaves journals unchanged, and onboarding can finish.

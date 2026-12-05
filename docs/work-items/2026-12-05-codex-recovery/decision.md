# Codex recovery decisions

The Codex end-of-turn hook reads a journal snapshot and later writes a checkpoint. A second writer may save newer progress between those operations. The startup hook also drops the journal's diagnostic when no records can be restored. Use Agent Continuity 0.14.0 for the save boundary and surface the runtime's recovery result in Codex. Keep the journal format and explicit checkpoint workflow.

### FR-001

When the Codex end-of-turn hook records a turn, the framework shall use a conditional checkpoint to prevent a stale snapshot from replacing newer progress. When a write loses this race, the hook shall report that it skipped the save and preserve the newer journal.

### FR-002

When Agent Continuity reports that saved history could not be restored, the Codex startup hook shall display the gap even when there are no notes to include. When readable history was recovered, the hook shall state that recovery occurred and include the available context.

### FR-003

When a matching snapshot is saved, the hook shall record the turn once and preserve the saved progress. Exact retries shall add no duplicate event. If the installed dependency cannot supply a revision, the hook shall skip the automatic save and report why.

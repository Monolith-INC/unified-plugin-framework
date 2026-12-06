# Reconcile historical session evidence

[Requirements source in Linear](https://linear.app/agentical-monolithics/document/age-235-requirements-upf-session-reconciliation-2c7d7d72caba)

### FR-001

When a developer requests reconciliation, find bounded project-local evidence in configured sources and explicitly named notes. Link each proposal to its source and verify status using the active journal and available Git or tracker evidence. Report unreadable, ambiguous, conflicting, and unverifiable items. Mark stale claims superseded only when supported by current evidence.

### FR-002

When showing a proposal, include decisions, unfinished work, superseded claims and unresolved evidence. Bind the proposal to source fingerprints and the calling chat’s read-only journal revision. Preview shall leave journals and locks untouched.

### FR-003

When the developer approves a proposal, revalidate its sources and conditionally checkpoint the calling chat through Agent Continuity. Preserve unrelated progress, other chats and original notes. Return a receipt. Changed evidence requires a new preview. Exact replay shall add no duplicate checkpoint.

### FR-004

Ship and document the on-demand `continuity-reconcile` skill for Codex, Claude Code and Cursor. Verify the three shipped inventories and exercise installed preview and apply in a disposable checkout.

### FR-005

After Project Knowledge is ready during first-run onboarding, offer the same preview once when eligible prior evidence is present. Skip shall allow onboarding to finish. An offer or preview shall make no journal writes. Apply requires separate approval.

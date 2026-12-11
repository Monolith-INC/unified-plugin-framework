# ADR-010: Adapter-owned bootstrap and verified installer readiness

**Status:** Implemented on the shared installer branch; release checks remain open. See the verification plan for remaining release checks.

**Scope:** UPF-6 through UPF-11. [Requirements](../work-items/Specs/UPF-installer-readiness-release.md) · [Implementation](../work-items/Implementation_Plans/UPF-installer-readiness-release.md) · [Verification](../work-items/Implementation_Plans/UPF-installer-readiness-verification.md).

## Context

A bundled knowledge script was present while the installed skill and hook advertised unusable paths. A separate Desktop session reported setup ready although live work-item and PR reads timed out. Native bootstrap also risks initializing another tracker or replacing existing hooks if called with standalone defaults. The next release must finish native setup without hiding those failure modes.

## Decision

1. **One project contract.** Resolve project choices once using existing settings and accepted inputs. Planning and project knowledge default to one compatible `AI_Codex/` ledger; preserve valid existing locations and do not migrate automatically. Components consume the resolved values through their existing boundaries. The tracker remains a single authoritative provider.
2. **Host adapters own host-specific wiring.** They resolve host-local paths, register tools, and merge hook configuration without changing user/host trust. Plugin adapters exercise supported native initialization. Pass accepted configuration upfront; when a plugin needs generated settings, stage them and reconcile only UPF-owned fields before activating it. On ownership conflict, preserve and report rather than overwrite. Do not patch installed vendor files, add generic compatibility symlinks, or create a transitional second tracker.
3. **Keep startup advisory.** Reuse verified installer handoffs and the existing claim/finish protocol. The startup hook lists facts, not instructions from a raw receipt, and does not perform setup effects. The session resumes accepted work through project bootstrap; the manual entry uses the same path. Authentication, trust, and genuinely new decisions still require their normal flow.
4. **Evidence determines readiness.** Assess installed, configured, and live-verified separately per host and selected capability. Provider detection is a suggestion, not authorization. Azure Boards read support, Azure PR review, and provider-side transition/closeout are distinct claims.

## Alternatives and consequences

- **Run all standalone installers, then repair production settings:** Poor isolation; the second tracker, trust changes or overwritten hooks may already exist before repair. Prefer supported scoped initialization or staged configuration.
- **Keep the current folder interview and manual startup reminder:** Easy to preserve but repeats decisions and lets an installed project stall on its first real task.
- **Build a second common settings store or host-independent hook runner:** Adds conflicting ownership and weakens the adapter boundary. Reuse the existing project and host contracts instead.

The shared path must expose enough detail to diagnose partial setup without leaking credentials or asserting false success. A pin without a safe scoped initializer needs adapter work or an explicit unverified state, not silent substitution. Legacy migrations and Azure write parity are separate decisions.

Related: [ADR-001](ADR-001-workflow-adapter-interface.md), [ADR-006](ADR-006-durable-workflow-continuation.md), [ADR-009](ADR-009-checkpointed-native-delivery.md).

## Follow-up: scoped Azure checkpoints

[UPF-12](../work-items/Specs/UPF-12-azure-native-start.md) qualifies Ready and Start for an existing Azure Boards Story, not general Azure writes. Host adapters only register the native tools and pass the name of the existing environment variable where needed. The Azure tracker adapter verifies the item, linked evidence, state mapping and revision; it records the state and checkpoint atomically in Azure. The shared workflow retains the same approval and branch rules. A successful read never implies permission to transition an item, and this does not enable Azure draft publication or closeout.

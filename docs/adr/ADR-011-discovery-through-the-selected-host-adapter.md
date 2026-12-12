# ADR-011 (proposed): Route Discovery through the selected host adapter

| Field | Value |
| -- | -- |
| Purpose | Establish ownership for a scoped, read-only host handoff. |
| Agent Workflow | Read before changing intake, connector setup, evidence, or release checks. Supersede rather than rewrite after acceptance. |
| Status | Proposed; number available on inspected branch, recheck before adoption |
| Date | 2026-12-12 |
| Author(s) | Draft prepared for UPF-19 |
| Deciders | Product owner and architecture reviewer; approval pending |
| Related Issues / Specs | [Local UPF-19](../work-items/Tickets/Backlog/UPF-19-host-azure-discovery.md), [Technical Spec](../work-items/Specs/UPF-19-technical-spec.md) |

> **Decision:** The selected tracker adapter defines the scoped read and any supported connector profile; the host invokes its already-registered tool, and Discovery advances only after checking the returned evidence.

## 1. Context

The setup probe, installed host, and Discovery runtime are separate boundaries. A passing setup probe cannot establish live first-request readiness. [ADR-010](ADR-010-adapter-owned-bootstrap-and-readiness.md) already assigns native wiring to adapters and separates installed, configured, and live-verified status.

## 2. Decision Drivers

Preserve the original item, one authoritative connector in the host request, one rule for resolving design evidence, project-owned configuration, and actionable failure states. The same Discovery contract must work independent of tracker implementation.

## 3. Considered Options

1. Use the existing selected adapter and project host tool end to end. **Proposed.**
2. Keep a private connector inside Discovery and extend authentication recovery.
3. Implement tracker-specific routing directly in shared installer and workflow code.

## 4. Decision Outcome

Choose option 1. The tracker adapter owns scope normalization, provider tool arguments, evidence decoding, and provider-specific launch requirements. The host adapter owns tool invocation/configuration and native trust; shared code sequences the operation against the existing capability, validates continuation, and reports the outcome. The standalone installer probe remains separate and must be labeled as such.

### Consequences

- **Positive:** No duplicate in-host connector or new credential store; behavior can be verified without a live provider in source tests.
- **Trade-off:** The host can expose setup, trust, and callback failures that only a real installation can prove. Do not paper over them with fallback reads.
- **Follow-up:** Recheck existing delivery isolation and capture exact candidate evidence before closing the Story. Revisit this ADR only if a qualified host cannot provide the necessary tool results through its supported surface.

## 5. Pros and Cons of Options

| Option | Good | Bad |
| -- | -- | -- |
| Existing adapter and host tool | Reuses the project’s authentication and maps directly to the user’s journey | Requires a typed continuation and an actual host qualification |
| Private connector | Usable for standalone probes | Gives host Discovery another process and sign-in lifetime |
| Provider handling in shared workflow | Small first patch | Duplicates decisions, leaks provider details, and expands regression risk |

## 6. Links & References

[ADR-001](ADR-001-workflow-adapter-interface.md) · [ADR-010](ADR-010-adapter-owned-bootstrap-and-readiness.md) · [Gherkin scenarios](../work-items/Specs/UPF-19-acceptance-spec.md) · [Implementation Plan](../work-items/Implementation_Plans/UPF-19-host-azure-discovery.md)

## Requirements

### FR-001

Discovery accepts whatever the user starts with: an existing work item of any type, a sentence, a word, a draft, or a path to a Markdown document. These are examples, not an allowlist. Preserve the original input; if intent is unclear, ask a focused question rather than requiring a different input. When resolving an explicit work-item reference, use the same canonical item on entry and resume. Do not make a tracker call for a malformed or foreign-scope reference; explain the scope issue without rejecting the rest of the request. Only operations that actually need a mapped delivery type may require one.

### FR-002

When hosted Discovery needs a tracker read, it shall request that read through the selected adapter’s registered host tool and advance only after validating the result for the pending project, chat, operation, and item. It shall not start a separate tracker connector.

### FR-003

When selecting the Discovery outcome, the workflow shall preserve existing local pending-review and approved-design precedence. When tracker evidence is needed, it shall complete all required reads on the same binding and distinguish no approval, authoritative approval, a linked review candidate, competing revisions, and incomplete or invalid evidence.

### FR-004

If the host read cannot complete, Discovery shall keep the original request and report the observed boundary and failure class. Any supported retry shall target the same scoped operation; unknown failures shall not be labeled sign-in failures.

### FR-005

When the interactive installer encounters a supported existing connector registration that requires desktop routing, setup shall apply only the selected adapter’s approved profile, honor the system-default browser and normal host trust, and preserve custom settings. Preview shall not write. Setup verifies access to the configured tracker scope without requiring a work-item ID or mapped delivery type. Setup shall not report live first-request verification from a standalone probe.

### FR-006

Before promoting the fix or closing UPF-19, the release owner shall have recorded evidence of the exact candidate completing the normal interactive install and first-request acceptance run. A manually repaired or alternate path shall not satisfy this gate.

### NFR-SAFETY-001

Throughout qualification and first-request Discovery, UPF shall issue no tracker mutation and shall omit credentials, callback data, and private tracker content from shared evidence.

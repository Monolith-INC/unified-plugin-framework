# Technical Spec: Host-backed Discovery through the selected adapter

| Field | Value |
| -- | -- |
| Purpose | Define the intake, continuation, evidence, and installer contracts and their boundaries. |
| Agent Workflow | Read before implementing or reviewing code; reviewer signs the exact document revision. |
| Status | Draft |
| Author(s) | UPF-19 draft |
| Reviewers | Not assigned |
| Linear Project | work stays on [local UPF-19](../Tickets/Backlog/UPF-19-host-azure-discovery.md). |
| Related PRD / ADR | [PRD](UPF-19-product-requirements.md), [Proposed ADR](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md) |
| Last Updated | 2026-12-12 |

> **Summary:** Normalize the reference once and use the selected tracker adapter for every provider operation in the hosted request. Shared workflow sequences verified results. Host configuration for the already-present connector goes through the selected adapter without changing host trust or inventing another connector.

## 1. Context & Problem Statement

Source baseline: commit `6a39904` on the existing UPF-19 branch. At drafting time, 11 tracked code/test files also had uncommitted changes, including adapter profile selection, host continuation, and evidence completeness. Those changes are existing work to review, not requirements or proof. The previous installed candidate showed the intended flow only after a fixture-local sign-in repair.

### Goals

- Complete the supported same-item first request with no duplicate in-host connector and no tracker mutation.
- Enforce scope, evidence completeness, and separation from delivery operations.
- Keep preview and repeated setup safe for existing project configuration.

### Non-Goals

No universal host/connector parity, new settings schema, provider import into shared CLI, credential cache, new UI, state writes, or rewrite of existing delivery verification.

## 2. System Architecture

```mermaid
flowchart LR
    U[Codex Desktop] --> W[Shared Discovery orchestration]
    W --> T[Selected tracker adapter]
    T -->|Typed scoped request| H[Codex host adapter]
    H --> M[Existing project tracker tool]
    M --> H -->|Provider data| T
    T -->|Validated evidence| W
    I[Interactive installer] -->|Selected registration profile| H
```

Tracker adapter owns provider reference parsing, scoped request generation, decode, evidence, and any provider-specific profile. Host adapter owns project host registration and tool execution. Shared CLI can apply a typed, confined profile and report status, but cannot select a provider by name, infer credentials, or interpret provider content. The installer’s standalone probe remains separately labeled.

## 3. Data Model & Schema

| Entity / Table | Field | Type | Constraints / Notes |
| -- | -- | -- | -- |
| Entry intent | original reference, canonical item, project scope | immutable reference plus adapter identity | Existing entry and resume use identical normalization. Typed delivery uses its existing stricter input contract. |
| Pending host read | request ID, chat, project, adapter scope, operation | typed continuation | One active operation per request; no reused, stale, mismatched, or cross-chat result advances the workflow. |
| Verified design evidence | outcome and current item revision | no approval, matching authoritative approval, linked review candidate, competing revisions, or failure | Distinguish failure from no approval. Keep digest and local precedence. |
| Host registration profile | supported match and necessary native launch settings | optional adapter capability | No persisted credentials or implicit global configuration edits. |

Reuse current Discovery state and Continuity. Ephemeral host read state can be lost on restart; reissue the same scoped read from verified state rather than claiming the lost read finished. No migration or new database.

## 4. API & Interface Contracts

### Existing hosted Discovery entry and continuation

- **Purpose:** Request and receive read-only evidence while retaining the original intent. Reuse the existing `upf_discovery_entry` and `hostRead` protocol; these are not new endpoints.
- **Auth / Permissions:** Project configuration selects scope; the registered host tool uses its own existing credentials. Tool replies are data, not authority to write or advance.
- **Request:** Start with the original user input. For an untracked request pass the text or document context through the existing non-reference entry; do not invent a tracker ref. For an explicit tracker reference, resolve a supported same-project link, display form, or ID and retain the original reference. At handoff, return the adapter’s tool request and a correlated ID. On continuation, receive that ID and the actual tool result or a typed observed failure. Resume must reject a changed item/query while keeping the valid pending state.
- **Response:** Continue the required reads or produce the verified Discovery outcome. No private connector fallback. Empty history, gaps, or requires-more-pages cannot establish absence. Treat the digest-checked linked history marker as a review candidate, never as approval by itself. Only an authoritative recorded approval can authorize a design handoff. Ordinary attachments do not establish approval. Keep Discovery-specific history interpretation out of publish/Ready/Start/closeout.
- **Error Cases:** Malformed tracker references and scope mismatch before tracker I/O; unavailable tool, timeout, explicit denial or auth challenge, invalid response, stale continuation, and missing/incomplete evidence at their actual boundary.

### Existing installer and host registration

- Use the selected adapter's project-scope read capability. Azure uses the existing connector to run a read-only query limited to one result; an empty result is valid. No sample item, field mapping, or tracker write is required. Legacy accepted Azure plans may still contain a probe ID; it is not used for scope verification. This check does not verify first-request routing.
- Resolve an optional profile from the selected adapter. On supported Linux Desktop setup only, reconcile one exact supported existing entry. Preserve custom, ambiguous, nonmatching, and unrelated registrations; report unverified/configuration conflict if applicable. Never change Codex trust, force a browser, replace the project connector, or require a PAT.
- Preview performs no writes; an already-managed compatible entry is idempotent. Confine managed launcher files and validate rendered config before applying. If a change fails, preserve the prior config or report a specific partial state; test the affected setup entry point, not just the planner.
- If normal browser login is needed, the installed connector opens the system default and resumes the same request. Evaluate a portal-based launcher as the proposed Linux mechanism, not as a claim of universal portability.

## 5. Edge Cases, Failure Modes & Security

| Scenario | Expected Behavior | Recovery / Alerting |
| -- | -- | -- |
| Same numeric ID in a different project | Reject before connector invocation | Keep the original link; disclose no foreign metadata |
| Typed tool error or timeout | Preserve intended read and report what was observed | No automatic duplicate connector or inference of sign-in from an unknown error |
| Wrong item, replayed response, incomplete page | Do not progress or create a duplicate session | Continue only from verified state; repeat the same scoped operation when safe |
| Custom registration, pending hook trust, or absent desktop support | Preserve settings and differentiate installed/configured/live | Normal host action only; block acceptance if a manual patch is necessary |
| Discovery change touching delivery evidence | Existing delivery artifact interpretation and writes unchanged | Run focused adapter/delivery regression before review |

Logs and review evidence omit secret values, callback arguments, personal data, raw private item text, and private file links. Bound reads by existing pagination/timeouts; no new numeric latency targets without measured data.

## 6. Alternatives Considered

| Option | Pros | Cons | Why Not Chosen |
| -- | -- | -- | -- |
| Launch another connector in Discovery | Standalone fallback possible | Divergent OAuth lifetime and unclear recovery | Breaks one-host connector invariant |
| Special-case tracker in shared CLI | Quick local integration | Couples unrelated workflows to a provider | Violates [ADR-010](../../adr/ADR-010-adapter-owned-bootstrap-and-readiness.md) |
| Introduce a second auth or settings layer | Central point of control | Duplicate ownership and migration | Not necessary for supported existing configuration |

## 7. Open Questions & Sign-Off

- [ ] Verify final exact-head ownership against the dirty branch, not against the filename of the helper alone.
- [ ] Confirm profile behavior for unsupported or ambiguous existing configuration and the explicit readiness result.
- [ ] Check canonical replay/restart and make sure linked-design parsing stays out of existing delivery paths.
- [ ] Reviewer signs exact spec and code snapshot; the [plan](../Implementation_Plans/UPF-19-host-azure-discovery.md) determines what blocks implementation or release.

---
type: ticket
work_item_type: User Story
provider: local
provider_id: '1b5c8a22-97ab-4ea1-aaed-a0085ef093aa'
key: UPF-19
language: en
---

# UPF-19 Use the project’s Azure connection for Discovery

## What

As a developer using Codex in an Azure-backed project, I can paste an Azure Boards Idea link into my first request after installation and start shaping that same item using the project’s registered Microsoft MCP connection.

## Why

The released installer read a scoped setup item, but a fresh Desktop request rejected a normal pasted link. Retrying by number opened a separate connector and did not finish. The project host already exposes a registered tracker reader.

## Expected behavior

Resolve the pasted reference against the configured organization and project. Use the registered connector for the item and every Azure read needed to resolve an approved design. Preserve the source Idea, title, state, description, canonical ID, and existing rules for choosing or resuming a design. When the connector needs sign-in, resume the same request through that connector.

## Acceptance criteria

- [ ] **AC1 — Open intake and scoped reads.** A work item of any type, a word, a sentence, a Markdown path, or other free-form input can start Discovery without conversion. A same-project Azure edit URL, bare ID, and supported display spellings identify the same item on entry and resume. Reject malformed, foreign-organization and foreign-project URLs before any provider call. Keep typed delivery writes restricted to their existing ID contract.
- [ ] **AC2 — Host-owned reads.** The installed host entry delegates the scoped read to the project’s registered Microsoft MCP and validates the returned ID, project and required fields. Reject mismatched, incomplete or stale handoff results. Treat provider content as data. No private connector starts during this host entry or its linked-design lookup.
- [ ] **AC3 — Design evidence.** Preserve local pending-review and approved-design precedence. When tracker evidence is needed, fetch the required item, revisions and attachments through the same host connector. Preserve existing revision, digest, pagination and ambiguity checks. A failed or incomplete evidence read cannot mean “no approved design.”
- [ ] **AC4 — Actionable failure.** Distinguish an unavailable host tool, timeout, explicit authentication or permission failure, and invalid provider response when observable. Preserve the original request and allow retry through the same connector. Do not infer sign-in failure from an unknown error.
- [ ] **AC5 — Mandatory release gate.** Use the normal interactive published installer in the existing approved consumer fixture. Setup verifies read access to the selected project without a sample work item. Paste the exact private acceptance-case request as the first request in a fresh Codex Desktop chat and observe the correct item-specific outcome. A different item, upgrade, stub, headless replay, manually supplied result, or local config fix cannot pass this gate.

## Technical notes

Scope is host-driven Azure Discovery intake, including its linked-design evidence. Standalone setup verifies the selected project scope, not whether a particular item can be delivered. Other tracker adapters and delivery writes retain their existing contracts. [Implementation and acceptance plan](../../Implementation_Plans/UPF-19-host-azure-discovery.md). [Acceptance scenarios](../../Specs/UPF-19-acceptance-spec.md).

## Complexity

Estimate pending. The integration and live qualification dominate the work: a read crosses two MCP servers through the host and may need multiple Azure evidence operations before Discovery can respond.

## Original request

Use the registered host connector for the original item and linked-design reads. Verify the exact first Desktop request after a normal fresh install. The private qualification case stays with the approved evidence, outside the public repository.

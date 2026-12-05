# Technical Spec — Workflow handoffs

| Field | Value |
| --- | --- |
| Status | Accepted for AGE-239 delivery |
| Related ADR | [Workflow handoff decisions](adr.md) |

## Context and interfaces

Reuse the recorded Discovery session and the configured tracker. On-request review readiness checks the pinned companion after consent. Localize entry copy before choosing a presentation channel.

## Verification and failure scenarios

### AC-FR-001-1

Given a ticket with a completed project-local approval, when it is opened by its ticket number, then the same design revision is returned. A changed file or another checkout’s session does not count. [FR-001](adr.md#fr-001)

### AC-FR-001-2

Given two distinct valid approval revisions, when the ticket is reopened, then the framework asks which to use. Only a revision that still verifies may route to planning. Duplicate receipts for identical content count once. [FR-001](adr.md#fr-001)

### AC-FR-002-1

Given the required review toolkit and project store, when code-review setup and readiness run with no walkthrough companion, then core review is ready. The explicit companion check must reject missing or mismatched pins. [FR-002](adr.md#fr-002)

### AC-FR-002-2

Given a completed pull request review, when results are presented, then offer the optional walkthrough. After acceptance, use only evidence obtained from that pull request through the configured provider and use the companion for local rendering. Declining has no effect on review completion. [FR-002](adr.md#fr-002)

### AC-FR-003-1

Given an English or Brazilian Portuguese project, when users enter Discovery through the host or text, then the approach and extras menus use the configured language and return the existing stable keys and skip result. [FR-003](adr.md#fr-003)

## Rollout and compatibility

Retain the existing journal and tracker records. No migration is required. Review both existing and missing optional companion installs, and run the localized menu through a connected host.

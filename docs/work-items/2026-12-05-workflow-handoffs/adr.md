# ADR — Discovery, planning, and review handoffs

| Field | Value |
| --- | --- |
| Status | Accepted for AGE-239 delivery |
| Date | 2026-12-05 |
| Related work | [AGE-239](https://linear.app/agentical-monolithics/issue/AGE-239), [ADR-001](../../adr/ADR-001-workflow-adapter-interface.md) |

Keep the project’s recorded evidence, language, and provider choices at the workflow boundaries. Review the existing project record before adding parallel state or provider integrations.

## Context and decision drivers

The normal entry point should resume from a valid approval. Existing receipts can disagree, and changes to a saved file invalidate its local approval. Ordinary review must work independently of an optional walkthrough. Choice wording can vary by language while answers continue to use the same keys.

## Considered options and outcome

Reuse verified Discovery sessions and configured tracker reads for approval. Avoid automatically publishing the design to an external tracker without a separate publication decision. Offer a choice among conflicting valid revisions and revalidate the selected revision.

Use the existing review provider for the walkthrough’s evidence and the pinned companion’s local renderer for presentation. Separate the core readiness check from a companion check. Bundle the pinned rendering components without requiring them for core setup.

Use shared localized menu copy for English and Brazilian Portuguese. Keep stable option keys and use English for language settings without an entry translation.

## Requirements

### FR-001

When a backlog item has a single verified approval in the active project, the framework shall return it when the item is reopened. If valid approvals refer to different revisions, the framework shall ask which revision to use and revalidate the selection. A changed local document shall not satisfy its old approval.

### FR-002

The framework shall allow ordinary review setup and readiness without the walkthrough companion. After a completed pull request review it shall offer a walkthrough once, unless the user already answered that question. When the user accepts, check the companion’s pin and render from the configured provider’s read-only review evidence. Comment posting shall keep its separate confirmation.

### FR-003

When the saved project language is Brazilian Portuguese or English, the framework shall display the corresponding Discovery approach and optional-step choices through the same entry route, including descriptions and skip text. The stable choice keys shall stay compatible with recorded answers.

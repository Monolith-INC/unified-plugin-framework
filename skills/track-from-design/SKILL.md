---
name: track-from-design
description: Use for planning requests from an approved design or work item — turn it into enriched, validated work items, durable implementation plans under artifactsPath, and atomic tasks before implementation approval. Part of Project tracking contract v1.
---
{{generated}}

# Track from Design

Start from the approved design or an existing approved work item. If approval is missing, prepare the design and request approval through the appropriate discovery mode before publishing derived scope. Use the smallest useful artifact set; do not require a full document ladder for a small deliverable.

{{readiness}}

## Follow the native handoff

Call `upf_discovery_entry` with `operation: "next"` and the same saved session. Use the absolute project path. If the session is unknown, use `operation: "entry"` with the existing reference. Follow the returned recovery instruction on failure.

- `prepare-requirements`: follow the pinned BMad skill; return its exact finalized artifact using the supplied event.
- `prepare-native-backlog`: {{delegate}} Pass the exact returned tool arguments. The native component presents decomposition, drafts, refinements, and Task selection for review. Wait for its completion; do not substitute chat questions or generate work items separately. Call next again with the same session.
- `native-publication-approval`: show the exact CWP preview and obtain approval once for its digest. Submit the returned approval event. CWP verifies and publishes the native artifact batch; do not rewrite it.
- `publication-declined`: retain the reviewed drafts. Do not request another approval unless the user explicitly asks to publish.
- `select-story`: select an existing Story from the returned receipt and resume the same session, passing its ID as `story`.
- `prepare-scoped-requirements`: execute the returned native BMad `bmad-prd` handoff using the exact approved source and selected Story, in headless scope-first mode. Preserve named requirement IDs and wording; do not reopen Discovery or edit the approved backlog. Register the finalized scoped result through the returned CWP publication tool, verify by read-back, and call next with the same session and Story. This is ordinary missing-prerequisite recovery, not a new approval.
- `plan-implementation`: follow native CWP `write-spec` for planning, review, persistence and publication of the existing plan. Repeat next when native planning completes.
- `story-readiness` or `start-ticket`: follow the native CWP skill; Ready and Start remain separate authorizations. Only CWP owns implementation.
- Historical previews and publication receipts: follow the returned exact transport and approval event. Do not redraft or republish accepted work.

{{protocol}}

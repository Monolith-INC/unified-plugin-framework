# STORY-0005: Portable roles, permissions and model resolution

- **Tracker ID:** STORY-0005
- **Parent:** FEATURE-0005
- **Delivery:** 1 of 3
- **Design:** [MAMT](../architecture/mamt.md)

## Outcome

Give projects consistent delegation roles across providers through a thin UPF management skill, the AI_Tools agent extension and one UPF policy for the twelve management rules. The user approved implementation in the current session. The linked design still describes its contracts, mappings and rollout as proposed; retain that distinction in the record.

## Expected behavior and acceptance

- [ ] Resolve Discovery with a fast ceiling and medium effort, permitting low effort for trivial work; Implementer with a balanced default and ceiling; Reviewer with a deep ceiling and medium minimum; and Knowledge with a deep floor and medium or high effort.
- [ ] Give Discovery and Reviewer read-only access, Implementer scoped ownership, and Knowledge all available tools except agent management. No child manages agents.
- [ ] Apply available native controls and state remaining restrictions in briefs. Keep native names and model mappings in adapters.
- [ ] Exercise two profiles and an unavailable tier through the UPF interface. Profile changes leave workflow logic unchanged. Verify architecture and package compliance.

## Technical notes and delivery plan

1. Define the portable role defaults and a single versioned policy using the existing UPF abstraction and the extension described in the design. Keep decisions pure and effects at adapter boundaries.
2. Resolve permissions and eligible models through typed adapter contracts. Return an actionable unavailable-capability result when no binding qualifies; do not silently relax role bounds.
3. Assemble the thin management skill and role templates through existing UPF packaging and installation paths. Preserve inline behavior and the ownership of other plugins' settings.
4. Verify the acceptance cases with two profiles and an unavailable tier, check architecture and package compliance, and record evidence against the resulting revision. Follow the repository's normal review and ticket-flow closeout.

The later managed-execution and workflow-handoff stories remain outside this story. No task decomposition is required for this ticket.

## Original description

The local tracker item is the source of the outcome, acceptance criteria and technical guidance above. Its title is “MAMT 1/3 — Define portable roles and resolve permissions and models.”

After changing the canonical management policy, refresh the committed policy and agent defaults with `pnpm --filter @agent-plugins/workflows build && node scripts/management/generate-policy.mjs`. The management test checks both for drift.

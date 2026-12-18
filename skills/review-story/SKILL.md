---
name: review-story
description: Review a finished user story against its requirements, definition of done and the project's recorded decisions at the stage permitted by the project. Part of the code review workflow (contract v1).
---
{{generated}}

# Review Story

Review a finished user story against its description, requirements and definition of done, and against the project's recorded decisions.

{{readiness}}

## Run the review

Select one requirements review stage allowed by the operating project's rules and supported by the current handoff. Reuse a completed review when its authorized scope and reviewed revision still match. If the revision or scope changed, check the evidence against the current change and refresh the affected verification and review according to project policy. Confirm the selection only when the user's request and project rules leave it unresolved.

For UPF development, use the requirements postflight on the open pull request for feature or behavior changes. If the pull request is missing, keep the handoff for when it opens. Follow the separate Thermos requirement in the project rules. Small UPF changes follow the project's self-check.

Invoke the installed skill for the selected stage from the routes below. Get separate user confirmation before posting findings to a pull request.

{{delegate}}

Pass along the user's request and any flags. Quality lenses: when the story is large or structural, suggest `--lenses maintainability` before starting. Mention `--lenses typescript` only for TypeScript changes that would not already be covered. Run a lens only if the user agrees.

Ground the review in the shared project knowledge store, and cite each recorded decision a finding relies on, with its source.

{{catalog}}

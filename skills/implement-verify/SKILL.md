---
name: implement-verify
description: Verify current changes against approved requirements and prepare a scoped review handoff with honest evidence and remaining gaps.
---
{{generated}}

# Verify implemented work

Reuse the project's selected language, artifact locations, shared knowledge, branch and check policy. Existing setup remains in force; the following recovery instructions apply only when a capability is unavailable.

{{readiness}}

Use the mode recorded for this implementation. In managed mode, load `agent-management` if not already loaded and assign verification and independent review to fresh agents under that skill. Supply original criteria and actual change evidence, withholding implementer conclusions from the first reviewer assessment. The manager assesses their structured reports and consolidates evidence; it does not perform the delegated inspection or checks. Skip the inline-only excerpts below and pass only the managed request's selected guidance, not this entire skill, to agents. Preserve the same mode and checkpoint on recovery.

In inline mode, read the authoritative story/task, plan and acceptance criteria through `project-operations`, then inspect the actual change. Reuse relevant knowledge through its existing retrieval tools. If the scope or permission to change code is missing, preserve the verification request and ask for that decision; verification itself does not grant implementation authority.

{{delegate}}

For each acceptance criterion, use the inline inspection or managed agents' reports to identify the implementation and observable evidence, or a concrete gap and recovery. Distinguish code inspection, focused automated checks and actual installed-host behavior. Report unavailable credentials, platform checks or host behavior as verification limits.

For scope review, have the responsible agent in managed mode or the inline executor reuse the installed Codex Workflows report if it covers the current branch and changes. Otherwise run its `inventory-guard.py review --branch <current-branch>` from the project root. Show the reported `outside` paths and follow the project's selected warn or block policy. Follow the project's authorization procedure before recording an expansion. If the scope report is unavailable, record the gap and follow the project's current scope safeguards. For UPF development, keep its existing inventory guard in force and account for every changed file in the approved **File Inventory** or a recorded scope approval. Continue to apply UPF's separate checkout and one-ticket rules.

Have the responsible agent in managed mode, or the inline executor, run the project's final required checks once against the current relevant code before publication. Reuse valid evidence when its relevant inputs have not changed; do not repeat a full suite at every task or claim an earlier result covers changed code. Rerun only the affected checks during development. A failing check returns to the unfinished task and its recovery; preserve prior progress and do not report completion.

Prepare a handoff containing the work-item and plan references, authorized scope, branch and base/head, acceptance-to-evidence mapping, executed checks with results and unresolved limits. Use the one `review-task`, `review-story` or `review-feature` route permitted by the project when it requires a requirements review. Reuse an already completed review of the same unchanged scope. For a UPF feature or behavior change, use `review-story-postflight` on the open pull request and follow the separate Thermos requirement in the project rules. For a small UPF change, do the project's self-check. Follow the selected review's posting approval.

Record observed verification progress through `continuity-checkpoint` when available, with stable retry identity; in managed mode assign that operation to Knowledge. Preserve the handoff if journal recording fails. Publish artifacts or update work-item state only with the existing authorization. Use `project-operations` or the authorized provider handoff returned by the workflow. When Codex Workflows owns Story progression, use its `implementation-verification` and `requirements-review` evidence on the same Story. Use the exact checked Git revision in both records and have the review reference the saved verification artifact revision. When replacing either evidence record, set its `supersedes` field to the previous revision of that same kind; link the replacement review to the new verification revision. Reuse verified evidence for that revision and follow the workflow's returned next step. A missing SCM or review capability follows the corresponding project setup recovery. Keep closeout approval separate and report code verified, review requested, published, merged and ticket done as distinct observed outcomes.

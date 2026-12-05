# AGE-234 PR Review Canvas

[Linear work item](https://linear.app/agentical-monolithics/issue/AGE-234/offer-an-on-request-html-walkthrough-after-story-postflight)

The standard story postflight remains the first step for an open pull request. When the user requests an interactive HTML walkthrough for the same GitHub pull request, run the companion after reporting the review findings. Comment posting retains its own confirmation.

## Package and pin

The [portable MIT package](https://github.com/Monolith-INC/pr-review-canvas/releases/tag/v0.0.3) preserves the Cursor Team Kit license and attribution. The framework manifest identifies the release commit. The code-review lock binds the manifest and skill along with the assembly script, HTML template, CSS, and JavaScript renderer. Source bootstrap fetches and verifies the package. The complete distribution carries the same source tree for offline installations.

## Acceptance checks

- In fresh Codex and Claude Code projects, check that UPF installs the exact published skill files from both source and the complete distribution.
- Use the same open GitHub fixture twice. Standard postflight produces no HTML. A request for a walkthrough produces self-contained HTML with the PR diff after the review findings. The mock accepts read-only requests and records any attempted write.
- Change a renderer asset under the same version and confirm adapter readiness rejects it. Change the archived asset and confirm distribution verification rejects it.

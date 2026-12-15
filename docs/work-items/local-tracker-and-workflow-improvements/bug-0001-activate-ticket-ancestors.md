# BUG-0001 Activate ticket ancestors through CWP

Tracker ID `BUG-0001`. Parent `FEATURE-0001`. Upstream [CWP issue #55](https://github.com/Monolith-INC/codex-workflows-plugin/issues/55) shipped in [v0.5.30](https://github.com/Monolith-INC/codex-workflows-plugin/releases/tag/v0.5.30).

CWP owns the activation plan and executes it through UPF’s scoped tracker bridge. An Epic, Feature, Story or Task can become Active directly. CWP can move eligible ancestors to Active and leaves descendants and siblings alone.

Preview status-only activation with `agent-plugin project native-activate --input <activation.json>`. The input contains the exact `ref` and, for an already Active ticket, optional `reconcile: true`. Apply with the returned `--approve-digest` after reviewing all planned tickets. Approval binds the tracker, selected action and exact CWP plan. A changed or incomplete plan must be previewed again.

A Story with separate activity evidence can pass the normal Ready and Start approval even while it is Active. UPF records its own Start receipt only after CWP confirms the entire approved plan. Status-only activation records activity and preserves the separate approval requirement for direct implementation.

Projects with the UPF-managed CWP runtime use these protected commands for Active transitions. The generic request command cannot persist Start evidence.

The packaged setup upgrades exact UPF-owned v0.5.29 runtime registrations for Codex and Claude. Customized entries require reconciliation.

The existing UPF fixture passed the packaged upgrade and preserved an unrelated Codex MCP registration. Its status-only Task activation changed the Task, Story and Epic, skipped an already Active Feature, and left a sibling in Backlog. The Story then passed its own Ready and approved Start, and only the Story received a Start receipt. Azure revision checks were exercised through the adapter with a test transport.

The final packaged fixture also verified direct activation at each hierarchy level, reconciliation of an already Active Task and rejection of a Done ancestor without writes. The Azure adapter tests reject an intervening provider revision and recover a Start receipt written after the Story entered Active. They use a test transport.

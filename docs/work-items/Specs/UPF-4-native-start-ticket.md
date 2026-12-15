# Native start-ticket handoff

In a project configured for stock Codex Workflows, UPF’s installed Implement Work skill identifies the ready item and its requirements before asking for implementation approval. After approval, UPF hands the existing ticket ID to native `start-ticket`. Codex Workflows checks the configured tracker and branch and reports any missing specifications.

The installed UPF stdio provider serves reads. BUG-0001 superseded the original single-ticket write flag. The approved [Story Start workflow](../local-tracker-and-workflow-improvements/bug-0001-activate-ticket-ancestors.md) now uses CWP to confirm the ancestor chain before UPF records Start.

## Daybook verification

In one installed Codex chat, UPF opened the existing story and its requirements with the read-only binding and waited for approval. The store hash matched before and after that turn. For the approved turn, the fixture supplied the single-ticket start argument to the same gateway configuration.

The trace shows the native Codex Workflows v0.5.26 orchestrator's `start-ticket` call for `STORY-0001`, followed by its gateway's `tracker_transition_work_item` call. An independent UPF read verified UUID `6b936841-0765-5913-a160-30485a43f0d0` changed from Ready to In Progress. The fixture was already on the ticket branch. Only the state changed in `items.json`. Daybook returned to clean `develop` after the test.

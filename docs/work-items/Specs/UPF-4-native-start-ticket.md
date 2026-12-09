# Native start-ticket handoff

In a project configured for stock Codex Workflows, UPF’s installed Implement Work skill identifies the ready item and its requirements before asking for implementation approval. After approval, UPF hands the existing ticket ID to native `start-ticket`. Codex Workflows checks the configured tracker and branch and reports any missing specifications.

The existing UPF stdio provider serves reads by default. An approved invocation can use `project serve-local-tracker-reads --project <path> --approved-start <local-id>` for the single allowed Ready to In Progress transition. The provider checks the stable ID and expected Ready state. UPF’s local adapter applies the state condition within the existing store lock. The test uses the same one-store Daybook fixture pattern as UPF-3.

## Daybook verification

In one installed Codex chat, UPF opened the existing story and its requirements with the read-only binding and waited for approval. The store hash matched before and after that turn. For the approved turn, the fixture supplied the single-ticket start argument to the same gateway configuration.

The trace shows the native Codex Workflows v0.5.26 orchestrator's `start-ticket` call for `STORY-0001`, followed by its gateway's `tracker_transition_work_item` call. An independent UPF read verified UUID `6b936841-0765-5913-a160-30485a43f0d0` changed from Ready to In Progress. The fixture was already on the ticket branch. Only the state changed in `items.json`. Daybook returned to clean `develop` after the test.

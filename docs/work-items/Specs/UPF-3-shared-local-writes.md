# UPF-owned local tracker handoff

UPF retains its existing `.unified-plugin-framework/items.json` tracker. Its project CLI serves three read-only MCP operations with `project serve-local-tracker-reads --project <path>`. The tools resolve documented local ticket keys to existing provider IDs, and use UPF's local backend for the story, children, and artifacts. Codex Workflows uses its existing `local_tracker` adapter with a stdio connection to this command and its standard kind and state mappings.

The reverse approach from UPF-2 and the unpublished UPF-3 writes were removed from the runtime. The completed UPF-2 ticket and its experimental evidence remain in the project history.

## Daybook qualification

The guarded fixture seeded `STORY-0001` in UPF's local tracker with two child tasks and Task-count requirements revision 1. The unmodified Codex Workflows v0.5.26 gateway resolved the story by key and UUID through UPF. The result matched UPF's direct reads for story state, URL, task IDs and parent links, and the exact requirements body. The watcher recorded zero tracker writes and the one `items.json` hash matched before and after the reads.

This qualifies the read path for review. The fixture exercises the existing gateway and the configured provider rather than running a ticket start.

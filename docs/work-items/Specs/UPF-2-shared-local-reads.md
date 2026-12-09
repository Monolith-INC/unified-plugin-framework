# UPF-2 shared local reads

This is historical evidence for the retired binding. See [the UPF-owned tracker handoff](UPF-3-shared-local-writes.md).

## Binding

For a project using the Codex Workflows 0.5.26 local tracker, set UPF’s local tracker value `localProvider` to `codex-workflows`. Set `UPF_CODEX_WORKFLOWS_ROOT` in the host environment to the absolute path of the installed Codex Workflows runtime. The project’s native integration configuration must select its active local tracker and bind the reads to the standard Python provider in that runtime, with the existing store at `.unified-plugin-framework/`. UPF uses the native configuration resolver and sends only the four supported reads over stdio. The provider checks the existing layout at startup and returns an error if a required directory is missing. Unsupported operations and invalid shared-provider settings fail before reaching a writer.

## Daybook walkthrough

The guarded fixture run reused the preserved records for DAY-001, “Show both task counts.” Installed Codex opened Agile Backlog Toolkit 0.12.1’s original `enrich-work-item` skill and used its templates and plain-language pass for a chat proposal. The installed skill matched the pinned source byte for byte. In the first turn, Codex read the tracker files directly. A follow-up in the same chat verified the story, requirements, and children through UPF project operations. An independent probe called the Codex Workflows 0.5.26 integration gateway. The tracker responses agreed on the requirements body and both task titles.

| Read | Result from both paths |
| --- | --- |
| Story | STORY-0001, Show both task counts, ready |
| Requirements | Task-count requirements, revision 1. Show active and completed counts, refresh them when completion changes, count across the full list even under a filter, and handle zero and singular labels. |
| Children of STORY-0001 | TASK-0001, count active and completed tasks across the full list. TASK-0002, display both counts and refresh labels when task state changes. |

The native gateway returns both tasks for the story. Its normalized top-level parent field is null on this release. The original provider data and the UPF result both identify STORY-0001 as parent.

A recursive filesystem watch covered the tracker during both paths and both turns of the installed chat. It recorded zero modification, creation, move, removal or attribute-change events. The four original files retained their SHA-256 hashes. There was one store. After evidence capture the guard deleted the fixture test branch and returned the checkout to clean develop.

A focused check also verified that a valid native config override works, configs missing required fields are rejected, and startup leaves a missing layout directory absent.

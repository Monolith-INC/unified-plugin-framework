# UPF-2 shared local reads

## Binding

For a project using the Codex Workflows 0.5.26 local tracker, set UPF’s local tracker value `localProvider` to `codex-workflows`. Set `UPF_CODEX_WORKFLOWS_ROOT` in the host environment to the absolute path of the installed Codex Workflows runtime. The project’s native integration configuration must select its active local tracker and bind the reads to the standard Python provider in that runtime, with the existing store at `.unified-plugin-framework/`. UPF calls that provider over stdio. It checks for the initialized layout before connecting because the native server initializes missing directories on startup. The opt-in binding rejects write requests.

## Daybook walkthrough

The guarded fixture run reused the preserved records for DAY-001, “Show both task counts.” It used Agile Backlog Toolkit 0.12.1 through installed Codex and called the Codex Workflows 0.5.26 integration gateway independently. The comparison used the tracker responses, including the requirements body and both task titles.

| Read | Result from both paths |
| --- | --- |
| Story | STORY-0001, Show both task counts, ready |
| Requirements | Task-count requirements, revision 1. Show active and completed counts, refresh them when completion changes, count across the full list even under a filter, and handle zero and singular labels. |
| Children of STORY-0001 | TASK-0001, count active and completed tasks across the full list. TASK-0002, display both counts and refresh labels when task state changes. |

The native gateway returns both tasks for the story. Its normalized top-level parent field is null on this release. The original provider data and the UPF result both identify STORY-0001 as parent.

A recursive filesystem watch covered the tracker during both paths and the installed chat. It recorded zero modification, creation, move, removal or attribute-change events. The four original files retained their SHA-256 hashes. There was one store. After evidence capture the guard deleted the fixture test branch and returned the checkout to clean develop.

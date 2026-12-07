---
type: ticket
work_item_type: Task
provider: local
provider_id: '174480dc-0ba3-4824-ba16-b9e99b6052bf'
key: UPF-2
parent_id: ''
language: en
---

# Read one local story through both plugins

[[Specs/UPF-2-shared-local-reads]]

## Requirements

Let Agile Backlog Toolkit read the same existing story, requirements revision and child tasks as Codex Workflows through the project’s local tracker binding.

## Acceptance criteria

- [x] Both readers return Daybook STORY-0001, requirements revision 1 and the two original child task IDs.
- [x] The monitored reads leave the four original store files intact and produce zero tracker write events.
- [x] The fixture guard restores clean develop after the walkthrough.

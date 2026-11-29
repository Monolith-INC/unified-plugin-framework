---
name: project-operations
description: Start or resume work on a project ticket or backlog item, or perform a project work-item operation through its configured adapter.
---

# Project Operations

Use the project's language for communication, documentation and other prose. Carry the user's original request through the operation. The project selects its adapter; the workflow does not choose a destination or call a provider's native tools.

## Start work on a backlog item

For a request such as “I want to work on backlog item DAY-002”, resolve the item in the current project before choosing a workflow. Use the installed `upf_discovery_entry` tool if present, otherwise run `node .upf-tools/bin/agent-plugin question entry <json>` from the project root. For the CLI, send `{"ref":"DAY-002"}` with the actual key. For every MCP start, answer or resume call, also include `project` with the absolute current project root. If the server cannot verify that root, use the current project launcher. Include `mode` only when the user already asked for a specific Discovery approach. Use no external checkout or remembered approval to resolve the item. A linked design result is evidence from this project's configured tracker. An item with no linked approval may start Discovery only after the user chooses what to run.

- `entry-choice`: present the returned decision. If its channel is `canvas`, let the rendered controls submit the answer. Do not repeat it in chat. If the controls fail to load, send the returned session ID and `fallback` with the pending instance to replace it. For `text`, show the returned numbered rows with their labels and descriptions and wait for the actual reply. Submit `{"session":<state.session>,"response":{"channel":"text","instance":<entry.decision.instance>,"value":<original reply>}}` through the same entry operation. If `pendingCustomKeys` is present in the continuation, ask for literal custom text. If `entry.clarification` is present, discuss the custom approach and get the user's explicit choice before starting.
- `selected`: use the returned `state.work.mode` to choose the corresponding project-local Discovery skill and keep the returned state for `question next`. Its selected extras are already recorded. Bring any recorded custom request into the discussion. Skip the mode and optional menu in the invoked skill and continue at context. Before approval, show the saved design link and content revision.
- `linked-design` or `resume-work`: continue using the current project's linked records and the user's request.
- `recovery`: follow its guidance and resume from the recorded session.

For other operations, use the neutral request below.

Write the neutral request to a JSON file and run `node .upf-tools/bin/agent-plugin project request --input <file> --project <project-directory>`. The supported operations are:

Run the installed launcher from the project root. In a source checkout, the equivalent command is `pnpm --dir <framework-checkout> agent-plugin project ...` after its documented install/build. Use the known installation path. If neither runtime is available, preserve the request and tell the user to provide the framework CLI; project bootstrap cannot repair a missing executable. Do not download or install anything silently.

| Operation | Inputs |
| --- | --- |
| `get_work_item` | `ref` |
| `search_work_items` | `query`, optional `cursor` |
| `create_work_item` | `kind`, `title`, `description`, optional `parent` |
| `update_work_item` | `ref`, `changes` containing the fields to change: `title`, `description`, `parent` |
| `transition_work_item` | `ref`, `state` |
| `list_children` | `ref`, optional `cursor` |
| `list_artifacts` | `ref`, optional `cursor` |
| `publish_artifact` | `ref`, `artifact` containing `kind`, `title`, `content`, `revision` |

Kinds are `epic`, `feature`, `user_story`, `task`, `bug`; states are `backlog`, `ready`, `in_progress`, `done`, `canceled`. Use the project's team template when preparing an item's content. Submit only work the user has authorized. When a listing returns `hasMore`, request its next `cursor` before treating the listing as complete.

On `setup-needed`, run `project-bootstrap` with the returned setup context and this request file. Setup resumes the operation itself; do not execute it again after it succeeds. On completion, adopt the returned project language and report the result. Later operations use the adapter directly.

On failure, follow the returned recovery. An uncertain write must be located or read back before retrying. A connection problem does not mean the user's setup choices were lost. Keep unsupported work as a draft and explain the available next step.

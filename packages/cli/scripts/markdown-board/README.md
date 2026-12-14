# Markdown board

This provider uses the existing Codex Workflows `local_tracker` adapter and tool names. It stores work items in Markdown lanes and reuses the installed provider's hierarchy and artifact operations.

The installed UPF distribution includes the launcher, provider modules, and pinned parser requirements under `packages/cli/scripts/markdown-board/`. Use Python 3.12 or later on a system with POSIX file locking. From that directory, run `python -m pip install -r requirements.txt` in the Python environment that will run the provider. Preview the proposed board before configuring the connection.

```sh
python run-markdown-board.py --project-root /path/to/project --preview
```

Set `tracker.connection.command` to that Python interpreter. Set `tracker.connection.args` to the installed launcher path plus these arguments.

```text
--project-root /path/to/project
--workflow-runtime /path/to/installed/codex-workflows
--toolkit-root /path/to/installed/agile-backlog-toolkit
--serve
```

The defaults are `AI_Codex/Tickets` and `Backlog`, `Ready`, `Active`, `Done`, and `Canceled`. Override the paths with `--vault-root` and `--root`, and the state-to-folder mapping with `--lanes`. Preview shows each lane's Git ignore status. The gateway uses its existing `local_tracker` bindings.

Add `--templates /path/to/approved/templates` to select project templates by the toolkit's canonical filenames. Use `--field-aliases '{"id":"ticket_number"}'` to map a field, for example. Starting the provider with a new selection reshapes the managed notes and preserves unmatched frontmatter in supporting notes. For a duplicate ID, choose the file to reassign and run the same launcher with `--reassign-duplicate <project-relative-path>` in place of `--serve`.

Record the completion requirements as Markdown checklist items under `## Definition of Done`. After checking the evidence, mark each item `[x]`. The provider requires a nonempty, fully checked local list before a Done transition. It ignores checkboxes in imported source quotations, linked source descriptions, examples, and comments. A manual move to Done remains visible with `completion_pending` while the checklist is incomplete. A Bug or Task can use the same gate by adding the section to its ticket.

## Preview and import selected items

Prepare a JSON manifest inside the project. Keep `scope` stable for repeat imports from the same source. Paths are project-relative. The `kind` override is useful for a Markdown draft without ticket metadata. Set `local_parent` on a selection to use an existing local parent instead of resolving the source parent.

```json
{
  "scope": "upf-local-archive",
  "items": [
    {
      "file": "AI_Codex/Tickets/Backlog/azure-devops-workflow-read-timeouts.md",
      "kind": "bug",
      "attachments": ["AI_Codex/Tickets/Backlog/azure-devops-workflow-failures-report.txt"]
    },
    {"file": "AI_Codex/Tickets/backlog/STORY-0001.json"}
  ]
}
```

Use `--import-preview <manifest>` in place of `--serve` with the same board and template arguments. The preview lists proposed IDs and lanes, shows matching local and source content, and reports unresolved items. To apply the selection, use `--import-apply <manifest> --approve-digest <digest>`. For a source match you want to merge, add `--merge <file-or-tracker-reference>` to both commands. An approved merge preserves local content and quotes the changed source under `Imported source update`. Its checklist stays outside the ticket's local Definition of Done. If an older ticket has an unquoted source update, review the local checklist against the ticket's requirements and quote the old source text or move it to a supporting note before marking the ticket Done.

First-time Markdown and legacy JSON imports quote the original description under `Imported source`. For older file imports, separate any remaining source text from the local checklist and review the checklist against the ticket's requirements. Set `source_description_isolated: true` in the ticket frontmatter once the source content is in a quotation or a supporting note.

For a configured tracker, add an item such as `{"tracker":"6868"}` to the manifest. The importer uses the configured Codex Workflows adapter for reads. It lists a selected Task's source parent and siblings when the adapter supports those reads. Azure MCP supplies children through hierarchy links and scoped batch reads on `wit_work_item`. Bind `get_attachment` to `wit_work_item_attachment` to read native attachment resources. Custom connectors can supply attachment bytes as `{"base64":"…"}`. Inaccessible files remain in the recovery report with their source references. The importer fetches bytes through the configured connector.

The apply command writes only to the local board. It saves unresolved items and attachments in a recovery report under the board's `artifacts/` directory. The import preview and its digest cover the selected source contents and the current board snapshot.

## Synchronize linked tickets

Use `--sync-config <project-relative-config.json> --sync-scope <import-scope>` with the board connection. The source configuration is a separate Codex Workflows tracker connection. An import from that provider and scope links the item by default. The connection refreshes a linked ticket when it is opened or transitioned. Use `--sync-ref <local-id>` for an explicit refresh.

Title, lane, and the text between the source-description markers are the synchronized fields. Ticket templates, supporting notes, attachments, and other local fields stay on the board. The ticket's `sync` metadata shows queued edits, competing values, unavailable source records, and Tasks awaiting identification. Azure reports an explicit authorization failure as `access_lost` and an ambiguous missing item as `source_unavailable`. Both keep the local ticket and its queued edits. The board reports deletion only when the connector confirms it.

Azure DevOps reads use the configured project and the `get_work_item` binding. With the native Azure MCP server, bind it to `wit_work_item` and bind `update_work_item` to `wit_work_item_write`. Enable `azure-json-patch` for writes that check the observed revision. Configure `tracker.sync.fields` for writable fields, `states` for outgoing provider states, and optional `read_states` for incoming provider states. The board records the intended write and reads it back before deciding whether to retry.

Linear refreshes the board and keeps outbound changes in the local queue. It requires a provider-side revision check before outbound writes can be enabled.

Resolve a conflict with `--sync-ref <id> --take-local <field>` or `--sync-ref <id> --take-source <field>`. Repeat either option to choose separately for multiple fields. For a template change, use `--preview-format` to review the eligible linked descriptions as one batch and `--apply-format <approval-digest>` to send precisely that batch. Use `--format-item <id>` on both commands to review and send a smaller batch. Changes to a selected source or board ticket after the preview require a new review.

Synchronization uses the same local checklist before applying or sending Done. If a write needs to be retried, the board checks the current checklist again before resending Done.

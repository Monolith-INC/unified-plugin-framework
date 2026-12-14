"""Preview and adoption tests through the Markdown board CLI and configured adapter."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from board_format import (
    SOURCE_DESCRIPTION_ISOLATED,
    definition_of_done_satisfied,
    format_ticket,
    parse_ticket,
    split_sections,
)
from test_markdown_board import BOARD, RUNTIME, TOOLKIT


class BoardImportTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(dir=os.environ.get("UPF_BOARD_TEST_ROOT"))
        self.addCleanup(temp.cleanup)
        self.project = Path(temp.name)
        self.root = self.project / "AI_Codex/Tickets"
        self.manifest = self.project / "manifest.json"
        self.command = (
            sys.executable,
            "-B",
            str(BOARD / "run-markdown-board.py"),
            "--project-root",
            str(self.project),
            "--workflow-runtime",
            str(RUNTIME),
            "--toolkit-root",
            str(TOOLKIT),
        )

    def selection(self, *items):
        self.manifest.write_text(json.dumps({"scope": "fixture", "items": items}))

    def run_import(self, operation, *arguments, check=True, config=None):
        environment = (
            os.environ
            if config is None
            else {**os.environ, "CODEX_WORKFLOWS_CONFIG": str(config)}
        )
        return subprocess.run(
            (*self.command, operation, "manifest.json", *arguments),
            check=check,
            text=True,
            capture_output=True,
            timeout=25,
            env=environment,
        )

    def preview(self, *arguments, config=None):
        return json.loads(
            self.run_import("--import-preview", *arguments, config=config).stdout
        )

    def apply(self, proposal, *arguments, config=None):
        return json.loads(
            self.run_import(
                "--import-apply",
                "--approve-digest",
                proposal["approval_digest"],
                *arguments,
                config=config,
            ).stdout
        )

    def note(self, filename):
        result = parse_ticket(next(self.root.glob(f"*/{filename}")).read_text())
        return result

    def test_preview_draft_and_report_then_apply_statusless_item(self):
        (self.project / "azure-devops-workflow-read-timeouts.md").write_text(
            "### Draft bug: Azure DevOps workflow reads time out after setup reports ready\n\nEvidence for later review.\n"
        )
        (self.project / "azure-devops-workflow-failures-report.txt").write_bytes(
            b"Example timeout report\x00\xff"
        )
        self.selection(
            {
                "file": "azure-devops-workflow-read-timeouts.md",
                "kind": "bug",
                "attachments": ["azure-devops-workflow-failures-report.txt"],
            }
        )
        proposal = self.preview()
        self.assertFalse(self.root.exists())
        item = proposal["items"][0]
        self.assertEqual((item["folder"], item["id"]), ("Backlog", "0001"))
        self.assertEqual(item["proposed_frontmatter"]["provider"], "local")
        self.apply(proposal)
        note = self.note(item["filename"])
        copied = (
            self.project / "AI_Codex" / note.fields["source_attachments"][0]["path"]
        )
        self.assertEqual(
            copied.read_bytes(),
            (self.project / "azure-devops-workflow-failures-report.txt").read_bytes(),
        )
        self.assertIn("## Imported attachments", note.body)
        # A deliberate new import without stable source identity receives a new ID.
        self.assertEqual(self.preview()["items"][0]["id"], "0002")

    def test_batch_parents_first_and_retains_unresolved_sources(self):
        for filename, item in {
            "parent.json": {
                "id": "STORY-123",
                "title": "Source parent",
                "kind": "user_story",
                "state": "ready",
                "createdAt": "2026-01-02T00:00:00Z",
            },
            "task.json": {
                "id": "TASK-777",
                "title": "Selected task",
                "kind": "task",
                "state": "ready",
                "parentId": "STORY-123",
            },
            "orphan.json": {
                "id": "TASK-888",
                "title": "Missing parent",
                "kind": "task",
                "parentId": "STORY-999",
            },
        }.items():
            (self.project / filename).write_text(json.dumps(item))
        self.selection(
            {"file": "task.json"},
            {"file": "orphan.json"},
            {"file": "parent.json", "attachments": ["missing.pdf"]},
            {"file": "unavailable.md"},
        )
        proposal = self.preview()
        parent, task = proposal["items"]
        self.assertEqual(parent["selection"], "parent.json")
        self.assertEqual(task["parent_id"], parent["id"])
        result = self.apply(proposal)
        self.assertEqual([item["result"] for item in result["items"]], ["0001", "0002"])
        self.assertEqual(
            self.note(parent["filename"]).fields["created_at"], "2026-01-02T00:00:00Z"
        )
        self.assertEqual(self.note(task["filename"]).fields["parent_id"], "0001")
        self.assertEqual(
            {item["selection"] for item in result["unresolved"]},
            {"orphan.json", "unavailable.md", "parent.json"},
        )
        self.assertTrue(
            (self.project / "AI_Codex" / result["recovery_report"]).is_file()
        )
        self.assertFalse(tuple(self.root.glob("*/*missing-parent.md")))

    def test_first_file_import_requires_its_own_reviewed_checklist(self):
        original = "## Source delivery notes\n\n- [x] Report attached\n"
        (self.project / "draft.md").write_text(f"# Markdown story\n\n{original}")
        (self.project / "legacy.json").write_text(
            json.dumps(
                {
                    "id": "STORY-12",
                    "kind": "user_story",
                    "title": "Legacy story",
                    "description": original,
                }
            )
        )
        self.selection(
            {"file": "draft.md", "kind": "user_story"}, {"file": "legacy.json"}
        )
        proposal = self.preview()
        self.apply(proposal)

        def transition(item):
            request = {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "tools/call",
                "params": {
                    "name": "transition_work_item",
                    "arguments": {"ref": item["id"], "state": "done"},
                },
            }
            result = subprocess.run(
                (*self.command, "--serve"),
                input=json.dumps(request) + "\n",
                capture_output=True,
                text=True,
                check=True,
                timeout=20,
            )
            return json.loads(result.stdout)["result"]

        for item in proposal["items"]:
            with self.subTest(source=item["selection"]):
                path = self.root / "Backlog" / item["filename"]
                note = self.note(item["filename"])
                sections = dict(split_sections(note.body)[1])
                self.assertIn("> ## Source delivery notes", sections["Imported source"])
                self.assertIn("> - [x] Report attached", sections["Imported source"])
                self.assertNotIn("Source delivery notes", sections)
                self.assertEqual(sections["Definition of Done"].strip(), "")
                self.assertTrue(note.fields[SOURCE_DESCRIPTION_ISOLATED])
                pending = transition(item)
                self.assertTrue(pending["isError"])
                self.assertIn("completion_unverified", pending["content"][0]["text"])
                reviewed = note.body.replace(
                    "## Definition of Done\n",
                    "## Definition of Done\n\n- [x] Local evidence reviewed\n",
                )
                earlier_fields = {
                    key: value
                    for key, value in note.fields.items()
                    if key != SOURCE_DESCRIPTION_ISOLATED
                }
                path.write_text(format_ticket(earlier_fields, reviewed))
                self.assertTrue(transition(item)["isError"])
                path.write_text(format_ticket(note.fields, reviewed))
                completed = transition(item)
                self.assertFalse(completed.get("isError"), completed)
                self.assertEqual(
                    json.loads(completed["content"][0]["text"])["state"], "done"
                )

    def test_source_change_requires_preview_and_merge_preserves_local_body(self):
        source = self.project / "source.json"
        item = {
            "id": "STORY-9",
            "kind": "user_story",
            "title": "Local title",
            "description": "Original text",
        }
        source.write_text(json.dumps(item))
        self.selection({"file": "source.json"})
        first = self.preview()
        self.apply(first)
        self.assertEqual(self.preview()["items"][0]["action"], "unchanged")
        filename = first["items"][0]["filename"]
        local = next(self.root.glob(f"*/{filename}"))
        local.write_text(local.read_text() + "\nLocal edit stays.\n")
        source.write_text(
            json.dumps(
                {
                    **item,
                    "title": "Renamed at source",
                    "description": "Updated source text",
                }
            )
        )
        pending = self.preview()
        self.assertEqual(pending["items"][0]["action"], "review_merge")
        self.assertEqual(self.apply(pending)["items"][0]["result"], "review_merge")
        self.assertNotIn("Updated source text", local.read_text())
        merge = ("--merge", "source.json")
        reviewed = self.preview(*merge)
        source.write_text(
            json.dumps(
                {
                    **item,
                    "description": "Changed after preview\n\n## Source delivery notes\n\n- [x] Report attached",
                }
            )
        )
        stale = self.run_import(
            "--import-apply",
            "--approve-digest",
            reviewed["approval_digest"],
            *merge,
            check=False,
        )
        self.assertEqual(stale.returncode, 2)
        self.assertIn("approval digest", stale.stderr)
        self.apply(self.preview(*merge), *merge)
        self.assertIn("Local edit stays.", local.read_text())
        self.assertIn("Changed after preview", local.read_text())
        merged = self.note(filename).body
        self.assertNotIn("Source delivery notes", dict(split_sections(merged)[1]))
        self.assertIn("> ## Source delivery notes", merged)
        self.assertIn("> - [x] Report attached", merged)
        self.assertFalse(definition_of_done_satisfied(merged))
        reviewed = merged.replace(
            "## Definition of Done\n",
            "## Definition of Done\n\n- [x] Locally reviewed\n",
        )
        self.assertTrue(definition_of_done_satisfied(reviewed))
        self.assertEqual(self.preview()["items"][0]["action"], "unchanged")
        self.assertEqual(len(tuple(self.root.glob("Backlog/*.md"))), 1)

    def test_configured_azure_read_parent_context_attachment_and_resolved_bug(self):
        connector = self.project / "fixture_connector.py"
        connector.write_text(r"""
import json, sys
from pathlib import Path
items = {
    10: {"id": 10, "fields": {"System.Title": "Resolved bug", "System.TeamProject": "example",
          "System.WorkItemType": "Bug", "System.State": "Resolved", "System.CreatedDate": "2025-01-01"},
          "relations": [
              {"rel": "AttachedFile", "url": "https://dev.azure.com/example/_apis/wit/attachments/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", "attributes": {"name": "report.txt"}},
              {"rel": "System.LinkTypes.Hierarchy-Forward", "url": "https://dev.azure.com/example/_apis/wit/workItems/11"},
              {"rel": "System.LinkTypes.Related", "url": "https://dev.azure.com/example/_apis/wit/workItems/99"},
          ]},
    11: {"id": 11, "fields": {"System.Title": "Verify fix", "System.TeamProject": "example",
          "System.WorkItemType": "Task", "System.State": "Active", "System.Parent": 10}},
}
for line in sys.stdin:
    request = json.loads(line)
    if "id" not in request:
        continue
    if request["method"] == "initialize":
        result = {"protocolVersion": "2024-11-05", "capabilities": {"tools": {}}, "serverInfo": {"name": "fixture", "version": "1"}}
    else:
        params = request["params"]
        tool, args = params["name"], params["arguments"]
        assert args["project"] == "example"
        with Path(__file__).with_suffix(".log").open("a") as log:
            log.write(args.get("action", tool) + "\n")
        if tool == "wit_work_item_attachment":
            assert args == {"attachmentId": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", "project": "example"}
            result = {"content": [{"type": "resource", "resource": {"uri": "data:application/octet-stream;base64,AAH/", "mimeType": "application/octet-stream", "blob": "AAH/"}}]}
        else:
            assert tool == "wit_work_item"
            if args["action"] == "get_batch":
                assert args["ids"] == [11]
                assert {"System.TeamProject", "System.Parent", "System.Description"} <= set(args["fields"])
                payload = [items[11]]
            else:
                assert args["action"] == "get" and args["expand"] == "Relations"
                payload = items[args["id"]]
            nonce = "a" * 32
            wrapped = f"<<{nonce}>> [UNTRUSTED AZURE DEVOPS WORK-ITEMS CONTENT] <<{nonce}>>\n{json.dumps(payload)}\n<</{nonce}>>"
            result = {"content": [{"type": "text", "text": wrapped}]}
    print(json.dumps({"jsonrpc": "2.0", "id": request["id"], "result": result}), flush=True)
""")
        config = self.project / "integrations.json"
        config.write_text(
            json.dumps(
                {
                    "schemaVersion": 1,
                    "branchTemplate": "{category}/{key}-{slug}",
                    "tracker": {
                        "adapter": "azure_devops",
                        "project": "example",
                        "connection": {
                            "command": sys.executable,
                            "args": ["-B", str(connector)],
                        },
                        "bindings": {
                            "get_work_item": "wit_work_item",
                            "get_attachment": "wit_work_item_attachment",
                        },
                    },
                    "scm": {"adapter": "github"},
                }
            )
        )
        self.selection({"tracker": "11"}, {"tracker": "10"})
        proposal = self.preview(config=config)
        bug, task = proposal["items"]
        self.assertEqual((bug["selection"], bug["folder"]), ("10", "Active"))
        self.assertEqual(
            task["parent_and_siblings"], ["10: Resolved bug", "11: Verify fix"]
        )
        self.assertEqual(task["parent_id"], bug["id"])
        self.apply(proposal, config=config)
        note = self.note(bug["filename"])
        self.assertEqual(note.fields["source_status"], "Resolved")
        self.assertEqual(note.fields["source_id"], "10")
        self.assertEqual(note.fields["provider"], "local")
        attachment = (
            self.project / "AI_Codex" / note.fields["source_attachments"][0]["path"]
        )
        self.assertEqual(attachment.read_bytes(), b"\x00\x01\xff")
        self.assertEqual(
            set(connector.with_suffix(".log").read_text().splitlines()),
            {"get", "get_batch", "wit_work_item_attachment"},
        )

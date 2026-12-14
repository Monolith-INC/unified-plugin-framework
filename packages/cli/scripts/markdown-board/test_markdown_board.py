"""Behavior checks through the store and the installed Codex Workflows wire contract."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

BOARD = Path(__file__).resolve().parent
RUNTIME = Path(os.environ["UPF_BOARD_WORKFLOW_RUNTIME"])
TOOLKIT = Path(os.environ["UPF_BOARD_TOOLKIT"])
sys.path.insert(0, str(RUNTIME))

from board_files import FileEdit, commit_edits, recover
from board_format import format_ticket, parse_ticket
from board_store import DEFAULT_LANES, MarkdownBoardStore, load_templates
from scripts.integrations.contracts import IntegrationError


class BoardTests(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory(dir=os.environ.get("UPF_BOARD_TEST_ROOT"))
        self.addCleanup(scratch.cleanup)
        self.project = Path(scratch.name)
        self.vault = self.project / "AI_Codex"
        self.root = self.vault / "Tickets"
        self.templates = load_templates(TOOLKIT)
        self.board = self.store()

    def store(self, **options):
        return MarkdownBoardStore(
            self.vault, self.root, DEFAULT_LANES, self.templates, **options
        )

    def create(self, title, kind="user_story", parent=None):
        with self.board.transaction():
            return self.board.create_work_item(kind, title, "Description", parent)

    def path(self, item):
        return self.vault / item.url

    def read_back(self, item_id):
        with self.board.transaction():
            return self.board.get_work_item(item_id)

    def test_creates_templated_tickets_and_preserves_legacy_json(self):
        legacy = self.root / "backlog"
        legacy.mkdir()
        json_record = legacy / "STORY-0001.json"
        original = '{"id":"STORY-0001","title":"Existing work"}'
        json_record.write_text(original)
        feature = self.create("Example feature", "feature")
        story = self.create("Run the board", parent=feature.id)
        task = self.create("Verify the board", "task", story.id)
        self.assertEqual((feature.id, story.id, task.id), ("0001", "0002", "0003"))
        self.assertEqual(story.parent_id, feature.id)
        self.assertEqual(self.path(story).name, "user-story-0002-run-the-board.md")
        for item in (feature, story):
            self.assertIn("## Definition of Done", self.path(item).read_text())
        self.assertNotIn("## Definition of Done", self.path(task).read_text())
        with self.assertRaisesRegex(IntegrationError, "requires"):
            self.create("Parentless task", "task")
        self.assertEqual(json_record.read_text(), original)

    def test_concurrent_processes_extend_sequence_and_never_reuse_ids(self):
        self.board.sequence.write_text("9998\n")
        command = self.command()

        def create_in_process(index):
            result = subprocess.run(
                command,
                input=self.request(
                    "create_work_item", kind="feature", title=f"Item {index}"
                ),
                text=True,
                check=True,
                capture_output=True,
                timeout=20,
            )
            return self.response(result.stdout)["id"]

        with ThreadPoolExecutor(max_workers=6) as workers:
            ids = tuple(workers.map(create_in_process, range(8)))
        self.assertEqual(sorted(map(int, ids)), list(range(9999, 10007)))
        last = self.read_back("10006")
        self.path(last).unlink()
        self.assertEqual(self.create("After archive").id, "10007")
        with self.board.transaction():
            listed = self.board.search_work_items("")["items"]
        self.assertEqual(
            [int(item["id"]) for item in listed], [*range(9999, 10006), 10007]
        )

    def test_manual_move_and_title_edit_repair_links_and_report_unverified_done(self):
        item = self.create("Original title")
        original = self.path(item)
        incoming = self.vault / "Specs.md"
        incoming.write_text(
            "[Story](Tickets/Backlog/user-story-0001-original-title.md#details)\n"
            "[[Tickets/Backlog/user-story-0001-original-title#details|Story]]\n"
            "`[example](Tickets/Backlog/user-story-0001-original-title.md)`\n"
        )
        manual = self.root / "Done" / original.name
        original.rename(manual)
        parsed = parse_ticket(manual.read_text())
        manual.write_text(
            format_ticket({**parsed.fields, "title": "Updated title"}, parsed.body)
        )
        reconciled = self.read_back(item.id)
        self.assertEqual(reconciled.state.value, "done")
        self.assertTrue(reconciled.provider_data["completion_pending"])
        self.assertEqual(self.path(reconciled).name, "user-story-0001-updated-title.md")
        self.assertIn(
            "Tickets/Done/user-story-0001-updated-title.md#details",
            incoming.read_text(),
        )
        self.assertIn(
            "[[Tickets/Done/user-story-0001-updated-title#details|Story]]",
            incoming.read_text(),
        )
        self.assertIn(
            "`[example](Tickets/Backlog/user-story-0001-original-title.md)`",
            incoming.read_text(),
        )
        self.assertTrue(
            parse_ticket(self.path(reconciled).read_text()).fields["completion_pending"]
        )

    def test_duplicate_reassignment_preserves_other_record_and_repairs_exact_links(
        self,
    ):
        item = self.create("Duplicate")
        original = self.path(item)
        copy = self.root / "Ready" / original.name
        shutil.copyfile(original, copy)
        links = self.vault / "Links.md"
        links.write_text(
            f"[[Tickets/Backlog/{original.stem}]]\n[[Tickets/Ready/{copy.stem}]]"
        )
        with self.assertRaisesRegex(IntegrationError, "Choose which record"):
            self.read_back(item.id)
        with self.board.transaction(reconcile=False):
            new_item = self.board.reassign_duplicate(copy)
        self.assertTrue(original.is_file())
        self.assertEqual(new_item.id, "0002")
        self.assertIn(f"[[Tickets/Backlog/{original.stem}]]", links.read_text())
        self.assertIn(
            f"[[Tickets/Ready/{self.path(new_item).stem}]]", links.read_text()
        )

    def test_preserves_ambiguous_wiki_link_and_exposes_discrepancy(self):
        item = self.create("Repeated name")
        other = self.vault / "Elsewhere"
        other.mkdir()
        (other / self.path(item).name).write_text("Separate note")
        link = self.vault / "Reference.md"
        link.write_text(f"[[{self.path(item).stem}]]")
        with self.board.transaction():
            transitioned = self.board.transition_work_item(item.id, "ready")
        self.assertEqual(link.read_text(), f"[[{self.path(item).stem}]]")
        self.assertTrue(transitioned.provider_data["link_repair_warnings"])

    def test_reshape_remaps_fields_and_keeps_unmapped_information(self):
        item = self.create("Template change")
        path = self.path(item)
        parsed = parse_ticket(path.read_text())
        path.write_text(
            format_ticket(
                {**parsed.fields, "customer_notes": "retain this"}, parsed.body
            )
        )
        template_dir = self.project / "team-templates"
        template_dir.mkdir()
        (template_dir / "canonical-user-story.md").write_text("## Team acceptance\n")
        adapted = load_templates(TOOLKIT, template_dir, {"id": "ticket_number"})
        with self.board.transaction(reconcile=False):
            self.board.reshape(adapted)
        reshaped = parse_ticket(path.read_text())
        self.assertEqual(reshaped.fields["ticket_number"], item.id)
        self.assertIn("## Team acceptance", reshaped.body)
        self.assertIn("## Definition of Done", reshaped.body)
        supporting = (
            reshaped.fields["supporting_note"].removeprefix("[[").removesuffix("]]")
        )
        self.assertIn("retain this", (self.vault / supporting).read_text())

    def test_replays_after_interruption_and_preserves_conflicting_destination(self):
        first = self.vault / "first.md"
        second = self.vault / "second.md"
        first.write_text("new")
        edits = (
            FileEdit("first.md", "old", "new"),
            FileEdit("second.md", None, "second"),
        )
        self.board.journal.write_text(json.dumps([edit.__dict__ for edit in edits]))
        self.assertEqual(
            recover(self.vault, self.board.journal), ("first.md", "second.md")
        )
        self.assertEqual(second.read_text(), "second")
        with self.assertRaisesRegex(IntegrationError, "changed"):
            commit_edits(
                self.vault,
                self.board.journal,
                (FileEdit("second.md", None, "collision"),),
            )
        self.assertEqual(second.read_text(), "second")

    def test_selecting_a_new_template_on_provider_start_reshapes_existing_tickets(self):
        self.board.activate_templates()
        item = self.create("Keep this ticket")
        custom = self.project / "custom"
        custom.mkdir()
        (custom / "canonical-user-story.md").write_text("## Project evidence\n")
        command = (
            *self.command(),
            "--templates",
            str(custom),
            "--field-aliases",
            '{"id":"local_id"}',
        )
        output = subprocess.run(
            command,
            input=self.request("get_work_item", ref=item.id),
            text=True,
            check=True,
            capture_output=True,
            timeout=20,
        )
        self.assertEqual(self.response(output.stdout)["id"], item.id)
        self.assertIn("## Project evidence", self.path(item).read_text())
        self.assertEqual(
            parse_ticket(self.path(item).read_text()).fields["local_id"], item.id
        )
        with self.assertRaisesRegex(IntegrationError, "currently selected templates"):
            self.read_back(item.id)

    def test_completion_requires_an_injected_verifier(self):
        item = self.create("Verify completion")
        with (
            self.board.transaction(),
            self.assertRaisesRegex(IntegrationError, "Definition of Done"),
        ):
            self.board.transition_work_item(item.id, "done")
        verified_board = self.store(
            verify_completion=lambda note: note.record["id"] == item.id
        )
        with verified_board.transaction():
            finished = verified_board.transition_work_item(item.id, "done")
        self.assertEqual(finished.state.value, "done")
        self.assertFalse(finished.provider_data["completion_pending"])

    def test_provider_verifies_only_the_local_definition_of_done(self):
        item = self.create("Verify through the configured provider")
        request = self.request("transition_work_item", ref=item.id, state="done")

        def transition(body):
            path = self.path(item)
            ticket = parse_ticket(path.read_text())
            path.write_text(format_ticket(ticket.fields, body))
            result = subprocess.run(
                self.command(),
                input=request + "\n",
                capture_output=True,
                text=True,
                check=True,
                timeout=20,
            )
            return result.stdout

        for body in (
            "## Definition of Done\n",
            "## Definition of Done\n\n- [x] Review\n- [ ] Verify\n",
            "## Definition of Done\n\n```text\n- [x] Example\n```\n",
            "## Definition of Done\n\n    - [x] Example\n",
            "## Definition of Done\n\n<!--\n- [x] Hidden\n-->\n",
            "## Acceptance Criteria\n\n- [x] Verify\n",
            (
                "## Definition of Done\n\n- [x] Previous review\n\n"
                "## Imported source update\n\n**Source title:** Older import\n\n"
                "Older source text\n"
            ),
            (
                "<!-- markdown-board:source-description -->\n"
                "## Definition of Done\n\n- [x] Provider content\n"
                "<!-- /markdown-board:source-description -->\n"
            ),
        ):
            with self.subTest(body=body):
                result = transition(body)
                self.assertTrue(json.loads(result)["result"]["isError"])
                self.assertIn("completion_unverified", result)
        completed = self.response(
            transition(
                "## Definition of Done\n\n- [x] Review accepted\n- [X] Evidence verified\n"
            )
        )
        self.assertEqual(completed["state"], "done")
        self.assertFalse(completed["provider_data"]["completion_pending"])

    def test_normal_provider_connection_reads_back_parent_and_workflow_artifact(self):
        requests = "\n".join(
            (
                self.request(
                    "create_work_item", kind="feature", title="Feature over MCP"
                ),
                self.request(
                    "create_work_item",
                    kind="user_story",
                    title="Story over MCP",
                    parentRef="0001",
                ),
                self.request(
                    "publish_artifact",
                    ref="0002",
                    kind="decision",
                    title="Decision",
                    content="Evidence",
                    revision="1",
                ),
                self.request("get_work_item", ref="0002"),
            )
        )
        process = subprocess.run(
            self.command(),
            input=requests,
            text=True,
            check=True,
            capture_output=True,
            timeout=20,
        )
        feature, story, artifact, readback = tuple(
            map(self.response, process.stdout.splitlines())
        )
        self.assertEqual(story["parentId"], feature["id"])
        self.assertTrue(artifact["id"].startswith("artifacts/0002/"))
        self.assertEqual(readback, story)

    def test_installed_workflow_gateway_can_use_the_markdown_provider(self):
        config = self.project / "integrations.json"
        config.write_text(
            json.dumps(
                {
                    "schemaVersion": 1,
                    "branchTemplate": "{category}/{key}-{slug}",
                    "tracker": {
                        "adapter": "local_tracker",
                        "root": "AI_Codex/Tickets",
                        "connection": {
                            "command": sys.executable,
                            "args": self.command()[1:],
                        },
                        "bindings": {
                            name: name
                            for name in (
                                "create_work_item",
                                "get_work_item",
                                "list_children",
                            )
                        },
                    },
                    "scm": {"adapter": "github"},
                }
            )
        )
        requests = "\n".join(
            (
                self.request(
                    "tracker_create_work_item", kind="feature", title="Gateway feature"
                ),
                self.request(
                    "tracker_create_work_item",
                    kind="user_story",
                    title="Gateway story",
                    parentRef="0001",
                ),
                self.request("tracker_list_children", ref="0001"),
            )
        )
        gateway = RUNTIME / "scripts/integrations/run_gateway.py"
        result = subprocess.run(
            (sys.executable, "-B", str(gateway)),
            input=requests,
            text=True,
            check=True,
            capture_output=True,
            timeout=25,
            cwd=self.project,
            env={
                **os.environ,
                "CODEX_WORKFLOWS_CONFIG": str(config),
                "CODEX_PROJECT_ROOT": str(self.project),
            },
        )
        feature, story, children = tuple(map(self.response, result.stdout.splitlines()))
        self.assertEqual(story["parent_id"], feature["id"])
        self.assertEqual([child["id"] for child in children], [story["id"]])
        self.assertTrue((self.vault / story["url"]).is_file())

    def command(self):
        return (
            sys.executable,
            "-B",
            str(BOARD / "run-markdown-board.py"),
            "--project-root",
            str(self.project),
            "--workflow-runtime",
            str(RUNTIME),
            "--toolkit-root",
            str(TOOLKIT),
            "--serve",
        )

    @staticmethod
    def request(tool_name, **parameters):
        return json.dumps(
            {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "tools/call",
                "params": {"name": tool_name, "arguments": parameters},
            }
        )

    @staticmethod
    def response(line):
        reply = json.loads(line)["result"]
        assert not reply.get("isError"), reply
        return json.loads(reply["content"][0]["text"])


if __name__ == "__main__":
    unittest.main()

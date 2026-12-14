"""Tests for synchronization at the board, gateway, and connector boundaries."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

from board_format import format_ticket, linked_description, with_linked_description
from board_import import apply_import, preview_import
from board_store import DEFAULT_LANES, MarkdownBoardStore, load_templates
from board_sync import read_note, synchronize
from import_sources import make_item
from scripts.integrations.contracts import (
    IntegrationError,
    LogicalState,
    WorkItem,
    WorkItemKind,
)
from scripts.integrations.mcp_client import _integration_error_from_content
from sync_batch import apply_formatting_batch, formatting_batch
from sync_connector import RemoteItem, SyncConnector
from sync_rules import Projection
from test_markdown_board import BOARD, RUNTIME, TOOLKIT


class FixtureConnector:
    provider = "azure_devops"
    scope = "fixture"
    project = "fixture"

    def __init__(self):
        self.adapter = SimpleNamespace(bindings={"list_children": "children"})
        self.items = {}
        self.tasks = ()
        self.writes = []
        self.failure = None
        self.lose_response = False
        self.fail_before_write = False
        self.can_write = frozenset(("title", "description", "state"))

    def add(
        self,
        ref,
        *,
        title="Source story",
        description="Source description",
        state="backlog",
    ):
        item = WorkItem(ref, ref, title, WorkItemKind.USER_STORY, LogicalState.BACKLOG)
        self.items[ref] = RemoteItem(Projection(title, description, state), 1, item)

    def edit(self, ref, **fields):
        before = self.items[ref]
        self.items[ref] = replace(
            before,
            revision=before.revision + 1,
            projection=replace(before.projection, **fields),
        )

    def matches(self, identity):
        return identity is not None and (identity.provider, identity.scope) == (
            self.provider,
            self.scope,
        )

    def read(self, ref):
        if self.failure is not None:
            raise IntegrationError(self.failure, "Simulated source failure")
        return self.items[ref]

    def children(self, ref):
        return self.tasks

    def writable(self, remote):
        return self.can_write

    def supports_state(self, state):
        return True

    def write(self, ref, remote, fields):
        if self.fail_before_write:
            raise IntegrationError(
                "provider_timeout",
                "The connector was unavailable before sending the update.",
            )
        if remote.revision != self.items[ref].revision:
            raise IntegrationError(
                "revision_conflict", "A concurrent edit changed the revision."
            )
        self.writes.append((ref, fields))
        self.edit(ref, **fields)
        if self.lose_response:
            raise IntegrationError("provider_timeout", "The response was lost.")


class SynchronizationTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(
            dir=os.environ.get("UPF_BOARD_TEST_ROOT")
        )
        self.addCleanup(temporary.cleanup)
        self.project = Path(temporary.name)
        self.vault = self.project / "AI_Codex"
        self.root = self.vault / "Tickets"
        self.templates = load_templates(TOOLKIT)
        self.board = self.make_board()
        self.connector = FixtureConnector()

    def make_board(self, **options):
        return MarkdownBoardStore(
            self.vault, self.root, DEFAULT_LANES, self.templates, **options
        )

    def link(self, ref="10", *, provider="azure_devops"):
        self.connector.add(ref)
        source = make_item(
            ref,
            {
                "id": ref,
                "title": "Source story",
                "kind": "user_story",
                "description": "Source description",
                "status": "backlog",
            },
            provider=provider,
            scope="fixture",
            parent=None,
        )
        with self.board.transaction():
            result = apply_import(
                self.board, preview_import(self.board, (source,), (), frozenset())
            )
        return result["items"][0]["result"]

    def edit_local(self, local_id, *, description=None, title=None):
        note = read_note(self.board, local_id)
        fields = {
            **note.ticket.fields,
            "local_only": "keep this locally",
            **({"title": title} if title is not None else {}),
        }
        body = note.ticket.body.rstrip() + "\n\n## Private notes\n\nInternal only.\n"
        if description is not None:
            body = with_linked_description(body, description)
        note.path.write_text(format_ticket(fields, body))

    def sync(self, local_id, **resolutions):
        with self.board.transaction():
            return synchronize(self.board, local_id, self.connector, resolutions)

    def test_edits_flow_both_ways_without_exporting_local_fields_or_notes(self):
        local_id = self.link()
        self.edit_local(local_id, title="Title edited locally")
        self.connector.edit("10", description="Source edited the description")
        self.assertEqual(self.sync(local_id).phase, "linked")
        note = read_note(self.board, local_id)
        self.assertEqual(note.path.name, "user-story-0001-title-edited-locally.md")
        self.assertEqual(
            linked_description(note.ticket.body), "Source edited the description"
        )
        self.assertIn("Internal only.", note.ticket.body)
        self.assertEqual(note.ticket.fields["local_only"], "keep this locally")
        self.assertEqual(
            self.connector.writes, [("10", {"title": "Title edited locally"})]
        )

    def test_offline_edit_is_preserved_and_lost_reply_is_reconciled_without_replay(
        self,
    ):
        local_id = self.link()
        self.edit_local(local_id, description="Edit made offline")
        self.connector.failure = "provider_timeout"
        outcome = self.sync(local_id)
        self.assertEqual(
            (outcome.phase, outcome.pending), ("offline", ("description",))
        )
        self.assertEqual(
            linked_description(read_note(self.board, local_id).ticket.body),
            "Edit made offline",
        )
        self.connector.failure = None
        self.connector.lose_response = True
        self.assertEqual(self.sync(local_id).phase, "write_unconfirmed")
        self.assertIn(
            "write_intent", read_note(self.board, local_id).ticket.fields["sync"]
        )
        self.assertEqual(self.sync(local_id).phase, "linked")
        self.assertEqual(
            self.connector.writes, [("10", {"description": "Edit made offline"})]
        )

    def test_competing_edits_require_an_explicit_choice(self):
        local_id = self.link()
        self.edit_local(local_id, description="Local version")
        self.connector.edit("10", description="Remote version")
        self.assertEqual(self.sync(local_id).phase, "conflict")
        self.assertEqual(self.connector.writes, [])
        conflicts = read_note(self.board, local_id).ticket.fields["sync"]["conflicts"]
        self.assertEqual(
            (conflicts[0]["local"], conflicts[0]["remote"]),
            ("Local version", "Remote version"),
        )
        self.assertEqual(self.sync(local_id, description="source").phase, "linked")
        self.assertEqual(
            linked_description(read_note(self.board, local_id).ticket.body),
            "Remote version",
        )

    def test_saved_write_is_not_replayed_over_a_newer_source_edit(self):
        local_id = self.link()
        self.edit_local(local_id, description="Local version")
        self.connector.fail_before_write = True
        self.assertEqual(self.sync(local_id).phase, "write_unconfirmed")
        self.connector.fail_before_write = False
        self.connector.edit("10", description="Concurrent provider edit")
        self.assertEqual(self.sync(local_id).phase, "conflict")
        self.assertEqual(self.connector.writes, [])
        self.assertEqual(
            linked_description(read_note(self.board, local_id).ticket.body),
            "Local version",
        )

    def test_unhandled_source_fields_and_missing_sources_preserve_local_state(self):
        local_id = self.link()
        self.edit_local(local_id, title="Keep the local title")
        self.connector.can_write = frozenset()
        self.assertEqual(self.sync(local_id).phase, "pending")
        for failure, phase in (
            ("not_found", "source_unavailable"),
            ("forbidden", "access_lost"),
            ("confirmed_deleted", "source_deleted"),
        ):
            with self.subTest(failure=failure):
                self.connector.failure = failure
                self.assertEqual(self.sync(local_id).phase, phase)
                self.assertTrue(read_note(self.board, local_id).path.is_file())
        self.assertEqual(self.connector.writes, [])

    def test_native_azure_read_errors_preserve_the_local_ticket_and_queue(self):
        local_id = self.link()
        self.edit_local(local_id, title="Keep this queued")
        connector = SyncConnector(
            {
                "adapter": "azure_devops",
                "project": "fixture",
                "connection": {"command": sys.executable},
                "bindings": {
                    "get_work_item": "wit_work_item",
                    "update_work_item": "wit_work_item_write",
                },
                "sync": {"write_mode": "azure-json-patch", "fields": ["title"]},
            },
            "fixture",
        )
        call = Mock()
        connector.adapter.client = SimpleNamespace(call=call)
        cases = (
            ("HTTP 401 Unauthorized", "access_lost"),
            ("[HTTP 403 Forbidden]", "access_lost"),
            ("Failed request: (403)", "access_lost"),
            ("VS30063: You are not authorized to access the project.", "access_lost"),
            ("HTTP 404 Not Found", "source_unavailable"),
            ("TF401232: Work item unavailable or inaccessible.", "source_unavailable"),
            ("HTTP 410 Gone", "source_read_failed"),
            ("Unexpected response from Azure", "source_read_failed"),
        )
        nonce = "a" * 32
        for reason, phase in cases:
            with self.subTest(reason=reason):
                message = f"Error retrieving work item: {reason}"
                payload = f"<<{nonce}>> [UNTRUSTED WORK ITEM] <<{nonce}>>\n{message}\n<</{nonce}>>"
                call.side_effect = _integration_error_from_content(
                    [{"type": "text", "text": payload}]
                )
                with self.board.transaction():
                    outcome = synchronize(self.board, local_id, connector)
                self.assertEqual((outcome.phase, outcome.pending), (phase, ("title",)))
                self.assertTrue(read_note(self.board, local_id).path.is_file())
        call.side_effect = None
        call.return_value = (
            f"<<{nonce}>> [UNTRUSTED WORK ITEM] <<{nonce}>>\nnull\n<</{nonce}>>"
        )
        with self.board.transaction():
            outcome = synchronize(self.board, local_id, connector)
        self.assertEqual(
            (outcome.phase, outcome.pending), ("source_unavailable", ("title",))
        )
        self.assertTrue(read_note(self.board, local_id).path.is_file())
        self.assertEqual(
            [entry.args[0] for entry in call.call_args_list],
            ["wit_work_item"] * (len(cases) + 1),
        )

    def test_discovers_stable_tasks_and_keeps_unidentified_task_for_recovery(self):
        local_id = self.link()
        self.connector.tasks = (
            WorkItem(
                "11",
                "11",
                "New source Task",
                WorkItemKind.TASK,
                LogicalState.READY,
                parent_id="10",
            ),
            WorkItem(
                "",
                "",
                "Task without ID",
                WorkItemKind.TASK,
                LogicalState.BACKLOG,
                description="Preserved context",
                parent_id="10",
            ),
        )
        self.assertEqual(self.sync(local_id).phase, "pending")
        self.assertEqual(self.sync(local_id).phase, "pending")
        children = self.board.list_children(local_id)
        self.assertEqual(
            [(child.id, child.title) for child in children],
            [("0002", "New source Task")],
        )
        issues = read_note(self.board, local_id).ticket.fields["sync"]["task_issues"]
        self.assertIn("Preserved context", issues[0])

    def complete_checklist(self, local_id):
        note = read_note(self.board, local_id)
        body = note.ticket.body.replace(
            "## Definition of Done\n",
            "## Definition of Done\n\n- [x] Required evidence reviewed\n",
        )
        note.path.write_text(format_ticket(note.ticket.fields, body))

    def test_done_requires_the_ticket_checklist_in_both_directions(self):
        incoming = self.link()
        self.connector.edit("10", state="done")
        self.assertEqual(self.sync(incoming).pending, ("state",))
        self.assertEqual(self.board.get_work_item(incoming).state.value, "backlog")
        outgoing = self.link("20")
        current = read_note(self.board, outgoing)
        current.path.rename(self.root / "Done" / current.path.name)
        self.assertEqual(self.sync(outgoing).pending, ("state",))
        self.assertTrue(
            read_note(self.board, outgoing).ticket.fields["completion_pending"]
        )
        self.assertEqual(self.connector.writes, [])
        self.complete_checklist(incoming)
        self.complete_checklist(outgoing)
        self.assertEqual(self.sync(incoming).phase, "linked")
        self.assertEqual(self.sync(outgoing).phase, "linked")
        self.assertEqual(self.board.get_work_item(incoming).state.value, "done")
        self.assertEqual(self.connector.writes, [("20", {"state": "done"})])

    def test_retry_checks_that_completion_is_still_verified(self):
        local_id = self.link()
        self.complete_checklist(local_id)
        with self.board.transaction():
            self.board.transition_work_item(local_id, "done")
        self.connector.fail_before_write = True
        self.assertEqual(self.sync(local_id).phase, "write_unconfirmed")
        note = read_note(self.board, local_id)
        body = note.ticket.body.replace(
            "- [x] Required evidence reviewed", "- [ ] Required evidence reviewed"
        )
        note.path.write_text(format_ticket(note.ticket.fields, body))
        self.connector.fail_before_write = False
        self.assertEqual(self.sync(local_id).pending, ("state",))
        self.assertEqual(self.connector.writes, [])
        self.assertTrue(
            read_note(self.board, local_id).ticket.fields["completion_pending"]
        )

    def test_formatting_changes_wait_for_one_review_of_the_entire_batch(self):
        self.board.activate_templates()
        ids = (self.link("10"), self.link("20"))
        for local_id in ids:
            self.edit_local(local_id)
        custom = self.project / "team-template"
        custom.mkdir()
        (custom / "canonical-user-story.md").write_text("## Team format\n")
        self.templates = load_templates(TOOLKIT, custom)
        self.board = self.make_board()
        self.board.activate_templates()
        for local_id in ids:
            self.assertEqual(self.sync(local_id).phase, "linked")
        self.assertEqual(self.connector.writes, [])
        report, _ = formatting_batch(self.board, self.connector)
        self.assertEqual([item["id"] for item in report["items"]], list(ids))
        with (
            self.board.transaction(),
            self.assertRaisesRegex(IntegrationError, "Review"),
        ):
            apply_formatting_batch(self.board, self.connector, "incorrect")
        with self.board.transaction():
            result = apply_formatting_batch(
                self.board, self.connector, report["approval_digest"]
            )
        self.assertEqual(len(result["items"]), 2)
        for source_id, patch in self.connector.writes:
            self.assertIn("## Team format", patch["description"])
            self.assertNotIn("Internal only.", patch["description"])
            self.assertEqual(
                self.connector.items[source_id].projection.description,
                patch["description"],
            )
        self.assertFalse(formatting_batch(self.board, self.connector)[0]["items"])
        self.assertEqual(
            linked_description(read_note(self.board, ids[0]).ticket.body),
            "Source description",
        )

    def test_linear_refreshes_and_queues_edits_even_with_a_write_binding(self):
        local_id = self.link("LIN-10", provider="linear")
        self.edit_local(local_id, title="Local title")
        connector = SyncConnector(
            {
                "adapter": "linear",
                "connection": {"command": sys.executable},
                "bindings": {
                    "get_work_item": "get_issue",
                    "update_work_item_if_revision": "unexpected_write",
                },
                "sync": {"write_mode": "compare-and-set", "fields": ["title"]},
            },
            "fixture",
        )
        call = Mock(
            return_value={
                "id": "LIN-10",
                "title": "Source story",
                "description": "Changed in Linear",
                "status": "backlog",
                "revision": 2,
            }
        )
        connector.adapter.client = SimpleNamespace(call=call)
        with self.board.transaction():
            result = synchronize(self.board, local_id, connector)
        note = read_note(self.board, local_id)
        self.assertEqual(result.pending, ("title",))
        self.assertEqual(note.ticket.fields["title"], "Local title")
        self.assertEqual(linked_description(note.ticket.body), "Changed in Linear")
        call.assert_called_once_with("get_issue", {"id": "LIN-10"})

    def test_provider_get_discovers_native_children_and_uses_azure_revision_test(self):
        local_id = self.link()
        self.edit_local(local_id, title="Sent through configured gateway")
        remote = self.project / "remote.json"
        remote.write_text(
            json.dumps(
                {
                    "id": 10,
                    "rev": 1,
                    "relations": [
                        {
                            "rel": "System.LinkTypes.Hierarchy-Forward",
                            "url": "https://dev.azure.com/example/_apis/wit/workItems/11",
                        },
                    ],
                    "fields": {
                        "System.TeamProject": "fixture",
                        "System.Title": "Source story",
                        "System.Description": "Source description",
                        "System.State": "New",
                        "System.WorkItemType": "User Story",
                    },
                }
            )
        )
        server = self.project / "sync_fixture_connector.py"
        server.write_text(r"""
import json, sys
from pathlib import Path
path = Path(sys.argv[1])
for line in sys.stdin:
    request = json.loads(line)
    if "id" not in request:
        continue
    if request["method"] == "initialize":
        result = {"protocolVersion": "2024-11-05", "capabilities": {"tools": {}}, "serverInfo": {"name": "sync-fixture", "version": "1"}}
    else:
        call = request["params"]
        item = json.loads(path.read_text())
        if call["name"] == "wit_work_item_write":
            args = call["arguments"]
            revision, *updates = args["updates"]
            assert args["action"] == "update"
            assert args["project"] == "fixture" and args["id"] == 10
            assert revision == {"op": "test", "path": "/rev", "value": item["rev"]}
            assert all(update["op"] == "add" for update in updates)
            for update in updates:
                item["fields"][update["path"].split("/")[-1]] = update["value"]
            item["rev"] += 1
            path.write_text(json.dumps(item))
        elif call["arguments"]["action"] == "get_batch":
            assert call["name"] == "wit_work_item"
            args = call["arguments"]
            assert args["project"] == "fixture" and args["ids"] == [11]
            item = [{"id": 11, "fields": {
                "System.TeamProject": "fixture", "System.Parent": 10,
                "System.WorkItemType": "Task", "System.Title": "Azure child", "System.State": "New",
            }}]
        else:
            assert call["name"] == "wit_work_item"
            assert call["arguments"] == {"action": "get", "id": 10, "project": "fixture", "expand": "Relations"}
        marker = "a" * 32
        payload = f"<<{marker}>> [UNTRUSTED WORK ITEM] <<{marker}>>\n{json.dumps(item)}\n<</{marker}>>"
        result = {"content": [{"type": "text", "text": payload}]}
    print(json.dumps({"jsonrpc": "2.0", "id": request["id"], "result": result}), flush=True)
""")
        config = self.project / "sync.json"
        config.write_text(
            json.dumps(
                {
                    "tracker": {
                        "adapter": "azure_devops",
                        "project": "fixture",
                        "connection": {
                            "command": sys.executable,
                            "args": ["-B", str(server), str(remote)],
                        },
                        "bindings": {
                            "get_work_item": "wit_work_item",
                            "update_work_item": "wit_work_item_write",
                        },
                        "sync": {"write_mode": "azure-json-patch", "fields": ["title"]},
                    }
                }
            )
        )
        command = (
            sys.executable,
            "-B",
            str(BOARD / "run-markdown-board.py"),
            "--project-root",
            str(self.project),
            "--workflow-runtime",
            str(RUNTIME),
            "--toolkit-root",
            str(TOOLKIT),
            "--sync-config",
            "sync.json",
            "--sync-scope",
            "fixture",
            "--serve",
        )
        gateway_config = self.project / "gateway.json"
        gateway_config.write_text(
            json.dumps(
                {
                    "schemaVersion": 1,
                    "branchTemplate": "{category}/{key}-{slug}",
                    "tracker": {
                        "adapter": "local_tracker",
                        "root": "AI_Codex/Tickets",
                        "connection": {"command": command[0], "args": command[1:]},
                        "bindings": {"get_work_item": "get_work_item"},
                    },
                    "scm": {"adapter": "github"},
                }
            )
        )
        message = json.dumps(
            {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "tools/call",
                "params": {
                    "name": "tracker_get_work_item",
                    "arguments": {"ref": local_id},
                },
            }
        )
        result = subprocess.run(
            (
                sys.executable,
                "-B",
                str(RUNTIME / "scripts/integrations/run_gateway.py"),
            ),
            input=message,
            text=True,
            check=True,
            capture_output=True,
            timeout=25,
            env={
                **os.environ,
                "CODEX_PROJECT_ROOT": str(self.project),
                "CODEX_WORKFLOWS_CONFIG": str(gateway_config),
            },
        )
        payload = json.loads(result.stdout)["result"]
        self.assertFalse(payload.get("isError"), payload)
        item = json.loads(payload["content"][0]["text"])
        self.assertEqual(
            item["provider_data"]["provider_data"]["sync"]["phase"], "linked"
        )
        self.assertEqual(
            json.loads(remote.read_text())["fields"]["System.Title"],
            "Sent through configured gateway",
        )
        children = self.board.list_children(local_id)
        self.assertEqual(
            [(child.title, child.parent_id) for child in children],
            [("Azure child", local_id)],
        )

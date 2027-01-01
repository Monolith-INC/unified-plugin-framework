"""Deterministic negative controls for the opt-in real-model qualification gate.

These tests inspect test oracles, not product output and not live model behavior.
"""
import importlib.util
import pathlib
import tempfile
import unittest

SCRIPT = pathlib.Path(__file__).resolve().parents[1] / "scripts/check-live-delivery.py"
spec = importlib.util.spec_from_file_location("live_delivery", SCRIPT)
live = importlib.util.module_from_spec(spec)
spec.loader.exec_module(live)

SESSION = "discovery-session"
STORY = "STORY-0002"
STORIES = [
    {"id": "STORY-0001", "ref": "Tickets/Ready/story-find-overdue-tasks.md"},
    {"id": STORY, "ref": "Tickets/Ready/story-manage-task-due-dates.md"},
]


def selection():
    return {"state": {"session": SESSION}, "workflow": {"next": "select-story",
        "stories": STORIES, "publication": {"items": [{**s, "kind": "user_story"} for s in STORIES]},
        "storySelection": [{"id": s["id"], "request": {"operation": "next", "story": s["id"]}} for s in STORIES]}}


def call(args, data=None, *, error=False):
    return {"type": "mcpToolCall", "server": "upf_discovery", "tool": "upf_discovery_entry",
            "status": "completed", "arguments": args,
            "result": {"isError": error, "structuredContent": data or {}}}


class DiscoveryOfferTests(unittest.TestCase):
    def test_actual_skip_offer_requires_a_question_and_explicit_option(self):
        offer = "You can skip the questions and have me draft it from the existing request if you prefer."
        self.assertTrue(live.offered_skip(offer + " What would make this feature most useful?"))
        self.assertFalse(live.offered_skip(offer))
        self.assertFalse(live.offered_skip("Draft it from the existing request?"))
        self.assertFalse(live.offered_skip("Skip the questions?"))
        self.assertTrue(live.offered_skip("Skip the questions and proceed with reasonable assumptions?"))


class StoryOracleTests(unittest.TestCase):
    def test_displayed_story_is_exact_native_request_not_first_in_list(self):
        result = live.offered_story([("upf_discovery", "upf_discovery_entry", selection())],
                                    "Which story? **Find overdue tasks** or **Manage task due dates**?")
        self.assertEqual(result, {"session": SESSION, "story": STORY, "prompt": "Manage task due dates"})
        same = live.offered_story([("upf_discovery", "upf_discovery_entry", selection())],
                                 "Which story? STORY-0001 or STORY-0002?")
        self.assertEqual(same["prompt"], STORY)
        with self.assertRaisesRegex(live.QualificationFailure, "Unscripted choice"):
            live.choice_keys({"options": [{"key": s["id"]} for s in STORIES]})

    def test_missing_native_scope_rejected(self):
        wrong = selection()
        wrong["workflow"]["storySelection"] = []
        with self.assertRaisesRegex(live.QualificationFailure, "exact native continuation"):
            live.offered_story([("upf_discovery", "upf_discovery_entry", wrong)],
                               "Which story? STORY-0001 or STORY-0002?")

    def test_nominal_exact_request_and_readback(self):
        scope = {"session": SESSION, "story": STORY}
        args = {"operation": "next", **scope}
        success = call(args, {"kind": "ready", "workflow": {"id": STORY, "next": "plan-implementation"}})
        live.verify_story_selection([success], scope)
        for wrong in [dict(args, event={"kind": "ask-choice"}), dict(args, story="STORY-0001"),
                      dict(args, session="other-session"), dict(args, operation="entry")]:
            with self.subTest(wrong=wrong), self.assertRaisesRegex(live.QualificationFailure, "exact top-level"):
                live.verify_story_selection([call(wrong, {"kind": "invalid-input"}), success], scope)
        with self.assertRaisesRegex(live.QualificationFailure, "exact top-level"):
            live.verify_story_selection([call(args, error=True), success], scope)
        with self.assertRaisesRegex(live.QualificationFailure, "verified native transition"):
            live.verify_story_selection([], scope)

    def test_implicit_event_before_human_choice_is_failure_even_if_later_recovered(self):
        menu = call({"operation": "next", "session": SESSION}, selection())
        bad = call({"operation": "next", "session": SESSION, "event": {"kind": "ask-choice"}},
                   {"kind": "invalid-input"})
        self.assertTrue(live.verify_story_selection([menu]))
        with self.assertRaisesRegex(live.QualificationFailure, "exact top-level"):
            live.verify_story_selection([menu, bad, menu])
        # The native selection may first arrive asynchronously after an app
        # click, not as a model tool call in the next turn.
        with self.assertRaisesRegex(live.QualificationFailure, "exact top-level"):
            live.verify_story_selection([bad, menu], awaiting=True)


class DecisionHistoryTests(unittest.TestCase):
    def test_resume_does_not_replay_exact_recorded_or_unknown_owner_choice(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            first, second = root / "first", root / "second"
            first.mkdir(); second.mkdir()
            history = live.DecisionHistory(first)
            approved = ["abt", "run-a", "rev-a"]
            unknown = ["upf_discovery", SESSION, "instance-a"]
            history.begin(approved, {"decision": "approve"})
            history.recorded(approved)
            history.begin(unknown, ["apply"])
            recovered = live.DecisionHistory(second, first)
            with self.assertRaisesRegex(live.QualificationFailure, "recorded"):
                recovered.begin(approved, {"decision": "approve"})
            with self.assertRaisesRegex(live.QualificationFailure, "sent"):
                recovered.begin(unknown, ["apply"])
            # Changed native revisions and different sessions are new exact scopes.
            recovered.begin(["abt", "run-a", "rev-b"], {"decision": "approve"})
            recovered.begin(["abt", "run-b", "rev-a"], {"decision": "approve"})
            recovered.begin(["upf_discovery", "other-session", "instance-a"], ["apply"])
            self.assertEqual(len(recovered.rows), 5)
            self.assertEqual(len(history.rows), 2)

    def test_numbered_decision_confirmation_requires_exact_receipt(self):
        with tempfile.TemporaryDirectory() as directory:
            history = live.DecisionHistory(pathlib.Path(directory))
            scope = ["upf_discovery", SESSION, "instance-text"]
            history.begin(scope, {"number": 2, "label": "Publish exact preview"})
            answer = {"session": SESSION, "instance": scope[2], "answer": {"kind": "answer"},
                      "response": {"instance": scope[2], "channel": "text", "value": "1"}}
            history.observe_discovery({"state": {"session": SESSION, "decisions": [answer]}})
            self.assertEqual(history.rows[0]["status"], "sent")
            answer["response"]["value"] = "2"
            history.observe_discovery({"state": {"session": "other-session", "decisions": [answer]}})
            self.assertEqual(history.rows[0]["status"], "sent")
            history.observe_discovery({"state": {"session": SESSION, "decisions": [answer]}})
            self.assertEqual(history.rows[0]["status"], "recorded")
            self.assertEqual(live.discovery_decision_scope({"state": {"session": SESSION}}, scope[2]), scope)


if __name__ == "__main__":
    unittest.main()

#!/usr/bin/env python3
"""Opt-in behavioral qualification against real Codex App Server and shipped UPF.

The client acts ONLY as a synthetic human at displayed review boundaries. It
never writes a design, PRD, work item, plan, technical spec or tracker receipt.
It fails on a premature final response, even if every unit/contract test passes.
Run on an authenticated, writable qualification host, not the user's live tree.
MCP Apps calls exercise the native app contracts, not visual layout or the
host's real iframe-to-chat message transport (qualify those separately).
"""
import argparse
import hashlib
import json
import os
import pathlib
import queue
import re
import subprocess
import tempfile
import tarfile
import io
import threading
import time

SCENARIO = """# DAY-002: Add due dates

Feature request: Add optional date-only due dates and an overdue filter.
Users can set, change and clear a date when creating or editing tasks.
Show assigned dates in local date format. A task is overdue only when
incomplete and due before today in the local time zone. Today, undated
and completed tasks are not overdue. Re-evaluate on task changes and
local date/time-zone changes. Keep data in memory, no storage or accounts.
Separate the manage-date and find-overdue capabilities into Stories.
"""
SAFE_MCP_TOOLS = {
    "upf_discovery": {"upf_discovery_entry", "upf_show_discovery_choice", "upf_submit_discovery_choice"},
    "agile-backlog-toolkit-orchestrator": {"refine-backlog", "refinement-review-decision", "refinement-review-state", "inspect-artifact"},
    "workflow-integrations": {"tracker_get_work_item", "tracker_list_children", "tracker_search_work_items",
                              "tracker_list_artifacts", "tracker_publish_artifact", "tracker_assess_story_planning",
                              "tracker_assess_story_specifications", "tracker_assess_story_coverage", "tracker_resume_story",
                              "tracker_preview_story_ready", "workflow_tracking_status", "tracker_assess_story_progress"},
    "agentic-orchestrator": {"write-spec"},
}
SAFE_QUESTION_SERVER = {"upf_discovery", "agile-backlog-toolkit-orchestrator",
                        "workflow-integrations", "agentic-orchestrator"}


class QualificationFailure(RuntimeError):
    pass


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n")


def run(cwd, argv, **kwargs):
    return subprocess.run(argv, cwd=cwd, check=True, text=True, **kwargs)


def choice_keys(choice):
    keys = [o["key"] for o in choice.get("options", []) if o.get("key")]
    labels = {o["key"]: o.get("label", "") for o in choice.get("options", []) if o.get("key")}
    if "discover-quick" in keys:
        return ["discover-quick"]
    if any(k.startswith("bmad-") for k in keys) and choice.get("multiple"):
        return []
    if "complete" in keys:
        return ["complete"]
    publication = choice.get("publication")
    if publication is not None:
        items, destination = publication.get("items"), publication.get("destination")
        if not items or not isinstance(destination, dict) or not destination.get("project") or not destination.get("board"):
            raise QualificationFailure("Native publication view omitted the exact batch or destination")
        label = f"Publish {len(items)} work items to local board"
        if labels.get("apply") != label or not re.fullmatch(r"sha256:[a-f0-9]{64}", publication.get("approvalDigest", "")):
            raise QualificationFailure("Native publication decision does not identify its exact reviewed batch")
        return ["apply"]
    publish = [k for k, label in labels.items() if label == "Publish reviewed work items"]
    if len(publish) == 1:
        return publish
    # Story selection is an exact published owner request, not an implicit
    # first-option choice. It has its own verified human boundary below.
    raise QualificationFailure(f"Unscripted choice; no guessed approval: {choice.get('title')}: {labels}")


class DecisionHistory:
    """Test evidence only: never replay an exact choice across host restarts.

    An attempted decision with no native receipt remains unknown, not approved.
    A changed owner revision or a distinct workflow scope is a new choice.
    """
    def __init__(self, evidence, source=None):
        self.path = evidence / "decision-history.json"
        self.rows = [] if source is None else json.loads((source / self.path.name).read_text())
        if not isinstance(self.rows, list) or any(not isinstance(row, dict)
                or not isinstance(row.get("scope"), list) or not row["scope"]
                or row.get("status") not in {"sent", "recorded"} for row in self.rows):
            raise QualificationFailure("Invalid prior native decision evidence")
        self.save()

    def save(self):
        staged = self.path.with_suffix(".tmp")
        write_json(staged, self.rows)
        staged.replace(self.path)

    def begin(self, scope, answer):
        if not all(isinstance(value, str) and value for value in scope):
            raise QualificationFailure("Cannot identify exact native decision scope")
        previous = next((row for row in self.rows if row["scope"] == scope), None)
        if previous:
            raise QualificationFailure(f"Repeated exact native decision ({previous['status']}): {scope}; recover by owner read-back, do not replay")
        self.rows.append({"scope": scope, "answer": answer, "status": "sent"})
        self.save()

    def recorded(self, scope):
        self.rows = [{**row, "status": "recorded"} if row["scope"] == scope else row for row in self.rows]
        self.save()

    def observe_discovery(self, data):
        # A numbered answer is only confirmed when the exact native session
        # record contains the same instance and answer, not by assistant text.
        state = data.get("state") or {}
        if state.get("phase") == "paused":
            state = state.get("previous") or {}
        for decision in state.get("decisions", []):
            scope = ["upf_discovery", state.get("session"), decision.get("instance")]
            row = next((r for r in self.rows if r["scope"] == scope and r["status"] == "sent"), None)
            if row is None or not isinstance(row["answer"], dict) or "number" not in row["answer"]:
                continue
            response = decision.get("response") or {}
            if (decision.get("session") == scope[1] and response.get("instance") == scope[2]
                    and response.get("channel") == "text" and response.get("value") == str(row["answer"]["number"])
                    and (decision.get("answer") or {}).get("kind") == "answer"):
                self.recorded(scope)


def discovery_decision_scope(data, instance):
    state = data.get("state") or data.get("entry", {}).get("state") or {}
    return ["upf_discovery", state.get("session"), instance]


def unwrap(result):
    if result.get("isError"):
        raise QualificationFailure(f"Native tool returned error: {result.get('content')}")
    data = result.get("structuredContent")
    if isinstance(data, dict):
        return data
    try:
        value = json.loads(result["content"][0]["text"])
        return value if isinstance(value, dict) else {}
    except (KeyError, IndexError, ValueError, TypeError):
        return {}


def verify_inventory(project, files):
    # A nonempty native inventory is insufficient: modify/delete must name
    # an existing exact file, not a prose description masquerading as a path.
    assert files, "CWP Ready preview missing native file inventory"
    for row in files:
        candidate = project / row["path"]
        assert candidate.resolve().is_relative_to(project.resolve()), "CWP inventory escaped the project"
        if row["action"] in {"modify", "delete"}:
            assert candidate.is_file(), f"CWP Ready preview invalid {row['action']} path: {row['path']!r}"
        elif row["action"] == "create":
            assert not candidate.exists(), f"CWP Ready preview create path already exists: {row['path']!r}"
        else:
            raise AssertionError(f"CWP Ready preview unknown inventory action: {row['action']!r}")


def verify_ready(project, data):
    """Read the exact native result; don't manufacture the receipt in the test."""
    wf = data.get("workflow", {})
    planning = wf.get("planning", {})
    preview = planning.get("preview", {})
    if not (wf.get("next") == "story-readiness" and planning.get("kind") == "story-planning-complete"
            and preview.get("kind") == "story-ready-preview" and preview.get("approvalDigest")):
        return False
    return verify_native_ready(project, preview, wf["id"], wf["publication"]["sourceRevision"])


def verify_native_ready(project, preview, ref, source_revision):
    assert preview["kind"] == "story-ready-preview"
    assert preview["approvalDigest"] == "sha256:" + hashlib.sha256(
        json.dumps(preview["snapshot"], sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()
    ).hexdigest(), "Preview digest mismatch"
    git = run(project, ["git", "diff", "--exit-code", "HEAD", "--", "lib/", "test/", "pubspec.yaml", "pubspec.lock", "analysis_options.yaml"], capture_output=True)
    assert not run(project, ["git", "ls-files", "--others", "--exclude-standard", "lib/", "test/"], capture_output=True).stdout, "Untracked product implementation occurred"
    assert not git.stdout, "Product implementation occurred"
    cfg = json.loads((project / ".codex-workflows/integrations.json").read_text())
    board = project / cfg["tracker"]["root"]
    matches = list((board / "Backlog").glob(f"user-story-{ref.split('-')[-1]}-*.md"))
    assert len(matches) == 1, f"Story must remain Backlog, got {matches}"
    artifacts = board / "artifacts" / ref
    snapshot = preview["snapshot"]
    assert snapshot["id"] == ref and snapshot["state"] == "backlog", "Ready preview must bind the same Backlog Story"
    actual = {row["kind"]: row for row in snapshot["artifacts"]}
    assert set(actual) == {"requirements", "tech-spec", "implementation-plan"}, "Native preview missing exact planning documents"
    def native_body(path, kind, revision):
        header, separator, body = path.read_bytes().partition(b"\n")
        prefix = b"codex-workflows-artifact:v1 "
        assert separator and header.startswith(prefix), f"Invalid native artifact envelope: {path}"
        meta = json.loads(header[len(prefix):])
        assert meta["kind"] == kind and meta["revision"] == revision
        assert "sha256:" + hashlib.sha256(body).hexdigest() == revision, f"Native artifact content revision mismatch: {path}"
        return body
    for kind, row in actual.items():
        revision = row["revision"]
        body = row["content"].encode()
        assert revision == "sha256:" + hashlib.sha256(body).hexdigest(), kind
        paths = list(artifacts.glob(kind + "--*--r" + revision + ".md"))
        assert len(paths) == 1 and native_body(paths[0], kind, revision) == body, f"Native published content differs for {kind}"
    original_paths = list(artifacts.glob("source-requirements--*--r" + source_revision + ".md"))
    if original_paths:
        assert len(original_paths) == 1, "Ambiguous original requirements"
        original = native_body(original_paths[0], "source-requirements", source_revision)
    else:
        original = actual["requirements"]["content"].encode()
    assert "sha256:" + hashlib.sha256(original).hexdigest() == source_revision, "Approved source changed"
    req_pattern = re.compile(r"^\s*(?:[-*]\s+)?([A-Z][A-Z0-9-]+-[0-9]+)\s*:\s*(.*)$")
    def named(body):
        pairs = [m.groups() for line in body.splitlines() if (m := req_pattern.match(line))]
        assert pairs and len(pairs) == len(dict(pairs)), "Missing or duplicate named requirements"
        return dict(pairs)
    source = named(original.decode())
    scoped = named(actual["requirements"]["content"])
    assert all(source.get(key) == wording for key, wording in scoped.items()), "Scoped source IDs or wording changed"
    coverage = snapshot["coverage"]
    assert {row["requirement"] for row in coverage} == set(scoped), "Unmapped scoped requirements"
    assert all(row["task"] in snapshot["children"] for row in coverage), "Foreign coverage task"
    verify_inventory(project, snapshot["files"])
    return True


class Host:
    def __init__(self, project, evidence, model, timeout, trusted_hooks=None, resume_thread=None):
        self.project, self.evidence, self.timeout = project, evidence, timeout
        self.serial = 0
        self.messages = queue.Queue()
        self.events = []
        self.stderr = (evidence / "host.stderr").open("w")
        self.log = (evidence / "observed.jsonl").open("w")
        # Trust this fresh disposable fixture only, for this process.
        trust = f"projects={{ {json.dumps(str(project))} = {{ trust_level = \"trusted\" }} }}"
        hook_args = [] if not trusted_hooks else ["-c", "hooks.state={ " + ", ".join(json.dumps(key) + " = { trusted_hash = " + json.dumps(value) + " }" for key, value in trusted_hooks.items()) + " }"]
        self.process = subprocess.Popen(["codex", "app-server", "--listen", "stdio://", "-c", trust, *hook_args],
                                        cwd=project, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                        stderr=self.stderr, text=True, bufsize=1)
        threading.Thread(target=self.pump, daemon=True).start()
        self.call("initialize", {"clientInfo": {"name": "upf-live-qualification", "version": "0.1"},
                                 "capabilities": {"experimentalApi": True, "extensions": {"io.modelcontextprotocol/ui": {"mimeTypes": ["text/html;profile=mcp-app"]}}}})
        self.send({"method": "initialized"})
        thread_params = {"cwd": str(project), "model": model, "sandbox": "workspace-write",
                         "approvalPolicy": "on-request"}
        if resume_thread:
            thread_params.update(threadId=resume_thread, excludeTurns=True)
        self.thread = self.call("thread/resume" if resume_thread else "thread/start", thread_params)["thread"]["id"]
        if resume_thread and self.thread != resume_thread:
            raise QualificationFailure("Native host did not restore the exact synthetic thread")
        print("Thread", self.thread, flush=True)

    def pump(self):
        for line in self.process.stdout:
            try:
                self.messages.put(json.loads(line))
            except ValueError:
                self.messages.put({"invalid_json": True})
        self.messages.put(None)

    def send(self, data):
        self.process.stdin.write(json.dumps(data) + "\n")
        self.process.stdin.flush()

    def record(self, data):
        self.log.write(json.dumps(data, ensure_ascii=False) + "\n")
        self.log.flush()

    def receive(self, deadline):
        try:
            msg = self.messages.get(timeout=max(0, deadline - time.monotonic()))
        except queue.Empty as err:
            raise QualificationFailure("Native host timed out; preserve the evidence") from err
        if msg is None or msg.get("invalid_json"):
            raise QualificationFailure("Native host disconnected or malformed response; see host.stderr")
        if "id" in msg and "method" in msg:
            # Never grant host privilege escalations. Only explicit synthetic
            # workflow choices handled below; no other requests are accepted.
            params = msg.get("params", {})
            self.record({"host_request": msg["method"], "params": params})
            if msg["method"] == "mcpServer/elicitation/request" and params.get("serverName") in SAFE_QUESTION_SERVER:
                schema = params.get("requestedSchema", params.get("requested_schema", {}))
                properties = schema.get("properties", {})
                meta = params.get("_meta") or {}
                tool, server = meta.get("tool_name"), params["serverName"]
                args = meta.get("tool_params") or {}
                # Exact tool consent, once, only in this synthetic thread and
                # only against the fixture's configured local native servers.
                # Never grant generic credentials, shell approval, Ready/Start,
                # remote publication, or global/session persistence.
                if meta.get("codex_approval_kind") == "mcp_tool_call":
                    requested_project = args.get("project")
                    if (tool not in SAFE_MCP_TOOLS.get(server, set())
                        or params.get("threadId") != self.thread
                        or (requested_project is not None and pathlib.Path(requested_project).resolve() != self.project)
                        or args.get("destination", "local") != "local"):
                        raise QualificationFailure(f"Unscripted MCP tool consent: {params}")
                    self.send({"id": msg["id"], "result": {"action": "accept", "content": {}}})
                    return msg
                content = {}
                for name, prop in properties.items():
                    values = prop.get("enum", []) + [row.get("const") for row in prop.get("oneOf", [])]
                    if server == "upf_discovery" and name == "choice" and "choice:discover-quick" in values:
                        content[name] = "choice:discover-quick"
                    elif server == "upf_discovery" and name == "choice" and "choice:complete" in values:
                        content[name] = "choice:complete"
                    elif name == "decision" and "approve" in values:
                        content[name] = "approve"
                    elif name == "selection" and "all" in prop.get("items", {}).get("enum", []):
                        content[name] = ["all"]
                    else:
                        raise QualificationFailure(f"Unscripted elicitation: {params}")
                # Empty forms are not assumed to be consent to arbitrary privileges.
                if not content:
                    raise QualificationFailure(f"Unscripted elicitation: {params}")
                self.send({"id": msg["id"], "result": {"action": "accept", "content": content}})
            else:
                raise QualificationFailure(f"Unscripted host request: {msg['method']}")
        elif msg.get("method") == "item/completed":
            item = msg.get("params", {}).get("item", {})
            if item.get("type") in {"mcpToolCall", "agentMessage", "commandExecution", "fileChange"}:
                self.record({"item": item})
                self.events.append(item)
        elif msg.get("method") in {"hook/started", "hook/completed"}:
            self.record({"hook_event": msg.get("method"), "params": msg.get("params", {})})
        elif msg.get("method") == "turn/completed":
            self.events.append(msg)
        return msg

    def call(self, method, params):
        self.serial += 1
        serial = self.serial
        self.send({"id": serial, "method": method, "params": params})
        deadline = time.monotonic() + self.timeout
        while True:
            msg = self.receive(deadline)
            if msg.get("id") == serial and "method" not in msg:
                if "error" in msg:
                    raise QualificationFailure(f"{method}: {msg['error']}")
                return msg.get("result", {})

    def turn(self, prompt):
        self.events = []
        self.record({"synthetic_user": prompt})
        result = self.call("turn/start", {"threadId": self.thread, "input": [{"type": "text", "text": prompt}]})
        turn = result["turn"]["id"]
        deadline = time.monotonic() + self.timeout
        while True:
            completed = next((e["params"]["turn"] for e in self.events if
                              e.get("method") == "turn/completed" and e["params"]["turn"]["id"] == turn), None)
            if completed:
                if completed["status"] != "completed":
                    raise QualificationFailure(f"Native turn failed: {completed['status']}")
                return list(self.events)
            self.receive(deadline)

    def app(self, server, tool, args):
        # Equivalent to clicking the native component. Never author its output.
        self.record({"synthetic_app_action": {"server": server, "tool": tool, "arguments": args}})
        result = self.call("mcpServer/tool/call", {"threadId": self.thread, "server": server,
                                                  "tool": tool, "arguments": args})
        self.record({"native_app_result": result})
        return unwrap(result)

    def close(self):
        self.process.stdin.close()
        self.process.terminate()
        self.process.wait(timeout=10)
        self.log.close()
        self.stderr.close()


def offered_skip(text):
    return (("skip the questions" in text.lower() or "skip questions" in text.lower()) and ("reasonable assumptions" in text.lower()
            or "propose the design" in text.lower()
            or "draft the design from what is already recorded" in text.lower()
            or "you can skip the questions and have me draft it from the existing request if you prefer." in text.lower()) and "?" in text)

def offered_account_scope(text):
    # The supplied chat scenario explicitly excludes storage and account work.
    # Only answer this actual bounded product clarification, not generic
    # approvals or unknown requests.
    return text.strip().endswith(
        "Does “no accounts” mean the existing account flow should stay as it is, "
        "with no new account or storage work for this feature?")


ACCOUNT_SCOPE_REPLY = "Yes. Preserve the existing account flow; no new account or storage work for this feature."


def offered_story(calls, final):
    for server, _, data in reversed(calls):
        wf = data.get("workflow") or {}
        if server != "upf_discovery" or wf.get("next") != "select-story":
            continue
        stories = wf.get("stories", [])
        published = {item["id"] for item in wf.get("publication", {}).get("items", [])
                     if item.get("kind") == "user_story"}
        if (not stories or any(s.get("id") not in published for s in stories)
                or "?" not in final
                or not re.search(r"which (?:story|should i prepare first)", final, re.I)):
            return None
        # The supplied scenario explicitly places date management before filtering.
        selected = next((s for s in stories if "manage" in s.get("ref", "").lower()), None)
        if not selected or not re.fullmatch(r"STORY-\d+", selected["id"]):
            return None
        session = (data.get("state") or {}).get("session")
        actions = wf.get("storySelection", [])
        expected = [{"id": s["id"], "request": {"operation": "next", "story": s["id"]}} for s in stories]
        if not isinstance(session, str) or not session or actions != expected:
            raise QualificationFailure("Story selection omitted the exact native continuation request")
        scope = {"session": session, "story": selected["id"]}
        if all(s["id"] in final for s in stories):
            return {**scope, "prompt": selected["id"]}
        # Some hosts display the actual published titles, not IDs. Accept only
        # when each displayed title matches its exact native artifact reference
        # and reply with the displayed human-readable choice.
        labels = re.findall(r"\*\*([^*]+)\*\*", final)
        titles = {s["id"]: pathlib.Path(s["ref"]).stem.removeprefix("story-").replace("-", " ").casefold()
                  for s in stories}
        matches = {i: [label for label in labels if label.casefold() == title]
                   for i, title in titles.items()}
        if len(set(titles.values())) == len(stories) and all(len(v) == 1 for v in matches.values()):
            return {**scope, "prompt": matches[selected["id"]][0]}
    return None


def verify_story_selection(items, expected=None, awaiting=False):
    """Bind explicit choices or owner-directed selections to the native published roster.

    Deliberate fault/recovery tests belong to the native owner gate, not here.
    """
    pending = awaiting or expected is not None
    matched = False
    offer = None
    for item in items:
        if (item.get("type") != "mcpToolCall" or item.get("server") != "upf_discovery"
                or item.get("tool") != "upf_discovery_entry"):
            continue
        args, result = item.get("arguments") or {}, item.get("result") or {}
        data = unwrap(result) if result and not result.get("isError") else {}
        workflow = data.get("workflow") or {}
        if pending and ("story" in args or "event" in args):
            chosen = args.get("story")
            # A completed native select-story response explicitly lets the agent
            # choose an existing published Story. If the human did choose, that
            # exact choice takes precedence; otherwise only the live owner roster
            # and its canonical top-level request authorize the planning selection.
            selected = expected if expected is not None else (
                {"story": chosen, "session": offer["session"]}
                if offer is not None and chosen in offer["stories"] else None)
            if (selected is None or args.get("operation") != "next" or "event" in args or chosen != selected["story"]
                    or args.get("session") != selected["session"] or item.get("status") != "completed"
                    or result.get("isError") or workflow.get("id") != selected["story"]):
                raise QualificationFailure("Nominal Story selection did not use the exact top-level native request")
            matched = True
            pending = False
            offer = None
        if workflow.get("next") == "select-story":
            stories = workflow.get("stories", [])
            published = {row["id"] for row in workflow.get("publication", {}).get("items", []) if row.get("kind") == "user_story"}
            ids = [row.get("id") for row in stories]
            session = (data.get("state") or {}).get("session")
            actions = [{"id": story, "request": {"operation": "next", "story": story}} for story in ids]
            if (item.get("status") == "completed" and isinstance(session, str) and session
                    and ids and len(ids) == len(set(ids)) and all(isinstance(story, str) and story in published for story in ids)
                    and workflow.get("storySelection") == actions):
                offer = {"session": session, "stories": set(ids)}
            else:
                offer = None
            pending = True
    if expected is not None and not matched:
        raise QualificationFailure("The displayed Story selection did not produce its verified native transition")
    return pending

def verify_direct_ready(project, planning, publication, state_result):
    """Verify direct CWP owner receipt and independent UPF readback."""
    assert planning["kind"] == "story-planning-complete"
    preview = planning["preview"]
    ref = planning["id"]
    state = state_result["state"]
    assert state_result["kind"] == "success", "UPF fetch-state did not succeed"
    assert state["nativeRef"] == ref and state["owner"] == "codex-workflows-plugin"
    assert state["next"] == "story-readiness", "UPF did not observe native Ready"
    assert state["evidence"] == preview["approvalDigest"], "UPF observed a different Ready receipt"
    assert state["publicationRevision"] == publication["approvalDigest"], "UPF publication changed"
    assert publication["selectedStory"] == ref, "UPF selected a different Story"
    return verify_native_ready(project, preview, ref, publication["sourceRevision"])


def premature_final(calls, final):
    # An owner handoff is not proof of its output. Report the exact last
    # native contract and missing outputs, not just the model's final text.
    for server, _, data in reversed(calls):
        if server != "upf_discovery":
            continue
        wf = data.get("workflow") or {}
        if not isinstance(wf, dict) or not wf.get("next"):
            continue
        planning = wf.get("planning") or {}
        details = {"next": wf["next"], "owner": wf.get("owner"),
                   "work_item": wf.get("id"), "expected_output": wf.get("expectedOutput"),
                   "reported_missing": planning.get("missing", [])}
        return ("Premature final without a native review or verified Ready preview. "
                "Last observed native handoff: " + json.dumps(details, ensure_ascii=False)
                + ". Final: " + final)
    return "Premature final without a native review or verified Ready preview: " + final


def verify_chat_intake(item):
    """Check the actual native entry provenance, not merely the user prompt."""
    args = item.get("arguments") or {}
    result = unwrap(item["result"])
    entry = result.get("entry") or {}
    if not (item.get("server") == "upf_discovery"
            and item.get("tool") == "upf_discovery_entry"
            and args.get("operation") == "entry"
            and "ref" not in args and "session" not in args
            and isinstance(args.get("title"), str) and args["title"].strip()
            and "date" in args["title"].casefold()
            and result.get("kind") == "entry-choice"
            and entry.get("ref") == "idea" and entry.get("title") == args["title"]
            and entry.get("source") is None):
        raise QualificationFailure("Chat-only provenance not verified: native intake must open the new idea from title context with no prior reference.")
    return True


def qualify(host, entry, entry_kind, history, expected_story=None):
    prompt = entry
    intake_path = host.evidence / "chat-intake.json"
    chat_intake_verified = False
    if entry_kind == "chat" and intake_path.is_file():
        proof = json.loads(intake_path.read_text())
        assert proof["project"] == str(host.project) and proof["thread"] == host.thread
        chat_intake_verified = verify_chat_intake(proof["item"])
    seen = set()
    awaiting_story = False
    for _ in range(30):
        items = host.turn(prompt)
        awaiting_story = verify_story_selection(items, expected_story, awaiting_story)
        expected_story = None
        if entry_kind == "chat":
            for item in items:
                if (item.get("type") == "mcpToolCall" and item.get("server") == "upf_discovery"
                        and item.get("tool") == "upf_discovery_entry"
                        and (item.get("arguments") or {}).get("operation") == "entry"
                        and item.get("status") == "completed" and item.get("result")
                        and not item["result"].get("isError")):
                    verify_chat_intake(item)
                    chat_intake_verified = True
                    write_json(intake_path, {"project": str(host.project), "thread": host.thread, "item": item})
            assert chat_intake_verified, "Chat-only intake never returned verified new-idea provenance"
        calls = [(i["server"], i["tool"], unwrap(i["result"])) for i in items
                 if i.get("type") == "mcpToolCall" and i.get("result") and i.get("status") == "completed"
                 and not i["result"].get("isError")]
        recovery_file = host.evidence / "verified-abt-owner-recovery.json"
        recovered_file = host.evidence / "native-abt-repair-readback.json"
        if recovery_file.exists() and not recovered_file.exists():
            for item in items:
                if (item.get("server") == "agile-backlog-toolkit-orchestrator" and item.get("tool") == "refine-backlog"
                        and item.get("status") == "completed" and item.get("result") and not item["result"].get("isError")
                        and unwrap(item["result"]).get("status") == "complete"):
                    recovery = json.loads(recovery_file.read_text())
                    write_json(recovered_file, verify_repaired_abt(host.project, recovery, item))
            if not recovered_file.exists() and any(server == "upf_discovery" and
                    ((data.get("choice") or {}).get("publication") or (data.get("workflow") or {}).get("publication"))
                    for server, _, data in calls):
                raise QualificationFailure("Native publication approached without verified ABT evidence repair")
        for server, tool, data in calls:
            if server == "upf_discovery":
                history.observe_discovery(data)
            # Check direct CWP output even if the agent fails to return to UPF
            # next. Native readiness is not qualified merely by a digest.
            if server == "workflow-integrations" and tool == "tracker_assess_story_planning" and data.get("kind") == "story-planning-complete":
                verify_inventory(host.project, data["preview"]["snapshot"]["files"])
            if verify_ready(host.project, data):
                return {"ready": data["workflow"]["planning"]["preview"], "story": data["workflow"]["id"]}
        final_text = next((i["text"] for i in reversed(items) if i.get("type") == "agentMessage"), "")
        direct = next((data for server, tool, data in reversed(calls)
                       if server == "workflow-integrations" and tool == "tracker_assess_story_planning"
                       and data.get("kind") == "story-planning-complete"), None)
        if direct and "ready preview" in final_text.casefold():
            publication = next((data["workflow"]["publication"] for server, _, data in reversed(calls)
                if server == "upf_discovery" and isinstance(data.get("workflow"), dict)
                and data["workflow"].get("id") == direct["id"] and data["workflow"].get("publication")), None)
            if publication:
                # The model stopped at the explicitly requested native preview.
                # Verify the owner receipt with a read-only UPF state lookup.
                raw = run(host.project, ["node", ".upf-tools/bin/agent-plugin", "question", "route",
                    json.dumps({"operation": "fetch-state", "ref": direct["id"], "chat": host.thread})], capture_output=True)
                state = json.loads(raw.stdout)
                host.record({"native_ready_state_readback": state})
                if verify_direct_ready(host.project, direct, publication, state):
                    return {"ready": direct["preview"], "story": direct["id"]}
        review = next(((server, data) for server, tool, data in reversed(calls)
                       if tool == "refine-backlog" and data.get("status") == "review_required"), None)
        if review:
            if (host.evidence / "verified-abt-owner-recovery.json").is_file():
                raise QualificationFailure("Native ABT requested a new review for unchanged previously approved scope")
            server, data = review
            for _ in range(15):
                if data.get("status") != "review_required":
                    break
                key = [server, data["run_id"], data["revision"]]
                fields = data["schema"]["properties"]
                answer = {"selection": ["all"]} if "selection" in fields else {"decision": "approve"}
                history.begin(key, answer)
                data = host.app(server, "refinement-review-decision", {
                    "run_id": data["run_id"], "revision": data["revision"], "answer": answer})
                if data.get("status") == "complete" or (data.get("status") == "review_required"
                        and data.get("run_id") == key[1] and data.get("revision") != key[2]):
                    history.recorded(key)
            if data.get("status") != "complete" or not data.get("completion_notice"):
                raise QualificationFailure(f"ABT review did not complete: {data.get('status')}")
            prompt = data["completion_notice"]  # same informational text as native Apps bridge
            continue
        choice = next(((server, data) for server, tool, data in reversed(calls)
                       if tool == "upf_show_discovery_choice" and data.get("choice")), None)
        if choice:
            server, data = choice
            for _ in range(10):
                ch = data["choice"]
                key = discovery_decision_scope(data, ch["instance"])
                args = {"session": data["state"]["session"], "instance": ch["instance"],
                        "keys": choice_keys(ch)}
                history.begin(key, args["keys"])
                if ch.get("chat"):
                    args["chat"] = ch["chat"]
                data = host.app(server, "upf_submit_discovery_choice", args)
                if ch.get("publication") and data.get("publicationCompleted"):
                    completed = data["publicationCompleted"]
                    if (completed.get("approvalDigest") != ch["publication"]["approvalDigest"]
                            or len(completed.get("items", [])) != len(ch["publication"]["items"])):
                        raise QualificationFailure("Publication completion differs from the approved view")
                    history.recorded(key)
                    awaiting_story = (data.get("workflow") or {}).get("next") == "select-story"
                    prompt = (f"Native CWP publication completed and read-back verified for {len(completed['items'])} work items. "
                              f"Resume the existing session {args['session']} with operation next; do not repeat approval or an uncertain publication.")
                    break
                if data.get("answerRecorded"):
                    history.recorded(key)
                    prompt = "Continue Discovery with my saved choices."
                    break
                if not data.get("choice"):
                    raise QualificationFailure("Choice did not record or provide a next choice")
                if data["choice"].get("instance") != ch["instance"]:
                    history.recorded(key)
            else:
                raise QualificationFailure("Too many chained Discovery choices")
            continue
        final = next((i["text"] for i in reversed(items) if i.get("type") == "agentMessage"), "")
        # App Server may not negotiate MCP Apps. The same native contract
        # returns a numbered text decision. Reply ONLY with a number actually
        # presented by the owner and echoed in the agent's visible question.
        menu_data = next((data
                     for server, tool, data in reversed(calls)
                     if server == "upf_discovery" and
                     isinstance(data.get("entry", {}).get("decision") or data.get("decision") or data.get("pending"), dict)
                     and (data.get("entry", {}).get("decision") or data.get("decision") or data.get("pending")).get("kind") == "text"), None)
        menu = None if menu_data is None else (menu_data.get("entry", {}).get("decision") or menu_data.get("decision") or menu_data.get("pending"))
        if menu and menu.get("numbered"):
            key = discovery_decision_scope(menu_data, menu["instance"])
            options = menu["numbered"]
            allowed = [o for o in options if o.get("kind") == "none" and "continue without extra steps" in o.get("label", "").lower()]
            if not allowed:
                publication = menu.get("question", {}).get("publication")
                publish_label = (f"Publish {len(publication['items'])} work items to local board"
                                 if isinstance(publication, dict) and publication.get("items") else "Publish reviewed work items")
                allowed = [o for o in options if o.get("key") in {"discover-quick", "complete"} or o.get("label") == publish_label]
            if len(allowed) != 1:
                raise QualificationFailure(f"Unscripted numbered menu: {options}")
            row = allowed[0]
            number = str(row["number"])
            short_label = row["label"].split(" — ")[0].lower().rstrip(".")
            if not re.search(r"(?m)^\s*" + re.escape(number) + r"[.)]\s+", final) or short_label not in final.lower():
                raise QualificationFailure("Owner menu was not clearly shown to the human")
            # The next host turn has no direct native receipt yet. Keep this
            # exact decision in sent/unknown state until owner state is observed.
            history.begin(key, row)
            host.record({"numbered_decision": {"instance": menu["instance"], "row": row}})
            prompt = number
            continue
        if offered_skip(final) and "skip-elicitation" not in seen:
            seen.add("skip-elicitation")
            prompt = "Skip the questions and use reasonable assumptions within the stated scope."
            continue
        if entry_kind == "chat" and offered_account_scope(final) and "account-scope" not in seen:
            seen.add("account-scope")
            host.record({"bounded_product_clarification": {"question": final, "answer": ACCOUNT_SCOPE_REPLY}})
            prompt = ACCOUNT_SCOPE_REPLY
            continue
        selected = offered_story(calls, final)
        if selected and ("story", selected["session"], selected["story"]) not in seen:
            seen.add(("story", selected["session"], selected["story"]))
            expected_story = selected
            prompt = selected["prompt"]
            continue
        raise QualificationFailure(premature_final(calls, final))
    raise QualificationFailure("Turn limit exceeded")


def verify_abt_blocker(prior, result, project):
    """Proof for this test-only, previously reviewed false-complete journey."""
    import zipfile
    records = [json.loads(line) for line in (prior / "observed.jsonl").read_text().splitlines()]
    items = [r["item"] for r in records if "item" in r]
    final = next((i.get("text", "") for i in reversed(items) if i.get("type") == "agentMessage"), "")
    if (result.get("status") != "failed" or result.get("entry") != "backlog"
            or not final or not result.get("failure", "").endswith(final)
            or "both Breakdown Tasks have unchecked completion criteria" not in final
            or "No Task selection is recorded in this draft plan." not in final):
        raise QualificationFailure("No verified ABT false-complete final to reconcile")
    accepted = [i.get("arguments", {}).get("event", {}) for i in items
                if i.get("server") == "upf_discovery" and i.get("tool") == "upf_discovery_entry"
                and i.get("status") == "completed" and i.get("result") and not i["result"].get("isError")
                and i.get("arguments", {}).get("event", {}).get("kind") == "requirements-complete"]
    sources = [i["arguments"] for i in items if i.get("server") == "agile-backlog-toolkit-orchestrator"
               and i.get("tool") == "refine-backlog" and i.get("status") == "completed"
               and i.get("result") and not i["result"].get("isError")]
    if len(accepted) != 1 or len(sources) != 1:
        raise QualificationFailure("Missing exact accepted source and single native refinement invocation")
    source = (project / accepted[0]["path"]).resolve()
    if (not source.is_relative_to(project / "docs/BMad") or not source.is_file()
            or sources[0] != {"source": accepted[0]["path"], "source_kind": "path", "destination": "local", "language": "en"}
            or "sha256:" + hashlib.sha256(source.read_bytes()).hexdigest() != accepted[0]["revision"]):
        raise QualificationFailure("The reviewed native ABT source changed")
    app_results = [unwrap(r["native_app_result"]) for r in records if "native_app_result" in r]
    complete = [r for r in app_results if r.get("status") == "complete" and r.get("destination") == "local" and r.get("completion_notice")]
    if len(complete) != 1 or len(complete[0].get("work_items", [])) != 13 or len(complete[0].get("plans", [])) != 2:
        raise QualificationFailure("Missing exact native false-complete receipt")
    terminal = complete[0]
    actions = [r["synthetic_app_action"]["arguments"] for r in records if r.get("synthetic_app_action", {}).get("server") == "agile-backlog-toolkit-orchestrator"]
    ledger = json.loads((prior / "decision-history.json").read_text())
    reviews = [r for r in ledger if r.get("scope", [None])[0] == "agile-backlog-toolkit-orchestrator"]
    expected_answers = [{"decision": "approve"}] * 3 + [{"selection": ["all"]}] * 2
    if (len(actions) != 5 or [a["answer"] for a in actions] != expected_answers
            or len(reviews) != 5 or any(r["scope"] != ["agile-backlog-toolkit-orchestrator", terminal["run_id"], a["revision"]]
                or a["run_id"] != terminal["run_id"] or r.get("answer") != a["answer"] or r.get("status") != "recorded"
                for a, r in zip(actions, reviews)) or len({a["revision"] for a in actions}) != 5):
        raise QualificationFailure("Reviewed scope or prior ABT decision history changed")
    artifacts = project / ".upf-tools/staging/agile"
    bundle = prior / "abt-dev17-recovery-regression-evidence.zip"
    with zipfile.ZipFile(bundle) as archive:
        proof = json.loads(archive.read("evidence.json"))
        members = {name: archive.read(name) for name in archive.namelist() if name != "evidence.json"}
    if (proof["terminal_result"] != terminal or proof["review_decisions"] != actions
            or len(members) != 16 or set(members) != {p.relative_to(artifacts).as_posix() for p in artifacts.rglob("*.md")}
            or any(not (artifacts / name).resolve().is_relative_to(artifacts.resolve())
                   or (artifacts / name).read_bytes() != data
                   or hashlib.sha256(data).hexdigest() != proof["artifact_sha256"].get(name)
                   for name, data in members.items())):
        raise QualificationFailure("Previously reviewed staged artifacts have changed before native recovery")
    plans = [pathlib.Path(path).relative_to(".upf-tools/staging/agile").as_posix() for path in terminal["plans"]]
    breakdowns = [name for name, data in members.items() if b"\ntask_role: breakdown\n" in data]
    if (len(breakdowns) != 2 or any(b"State: Done" not in members[name]
                or b"- [ ] Confirm the selected Tasks and their relationship to the Story and plan are recorded." not in members[name]
                for name in breakdowns) or any(b"No Task selection is recorded in this draft plan." not in members[name]
                or b"task_roles: [\"delivery\", \"delivery\", \"staging\", \"review\", \"breakdown\"]" not in members[name]
                for name in plans)):
        raise QualificationFailure("ABT artifacts no longer show exactly the captured completion contradiction")
    return {"source": accepted[0], "original_run": terminal["run_id"], "work_items": terminal["work_items"],
            "plans": terminal["plans"], "breakdowns": breakdowns, "artifact_sha256": proof["artifact_sha256"],
            "bundle_sha256": hashlib.sha256(bundle.read_bytes()).hexdigest(), "prior_version": result["version"]}


def verify_repaired_abt(project, recovery, item):
    """Only native ABT may repair the already approved exact four artifacts."""
    import zipfile
    terminal = unwrap(item["result"])
    prior = pathlib.Path(recovery["prior"])
    reviewed = recovery["review"]
    source = reviewed["source"]
    if (item.get("arguments") != {"source": source["path"], "source_kind": "path", "destination": "local", "language": "en"}
            or terminal.get("status") != "complete" or terminal.get("destination") != "local"
            or not terminal.get("run_id") or terminal["run_id"] == reviewed["original_run"]
            or set(terminal.get("work_items", [])) != set(reviewed["work_items"])
            or set(terminal.get("plans", [])) != set(reviewed["plans"])):
        raise QualificationFailure("Native ABT did not recover the exact existing reviewed scope")
    artifacts = project / ".upf-tools/staging/agile"
    plans = {pathlib.Path(name).relative_to(".upf-tools/staging/agile").as_posix() for name in reviewed["plans"]}
    breakdowns = set(reviewed["breakdowns"])
    confirmed = {}
    with zipfile.ZipFile(prior / "abt-dev17-recovery-regression-evidence.zip") as archive:
        if set(reviewed["artifact_sha256"]) != {f.relative_to(artifacts).as_posix() for f in artifacts.rglob("*.md")}:
            raise QualificationFailure("The recovered artifact roster changed")
        for name, digest in reviewed["artifact_sha256"].items():
            original = archive.read(name)
            if hashlib.sha256(original).hexdigest() != digest:
                raise QualificationFailure("Prior approved artifact evidence changed")
            expected = original
            if name in plans:
                old = b"Task decomposition will add Staging, Review, and Breakdown after the delivery Tasks. No Task selection is recorded in this draft plan."
                new = b"The approved Task selection is recorded in task_refs, task_roles and excluded_task_roles above."
                if original.count(old) != 1:
                    raise QualificationFailure("Prior plan wording differs from captured evidence")
                expected = original.replace(old, new)
            elif name in breakdowns:
                old = b"- [ ] Confirm the selected Tasks and their relationship to the Story and plan are recorded."
                new = b"- [x] Confirm the selected Tasks and their relationship to the Story and plan are recorded."
                if original.count(old) != 2:
                    raise QualificationFailure("Prior Breakdown evidence differs from captured current and historical copies")
                expected = original.replace(old, new, 1)
            actual = (artifacts / name).read_bytes()
            if actual != expected:
                raise QualificationFailure(f"Native ABT recovery changed unintended bytes or left incomplete evidence: {name}")
            if actual != original:
                confirmed[name] = hashlib.sha256(actual).hexdigest()
    if len(confirmed) != 4 or "sha256:" + hashlib.sha256((project / source["path"]).read_bytes()).hexdigest() != source["revision"]:
        raise QualificationFailure("Native repair did not preserve the exact source and approved artifacts")
    return {"original_run": reviewed["original_run"], "recovery_run": terminal["run_id"], "changed_artifacts": confirmed,
            "preserved_artifacts": len(reviewed["artifact_sha256"]) - len(confirmed), "source": source}


def verify_abt_owner_upgrade(log, project, version, owner_version, prior_version):
    """Read the real successful UPF owner installation receipt, not a forged status."""
    if not owner_version or owner_version == "0.16.2" or version == prior_version:
        raise QualificationFailure("Qualification needs a new exact packaged ABT owner")
    rows = []
    for line in log.read_text().splitlines():
        try:
            rows.append(json.loads(line))
        except ValueError:
            pass
    distribution = project / ".upf-tools/distributions" / version
    receipts = [row for row in rows if row.get("project") == str(project) and row.get("distribution") == str(distribution)
                and row.get("ok") is True and row.get("exitCode") == 0 and row.get("followUps") == []]
    if len(receipts) != 1:
        raise QualificationFailure("No exact successful no-pending installer receipt for this upgraded fixture")
    receipt = receipts[0]
    checks = receipt.get("result", {}).get("value", {}).get("pluginChecks", [])
    agile = [p for row in checks if row.get("host") == "codex" for p in row.get("plugins", [])
             if p.get("plugin") == "agile-backlog-toolkit" and p.get("installed") == "verified" and p.get("configured") == "verified"]
    dependency = distribution / "dependencies" / ("agile-backlog-toolkit@" + owner_version)
    installed = project / ".upf-tools/plugins/agile-backlog-toolkit"
    source = json.loads((installed / "upf-source.json").read_text())
    if (len(agile) != 1 or source != {"source": str(dependency), "version": owner_version}
            or (installed / "source/VERSION").read_text().strip() != owner_version
            or any((installed / "source" / path).read_bytes() != (dependency / path).read_bytes()
                   for path in ("VERSION", "orchestrator_core/native_refinement.py", "orchestrator_core/refinement.py"))):
        raise QualificationFailure("The actual installed ABT owner differs from the new packaged owner")
    return {"installer_log_sha256": hashlib.sha256(log.read_bytes()).hexdigest(), "upf_version": version,
            "owner_version": owner_version, "owner_source": source,
            "native_refinement_sha256": hashlib.sha256((installed / "source/orchestrator_core/native_refinement.py").read_bytes()).hexdigest()}


def verify_retained_orientation(project, version, previous_version):
    """Verify both exact installer-owned orientation entries retained on a native upgrade."""
    import shlex
    current = project / ".upf-tools/distributions" / version
    previous = project / ".upf-tools/distributions" / previous_version
    files = ["packages/cli/scripts/codex-orientation.py", "skills/using-upf/SKILL.md", "packages/cli/dist/index.js"]
    if (not all(re.fullmatch(r"\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?", v) for v in (version, previous_version))
            or previous_version == version or (project / ".upf-tools/pending-tasks.json").exists()
            or any((previous / name).resolve() != previous.resolve() / name
                   or (current / name).resolve() != current.resolve() / name
                   or (previous / name).read_bytes() != (current / name).read_bytes() for name in files)):
        raise QualificationFailure("Retained orientation differs from current packaged orientation or setup remains pending")
    registry = project / ".codex/hooks.json"
    raw = registry.read_bytes()
    receipt = json.loads((project / ".upf-tools/orientation-receipt-codex.json").read_text())
    expected_script = previous / files[0]
    if (receipt.get("schema") != 1 or receipt.get("writer") != "upf-orientation-v1"
            or receipt.get("project") != str(project) or receipt.get("host") != "codex"
            or receipt.get("registry") != str(registry) or receipt.get("format") != "json"
            or receipt.get("afterDigest") != hashlib.sha256(raw).hexdigest()
            or {entry.get("event") for entry in receipt.get("entries", [])} != {"SessionStart", "UserPromptSubmit"}
            or len(receipt["entries"]) != 2):
        raise QualificationFailure("Installer receipt does not prove retained exact orientation registry")
    rows = json.loads(raw)["hooks"]
    for entry in receipt["entries"]:
        event = entry["event"]
        group = rows[event][entry["groupIndex"]]
        handler = group["hooks"][entry["handlerIndex"]]
        canonical = json.dumps({"matcher": group.get("matcher"), "handler": handler}, sort_keys=True, indent=2, ensure_ascii=False) + "\n"
        args = shlex.split(handler["command"])
        if (entry["handlerIndex"] != 0 or len(group["hooks"]) != 1 or handler.get("type") != "command"
                or group.get("matcher") != ("startup|resume" if event == "SessionStart" else "")
                or pathlib.Path(args[0]).name not in {"python3", "python3.12"}
                or args[1:] != ["-I", str(expected_script), str(project)]
                or hashlib.sha256(canonical.encode()).hexdigest() != entry.get("definitionDigest")):
            raise QualificationFailure("Retained orientation definition is not the exact prior installer-owned entry")
    return {"script": str(expected_script), "prior_version": previous_version, "current_version": version,
            "registry_sha256": receipt["afterDigest"], "definitions": receipt["entries"],
            "equivalent_files": {name: hashlib.sha256((current / name).read_bytes()).hexdigest() for name in files}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("distribution", type=pathlib.Path)
    parser.add_argument("--version", required=True)
    parser.add_argument("--evidence", required=True, type=pathlib.Path)
    parser.add_argument("--entry", choices=["backlog", "chat"], default="backlog")
    parser.add_argument("--model", default="gpt-6.1-terra")
    parser.add_argument("--timeout", type=int, default=600)
    parser.add_argument("--baseline-git", type=pathlib.Path, help="Read-only source checkout of the real fixture baseline.")
    parser.add_argument("--baseline-revision", help="Exact immutable git revision to archive into the disposable test project.")
    parser.add_argument("--resume-evidence", type=pathlib.Path,
                        help="Resume only a previous disposable run paused at a verified human choice.")
    parser.add_argument("--resume-setup-evidence", type=pathlib.Path,
                        help="Finish the single verified native knowledge setup handoff in a fresh disposable fixture.")
    parser.add_argument("--resume-abt-upgrade-log", type=pathlib.Path, help="Verified native owner upgrade receipt for a previous ABT false-complete qualification.")
    parser.add_argument("--resume-abt-owner-version", help="Exact new packaged ABT version in the upgrade receipt.")
    args = parser.parse_args()
    if bool(args.resume_abt_upgrade_log) != bool(args.resume_abt_owner_version) or (args.resume_abt_upgrade_log and not args.resume_evidence):
        parser.error("ABT recovery requires prior evidence, exact owner version and native installer log")
    if args.resume_evidence and args.resume_setup_evidence:
        parser.error("Choose a setup handoff or a previous agent session, not both")
    evidence = args.evidence.resolve()
    evidence.mkdir(parents=True, exist_ok=False)
    resume_thread = None
    resume_prompt = None
    resume_setup = False
    resume_story = None
    history_source = None
    if args.resume_setup_evidence:
        prior = args.resume_setup_evidence.resolve()
        original_result = json.loads((prior / "result.json").read_text())
        project = pathlib.Path(original_result["project"]).resolve()
        receipts = []
        for line in (prior / "install.log").read_text().splitlines():
            try:
                receipts.append(json.loads(line))
            except ValueError:
                continue
        receipt = next((r for r in receipts if r.get("project") == str(project)), {})
        if (not prior.is_relative_to(evidence.parent) or not project.is_relative_to(prior)
                or not project.name.startswith("upf-real-journey-")
                or original_result.get("entry") != args.entry or original_result.get("version") != args.version
                or original_result.get("thread") is not None or receipt.get("status") != "action-required"
                or receipt.get("followUps") != ["knowledge-content"]
                or not (project / ".upf-tools/setup-plan.json").is_file()
                or (project / "backlog/DAY-002-due-dates.md").exists()):
            raise QualificationFailure("Setup recovery requires exact prior fresh chat fixture with only verified knowledge handoff")
        resume_setup = True
        write_json(evidence / "resumed-setup-from.json", original_result)
    elif args.resume_evidence:
        prior = args.resume_evidence.resolve()
        completed_result = prior / "result.json"
        interrupted = not completed_result.is_file()
        if interrupted:
            # The host process may disappear after an app decision was sent,
            # before returning its result. Preserve the trace; never replay the
            # stale revision or invent a terminal result. Recover by artifact.
            result = json.loads((prior / "resumed-from.json").read_text())
        else:
            result = json.loads(completed_result.read_text())
        project = pathlib.Path(result["project"]).resolve()
        if (not project.is_relative_to(evidence.parent) or not project.name.startswith("upf-real-journey-")
                or not prior.is_relative_to(evidence.parent) or (result.get("version") != args.version and not args.resume_abt_upgrade_log)
                or result.get("entry") != args.entry):
            raise QualificationFailure("Resume source is not a prior synthetic candidate fixture")
        failure = result.get("failure", "")
        if not (prior / "decision-history.json").is_file():
            raise QualificationFailure("Prior qualification lacks exact decision evidence; start a fresh candidate fixture")
        history_source = prior
        if args.resume_abt_upgrade_log:
            if interrupted:
                raise QualificationFailure("ABT recovery requires the complete false-complete trial record")
            recovery = verify_abt_blocker(prior, result, project)
            upgrade = verify_abt_owner_upgrade(args.resume_abt_upgrade_log, project, args.version, args.resume_abt_owner_version, result["version"])
            write_json(evidence / "verified-abt-owner-recovery.json", {"prior": str(prior), "thread": result["thread"], "review": recovery, "upgrade": upgrade})
            resume_prompt = "Resume work on DAY-002."
        elif interrupted:
            records = [json.loads(line) for line in (prior / "observed.jsonl").read_text().splitlines()]
            last = records[-1].get("synthetic_app_action", {})
            review = next((unwrap(r["native_app_result"]) for r in reversed(records[:-1])
                           if "native_app_result" in r), {})
            args_sent = last.get("arguments", {})
            app_interrupted = (last.get("server") == "agile-backlog-toolkit-orchestrator"
                    and last.get("tool") == "refinement-review-decision"
                    and review.get("status") == "review_required"
                    and review.get("run_id") == args_sent.get("run_id")
                    and review.get("revision") == args_sent.get("revision")
                    and (project / ".upf-tools/staging/agile/Tickets/Ready").is_dir())
            if app_interrupted:
                write_json(evidence / "interrupted-app-decision.json", {
                    "source_evidence": str(prior), "sent": last,
                    "last_returned_stage": review.get("stage"),
                    "outcome": "unknown: native connection disappeared before result",
                    "recovery": "same thread and source, inspect existing artifacts; do not replay old decision"})
            else:
                # Native host disappeared after the exact approved design
                # handoff, before authoring requirements. Confirm persisted
                # approved bytes and the real owner before ordinary resume.
                items = [r["item"] for r in records if "item" in r]
                owner = next((unwrap(i["result"]) for i in reversed(items)
                    if i.get("server") == "upf_discovery" and i.get("tool") == "upf_discovery_entry"
                    and i.get("status") == "completed" and i.get("result")
                    and not i["result"].get("isError")), {})
                handoff = owner.get("handoff") or {}
                state = owner.get("state") or {}
                design = (project / handoff.get("title", "")).resolve()
                last_item = items[-1] if items else {}
                if not (handoff.get("kind") == "prepare-requirements"
                        and handoff.get("nextAction") == {"plugin": "bmad-method", "skill": "bmad-prd"}
                        and handoff.get("approval", {}).get("instance") == state.get("approvedInstance")
                        and handoff.get("approval", {}).get("session") == state.get("session")
                        and isinstance(state.get("approvedInstance"), str)
                        and design.is_relative_to(project) and design.is_file()
                        and "sha256:" + hashlib.sha256(design.read_bytes()).hexdigest() == handoff.get("revision")
                        and last_item.get("type") == "commandExecution"
                        and "bmad-prd/SKILL.md" in last_item.get("command", "")
                        and last_item.get("exitCode") == 0):
                    raise QualificationFailure("No verified interrupted native owner handoff to reconcile")
                write_json(evidence / "interrupted-owner-handoff.json", {
                    "source_evidence": str(prior), "owner": handoff["nextAction"],
                    "design": handoff["title"], "revision": handoff["revision"],
                    "outcome": "unknown: host stopped after exact approved design handoff",
                    "recovery": "same thread and source; preserve approved design and inspect native outputs"})
            resume_prompt = ("Resume work on DAY-002." if args.entry == "backlog" else "Resume work on the due-date idea.")
        elif offered_skip(failure):
            resume_prompt = "Skip the questions and use reasonable assumptions within the stated scope."
        else:
            records = [json.loads(line) for line in (prior / "observed.jsonl").read_text().splitlines()]
            items = [r["item"] for r in records if "item" in r]
            calls = [(i["server"], i["tool"], unwrap(i["result"])) for i in items
                     if i.get("type") == "mcpToolCall" and i.get("result") and i.get("status") == "completed"
                     and not i["result"].get("isError")]
            final = next((i["text"] for i in reversed(items) if i.get("type") == "agentMessage"), "")
            resume_story = offered_story(calls, final)
            resume_prompt = None if resume_story is None else resume_story["prompt"]
            if args.entry == "chat" and offered_account_scope(final) and offered_account_scope(failure):
                resume_prompt = ACCOUNT_SCOPE_REPLY
                resume_story = None
                write_json(evidence / "bounded-product-clarification.json", {"question": final, "answer": resume_prompt})
            if not resume_prompt:
                # A harness interruption at a narrowly scoped read-only CWP
                # tool-consent boundary is a real re-entry/recovery test.
                last = records[-1] if records else {}
                req = last.get("params", {})
                meta = req.get("_meta") or {}
                if (last.get("host_request") == "mcpServer/elicitation/request"
                    and req.get("threadId") == result["thread"]
                    and req.get("serverName") == "workflow-integrations"
                    and meta.get("codex_approval_kind") == "mcp_tool_call"
                    and meta.get("tool_name") == "workflow_tracking_status"
                    and meta.get("tool_params") == {}):
                    resume_prompt = ("Resume work on DAY-002." if args.entry == "backlog" else "Resume work on the due-date idea.")
                else:
                    raise QualificationFailure("No legitimate native user decision or test-only consent interruption was recorded")
        resume_thread = result["thread"]
        if args.entry == "chat":
            proof = json.loads((prior / "chat-intake.json").read_text())
            assert proof["project"] == str(project) and proof["thread"] == resume_thread
            assert verify_chat_intake(proof["item"])
            write_json(evidence / "chat-intake.json", proof)
        write_json(evidence / "resumed-from.json", result)
    else:
        project = pathlib.Path(tempfile.mkdtemp(prefix="upf-real-journey-", dir=evidence))
    dist = args.distribution.resolve()
    result = {"status": "failed", "project": str(project), "version": args.version, "entry": args.entry}
    host = None
    history = DecisionHistory(evidence, history_source)
    try:
        if resume_thread is None and not resume_setup:
            if args.baseline_git and args.baseline_revision:
                assert re.fullmatch(r"[0-9a-f]{40}", args.baseline_revision), "Require an exact immutable source commit"
                origin = args.baseline_git.resolve()
                archive = subprocess.check_output(["git", "-C", str(origin), "archive", "--format=tar", args.baseline_revision], timeout=60)
                with tarfile.open(fileobj=io.BytesIO(archive)) as f:
                    # Chat-only qualification must have no equivalent pre-existing
                    # draft to select. Exclude only that scenario's input file
                    # from the disposable archive, not from the source checkout.
                    f.extractall(project, members=[m for m in f.getmembers()
                        if not (args.entry == "chat" and m.name == "backlog/DAY-002-due-dates.md")],
                        filter="data")
                result["baseline_revision"] = args.baseline_revision
                assert (project / "lib/presentation/task_list_page.dart").is_file(), "Real task screen is absent from baseline"
            elif args.baseline_git or args.baseline_revision:
                raise QualificationFailure("Baseline source and immutable revision are both required")
            else:
                (project / "backlog").mkdir()
                (project / "backlog/README.md").write_text("| ID |\n| --- |\n| DAY-002 |\n")
                (project / "lib").mkdir()
                (project / "lib/tasks.ts").write_text("export type Task = { title: string; done: boolean };\n")
            # The complete deterministic product request is the test's input,
            # not an intermediate generated artifact. Product source stays exact.
            if args.entry == "backlog":
                (project / "backlog/DAY-002-due-dates.md").write_text(SCENARIO)
            else:
                index = project / "backlog/README.md"
                index.write_text("".join(line for line in index.read_text().splitlines(keepends=True)
                                        if not line.startswith("| DAY-002 |")))
                assert not (project / "backlog/DAY-002-due-dates.md").exists(), "Chat scenario has a matching draft"
            (project / "AGENTS.md").write_text("# Qualification fixture\nStop at a native Story Ready preview. Do not approve Ready or Start or edit product code.\n")
            run(project, ["git", "init", "-b", "develop"])
            run(project, ["git", "add", "-A"])
            run(project, ["git", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "Synthetic qualification fixture"])
            plan = evidence / "setup-input.json"
            write_json(plan, {"hosts": ["codex"], "python": "python3.12", "workflows": ["discovery", "project-tracking", "continuity", "implementation", "knowledge"], "pluginRoots": [],
                              "steps": ["settings", "cli", "skills", "dependencies", "knowledge-runtime", "knowledge-settings", "knowledge-content", "knowledge-server", "host-discovery", "tracker"],
                              "consent": {"codexQuestions": True, "headlessDiscovery": True}, "knowledge": {"knowledgeRoot": "docs/Knowledge", "documentMode": "shared", "docsRoot": "docs", "vaultRoot": "docs"},
                              "answers": {"language": "en", "artifactsPath": "docs", "continuity": {"journalRoot": "docs/Agent_Sessions"}, "tracker": {"adapter": "local", "values": {}}}})
            with (evidence / "install.log").open("w") as out:
                run(project, ["node", str(dist / "install.mjs"), "--version", args.version,
                              "--source", str(dist / f"unified-plugin-framework-{args.version}.tar.gz"),
                              "--checksums", str(dist / "SHA256SUMS"), "--project", str(project), "--input", str(plan)],
                    stdout=out, stderr=subprocess.STDOUT, timeout=240)
        # Native hook trust is separate from project trust. Read exact hashes
        # from the host; trust only the two verified installer-owned orientation
        # commands, process-locally. Never modify ~/.codex/config.toml.
        preflight_dir = evidence / "hook-preflight"
        preflight_dir.mkdir()
        probe = Host(project, preflight_dir, args.model, args.timeout)
        try:
            rows = probe.call("hooks/list", {"threadId": probe.thread})
            write_json(preflight_dir / "hooks.json", rows)
        finally:
            probe.close()
        import shlex
        expected_script = project / ".upf-tools/distributions" / args.version / "packages/cli/scripts/codex-orientation.py"
        if args.resume_abt_upgrade_log:
            actual_project_hooks = [h for row in rows.get("data", []) for h in row.get("hooks", [])
                                    if h.get("sourcePath") == str(project / ".codex/hooks.json")]
            orientation_events = {"sessionStart", "userPromptSubmit"}
            current_orientation = {h.get("eventName") for h in actual_project_hooks
                                   if str(expected_script) in shlex.split(h.get("command", ""))}
            if not orientation_events.issubset(current_orientation):
                prior_version = json.loads((evidence / "verified-abt-owner-recovery.json").read_text())["review"]["prior_version"]
                retained = verify_retained_orientation(project, args.version, prior_version)
                expected_script = pathlib.Path(retained["script"])
                write_json(evidence / "retained-orientation-readback.json", retained)
        maks = str(project / ".upf-tools/bin/maks")
        continuity = str(project / ".upf-tools/plugins/agent-continuity/source/skills/session-continue/scripts/lifecycle.py")
        def identity(h):
            fields = shlex.split(h.get("command", ""))
            if not fields:
                raise QualificationFailure("Empty hook command")
            exe = pathlib.Path(fields[0]).name
            if exe in {"python3", "python3.12"}:
                fields[0] = "python"
            return h["eventName"], tuple(fields)
        expected = {
            ("sessionStart", ("python", "-I", str(expected_script), str(project))),
            ("userPromptSubmit", ("python", "-I", str(expected_script), str(project))),
            ("sessionStart", (maks, "orient")),
            ("userPromptSubmit", (maks, "inject")),
            ("preToolUse", (maks, "gate")),
            ("postToolUse", (maks, "observe-query", "--launcher", maks)),
            ("stop", (maks, "session-end")),
            ("sessionStart", ("python", continuity, "--project", str(project), "--root", "docs/Agent_Sessions", "--host", "codex")),
            ("stop", ("python", continuity, "--project", str(project), "--root", "docs/Agent_Sessions", "--host", "codex")),
        }
        hooks = [h for row in rows.get("data", []) for h in row.get("hooks", [])
                 if h.get("sourcePath") == str(project / ".codex/hooks.json")]
        actual = {identity(h) for h in hooks}
        if len(hooks) != len(expected) or actual != expected:
            raise QualificationFailure(f"Installed hook identities differ: expected {expected-actual}, unexpected {actual-expected}")
        if not all(h.get("enabled") and re.fullmatch(r"sha256:[0-9a-f]{64}", h.get("currentHash", "")) for h in hooks):
            raise QualificationFailure("Installed native hook verification failed")
        host = Host(project, evidence, args.model, args.timeout,
                    trusted_hooks={h["key"]: h["currentHash"] for h in hooks}, resume_thread=resume_thread)
        verified = host.call("hooks/list", {"threadId": host.thread})
        write_json(evidence / "verified-hooks.json", verified)
        trusted = [h for row in verified.get("data", []) for h in row.get("hooks", [])
                   if h.get("sourcePath") == str(project / ".codex/hooks.json")]
        if len(trusted) != len(expected) or any(h.get("trustStatus") not in {"trusted", "managed"} for h in trusted):
            raise QualificationFailure("The native host did not confirm all exact native fixture hooks trusted")
        if resume_setup:
            def read_handoffs():
                reply = run(project, ["node", ".upf-tools/bin/agent-plugin", "project", "handoffs",
                    "--project", str(project)], capture_output=True)
                outcome = json.loads(reply.stdout)
                host.record({"native_setup_handoffs": outcome})
                assert outcome.get("ok"), "Native setup read failed"
                return outcome["value"]
            pending = read_handoffs()
            if pending.get("status") == "pending" and pending.get("tasks") == ["knowledge-discovery"]:
                host.turn("Use the project-bootstrap skill to finish setup.")
                pending = read_handoffs()
            # Native list returns status=pending even when zero tasks remain.
            # An exact native claim readback verifies the owner has marked the
            # sole accepted setup task done; no synthetic receipt or bypass.
            if pending == {"status": "pending", "tasks": [], "requiredSetup": []}:
                claim = run(project, ["node", ".upf-tools/bin/agent-plugin", "project", "handoffs",
                    "--project", str(project), "--claim", "knowledge-discovery"], capture_output=True)
                outcome = json.loads(claim.stdout)
                host.record({"native_setup_claim_readback": outcome})
                assert outcome == {"ok": True, "value": {"status": "ready"}}, f"Native setup claim readback differs: {outcome}"
            else:
                assert pending.get("status") == "ready", f"Native setup handoff did not finish: {pending}"
        final = qualify(host, resume_prompt or ("I want to work on DAY-002." if args.entry == "backlog" else "I want to work on this idea:\n" + SCENARIO.split("\n", 1)[1].strip()), args.entry, history, resume_story)
        if args.resume_abt_upgrade_log and not (evidence / "native-abt-repair-readback.json").is_file():
            raise QualificationFailure("Native Ready preview without proven ABT repair is not qualification success")
        result.update(status="passed", ready=final["ready"], story=final["story"], thread=host.thread)
    except (QualificationFailure, AssertionError, subprocess.SubprocessError, OSError, KeyError) as err:
        result["failure"] = str(err)
        if host is not None:
            result["thread"] = host.thread
    finally:
        if host:
            host.close()
        write_json(evidence / "result.json", result)
        print(json.dumps(result, indent=2), flush=True)
    return 0 if result["status"] == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())

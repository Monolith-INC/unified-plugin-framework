#!/usr/bin/env python3
"""Read the release's routing playbook and supply guidance, never execute a workflow."""

import json
from pathlib import Path
import subprocess
import sys


REQUIRED_HANDOFFS = {
    "knowledge-discovery": "populate the project knowledge store",
    "review-setup": "configure review providers",
    "continuity-setup": "configure the Continuity journal",
    "host-sign-in": "complete host sign-in",
}


def pending_setup(project: Path, cli: Path) -> str:
    """Ask the shipped read-only handoff command, never read untrusted task contents here."""
    if not (project / ".upf-tools/pending-tasks.json").is_file():
        return ""
    try:
        result = subprocess.run(
            ["node", str(cli), "project", "handoffs", "--project", str(project)],
            capture_output=True, text=True, cwd=project, timeout=4, check=False,
        )
        reply = json.loads(result.stdout)
        value = reply.get("value", {})
        if result.returncode or reply.get("ok") is not True or value.get("status") != "pending":
            return "UPF could not verify the pending setup record. Use project-bootstrap to check it before making setup changes."
        kinds = value.get("tasks", [])
        labels = [REQUIRED_HANDOFFS[kind] for kind in REQUIRED_HANDOFFS if kind in kinds]
    except (OSError, TypeError, ValueError, AttributeError, subprocess.TimeoutExpired):
        return "UPF could not check pending setup. If setup was incomplete, use project-bootstrap; do not infer readiness."
    if not labels:
        return ""
    return ("Verified setup still pending: " + "; ".join(labels) + ". "
            "For the first request about this project, invoke the installed project-bootstrap skill before answering "
            "or starting work. This includes read-only questions about the project: finding the answer in a README "
            "does not complete setup. Finish only the verified, already-authorized steps. "
            "Keep the original request and resume it after verifying readiness. If a permission or prerequisite "
            "is missing, report that blocker and preserve the request; do not bypass it.")


def orientation(payload: dict, project: Path, playbook: Path) -> dict:
    event = payload.get("hook_event_name")
    if event not in ("SessionStart", "UserPromptSubmit"):
        return {}
    if event == "SessionStart" and payload.get("source") not in {"startup", "resume"}:
        return {}
    cwd = payload.get("cwd")
    if not isinstance(cwd, str) or not Path(cwd).is_absolute():
        return {}
    if not Path(cwd).resolve().is_relative_to(project.resolve()):
        return {}
    setup = pending_setup(project, Path(__file__).resolve().parents[1] / "dist/index.js")
    if event == "UserPromptSubmit":
        return {"hookSpecificOutput": {"hookEventName": event, "additionalContext": setup}} if setup else {}
    markdown = playbook.read_text(encoding="utf-8")
    section = markdown.split("## SessionStart orientation\n", 1)[1].split("\nRecord the lifecycle", 1)[0].strip()
    context = (setup + "\n\n" if setup else "") + section
    return {"hookSpecificOutput": {
        "hookEventName": "SessionStart",
        "additionalContext": "## Using Unified Plugin Framework\n\n" + context,
    }}


def main() -> None:
    try:
        payload = json.loads(sys.stdin.read(65536))
        project = Path(sys.argv[1])
        playbook = Path(__file__).resolve().parents[3] / "docs/architecture/delivery-checkpoints.md"
        result = orientation(payload, project, playbook) if isinstance(payload, dict) else {}
    except (ValueError, IndexError, OSError):
        result = {}
    print(json.dumps(result))


if __name__ == "__main__":
    main()

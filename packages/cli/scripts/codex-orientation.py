#!/usr/bin/env python3
"""Read the release's routing playbook and supply guidance, never execute a workflow."""

import json
from pathlib import Path
import sys


def orientation(payload: dict, project: Path, playbook: Path) -> dict:
    if payload.get("hook_event_name") != "SessionStart" or payload.get("source") not in {"startup", "resume"}:
        return {}
    cwd = payload.get("cwd")
    if not isinstance(cwd, str) or not Path(cwd).is_absolute():
        return {}
    if not Path(cwd).resolve().is_relative_to(project.resolve()):
        return {}
    markdown = playbook.read_text(encoding="utf-8")
    section = markdown.split("## SessionStart orientation\n", 1)[1].split("\nRecord the lifecycle", 1)[0].strip()
    return {"hookSpecificOutput": {
        "hookEventName": "SessionStart",
        "additionalContext": "## Using Unified Plugin Framework\n\n" + section,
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

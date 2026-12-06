"""Exercise the shared checkout guard with Codex and Claude hook payloads."""

import json
from pathlib import Path
import subprocess
import sys
import unittest


GUARD = Path(__file__).resolve().parents[1] / "single-checkout.py"


def run(tool: str, command: str = "") -> subprocess.CompletedProcess:
    return subprocess.run(
        (sys.executable, str(GUARD)),
        input=json.dumps({"tool_name": tool, "tool_input": {"command": command}}),
        text=True, capture_output=True, check=False,
    )


class SingleCheckoutTests(unittest.TestCase):
    def test_blocks_checkout_creation(self):
        for command in (
            'git clone repo copy',
            'git -C "/tmp/space dir" -c advice.detachedHead=false worktree add --detach ../copy',
            'git status && /usr/bin/git --git-dir=.git worktree add copy main',
            'pwd\ngit worktree move ../existing ../copy',
            'gh repo clone owner/repo copy',
            'bash -lc "git clone repo copy"',
            'GIT_TRACE=1 git clone repo copy',
        ):
            with self.subTest(command=command):
                self.assertEqual(run("Bash", command).returncode, 2)
                self.assertEqual(run("functions.exec_command", command).returncode, 2)

    def test_preserves_normal_local_and_remote_git(self):
        for command in (
            'git status; git switch -c feature/AGE-271-example',
            'git worktree list --porcelain',
            'git add AGENTS.md && git commit -m "Document git clone and worktree add"',
            'git pull --ff-only origin main && git push',
            'echo "git clone is not allowed"',
        ):
            with self.subTest(command=command):
                self.assertEqual(run("Bash", command).returncode, 0)

    def test_blocks_native_creation_and_allows_unrelated_tools(self):
        self.assertEqual(run("mcp__codex_app__create_worktree").returncode, 2)
        self.assertEqual(run("mcp__codex_app__restore_worktree").returncode, 2)
        self.assertEqual(run("mcp__codex_app__get_worktree_creation_status").returncode, 0)
        self.assertEqual(run("Read").returncode, 0)


if __name__ == "__main__":
    unittest.main()

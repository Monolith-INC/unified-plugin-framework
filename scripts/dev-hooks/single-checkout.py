#!/usr/bin/env python3
"""Block checkout creation in UPF agent shell and worktree tools."""

import json
from pathlib import PurePath
import re
import shlex
import sys


SHELLS = frozenset({"Bash", "bash", "sh", "zsh", "dash", "exec_command", "shell_command"})
WORKTREE_TOOLS = frozenset({"create_worktree", "restore_worktree"})
SEPARATORS = re.compile(r"[;&|()\n]+")
ASSIGNMENT = re.compile(r"[A-Za-z_][A-Za-z_0-9]*=")
GIT_VALUE_OPTIONS = frozenset({"-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env", "--super-prefix"})
MESSAGE = "Use the existing UPF project folder and switch branches in place. New clones and worktrees are not allowed."


def tool_name(name: str) -> str:
    return re.split(r"__|\.", name)[-1]


def tokens(command: str) -> tuple[str, ...]:
    lexer = shlex.shlex(command, posix=True, punctuation_chars=";&|()\n")
    lexer.whitespace = " \t\r"
    lexer.whitespace_split = True
    return tuple(lexer)


def commands(words: tuple[str, ...]) -> tuple[tuple[str, ...], ...]:
    boundaries = (-1, *(
        idx for idx, word in enumerate(words) if SEPARATORS.fullmatch(word)
    ), len(words))
    return tuple(words[a + 1:b] for a, b in zip(boundaries, boundaries[1:]))


def git_subcommand(words: tuple[str, ...]) -> tuple[str, ...]:
    match words:
        case (option, _, *rest) if option in GIT_VALUE_OPTIONS:
            return git_subcommand(tuple(rest))
        case (option, *rest) if option.startswith("-"):
            return git_subcommand(tuple(rest))
        case _:
            return words


def creates_checkout(words: tuple[str, ...]) -> bool:
    match words:
        case (head, *rest) if ASSIGNMENT.match(head) or head in {"env", "command", "exec", "sudo"}:
            return creates_checkout(tuple(rest))
        case (exe, *rest) if PurePath(exe).name == "git":
            match git_subcommand(tuple(rest)):
                case ("clone", *_) | ("worktree", "add" | "move", *_):
                    return True
                case _:
                    return False
        case (exe, "repo", "clone", *_) if PurePath(exe).name == "gh":
            return True
        case (exe, options, script, *_) if PurePath(exe).name in SHELLS and options.startswith("-") and "c" in options:
            return blocked_shell(script)
        case _:
            return False


def blocked_shell(command: str) -> bool:
    return any(map(creates_checkout, commands(tokens(command))))


def blocked(event: dict) -> bool:
    match tool_name(event["tool_name"]):
        case name if name in WORKTREE_TOOLS:
            return True
        case name if name in SHELLS:
            return blocked_shell(event["tool_input"]["command"])
        case _:
            return False


def main() -> int:
    try:
        match blocked(json.load(sys.stdin)):
            case True:
                print(f"Blocked: {MESSAGE}", file=sys.stderr)
                return 2
            case False:
                return 0
    except (KeyError, TypeError, ValueError, AttributeError):
        print("Blocked: could not inspect the tool request. Use a direct command in the existing checkout.", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())

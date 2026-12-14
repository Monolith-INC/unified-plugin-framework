"""Locked and recoverable filesystem changes for the local Markdown board."""

from __future__ import annotations

import json
import os
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import asdict, dataclass
from fcntl import LOCK_EX, flock
from pathlib import Path
from tempfile import NamedTemporaryFile

from scripts.integrations.contracts import IntegrationError


@dataclass(frozen=True)
class FileEdit:
    path: str
    before: str | None
    after: str | None


def confined(root: Path, filename: str) -> Path:
    path = root / filename
    if not path.is_relative_to(root) or path.resolve() != path:
        raise IntegrationError(
            "unsafe_path",
            f"Path is outside the board or crosses a symbolic link: {filename}",
        )
    return path


def read_text(path: Path) -> str | None:
    try:
        return path.read_text(encoding="utf-8")
    except FileNotFoundError:
        return None


def write_text(path: Path, content: str, *, exclusive: bool = False) -> Path:
    """Publish after the staged contents are flushed, respecting a new-file reservation."""
    with NamedTemporaryFile(
        mode="w", encoding="utf-8", dir=path.parent, delete=False
    ) as staged:
        temporary = Path(staged.name)
        staged.write(content)
        staged.flush()
        os.fsync(staged.fileno())
    try:
        if exclusive:
            os.link(temporary, path)
        else:
            os.replace(temporary, path)
        return path
    finally:
        temporary.unlink(missing_ok=True)


@contextmanager
def board_lock(root: Path) -> Iterator[Path]:
    with confined(root, ".markdown-board.lock").open("a") as handle:
        flock(handle, LOCK_EX)
        yield root


def preflight(
    vault: Path, edits: tuple[FileEdit, ...], *, restarting: bool
) -> tuple[FileEdit, ...]:
    def is_safe(edit: FileEdit) -> bool:
        current = read_text(confined(vault, edit.path))
        return current == edit.before or (restarting and current == edit.after)

    match next((edit for edit in edits if not is_safe(edit)), None):
        case None:
            return edits
        case edit:
            raise IntegrationError(
                "board_write_conflict",
                f"{edit.path} changed. Preserve both versions, reconcile the file, then retry the board action.",
            )


def apply_edits(vault: Path, edits: tuple[FileEdit, ...]) -> tuple[str, ...]:
    def apply(edit: FileEdit) -> str:
        path = confined(vault, edit.path)
        match edit.after, read_text(path):
            case desired, current if desired == current:
                return edit.path
            case _, current if current != edit.before:
                raise IntegrationError(
                    "board_write_conflict", f"{edit.path} changed during board repair."
                )
            case None, _:
                path.unlink()
            case str(desired), current:
                write_text(path, desired, exclusive=current is None)
        return edit.path

    return tuple(map(apply, edits))


def recover(vault: Path, journal: Path) -> tuple[str, ...]:
    match read_text(journal):
        case None:
            return ()
        case str(contents):
            edits = tuple(FileEdit(**entry) for entry in json.loads(contents))
            recovered = apply_edits(vault, preflight(vault, edits, restarting=True))
            journal.unlink()
            return recovered


def commit_edits(
    vault: Path, journal: Path, edits: tuple[FileEdit, ...]
) -> tuple[str, ...]:
    changes = tuple(edit for edit in edits if edit.before != edit.after)
    if not changes:
        return ()
    preflight(vault, changes, restarting=False)
    write_text(journal, json.dumps(tuple(map(asdict, changes))) + "\n", exclusive=True)
    return recover(vault, journal)

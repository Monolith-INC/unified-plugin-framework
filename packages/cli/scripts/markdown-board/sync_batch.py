"""Prepare one review for template-driven changes to linked descriptions."""

from __future__ import annotations

from dataclasses import dataclass

from board_format import shape_body
from board_import import canonical, digest, stored_identity
from board_store import BoardNote, MarkdownBoardStore
from board_sync import local_projection, queue_write, save_sync, stored_sync
from scripts.integrations.contracts import IntegrationError
from sync_connector import RemoteItem, SyncConnector
from sync_rules import Baseline, queued_fields


@dataclass(frozen=True)
class FormattingEdit:
    note: BoardNote
    source_id: str
    remote: RemoteItem
    description: str
    state: dict
    base: Baseline


def proposed_edit(
    board: MarkdownBoardStore, note: BoardNote, connector: SyncConnector
) -> FormattingEdit | str:
    identity, local, saved = (
        stored_identity(note),
        local_projection(note),
        stored_sync(note),
    )
    if identity is None or local is None or saved is None:
        return "The linked description has no verified synchronization baseline."
    state, base = saved
    if "write_intent" in state or queued_fields(base, local) or state.get("conflicts"):
        return "Resolve queued edits or conflicts first."
    try:
        remote = connector.read(identity.source_id)
    except (IntegrationError, OSError, TimeoutError):
        return "The configured source could not be read."
    if remote.projection != base.remote:
        return "The source changed since the last synchronization. Reconcile it first."
    if "description" not in connector.writable(remote):
        return "The configured connector cannot conditionally update the description."
    # Mirror the selected outline and source text only. Local notes and metadata stay local.
    description = shape_body(
        local.title,
        local.description,
        board.templates.headings[str(note.record["kind"])],
    ).rstrip()
    return FormattingEdit(note, identity.source_id, remote, description, state, base)


def formatting_batch(
    board: MarkdownBoardStore,
    connector: SyncConnector,
    selected: frozenset[str] = frozenset(),
) -> tuple[dict, tuple[FormattingEdit, ...]]:
    candidates = tuple(
        note
        for note in board.notes()
        if note.ticket.fields.get("sync_format_pending")
        and connector.matches(stored_identity(note))
        and (not selected or str(note.record["id"]) in selected)
    )
    if selected - {str(note.record["id"]) for note in candidates}:
        raise IntegrationError(
            "format_selection_changed",
            "Select only linked tickets with pending formatting changes.",
        )
    proposals = tuple(proposed_edit(board, note, connector) for note in candidates)
    edits = tuple(edit for edit in proposals if isinstance(edit, FormattingEdit))
    report = {
        "scope": connector.scope,
        "selection": tuple(sorted(selected)),
        "items": tuple(
            {
                "id": edit.note.record["id"],
                "source_id": edit.source_id,
                "revision": edit.remote.revision,
                "before": edit.remote.projection.description,
                "after": edit.description,
                "snapshot": digest(edit.note.contents.encode()),
            }
            for edit in edits
        ),
        "blocked": tuple(
            {"id": note.record["id"], "reason": proposal}
            for note, proposal in zip(candidates, proposals, strict=True)
            if isinstance(proposal, str)
        ),
    }
    return {**report, "approval_digest": digest(canonical(report).encode())}, edits


def apply_formatting_batch(
    board: MarkdownBoardStore,
    connector: SyncConnector,
    approved_digest: str,
    selected: frozenset[str] = frozenset(),
) -> dict:
    report, edits = formatting_batch(board, connector, selected)
    if report["approval_digest"] != approved_digest:
        raise IntegrationError(
            "format_preview_stale",
            "Review the current formatting batch before applying.",
        )

    def apply(edit: FormattingEdit) -> dict:
        outcome = (
            save_sync(board, edit.note, edit.state, format_pending=False)
            if (edit.description == edit.remote.projection.description)
            else queue_write(
                board,
                edit.note,
                connector,
                edit.source_id,
                edit.remote,
                edit.state,
                edit.base,
                {"description": edit.description},
                format_only=True,
            )
        )
        return {"id": outcome.local_id, "phase": outcome.phase}

    return {"items": tuple(map(apply, edits)), "blocked": report["blocked"]}

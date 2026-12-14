"""Synchronize linked notes with a recoverable, revision-checked write intent."""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass, replace
from types import MappingProxyType

from board_format import (
    SOURCE_END,
    SOURCE_START,
    MarkdownTicket,
    linked_description,
    with_linked_description,
)
from board_import import (
    apply_import,
    canonical,
    digest,
    preview_import,
    stored_identity,
)
from board_store import BoardNote, MarkdownBoardStore
from import_sources import STATE_MAP, ImportIssue, make_item, tracker_data
from scripts.integrations.contracts import IntegrationError
from sync_connector import RemoteItem, SyncConnector, logical_state
from sync_rules import Baseline, Projection, accept_fields, decide, queued_fields

UNAVAILABLE = frozenset(
    ("connection_unavailable", "provider_timeout", "provider_unavailable")
)
DELETED = frozenset(("confirmed_deleted", "work_item_deleted"))
ACCESS = frozenset(("forbidden", "permission_denied", "unauthorized", "auth_required"))
MISSING = frozenset(("not_found", "work_item_not_found", "missing_item"))


@dataclass(frozen=True)
class SyncOutcome:
    local_id: str
    phase: str
    pending: tuple[str, ...] = ()


def read_note(board: MarkdownBoardStore, ref: str) -> BoardNote:
    path, record = board._find_record(ref)
    return board._read_note(path, str(record["state"]))


def local_projection(note: BoardNote) -> Projection | None:
    match linked_description(note.ticket.body):
        case None:
            return None
        case str(description):
            return Projection(
                str(note.record["title"]), description, str(note.record["state"])
            )


def stored_sync(note: BoardNote) -> tuple[dict, Baseline] | None:
    try:
        state = note.ticket.fields["sync"]
        raw = state["base"]
        return dict(state), Baseline(
            Projection(**raw["local"]), Projection(**raw["remote"])
        )
    except (KeyError, TypeError):
        return None


def save_sync(
    board: MarkdownBoardStore,
    note: BoardNote,
    state: dict,
    *,
    pulls: dict[str, str] | None = None,
    format_pending: bool | None = None,
) -> SyncOutcome:
    changes = pulls or {}
    fields = {
        **note.ticket.fields,
        "sync": json.loads(json.dumps(state)),
        **(
            {board.templates.fields["title"]: changes["title"]}
            if "title" in changes
            else {}
        ),
        **(
            {"sync_format_pending": format_pending}
            if format_pending is not None
            else {}
        ),
    }
    body = (
        with_linked_description(note.ticket.body, changes["description"])
        if "description" in changes
        else note.ticket.body
    )
    board.reconcile_note(
        note,
        state=changes.get("state"),
        updated_ticket=MarkdownTicket(MappingProxyType(fields), body),
    )
    return SyncOutcome(
        str(note.record["id"]), str(state["phase"]), tuple(state.get("pending", ()))
    )


def error_phase(error: IntegrationError) -> str:
    match error.code:
        case code if code in DELETED:
            return "source_deleted"
        case code if code in ACCESS:
            return "access_lost"
        case code if code in MISSING:
            return "source_unavailable"
        case code if code in UNAVAILABLE or error.retryable:
            return "offline"
        case _:
            return "source_read_failed"


def matches_write(remote: RemoteItem, wanted: dict[str, str]) -> bool:
    return all(
        getattr(remote.projection, field) == value for field, value in wanted.items()
    )


def acknowledge(
    state: dict, base: Baseline, staged: dict, observed_local: Projection | None
) -> tuple[dict, bool]:
    local = {**asdict(base.local), **staged["local"]}
    remote = {**asdict(base.remote), **staged["changes"]}
    blocked = tuple(
        entry["field"]
        for entry in (*state.get("conflicts", ()), *state.get("blocked", ()))
    )
    queued = tuple(
        field
        for field, value in local.items()
        if observed_local is not None and getattr(observed_local, field) != value
    )
    phase = (
        "conflict"
        if state.get("conflicts")
        else ("pending" if blocked or queued or state.get("task_issues") else "linked")
    )
    return {
        **{key: value for key, value in state.items() if key != "write_intent"},
        "base": {"local": local, "remote": remote},
        "phase": phase,
        "pending": (*blocked, *queued),
    }, bool(staged.get("format_only"))


def execute_intent(
    board: MarkdownBoardStore,
    note: BoardNote,
    connector: SyncConnector,
    source_id: str,
    observed: RemoteItem,
    state: dict,
    base: Baseline,
) -> SyncOutcome:
    """Read back an uncertain write before retrying the same revision-guarded request."""
    staged = state["write_intent"]
    wanted = staged["changes"]
    observed_local = local_projection(note)
    match matches_write(observed, wanted), observed.revision == staged["revision"]:
        case True, _:
            accepted, clear_format = acknowledge(state, base, staged, observed_local)
            return save_sync(
                board, note, accepted, format_pending=False if clear_format else None
            )
        case False, False:
            # A different remote revision cannot reuse the saved request.
            different = tuple(
                {
                    "field": field,
                    "local": value,
                    "remote": getattr(observed.projection, field),
                }
                for field, value in wanted.items()
                if getattr(observed.projection, field)
                not in (value, getattr(base.remote, field))
            )
            conflicted = {
                **{key: value for key, value in state.items() if key != "write_intent"},
                "phase": "conflict" if different else "pending",
                "pending": tuple(wanted),
                "conflicts": different,
            }
            return save_sync(board, note, conflicted)
        case _:
            if (
                observed_local is None
                or (wanted.get("state") == "done" and not board.verify_completion(note))
                or any(
                    getattr(observed_local, field) != value
                    for field, value in staged["observed_local"].items()
                )
            ):
                awaiting = {
                    **{
                        key: value
                        for key, value in state.items()
                        if key != "write_intent"
                    },
                    "phase": "pending",
                    "pending": tuple(wanted),
                }
                return save_sync(board, note, awaiting)
            try:
                connector.write(source_id, observed, wanted)
                read_back = connector.read(source_id)
            except (IntegrationError, OSError, TimeoutError):
                read_back = None
            if read_back is not None and matches_write(read_back, wanted):
                accepted, clear_format = acknowledge(
                    state, base, staged, observed_local
                )
                return save_sync(
                    board,
                    note,
                    accepted,
                    format_pending=False if clear_format else None,
                )
            # The remote write could have succeeded. The persisted intent is recovered on the next read.
            return save_sync(
                board,
                note,
                {**state, "phase": "write_unconfirmed", "pending": tuple(wanted)},
            )


def queue_write(
    board: MarkdownBoardStore,
    note: BoardNote,
    connector: SyncConnector,
    source_id: str,
    observed: RemoteItem,
    state: dict,
    base: Baseline,
    wanted: dict[str, str],
    *,
    format_only: bool = False,
) -> SyncOutcome:
    observed_local = local_projection(note)
    staged = {
        **state,
        "phase": "write_pending",
        "pending": tuple(wanted),
        "write_intent": {
            "revision": observed.revision,
            "changes": wanted,
            "local": {} if format_only else wanted,
            "format_only": format_only,
            "observed_local": asdict(observed_local)
            if observed_local is not None
            else {},
        },
    }
    save_sync(board, note, staged)
    current = read_note(board, str(note.record["id"]))
    return execute_intent(board, current, connector, source_id, observed, staged, base)


def discover_tasks(
    board: MarkdownBoardStore,
    parent: BoardNote,
    connector: SyncConnector,
    remote: RemoteItem,
) -> tuple[str, ...]:
    if parent.record["kind"] not in ("user_story", "bug"):
        return ()
    source_id = remote.item.id
    try:
        children = connector.children(remote.item)
        known = frozenset(
            identity.source_id
            for note in board.notes()
            if (identity := stored_identity(note)) is not None
            and connector.matches(identity)
        )
        data = tuple(tracker_data(child, connector.project) for child in children)
        pending = tuple(row for row in data if not row["id"] or row["id"] not in known)

        def new_task(row: dict):
            if not row["id"]:
                return ImportIssue(
                    str(parent.record["id"]),
                    f"Source Task has no stable ID. Identify or import it manually: {row['title']}. {row['description']}",
                )
            if row["parent"] is not None and str(row["parent"]) != source_id:
                return ImportIssue(
                    str(row["id"]),
                    "The source returned a Task linked to a different parent.",
                )
            try:
                item = make_item(
                    str(row["id"]),
                    row,
                    provider=connector.provider,
                    scope=connector.scope,
                    parent=str(parent.record["id"]),
                )
                return item if item.kind == "task" else None
            except IntegrationError as error:
                return ImportIssue(str(row["id"]), str(error))

        outcomes = tuple(map(new_task, pending))
        issues = tuple(
            outcome for outcome in outcomes if isinstance(outcome, ImportIssue)
        )
        items = tuple(
            outcome
            for outcome in outcomes
            if outcome is not None and not isinstance(outcome, ImportIssue)
        )
        if not items:
            return tuple(issue.message for issue in issues)
        result = apply_import(board, preview_import(board, items, issues, frozenset()))
        return tuple(issue["message"] for issue in result["unresolved"])
    except (IntegrationError, OSError, TimeoutError) as error:
        # A board journal means local persistence was interrupted. Recover before reporting success.
        if board.journal.exists():
            raise
        return (f"Task discovery pending: {error}",)


def recover_prior_import(
    board: MarkdownBoardStore, note: BoardNote, remote: RemoteItem
) -> SyncOutcome:
    projection = remote.projection
    receipt = digest(canonical((projection.title, projection.description)).encode())
    if (
        SOURCE_START in note.ticket.body
        or SOURCE_END in note.ticket.body
        or note.ticket.fields.get("source_content_revision") != receipt
    ):
        return save_sync(
            board,
            note,
            {"phase": "baseline_required", "pending": ("verify_initial_baseline",)},
        )
    old_status = (
        str(note.ticket.fields.get("source_status") or "").lower().replace("_", " ")
    )
    base = Baseline(
        replace(projection, state=STATE_MAP.get(old_status, "backlog")),
        replace(projection, state=logical_state(old_status)),
    )
    return save_sync(
        board,
        note,
        {"phase": "linked", "base": asdict(base)},
        pulls={"description": projection.description},
    )


def synchronize(
    board: MarkdownBoardStore,
    ref: str,
    connector: SyncConnector,
    resolutions: dict[str, str] | None = None,
) -> SyncOutcome:
    note = read_note(board, ref)
    identity = stored_identity(note)
    if identity is None or not connector.matches(identity):
        return SyncOutcome(ref, "unlinked")
    local = local_projection(note)
    saved = stored_sync(note)
    if local is None and saved is not None:
        return save_sync(
            board,
            note,
            {
                **saved[0],
                "phase": "baseline_required",
                "pending": ("restore_linked_description",),
            },
        )
    if local is None or saved is None:
        try:
            source = connector.read(identity.source_id)
        except IntegrationError as error:
            return save_sync(
                board,
                note,
                {"phase": error_phase(error), "pending": ("verify_initial_baseline",)},
            )
        except (OSError, TimeoutError):
            return save_sync(
                board,
                note,
                {"phase": "offline", "pending": ("verify_initial_baseline",)},
            )
        return recover_prior_import(board, note, source)
    state, base = saved
    try:
        remote = connector.read(identity.source_id)
    except IntegrationError as error:
        return save_sync(
            board,
            note,
            {
                **state,
                "phase": error_phase(error),
                "pending": queued_fields(base, local),
            },
        )
    except (OSError, TimeoutError):
        return save_sync(
            board,
            note,
            {**state, "phase": "offline", "pending": queued_fields(base, local)},
        )
    if "write_intent" in state:
        return execute_intent(
            board, note, connector, identity.source_id, remote, state, base
        )

    writable = connector.writable(remote)
    if not connector.supports_state(local.state):
        writable = writable - {"state"}
    decisions = decide(
        base,
        local,
        remote.projection,
        writable=writable,
        completion_verified=board.verify_completion(note),
        resolutions=resolutions or {},
    )
    accepted = accept_fields(base, decisions)
    pulls = {
        entry.field: entry.remote
        for entry in decisions
        if entry.action == "pull" and entry.remote is not None
    }
    pushes = {
        entry.field: entry.local
        for entry in decisions
        if entry.action == "push" and entry.local is not None
    }
    conflicts = tuple(
        asdict(entry) for entry in decisions if entry.action == "conflict"
    )
    blocked = tuple(
        asdict(entry)
        for entry in decisions
        if entry.action.startswith("unsupported")
        or entry.action == "completion_pending"
    )
    tasks = discover_tasks(board, note, connector, remote)
    # Task adoption uses the same board and may have changed its snapshot.
    current = read_note(board, ref)
    next_state = {
        **state,
        "base": asdict(accepted),
        "phase": "conflict"
        if conflicts
        else ("pending" if blocked or tasks else "linked"),
        "pending": tuple(entry["field"] for entry in (*conflicts, *blocked)),
        "conflicts": conflicts,
        "blocked": blocked,
        "task_issues": tasks,
    }
    outcome = save_sync(board, current, next_state, pulls=pulls)
    match pushes:
        case {} if pushes:
            return queue_write(
                board,
                read_note(board, ref),
                connector,
                identity.source_id,
                remote,
                next_state,
                accepted,
                pushes,
            )
        case _:
            return outcome

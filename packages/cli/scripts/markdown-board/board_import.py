"""Preview and apply a bounded, explicitly selected batch of work items."""

from __future__ import annotations

import hashlib
import json
import os
import re
from collections import Counter
from dataclasses import asdict, dataclass, replace
from datetime import datetime, timezone
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import quote

from board_files import FileEdit, confined, read_text
from board_format import (
    IMPORTED_SOURCE,
    IMPORTED_SOURCE_UPDATE,
    SOURCE_DESCRIPTION_ISOLATED,
    format_ticket,
    managed_fields,
    quoted_imported_source,
    record_name,
    shape_body,
    with_linked_description,
)
from board_store import BoardNote, MarkdownBoardStore, template_profile
from import_sources import ImportIssue, SourceAttachment, SourceIdentity, SourceItem
from scripts.integrations.contracts import (
    WORK_ITEM_ROLES,
    IntegrationError,
    WorkItemKind,
)
from sync_connector import logical_state
from sync_rules import initial_sync


@dataclass(frozen=True)
class ImportChoice:
    item: SourceItem
    local_id: str
    parent_id: str | None
    action: str
    existing: BoardNote | None


@dataclass(frozen=True)
class ImportPreview:
    choices: tuple[ImportChoice, ...]
    issues: tuple[ImportIssue, ...]
    digest: str


def canonical(value: object) -> str:
    return json.dumps(
        value, sort_keys=True, ensure_ascii=False, default=str, separators=(",", ":")
    )


def digest(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def source_fingerprint(item: SourceItem) -> str:
    return digest(
        canonical(
            {
                **{
                    key: value
                    for key, value in vars(item).items()
                    if key
                    not in {
                        "selection",
                        "local_parent",
                        "parent_context",
                        "issues",
                        "attachments",
                    }
                },
                "attachments": tuple(
                    (attachment.source, attachment.filename, digest(attachment.content))
                    for attachment in item.attachments
                ),
            }
        ).encode()
    )


def source_content_revision(item: SourceItem) -> str:
    return digest(canonical((item.title, item.description)).encode())


def stored_identity(note: BoardNote) -> SourceIdentity | None:
    fields = note.ticket.fields
    keys = ("source_provider", "source_scope", "source_id")
    match tuple(fields.get(key) for key in keys):
        case (str(provider), str(scope), str(source_id)) if (
            provider and scope and source_id
        ):
            return SourceIdentity(provider, scope, source_id)
        case _:
            return None


def parent_identity(item: SourceItem) -> SourceIdentity | None:
    return (
        SourceIdentity(item.provider, item.scope, item.parent_source_id)
        if item.parent_source_id
        else None
    )


def order_items(items: tuple[SourceItem, ...]) -> tuple[SourceItem, ...]:
    identities = frozenset(item.identity for item in items if item.identity is not None)
    first = tuple(
        item
        for item in items
        if item.local_parent or parent_identity(item) not in identities
    )
    remaining = tuple(item for item in items if item not in first)
    return (
        (*first, *order_items(remaining)) if first and remaining else first or remaining
    )


def stored_parent(
    item: SourceItem, notes: tuple[BoardNote, ...], choices: tuple[ImportChoice, ...]
) -> tuple[str, str] | None:
    identity = parent_identity(item)
    match item.local_parent:
        case str(local_id):
            candidates = tuple(
                (str(note.record["id"]), str(note.record["kind"]))
                for note in notes
                if note.record["id"] == local_id
            )
        case _ if identity is not None:
            existing = tuple(
                (str(note.record["id"]), str(note.record["kind"]))
                for note in notes
                if stored_identity(note) == identity
            )
            proposed = tuple(
                (entry.local_id, entry.item.kind)
                for entry in choices
                if entry.item.identity == identity
            )
            candidates = existing or proposed
        case _:
            return None
    return candidates[0] if len(candidates) == 1 else None


def permits_parent(item: SourceItem, parent: tuple[str, str] | None) -> bool:
    match parent:
        case None:
            return (
                item.kind != "task"
                and item.local_parent is None
                and item.parent_source_id is None
            )
        case (_, parent_kind):
            return (
                WorkItemKind(item.kind)
                in WORK_ITEM_ROLES[WorkItemKind(parent_kind)].child_kinds
            )


def select_items(
    items: tuple[SourceItem, ...],
    notes: tuple[BoardNote, ...],
    next_id: int,
    merges: frozenset[str],
    choices: tuple[ImportChoice, ...] = (),
    issues: tuple[ImportIssue, ...] = (),
) -> tuple[tuple[ImportChoice, ...], tuple[ImportIssue, ...]]:
    match items:
        case ():
            return choices, issues
        case (item, *remaining):
            rest = tuple(remaining)
            existing = tuple(
                note
                for note in notes
                if item.identity is not None and stored_identity(note) == item.identity
            )
            parent = stored_parent(item, notes, choices)
            if len(existing) > 1:
                return select_items(
                    rest,
                    notes,
                    next_id,
                    merges,
                    choices,
                    (
                        *issues,
                        ImportIssue(
                            item.selection,
                            "Several local tickets match this source. Reconcile the duplicate references.",
                        ),
                    ),
                )
            if existing:
                note = existing[0]
                if note.record["kind"] != item.kind:
                    return select_items(
                        rest,
                        notes,
                        next_id,
                        merges,
                        choices,
                        (
                            *issues,
                            ImportIssue(
                                item.selection,
                                "The source and the local ticket have different types. Reconcile them before merging.",
                            ),
                        ),
                    )
                action = (
                    "unchanged"
                    if note.ticket.fields.get("source_snapshot")
                    == source_fingerprint(item)
                    and not note.ticket.fields.get("source_copy_pending")
                    else ("merge" if item.selection in merges else "review_merge")
                )
                choice = ImportChoice(
                    item,
                    str(note.record["id"]),
                    str(note.record["parentId"])
                    if note.record.get("parentId")
                    else None,
                    action,
                    note,
                )
                return select_items(
                    rest, notes, next_id, merges, (*choices, choice), issues
                )
            if not permits_parent(item, parent):
                context = "; ".join(item.parent_context)
                issue = ImportIssue(
                    item.selection,
                    "Select an eligible local parent or include its source and preview again."
                    + (f" Source context: {context}" if context else ""),
                )
                return select_items(
                    rest, notes, next_id, merges, choices, (*issues, issue)
                )
            choice = ImportChoice(
                item, f"{next_id:04d}", parent[0] if parent else None, "create", None
            )
            return select_items(
                rest, notes, next_id + 1, merges, (*choices, choice), issues
            )


def source_metadata(item: SourceItem) -> dict[str, object]:
    return {
        "source_provider": item.provider,
        "source_scope": item.scope,
        **({"source_id": item.identity.source_id} if item.identity else {}),
        **({"source_status": item.source_status} if item.source_status else {}),
        **({"source_updated_at": item.updated_at} if item.updated_at else {}),
        "source_snapshot": source_fingerprint(item),
        "source_content_revision": source_content_revision(item),
    }


def plan_row(choice: ImportChoice) -> dict[str, object]:
    item = choice.item
    current = choice.existing
    return {
        "selection": item.selection,
        "action": choice.action,
        "id": choice.local_id,
        "lane": current.record["state"] if current else item.state,
        "parent_id": choice.parent_id,
        "source_title": item.title,
        "source_kind": item.kind,
        "source_created_at": item.created_at,
        "source": source_metadata(item),
        "source_description": item.description,
        "local_title": current.record["title"] if current else None,
        "local_description": current.record["description"] if current else None,
        "attachments": [
            {"source": attachment.source, "name": attachment.filename}
            for attachment in item.attachments
        ],
        "parent_and_siblings": item.parent_context,
    }


def preview_import(
    board: MarkdownBoardStore,
    items: tuple[SourceItem, ...],
    issues: tuple[ImportIssue, ...],
    merges: frozenset[str],
) -> ImportPreview:
    def with_file_context(item: SourceItem) -> SourceItem:
        if item.kind != "task" or item.parent_context or not item.parent_source_id:
            return item
        parent = parent_identity(item)
        context = tuple(
            f"{candidate.identity.source_id}: {candidate.title}"
            for candidate in items
            if candidate.identity is not None
            and (candidate.identity == parent or parent_identity(candidate) == parent)
        )
        return replace(item, parent_context=context)

    items = tuple(map(with_file_context, items))
    notes = board.notes()
    selection_counts = Counter(item.selection for item in items)
    identity_counts = Counter(
        item.identity for item in items if item.identity is not None
    )
    unique = tuple(
        item
        for item in items
        if selection_counts[item.selection] == 1
        and (item.identity is None or identity_counts[item.identity] == 1)
    )
    rejected = tuple(
        ImportIssue(item.selection, "The same source was selected more than once.")
        for item in items
        if item not in unique
    )
    start = board.sequence_floor()
    choices, unresolved = select_items(order_items(unique), notes, start + 1, merges)
    problems = (
        *issues,
        *rejected,
        *unresolved,
        *(issue for item in items for issue in item.issues),
    )
    snapshot = {
        "board": str(board.root),
        "sequence": start,
        "lanes": dict(board.lanes),
        "template": template_profile(board.templates),
        "choices": tuple(map(plan_row, choices)),
        "issues": tuple(map(asdict, problems)),
        "records": tuple(
            (board.relative(note.path), digest(note.contents.encode()))
            for note in notes
        ),
    }
    return ImportPreview(choices, problems, digest(canonical(snapshot).encode()))


def output_preview(
    board: MarkdownBoardStore, preview: ImportPreview
) -> dict[str, object]:
    def display(choice: ImportChoice) -> dict[str, object]:
        item = choice.item
        basic = {
            "id": choice.local_id,
            "kind": item.kind,
            "title": item.title,
            "parentId": choice.parent_id,
            "createdAt": item.created_at,
            "language": item.language,
            "state": item.state,
        }
        proposed = {
            **managed_fields(basic, board.templates.fields),
            **source_metadata(item),
        }
        return {
            **plan_row(choice),
            "folder": board.lanes[str(plan_row(choice)["lane"])],
            "proposed_frontmatter": proposed if choice.action == "create" else None,
            "filename": record_name(item.kind, choice.local_id, item.title)
            if choice.action == "create"
            else None,
        }

    return {
        "approval_digest": preview.digest,
        "items": tuple(map(display, preview.choices)),
        "unresolved": tuple(map(asdict, preview.issues)),
    }


def save_attachment(
    board: MarkdownBoardStore, attachment: SourceAttachment
) -> dict[str, str]:
    cleaned = (
        re.sub(r"[^A-Za-z0-9._-]", "-", attachment.filename).strip(".-")[:96]
        or "attachment"
    )
    content_hash = digest(attachment.content)
    path = confined(board.artifacts_root, f"import-{content_hash}-{cleaned}")
    if not path.exists():
        with NamedTemporaryFile(dir=path.parent, delete=False) as staged:
            temporary = Path(staged.name)
            staged.write(attachment.content)
            staged.flush()
            os.fsync(staged.fileno())
        try:
            os.link(temporary, path)
        finally:
            temporary.unlink(missing_ok=True)
    if path.read_bytes() != attachment.content:
        raise IntegrationError(
            "attachment_conflict",
            f"Preserve the existing copy of {cleaned} and reconcile it.",
        )
    return {"source": attachment.source, "path": board.relative(path)}


def attachment_links(
    board: MarkdownBoardStore, directory: Path, attachments: tuple[dict[str, str], ...]
) -> str:
    def link(attachment: dict[str, str]) -> str:
        path = board.vault / attachment["path"]
        relative = quote(os.path.relpath(path, directory), safe="/-._~")
        label = path.name.split("-", 2)[-1]
        return f"- [{label}]({relative})"

    return (
        "\n\n## Imported attachments\n\n" + "\n".join(map(link, attachments))
        if attachments
        else ""
    )


def apply_choice(
    board: MarkdownBoardStore, choice: ImportChoice
) -> tuple[str, tuple[ImportIssue, ...]]:
    item = choice.item
    if choice.action == "create":
        board.reserve_import_id(choice.local_id, WorkItemKind(item.kind))
        if choice.parent_id:
            board.get_work_item(choice.parent_id)

    def copy(attachment: SourceAttachment) -> dict[str, str] | ImportIssue:
        try:
            return save_attachment(board, attachment)
        except (IntegrationError, OSError):
            return ImportIssue(
                item.selection,
                f"Could not save attachment {attachment.source}. Use the original reference to recover it.",
            )

    copies = tuple(map(copy, item.attachments))
    attachments = tuple(value for value in copies if isinstance(value, dict))
    issues = tuple(value for value in copies if isinstance(value, ImportIssue))
    metadata = {
        **source_metadata(item),
        **({"source_attachments": attachments} if attachments else {}),
    }
    metadata = {**metadata, "source_copy_pending": bool(issues)}
    now = datetime.now(timezone.utc).isoformat()
    match choice.existing:
        case None:
            directory = board.root / board.lanes[item.state]
            linked = item.identity is not None and item.provider in (
                "azure_devops",
                "linear",
            )
            description = attachment_links(board, directory, attachments)
            display_body = (
                with_linked_description(description, item.description)
                if linked
                else quoted_imported_source(
                    item.title, item.description, heading=IMPORTED_SOURCE
                )
                + description
            )
            synchronization = (
                {
                    "sync": initial_sync(
                        item.title,
                        item.description,
                        item.state,
                        logical_state(item.source_status),
                    )
                }
                if linked
                else {}
            )
            record = {
                "id": choice.local_id,
                "kind": item.kind,
                "title": item.title,
                "description": display_body,
                "state": item.state,
                "parentId": choice.parent_id,
                "language": item.language,
                "createdAt": item.created_at or now,
                "updatedAt": now,
            }
            board.commit(
                board.new_record_edit(
                    record,
                    source_fields={
                        **metadata,
                        **synchronization,
                        SOURCE_DESCRIPTION_ISOLATED: True,
                    },
                )
            )
        case BoardNote() as existing:
            # An approved merge retains local content and places fresh source text in a labeled section.
            path, record = board._find_record(choice.local_id)
            current = board._read_note(path, str(record["state"]))
            if current.contents != existing.contents:
                raise IntegrationError(
                    "import_preview_stale",
                    "The local ticket changed after the preview.",
                )
            previous_attachments = tuple(
                current.ticket.fields.get("source_attachments") or ()
            )
            new_links = tuple(
                attachment
                for attachment in attachments
                if attachment not in previous_attachments
            )
            fields = {
                **current.ticket.fields,
                **metadata,
                "source_attachments": (*previous_attachments, *new_links),
                board.templates.fields["updatedAt"]: now,
            }
            body = (
                current.ticket.body.rstrip()
                + (
                    quoted_imported_source(
                        item.title, item.description, heading=IMPORTED_SOURCE_UPDATE
                    )
                    if current.ticket.fields.get("source_content_revision")
                    != source_content_revision(item)
                    else ""
                )
                + attachment_links(board, path.parent, new_links)
            )
            shaped = shape_body(
                str(record["title"]), body, board.templates.headings[item.kind]
            )
            board.commit(
                FileEdit(
                    board.relative(path),
                    current.contents,
                    format_ticket(fields, shaped),
                )
            )
    return choice.local_id, issues


def apply_import(
    board: MarkdownBoardStore, preview: ImportPreview
) -> dict[str, object]:
    def apply(choice: ImportChoice) -> tuple[str, tuple[ImportIssue, ...]]:
        if choice.action in ("review_merge", "unchanged"):
            return choice.action, ()
        try:
            local_id, issues = apply_choice(board, choice)
            return local_id, issues
        except (IntegrationError, OSError, ValueError) as error:
            if read_text(board.journal) is not None:
                raise
            return "unresolved", (ImportIssue(choice.item.selection, str(error)),)

    results = tuple(apply(choice) for choice in preview.choices)
    issues = (
        *preview.issues,
        *(issue for _, failures in results for issue in failures),
    )
    applied = tuple(
        {
            "selection": choice.item.selection,
            "planned_action": choice.action,
            "result": result,
        }
        for choice, (result, _) in zip(preview.choices, results, strict=True)
    )
    report = {"items": applied, "unresolved": tuple(map(asdict, issues))}
    if issues:
        path = board.artifacts_root / f"import-recovery-{preview.digest}.json"
        relative = board.relative(path)
        before = read_text(path)
        board.commit(
            FileEdit(
                relative,
                before,
                json.dumps(report, indent=2, ensure_ascii=False) + "\n",
            )
        )
        return {**report, "recovery_report": relative}
    return report

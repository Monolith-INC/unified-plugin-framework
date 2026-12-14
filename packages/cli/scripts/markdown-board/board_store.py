"""Opt-in Markdown filesystem provider for the existing local tracker adapter."""

from __future__ import annotations

import json
import re
from collections import Counter
from collections.abc import Callable, Iterator, Mapping
from contextlib import contextmanager
from dataclasses import dataclass, replace
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
from types import MappingProxyType

from board_files import (
    FileEdit,
    board_lock,
    commit_edits,
    confined,
    read_text,
    recover,
    write_text,
)
from board_format import (
    FIELD_KEYS,
    RECORD_NAME,
    SOURCE_DESCRIPTION_ISOLATED,
    FormatFailure,
    MarkdownTicket,
    definition_of_done_satisfied,
    format_ticket,
    linked_description,
    managed_fields,
    parse_ticket,
    record_name,
    shape_body,
    template_sections,
    ticket_record,
)
from board_links import repair_links
from scripts.integrations.contracts import (
    IntegrationError,
    WorkItem,
    WorkItemKind,
)
from scripts.integrations.local_tracker import LocalTrackerStore

DEFAULT_LANES = MappingProxyType(
    {
        "backlog": "Backlog",
        "ready": "Ready",
        "in_progress": "Active",
        "done": "Done",
        "canceled": "Canceled",
    }
)
TEMPLATE_NAMES = MappingProxyType(
    {
        "epic": "canonical-epic.md",
        "feature": "canonical-feature.md",
        "user_story": "canonical-user-story.md",
        "task": "canonical-task.md",
        "bug": "canonical-task.md",
    }
)
RETAINED_FIELDS = frozenset(
    (
        "type",
        "provider",
        "board_path",
        "cancel_reason",
        "replacement_id",
        "source_provider",
        "source_scope",
        "source_id",
        "source_status",
        "source_updated_at",
        "source_snapshot",
        "source_attachments",
        "source_content_revision",
        SOURCE_DESCRIPTION_ISOLATED,
        "source_copy_pending",
        "sync",
        "sync_format_pending",
        "supporting_note",
        "completion_pending",
        "link_repair_warnings",
    )
)


@dataclass(frozen=True)
class BoardTemplates:
    headings: Mapping[str, tuple[str, ...]]
    fields: Mapping[str, str]


def template_profile(templates: BoardTemplates) -> str:
    return (
        json.dumps(
            {"headings": dict(templates.headings), "fields": dict(templates.fields)},
            sort_keys=True,
        )
        + "\n"
    )


def load_templates(
    toolkit: Path,
    custom: Path | None = None,
    aliases: Mapping[str, str] = MappingProxyType({}),
) -> BoardTemplates:
    defaults = toolkit / "common/templates"
    english_story = (
        toolkit / "common/contracts/decompose-backlog/canonical-user-story.en.md"
    )
    if not defaults.is_dir() or not english_story.is_file():
        raise IntegrationError(
            "toolkit_not_found",
            "Set up Agile Backlog Toolkit or select its installed directory.",
        )
    if any(
        key not in FIELD_KEYS
        or not re.fullmatch(r"[a-z][a-z0-9_]*", value)
        or value in RETAINED_FIELDS
        for key, value in aliases.items()
    ):
        raise IntegrationError(
            "invalid_template_fields",
            "Map known fields to unique, unreserved frontmatter names.",
        )
    fields = MappingProxyType({**FIELD_KEYS, **aliases})
    if len(set(fields.values())) != len(fields):
        raise IntegrationError(
            "invalid_template_fields",
            "Template fields must map to distinct frontmatter names.",
        )

    def load_kind(kind: str, filename: str) -> tuple[str, ...]:
        selected = custom / filename if custom is not None else None
        default_path = english_story if kind == "user_story" else defaults / filename
        path = selected if selected is not None and selected.is_file() else default_path
        return template_sections(path.read_text(encoding="utf-8"), kind)

    return BoardTemplates(
        MappingProxyType(
            {
                kind: load_kind(kind, filename)
                for kind, filename in TEMPLATE_NAMES.items()
            }
        ),
        fields,
    )


@dataclass(frozen=True)
class BoardNote:
    path: Path
    contents: str
    ticket: MarkdownTicket
    record: Mapping[str, object]


def verify_ticket_completion(note: BoardNote) -> bool:
    fields, body = note.ticket.fields, note.ticket.body
    source_isolated = (
        "source_snapshot" not in fields
        or fields.get(SOURCE_DESCRIPTION_ISOLATED) is True
        or ("sync" in fields and linked_description(body) is not None)
    )
    return source_isolated and definition_of_done_satisfied(body)


class MarkdownBoardStore(LocalTrackerStore):
    """Reuse existing tracker roles, artifacts and transport with Markdown persistence."""

    def __init__(
        self,
        vault: Path,
        root: Path,
        lanes: Mapping[str, str],
        templates: BoardTemplates,
        verify_completion: Callable[[BoardNote], bool] = verify_ticket_completion,
        *,
        initialize: bool = True,
    ):
        if set(lanes) != set(DEFAULT_LANES) or any(
            not name or Path(name).name != name or name in (".", "..")
            for name in lanes.values()
        ):
            raise IntegrationError(
                "invalid_board_lanes",
                "Choose one directory name for each tracker state.",
            )
        if len({name.casefold() for name in lanes.values()}) != len(lanes):
            raise IntegrationError("invalid_board_lanes", "Choose distinct lane names.")
        self.vault = vault
        self.root = confined(vault, root.relative_to(vault).as_posix())
        self.lanes = MappingProxyType(dict(lanes))
        self.templates = templates
        self.verify_completion = verify_completion
        self.journal = confined(self.root, ".markdown-board-pending.json")
        self.sequence = confined(self.root, ".markdown-board-sequence")
        self.profile = confined(self.root, ".markdown-board-templates.json")
        self.artifacts_root = confined(self.root, "artifacts")
        if initialize:
            self._ensure_layout()

    def _ensure_layout(self) -> None:
        paths = tuple(confined(self.root, name) for name in self.lanes.values())
        existing = tuple(path for path in paths if path.exists())
        if len({(path.stat().st_dev, path.stat().st_ino) for path in existing}) != len(
            existing
        ):
            raise IntegrationError(
                "board_lane_collision",
                "Two configured board lanes resolve to the same directory.",
            )
        for path in paths:
            legacy = path.with_name(path.name.lower())
            if (
                path != legacy
                and path.exists()
                and legacy.exists()
                and path.samefile(legacy)
            ):
                raise IntegrationError(
                    "board_lane_collision",
                    f"Markdown lane {path.name} aliases legacy JSON lane {legacy.name}.",
                )
        for directory in (*paths, self.artifacts_root):
            directory.mkdir(parents=True, exist_ok=True)

    @contextmanager
    def transaction(self, *, reconcile: bool = True) -> Iterator[MarkdownBoardStore]:
        with board_lock(self.root):
            recover(self.vault, self.journal)
            if read_text(self.profile) not in (None, template_profile(self.templates)):
                raise IntegrationError(
                    "board_template_changed",
                    "Restart the tracker with its currently selected templates.",
                )
            if reconcile:
                self.reconcile()
            yield self

    def activate_templates(self) -> tuple[str, ...]:
        """Apply a confirmed template selection and its reshaping as one recoverable change."""
        with board_lock(self.root):
            recover(self.vault, self.journal)
            current = read_text(self.profile)
            selected = template_profile(self.templates)
            profile_change = FileEdit(self.relative(self.profile), current, selected)
            if current is None or current == selected:
                return self.commit(profile_change)
            previous = json.loads(current)
            return self.reshape(
                self.templates,
                previous_fields=previous["fields"],
                profile_change=profile_change,
            )

    def _read_note(
        self, path: Path, state: str, fields: Mapping[str, str] | None = None
    ) -> BoardNote:
        contents = confined(
            self.vault, path.relative_to(self.vault).as_posix()
        ).read_text(encoding="utf-8")
        parsed = parse_ticket(contents)
        if isinstance(parsed, FormatFailure):
            raise IntegrationError(
                "invalid_board_ticket", f"{path.name}: {parsed.value}"
            )
        record = ticket_record(
            parsed,
            path.name,
            state,
            self.templates.fields if fields is None else fields,
        )
        if isinstance(record, FormatFailure):
            raise IntegrationError(
                "invalid_board_ticket", f"{path.name}: {record.value}"
            )
        return BoardNote(path, contents, parsed, record)

    def notes(self, fields: Mapping[str, str] | None = None) -> tuple[BoardNote, ...]:
        return tuple(
            self._read_note(path, state, fields)
            for state, lane in self.lanes.items()
            for path in sorted((self.root / lane).glob("*.md"))
            if RECORD_NAME.fullmatch(path.name)
        )

    def _records(self) -> list[tuple[Path, dict[str, object]]]:
        notes = self.notes()
        id_counts = Counter(note.record["id"] for note in notes)
        return [
            (
                note.path,
                {
                    **note.record,
                    "path": self.relative(note.path),
                    "link_repair_warnings": note.ticket.fields.get(
                        "link_repair_warnings", []
                    ),
                    "identity_conflict": id_counts[note.record["id"]] > 1,
                    "sync": note.ticket.fields.get("sync"),
                    "sync_format_pending": note.ticket.fields.get(
                        "sync_format_pending", False
                    ),
                },
            )
            for note in notes
        ]

    def _find_record(self, ref: str) -> tuple[Path, dict[str, object]]:
        match tuple(
            (path, record)
            for path, record in self._records()
            if record["id"] == str(ref)
        ):
            case (match_record,):
                return match_record
            case ():
                raise IntegrationError(
                    "work_item_not_found", f"Markdown board item not found: {ref}"
                )
            case collisions:
                paths = ", ".join(self.relative(path) for path, _ in collisions)
                raise IntegrationError(
                    "duplicate_board_id",
                    f"{ref} occurs in {paths}. Choose which record to reassign.",
                )

    def sequence_floor(self) -> int:
        raw = read_text(self.sequence)
        notes = self.notes()
        if raw is None and notes:
            raise IntegrationError(
                "missing_board_sequence",
                "Restore the last-issued sequence before allocating more IDs.",
            )
        if raw is not None and not re.fullmatch(r"[0-9]+", raw.strip()):
            raise IntegrationError(
                "invalid_board_sequence",
                "Restore the last valid sequence before allocating an ID.",
            )
        last_issued = int(raw.strip()) if raw is not None else 0
        highest_present = max(
            (int(str(note.record["id"])) for note in notes), default=0
        )
        return max(last_issued, highest_present)

    def _next_key(self, kind: WorkItemKind) -> str:
        next_id = self.sequence_floor() + 1
        write_text(self.sequence, f"{next_id}\n", exclusive=not self.sequence.exists())
        return f"{next_id:04d}"

    def create_work_item(
        self, kind: str, title: str, description: str, parent_ref: str | None = None
    ) -> WorkItem:
        if not title.strip() or "\n" in title or "\r" in title:
            raise IntegrationError(
                "invalid_title", "Enter a non-empty single-line work-item title."
            )
        if kind == "task" and not parent_ref:
            raise IntegrationError(
                "invalid_hierarchy", "A Task requires a User Story or Bug parent."
            )
        created = super().create_work_item(kind, title, description, parent_ref)
        return self.get_work_item(created.id)

    def _write_record(self, path: Path, record: dict[str, object]) -> None:
        match path.suffix:
            case ".json":
                self.commit(self.new_record_edit({**record, "language": "en"}))
            case _:
                note = self._read_note(path, str(record["state"]))
                fields = {
                    **note.ticket.fields,
                    **managed_fields(record, self.templates.fields),
                }
                self.commit(
                    FileEdit(
                        self.relative(path),
                        note.contents,
                        format_ticket(fields, note.ticket.body),
                    )
                )

    def new_record_edit(
        self,
        record: Mapping[str, object],
        *,
        source_fields: Mapping[str, object] = MappingProxyType({}),
    ) -> FileEdit:
        kind, ticket_id = str(record["kind"]), str(record["id"])
        title, description = str(record["title"]), str(record["description"])
        destination = (
            self.root
            / self.lanes[str(record["state"])]
            / record_name(kind, ticket_id, title)
        )
        relative = self.relative(destination)
        fields = managed_fields(record, self.templates.fields)
        body = shape_body(title, description, self.templates.headings[kind])
        return FileEdit(
            relative,
            None,
            format_ticket(
                {
                    **fields,
                    **source_fields,
                    "board_path": relative,
                    "completion_pending": False,
                },
                body,
            ),
        )

    def reserve_import_id(self, expected_id: str, kind: WorkItemKind) -> str:
        if f"{self.sequence_floor() + 1:04d}" != expected_id:
            raise IntegrationError(
                "import_preview_stale",
                "The board sequence changed. Preview the import again.",
            )
        return self._next_key(kind)

    def _work_item(self, record: dict[str, object]) -> WorkItem:
        work_item = super()._work_item(record)
        return replace(work_item, url=str(record.get("path") or work_item.url))

    def search_work_items(
        self, query: str, cursor: str | None = None
    ) -> dict[str, object]:
        needle = query.casefold().strip()
        hits = sorted(
            (
                record
                for _, record in self._records()
                if any(
                    needle in str(record[field]).casefold()
                    for field in ("id", "title", "description")
                )
            ),
            key=lambda record: int(record["id"]),
        )
        first = int(cursor or 0)
        return {
            "items": [
                self._work_item(record).__dict__ for record in hits[first : first + 50]
            ],
            "nextCursor": str(first + 50) if len(hits) > first + 50 else None,
        }

    def transition_work_item(self, ref: str, state: str) -> WorkItem:
        if state not in self.lanes:
            raise IntegrationError("invalid_state", f"Unknown board state: {state}")
        path, record = self._find_record(ref)
        note = self._read_note(path, str(record["state"]))
        if state == "done" and not self.verify_completion(note):
            raise IntegrationError(
                "completion_unverified",
                "Verify the item's Definition of Done before marking it Done.",
            )
        self.reconcile_note(note, state=state)
        return self.get_work_item(ref)

    def relative(self, path: Path) -> str:
        return path.relative_to(self.vault).as_posix()

    def commit(self, *edits: FileEdit) -> tuple[str, ...]:
        return commit_edits(self.vault, self.journal, edits)

    def reconcile(self) -> tuple[LinkWarning, ...]:
        notes = self.notes()
        id_counts = Counter(note.record["id"] for note in notes)
        return tuple(
            warning
            for note in notes
            if id_counts[note.record["id"]] == 1
            for warning in self.reconcile_note(
                self._read_note(note.path, str(note.record["state"]))
            )
        )

    def reconcile_note(
        self,
        note: BoardNote,
        *,
        state: str | None = None,
        ticket_id: str | None = None,
        updated_ticket: MarkdownTicket | None = None,
    ) -> tuple[LinkWarning, ...]:
        ticket = note.ticket if updated_ticket is None else updated_ticket
        current, fields = note.path, ticket.fields
        title, kind = (
            str(fields.get(self.templates.fields["title"]) or ""),
            str(note.record["kind"]),
        )
        if not title.strip() or "\n" in title or "\r" in title:
            raise IntegrationError(
                "invalid_title", f"{current.name} needs a non-empty single-line title."
            )
        target_state, target_id = (
            state or str(note.record["state"]),
            ticket_id or str(note.record["id"]),
        )
        destination = (
            self.root / self.lanes[target_state] / record_name(kind, target_id, title)
        )
        original = confined(
            self.vault, str(fields.get("board_path") or self.relative(current))
        )
        desired = {
            **fields,
            self.templates.fields["id"]: target_id,
            self.templates.fields["state"]: target_state,
            "board_path": self.relative(destination),
            "completion_pending": target_state == "done"
            and not self.verify_completion(note),
        }
        if (
            current == destination == original
            and note.ticket.fields == desired
            and ticket.body == note.ticket.body
        ):
            return ()
        updated = {
            **desired,
            self.templates.fields["updatedAt"]: datetime.now(timezone.utc).isoformat(),
        }
        markdown = format_ticket(
            updated, shape_body(title, ticket.body, self.templates.headings[kind])
        )
        edits, warnings = self.plan_move(note, original, destination, markdown)
        match warnings:
            case ():
                self.commit(*edits)
            case _:
                current_write, *remaining = edits
                parsed = parse_ticket(current_write.after or "")
                assert isinstance(parsed, MarkdownTicket)
                reported = [
                    f"{warning.path}: {warning.unresolved_target}"
                    for warning in warnings
                ]
                revised = format_ticket(
                    {**parsed.fields, "link_repair_warnings": reported}, parsed.body
                )
                self.commit(replace(current_write, after=revised), *remaining)
        return warnings

    def plan_move(
        self, note: BoardNote, original: Path, destination: Path, markdown: str
    ) -> tuple[tuple[FileEdit, ...], tuple[LinkWarning, ...]]:
        current_rel, original_rel, destination_rel = (
            PurePosixPath(self.relative(path))
            for path in (note.path, original, destination)
        )
        files = tuple(
            path
            for path in self.vault.rglob("*")
            if path.resolve() == path and path.is_file()
        )
        paths = tuple(path for path in files if path.suffix == ".md")
        known = frozenset(
            PurePosixPath(self.relative(path)) for path in files if path != note.path
        ) | {original_rel}

        def repair(path: PurePosixPath, target: PurePosixPath, body: str):
            return repair_links(
                body, path, target, original_rel, destination_rel, known
            )

        moved = (
            repair(original_rel, destination_rel, markdown)
            if original_rel != destination_rel
            else None
        )
        body = markdown if moved is None else moved.contents
        incoming = tuple(
            (
                self.relative(path),
                original_text,
                repair(
                    PurePosixPath(self.relative(path)),
                    PurePosixPath(self.relative(path)),
                    original_text,
                ),
            )
            for path in paths
            if path != note.path and original_rel != destination_rel
            for original_text in (path.read_text(encoding="utf-8"),)
        )
        changes = tuple(
            FileEdit(path, old, rewritten.contents) for path, old, rewritten in incoming
        )
        warnings = (
            *(
                LinkWarning(path, target)
                for path, _, rewritten in incoming
                for target in rewritten.issues
            ),
            *(
                LinkWarning(str(destination_rel), target)
                for target in (() if moved is None else moved.issues)
            ),
        )
        if current_rel == destination_rel:
            return (FileEdit(str(current_rel), note.contents, body), *changes), warnings
        return (
            FileEdit(str(destination_rel), None, body),
            *changes,
            FileEdit(str(current_rel), note.contents, None),
        ), warnings

    def reassign_duplicate(self, path: Path) -> WorkItem:
        note = next(
            (candidate for candidate in self.notes() if candidate.path == path), None
        )
        if (
            note is None
            or sum(other.record["id"] == note.record["id"] for other in self.notes())
            < 2
        ):
            raise IntegrationError(
                "no_duplicate_board_id",
                "Select one of the recorded duplicate Markdown tickets.",
            )
        ticket_id = self._next_key(WorkItemKind(str(note.record["kind"])))
        observed = replace(
            note.ticket,
            fields=MappingProxyType(
                {**note.ticket.fields, "board_path": self.relative(path)}
            ),
        )
        self.reconcile_note(replace(note, ticket=observed), ticket_id=ticket_id)
        return self.get_work_item(ticket_id)

    def reshape(
        self,
        new_templates: BoardTemplates,
        *,
        previous_fields: Mapping[str, str] | None = None,
        profile_change: FileEdit | None = None,
    ) -> tuple[str, ...]:
        source_fields = (
            self.templates.fields if previous_fields is None else previous_fields
        )

        def reshape_note(note: BoardNote) -> tuple[FileEdit, ...]:
            old_keys = frozenset(source_fields.values())
            unknown = {
                key: value
                for key, value in note.ticket.fields.items()
                if key not in old_keys | RETAINED_FIELDS
            }
            related = Path(note.path.name).stem + "-supporting.md"
            retained = {
                key: value
                for key, value in note.ticket.fields.items()
                if key in RETAINED_FIELDS
            }
            fields = {**retained, **managed_fields(note.record, new_templates.fields)}
            if "sync" in retained:
                fields = {**fields, "sync_format_pending": True}
            body = shape_body(
                str(note.record["title"]),
                note.ticket.body,
                new_templates.headings[str(note.record["kind"])],
            )
            if not unknown:
                return (
                    FileEdit(
                        self.relative(note.path),
                        note.contents,
                        format_ticket(fields, body),
                    ),
                )
            supporting = self.artifacts_root / related
            evidence = format_ticket(unknown, "# Preserved template fields\n")
            return (
                FileEdit(self.relative(supporting), None, evidence),
                FileEdit(
                    self.relative(note.path),
                    note.contents,
                    format_ticket(
                        {
                            **fields,
                            "supporting_note": f"[[{self.relative(supporting)}]]",
                        },
                        body,
                    ),
                ),
            )

        return self.commit(
            *(
                edit
                for note in self.notes(source_fields)
                for edit in reshape_note(note)
            ),
            *((profile_change,) if profile_change is not None else ()),
        )


@dataclass(frozen=True)
class LinkWarning:
    path: str
    unresolved_target: str

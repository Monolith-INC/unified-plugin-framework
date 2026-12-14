"""Read selected import sources without changing the board or provider."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, replace
from pathlib import Path

from board_files import confined
from board_format import KINDS, FormatFailure, MarkdownTicket, parse_ticket
from scripts.integrations.adapters import TrackerAdapter, tracker_adapter
from scripts.integrations.config import load_config
from scripts.integrations.contracts import IntegrationError, WorkItem
from tracker_bindings import (
    MAX_ATTACHMENT_BYTES,
    read_tracker_attachment,
    read_tracker_children,
    read_tracker_item,
)

STATE_MAP = {
    "new": "backlog",
    "proposed": "backlog",
    "to do": "backlog",
    "backlog": "backlog",
    "ready": "ready",
    "active": "in_progress",
    "started": "in_progress",
    "in progress": "in_progress",
    "resolved": "in_progress",
    "done": "in_progress",
    "closed": "in_progress",
    "completed": "in_progress",
    "removed": "canceled",
    "cancelled": "canceled",
    "canceled": "canceled",
}


@dataclass(frozen=True)
class ImportIssue:
    selection: str
    message: str


@dataclass(frozen=True)
class SourceIdentity:
    provider: str
    scope: str
    source_id: str


@dataclass(frozen=True)
class SourceAttachment:
    source: str
    filename: str
    content: bytes


@dataclass(frozen=True)
class SourceItem:
    selection: str
    identity: SourceIdentity | None
    provider: str
    scope: str
    title: str
    kind: str
    description: str
    source_status: str | None
    created_at: str | None
    updated_at: str | None
    parent_source_id: str | None
    local_parent: str | None
    language: str
    attachments: tuple[SourceAttachment, ...] = ()
    issues: tuple[ImportIssue, ...] = ()
    parent_context: tuple[str, ...] = ()

    @property
    def state(self) -> str:
        return STATE_MAP.get(
            (self.source_status or "").strip().lower().replace("_", " "), "backlog"
        )


def text(value: object) -> str | None:
    return str(value) if value is not None and str(value).strip() else None


def kind_from(value: object) -> str:
    normalized = (text(value) or "").casefold().replace(" ", "_").replace("-", "_")
    kind = {"story": "user_story"}.get(normalized, normalized)
    if kind not in KINDS:
        raise IntegrationError(
            "invalid_import_kind",
            "Select an existing Epic, Feature, User Story, Bug, or Task type.",
        )
    return kind


def make_item(
    selection: str, data: dict, *, provider: str, scope: str, parent: str | None
) -> SourceItem:
    source_id = text(data.get("id"))
    title = text(data.get("title"))
    if title is None or any(character in title for character in "\r\n"):
        raise IntegrationError(
            "invalid_import_title", f"{selection} needs a single-line title."
        )
    return SourceItem(
        selection,
        SourceIdentity(provider, scope, source_id) if source_id else None,
        provider,
        scope,
        title,
        kind_from(data.get("kind")),
        str(data.get("description") or ""),
        text(data.get("status")),
        text(data.get("created")),
        text(data.get("updated")),
        text(data.get("parent")),
        parent,
        text(data.get("language")) or "en",
    )


def local_attachment(project: Path, source: str) -> SourceAttachment:
    path = confined(project, source)
    with path.open("rb") as handle:
        content = handle.read(MAX_ATTACHMENT_BYTES + 1)
    if len(content) > MAX_ATTACHMENT_BYTES:
        raise IntegrationError(
            "attachment_too_large", "The file exceeds the 16 MiB import limit."
        )
    return SourceAttachment(source, path.name, content)


def collect_attachments(
    selection: str, refs: tuple[str, ...], read
) -> tuple[tuple[SourceAttachment, ...], tuple[ImportIssue, ...]]:
    def attempt(ref: str) -> SourceAttachment | ImportIssue:
        try:
            return read(ref)
        except (IntegrationError, OSError, ValueError):
            return ImportIssue(
                selection,
                f"Attachment unavailable: {ref}. Preserve the source reference and retry after access is restored.",
            )

    outcomes = tuple(map(attempt, refs))
    return (
        tuple(value for value in outcomes if isinstance(value, SourceAttachment)),
        tuple(value for value in outcomes if isinstance(value, ImportIssue)),
    )


def markdown_data(contents: str, lane_state: str | None) -> dict:
    parsed = parse_ticket(contents)
    match parsed:
        case MarkdownTicket(fields, body):
            metadata = fields
        case FormatFailure.MISSING_FRONTMATTER if not contents.lstrip().startswith(
            "---"
        ):
            metadata, body = {}, contents
        case _:
            raise IntegrationError(
                "invalid_import_file",
                "Repair the source frontmatter and preview the note again.",
            )
    heading = re.search(r"(?m)^#{1,6} (.+)$", body)
    return {
        "title": metadata.get("title") or (heading[1] if heading else None),
        "description": body,
        "kind": metadata.get("work_item_type"),
        "id": metadata.get("source_id") or metadata.get("provider_id"),
        "provider": metadata.get("source_provider") or metadata.get("provider"),
        "scope": metadata.get("source_scope"),
        "status": lane_state or metadata.get("status"),
        "created": metadata.get("created_at") or metadata.get("date"),
        "updated": metadata.get("updated_at"),
        "parent": metadata.get("parent_id"),
        "language": metadata.get("language"),
    }


def legacy_data(contents: str) -> dict:
    payload = json.loads(contents)
    if not isinstance(payload, dict):
        raise TypeError("The legacy item must be a JSON object.")
    return {
        "title": payload.get("title"),
        "description": payload.get("description"),
        "kind": payload.get("kind"),
        "id": payload.get("id") or payload.get("key"),
        "status": payload.get("state"),
        "created": payload.get("createdAt"),
        "updated": payload.get("updatedAt"),
        "parent": payload.get("parentId"),
    }


def source_file(project: Path, board, scope: str, entry: dict) -> SourceItem:
    selection = entry["file"]
    path = confined(project, selection)
    lane_state = next(
        (
            state
            for state, lane in board.lanes.items()
            if path.parent == board.root / lane
        ),
        None,
    )
    contents = path.read_text(encoding="utf-8")
    match path.suffix.lower():
        case ".md":
            data = markdown_data(contents, lane_state)
        case ".json":
            data = legacy_data(contents)
        case _:
            raise ValueError("Select a Markdown note or legacy JSON record.")
    provider = text(data.get("provider")) or "local"
    refs = tuple(entry.get("attachments", ()))
    attachments, issues = collect_attachments(
        selection, refs, lambda ref: local_attachment(project, ref)
    )
    return SourceItem(
        **{
            **vars(
                make_item(
                    selection,
                    {**data, "kind": entry.get("kind", data.get("kind"))},
                    provider=provider,
                    scope=text(data.get("scope")) or scope,
                    parent=text(entry.get("local_parent")),
                )
            ),
            "attachments": attachments,
            "issues": issues,
        }
    )


def tracker_data(item: WorkItem, expected_project: str | None = None) -> dict:
    raw = item.provider_data
    fields = raw.get("fields") or {}
    team_project = text(fields.get("System.TeamProject"))
    if (
        expected_project
        and team_project
        and team_project.casefold() != expected_project.casefold()
    ):
        raise IntegrationError(
            "source_scope_mismatch", "Azure returned an item from a different project."
        )
    raw_status = raw.get("state") or raw.get("status")
    source_status = (
        raw_status.get("name") if isinstance(raw_status, dict) else raw_status
    )
    raw_parent = raw.get("parent")
    return {
        "title": fields.get("System.Title") or item.title,
        "description": fields.get("System.Description") or item.description,
        "kind": fields.get("System.WorkItemType") or item.kind.value,
        "id": item.id,
        "status": fields.get("System.State") or source_status or item.state.value,
        "created": fields.get("System.CreatedDate") or raw.get("createdAt"),
        "updated": fields.get("System.ChangedDate") or raw.get("updatedAt"),
        "parent": fields.get("System.Parent")
        or item.parent_id
        or (raw_parent.get("id") if isinstance(raw_parent, dict) else None),
    }


def source_tracker(project: Path, scope: str, entry: dict) -> SourceItem:
    ref = entry["tracker"]
    adapter_config = load_config(project).tracker
    provider = adapter_config["adapter"]
    if provider == "azure_devops" and not re.fullmatch(r"[0-9]+", ref):
        raise IntegrationError(
            "invalid_import_reference", "Select a numeric Azure work-item ID."
        )
    adapter = tracker_adapter(adapter_config)
    source = read_tracker_item(adapter, ref)
    if provider == "azure_devops" and source.id != str(int(ref)):
        raise IntegrationError(
            "source_identity_mismatch", "Azure returned a different work-item ID."
        )
    expected_project = (
        text(adapter_config.get("project")) if provider == "azure_devops" else None
    )
    data = tracker_data(source, expected_project)
    item = make_item(
        ref,
        data,
        provider="local" if provider == "local_tracker" else provider,
        scope=scope,
        parent=text(entry.get("local_parent")),
    )
    relations = source.provider_data.get("relations", ())
    remote_attachments = {
        relation["url"]: str(
            (relation.get("attributes") or {}).get("name") or "attachment"
        )
        for relation in relations or ()
        if isinstance(relation, dict)
        and relation.get("rel") == "AttachedFile"
        and isinstance(relation.get("url"), str)
    }
    listed_attachments = {
        attachment["url"]: str(
            attachment.get("title") or attachment.get("name") or "attachment"
        )
        for attachment in source.provider_data.get("attachments", ()) or ()
        if isinstance(attachment, dict) and isinstance(attachment.get("url"), str)
    }
    refs = {**remote_attachments, **listed_attachments}
    attachments, attachment_issues = collect_attachments(
        ref,
        tuple(refs),
        lambda url: SourceAttachment(
            url, refs[url], read_tracker_attachment(adapter, url)
        ),
    )
    siblings, parent_issues = task_context(item, adapter, expected_project)
    return replace(
        item,
        attachments=attachments,
        issues=(*attachment_issues, *parent_issues),
        parent_context=siblings,
    )


def task_context(
    item: SourceItem, adapter: TrackerAdapter, expected_project: str | None
) -> tuple[tuple[str, ...], tuple[ImportIssue, ...]]:
    if item.kind != "task" or not item.parent_source_id:
        return (), ()
    try:
        parent_ref = item.parent_source_id
        if item.provider == "azure_devops" and not re.fullmatch(r"[0-9]+", parent_ref):
            raise ValueError("Invalid Azure parent identifier.")
        parent = read_tracker_item(adapter, parent_ref)
        siblings = read_tracker_children(adapter, parent)

        def label(related: WorkItem) -> str:
            return f"{related.id}: {tracker_data(related, expected_project)['title']}"

        return tuple(map(label, (parent, *siblings))), ()
    except (IntegrationError, OSError, ValueError):
        return (), (
            ImportIssue(
                item.selection,
                "Could not read the source parent and its tasks. Check provider access or select a local parent.",
            ),
        )


def read_sources(
    project: Path, board, manifest: object
) -> tuple[tuple[SourceItem, ...], tuple[ImportIssue, ...]]:
    if (
        not isinstance(manifest, dict)
        or not isinstance(manifest.get("scope"), str)
        or not manifest["scope"].strip()
        or not isinstance(manifest.get("items"), list)
    ):
        raise IntegrationError(
            "invalid_import_manifest",
            "Specify a stable source scope and an items list in the import manifest.",
        )
    if len(manifest["items"]) > 200:
        raise IntegrationError(
            "invalid_import_manifest", "Preview at most 200 selections at a time."
        )

    def load(entry: object) -> SourceItem | ImportIssue:
        selection = (
            str(entry.get("file") or entry.get("tracker") or "<selection>")
            if isinstance(entry, dict)
            else "<selection>"
        )
        try:
            match entry:
                case {"file": str()} as file_entry if "tracker" not in file_entry:
                    return source_file(project, board, manifest["scope"], file_entry)
                case {"tracker": str()} as tracker_entry if "file" not in tracker_entry:
                    return source_tracker(project, manifest["scope"], tracker_entry)
                case _:
                    return ImportIssue(
                        selection,
                        "Select exactly one file or configured tracker reference.",
                    )
        except IntegrationError as error:
            return ImportIssue(selection, f"{error.code}: {error}")
        except (OSError, TypeError, ValueError, KeyError) as error:
            return ImportIssue(selection, f"Source could not be read: {error}")

    outcomes = tuple(map(load, manifest["items"]))
    return (
        tuple(value for value in outcomes if isinstance(value, SourceItem)),
        tuple(value for value in outcomes if isinstance(value, ImportIssue)),
    )

"""Pure conversions between tracker records, selected templates and Markdown."""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass
from enum import Enum
from types import MappingProxyType

import yaml

KINDS = MappingProxyType(
    {
        "epic": "Epic",
        "feature": "Feature",
        "user_story": "User Story",
        "task": "Task",
        "bug": "Bug",
    }
)
COMPLETION_KINDS = frozenset(("epic", "feature", "user_story"))
RECORD_NAME = re.compile(r"(epic|feature|user-story|task|bug)-(\d{4,})-[^/]+\.md")
SECTION = re.compile(r"(?m)^## ([^\n]+)\n")
NON_CONTENT = re.compile(
    r"(?ms)^ {0,3}>[^\n]*"
    r"|<!--.*?(?:-->|\Z)"
    r"|^ {0,3}(?P<fence>(?P<marker>`|~)(?P=marker){2,})[^\n]*\n"
    r".*?(?:^ {0,3}(?P=fence)(?P=marker)*[ \t]*(?:\n|\Z)|\Z)"
)
TASK_LINE = re.compile(r"(?m)^([ \t]*)(?:[-+*]|[0-9]{1,9}[.)])[ \t]+([^\n]*)$")
CHECKED_TASK = re.compile(r"\[[xX]\][ \t]+\S")
DEFINITION_OF_DONE = "Definition of Done"
IMPORTED_SOURCE = "Imported source"
IMPORTED_SOURCE_UPDATE = "Imported source update"
IMPORTED_SOURCE_TITLE = "**Source title:**"
SOURCE_DESCRIPTION_ISOLATED = "source_description_isolated"
SOURCE_START = "<!-- markdown-board:source-description -->"
SOURCE_END = "<!-- /markdown-board:source-description -->"
SOURCE_SECTION = re.compile(
    r"(?ms)^" + re.escape(SOURCE_START) + r"\n(.*?)\n^" + re.escape(SOURCE_END) + r"\n?"
)


def linked_description(body: str) -> str | None:
    match SOURCE_SECTION.findall(body):
        case [description]:
            return description
        case _:
            return None


def with_linked_description(body: str, description: str) -> str:
    """Update the provider description while retaining the surrounding local notes."""
    sanitized = description.replace(
        SOURCE_START, "&lt;!-- markdown-board:source-description -->"
    ).replace(SOURCE_END, "&lt;!-- /markdown-board:source-description -->")
    region = f"{SOURCE_START}\n{sanitized}\n{SOURCE_END}\n"
    return (
        SOURCE_SECTION.sub(lambda _: region, body, count=1)
        if SOURCE_SECTION.search(body)
        else f"{body.rstrip()}\n\n{region}"
    )


FIELD_KEYS = MappingProxyType(
    {
        "id": "provider_id",
        "kind": "work_item_type",
        "parentId": "parent_id",
        "createdAt": "created_at",
        "updatedAt": "updated_at",
        "state": "status",
        "title": "title",
        "language": "language",
        "links": "links",
    }
)


class FormatFailure(Enum):
    MISSING_FRONTMATTER = "Markdown has no YAML frontmatter."
    INVALID_FRONTMATTER = "Markdown frontmatter must contain a YAML mapping."
    INVALID_IDENTITY = "The file name and managed ticket identity differ."


@dataclass(frozen=True)
class MarkdownTicket:
    fields: Mapping[str, object]
    body: str


def parse_ticket(markdown: str) -> MarkdownTicket | FormatFailure:
    """Decode frontmatter while keeping the original body available for reconciliation."""
    match markdown.splitlines(keepends=True):
        case [first, *rest] if first.strip() == "---":
            return parse_frontmatter("".join(rest))
        case _:
            return FormatFailure.MISSING_FRONTMATTER


def parse_frontmatter(content: str) -> MarkdownTicket | FormatFailure:
    match re.split(r"(?m)^---[ \t]*\r?$\n?", content, maxsplit=1):
        case [header, body]:
            try:
                fields = yaml.safe_load(header)
            except yaml.YAMLError:
                return FormatFailure.INVALID_FRONTMATTER
            return (
                MarkdownTicket(MappingProxyType(fields), body)
                if isinstance(fields, dict)
                else FormatFailure.INVALID_FRONTMATTER
            )
        case _:
            return FormatFailure.MISSING_FRONTMATTER


def record_name(kind: str, ticket_id: str, title: str) -> str:
    slug = re.sub(r"[^\w]+", "-", title.casefold()).strip("-_")[:90] or "ticket"
    return f"{kind.replace('_', '-')}-{ticket_id}-{slug}.md"


def format_ticket(fields: Mapping[str, object], body: str) -> str:
    return (
        "---\n"
        + yaml.safe_dump(dict(fields), allow_unicode=True, sort_keys=False)
        + "---\n"
        + body
    )


def visible_markdown(body: str) -> str:
    """Mask quotes, comments, and fenced examples without changing section offsets."""
    return NON_CONTENT.sub(lambda match: re.sub(r"[^\n]", " ", match[0]), body)


def split_sections(body: str) -> tuple[str, tuple[tuple[str, str], ...]]:
    headings = tuple(SECTION.finditer(visible_markdown(body)))
    boundaries = (*(heading.start() for heading in headings), len(body))
    return body[: boundaries[0]], tuple(
        (heading[1].strip(), body[heading.end() : end])
        for heading, end in zip(headings, boundaries[1:], strict=True)
    )


def top_level_item(item: re.Match[str]) -> bool:
    return len(item[1]) <= 3 and "\t" not in item[1]


def definition_of_done_satisfied(body: str) -> bool:
    """Accept a locally reviewed, nonempty checklist in the ticket's own section."""
    _, sections = split_sections(SOURCE_SECTION.sub("", body))
    if any(
        title == IMPORTED_SOURCE_UPDATE
        and any(
            line.startswith(IMPORTED_SOURCE_TITLE)
            for line in visible_markdown(content).splitlines()
        )
        for title, content in sections
    ):
        # Older merges wrote source text as local Markdown and may have mixed checklists.
        return False
    match tuple(content for title, content in sections if title == DEFINITION_OF_DONE):
        case [checklist]:
            items = tuple(TASK_LINE.finditer(visible_markdown(checklist)))
            required = (
                item
                for item in items
                if top_level_item(item) or item[2].startswith("[")
            )
            return any(map(top_level_item, items)) and all(
                CHECKED_TASK.match(item[2]) for item in required
            )
        case _:
            return False


def quoted_imported_source(title: str, description: str, *, heading: str) -> str:
    """Keep source headings and checklists inside a quotation during reshaping."""
    source_text = f"{IMPORTED_SOURCE_TITLE} {title}\n\n{description.rstrip()}"
    quoted = "\n".join(
        f"> {line}" if line else ">" for line in source_text.splitlines()
    )
    return f"\n\n## {heading}\n\n{quoted}"


def template_sections(template: str, kind: str) -> tuple[str, ...]:
    headings = tuple(SECTION.findall(visible_markdown(template)))
    return (
        (*headings, DEFINITION_OF_DONE)
        if kind in COMPLETION_KINDS and DEFINITION_OF_DONE not in headings
        else headings
    )


def titled_body(title: str, body: str) -> str:
    return (
        "# "
        + title
        + "\n\n"
        + re.sub(r"\A\s*# [^\n]+\n", "", body, count=1).lstrip("\n")
    )


def shape_body(title: str, body: str, headings: tuple[str, ...]) -> str:
    """Fill selected headings and preserve supplied content and supplementary sections."""
    description = linked_description(body)
    local_body = (
        SOURCE_SECTION.sub("", body, count=1) if description is not None else body
    )
    normalized = titled_body(title, local_body).partition("\n\n")[2]
    introduction, sections = split_sections(normalized)
    selected = tuple(dict.fromkeys(headings))

    def section_content(heading: str) -> str:
        return "\n\n".join(
            content.strip("\n")
            for name, content in sections
            if name == heading and content.strip()
        )

    ordered = (
        *(
            f"## {heading}\n\n{section_content(heading)}".rstrip()
            for heading in selected
        ),
        *(
            (f"## {heading}\n\n" + content.strip("\n")).rstrip()
            for heading, content in sections
            if heading not in selected
        ),
    )
    shaped = (
        titled_body(
            title, "\n\n".join(filter(None, (introduction.strip("\n"), *ordered)))
        ).rstrip()
        + "\n"
    )
    return (
        with_linked_description(shaped, description)
        if description is not None
        else shaped
    )


def managed_fields(
    record: Mapping[str, object], field_keys: Mapping[str, str]
) -> Mapping[str, object]:
    return MappingProxyType(
        {
            "type": "ticket",
            "provider": "local",
            **{
                field: KINDS[str(record[key])] if key == "kind" else record[key]
                for key, field in field_keys.items()
                if key in record and record[key] is not None
            },
        }
    )


def ticket_record(
    ticket: MarkdownTicket, name: str, state: str, field_keys: Mapping[str, str]
) -> Mapping[str, object] | FormatFailure:
    match RECORD_NAME.fullmatch(name):
        case None:
            return FormatFailure.INVALID_IDENTITY
        case parsed:
            kind, ticket_id = parsed[1].replace("-", "_"), parsed[2]
            fields = ticket.fields
            if (
                fields.get("provider") != "local"
                or fields.get(field_keys["id"]) != ticket_id
                or fields.get(field_keys["kind"]) != KINDS[kind]
            ):
                return FormatFailure.INVALID_IDENTITY
            return MappingProxyType(
                {
                    **{
                        key: fields[field]
                        for key, field in field_keys.items()
                        if field in fields
                    },
                    "id": ticket_id,
                    "key": ticket_id,
                    "kind": kind,
                    "state": state,
                    "description": ticket.body.strip(),
                    "completion_pending": state == "done"
                    and ticket.fields.get("completion_pending", True) is True,
                }
            )

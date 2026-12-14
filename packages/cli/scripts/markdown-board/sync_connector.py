"""Provider reads and revision-guarded writes through configured tracker bindings."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path

from import_sources import STATE_MAP, SourceIdentity, tracker_data
from scripts.integrations.adapters import tracker_adapter
from scripts.integrations.contracts import IntegrationError, WorkItem
from sync_rules import Projection
from tracker_bindings import (
    native_azure_work_items,
    read_tracker_children,
    read_tracker_item,
)

AZURE_FIELDS = {
    "title": "System.Title",
    "description": "System.Description",
    "state": "System.State",
}
DONE_STATES = frozenset(("completed", "closed", "done"))


def logical_state(value: object) -> str | None:
    name = str(value or "").casefold().replace("_", " ").strip()
    return "done" if name in DONE_STATES else STATE_MAP.get(name)


@dataclass(frozen=True)
class RemoteItem:
    projection: Projection
    revision: str | int | None
    item: WorkItem


class SyncConnector:
    def __init__(self, config: dict, scope: str):
        self.config = config
        self.scope = scope
        self.provider = config["adapter"]
        self.adapter = tracker_adapter(config)
        self.policy = config.get("sync") or {}
        self.project = (
            config.get("project") if self.provider == "azure_devops" else None
        )

    @classmethod
    def load(cls, path: Path, scope: str) -> SyncConnector:
        configuration = json.loads(path.read_text(encoding="utf-8"))
        tracker = (
            configuration.get("tracker") if isinstance(configuration, dict) else None
        )
        if not isinstance(tracker, dict) or tracker.get("adapter") not in (
            "azure_devops",
            "linear",
        ):
            raise IntegrationError(
                "invalid_sync_source",
                "Choose a configured Azure DevOps or Linear source.",
            )
        return cls(tracker, scope)

    def matches(self, identity: SourceIdentity | None) -> bool:
        return identity is not None and (identity.provider, identity.scope) == (
            self.provider,
            self.scope,
        )

    def validate_ref(self, ref: str) -> str:
        if self.provider == "azure_devops" and not re.fullmatch(r"[0-9]+", ref):
            raise IntegrationError(
                "invalid_sync_identity",
                "Use the stable numeric Azure work-item identity.",
            )
        return ref

    def read(self, ref: str) -> RemoteItem:
        item = read_tracker_item(self.adapter, self.validate_ref(ref))
        if item.id != ref:
            raise IntegrationError(
                "sync_identity_mismatch",
                "The source returned a different work-item identity.",
            )
        normalized = tracker_data(item, self.project)
        if not normalized["title"] or any(
            character in str(normalized["title"]) for character in "\r\n"
        ):
            raise IntegrationError(
                "invalid_sync_source",
                "The source did not return a valid work-item title.",
            )
        revision = (
            item.provider_data.get("rev")
            if self.provider == "azure_devops"
            else item.provider_data.get("revision")
        )
        if (
            isinstance(revision, bool)
            or not isinstance(revision, (int, str))
            or revision == ""
        ):
            revision = None
        source_status = str(normalized["status"] or "").casefold().strip()
        state_map = self.policy.get("read_states") or {}
        configured_state = state_map.get(source_status)
        state = (
            logical_state(source_status)
            if configured_state is None
            else logical_state(configured_state)
        )
        projection = Projection(
            str(normalized["title"]), str(normalized["description"]), state
        )
        return RemoteItem(projection, revision, item)

    def children(self, parent: WorkItem) -> tuple[WorkItem, ...]:
        if (
            native_azure_work_items(self.adapter)
            or "list_children" in self.adapter.bindings
        ):
            return read_tracker_children(self.adapter, parent)
        return ()

    def writable(self, remote: RemoteItem) -> frozenset[str]:
        configured = self.policy.get("fields", ())
        mode = self.policy.get("write_mode")
        enabled = (
            self.provider == "azure_devops"
            and mode == "azure-json-patch"
            and isinstance(remote.revision, int)
            and "update_work_item" in self.adapter.bindings
        )
        return frozenset(configured) & AZURE_FIELDS.keys() if enabled else frozenset()

    def supports_state(self, state: str | None) -> bool:
        return isinstance((self.policy.get("states") or {}).get(state), str)

    def write(self, ref: str, remote: RemoteItem, fields: dict[str, str]) -> None:
        if not fields.keys() <= self.writable(remote):
            raise IntegrationError(
                "sync_write_unsupported",
                "The connector cannot conditionally update those fields.",
            )
        states = self.policy.get("states") or {}
        changes = {
            field: states[value] if field == "state" else value
            for field, value in fields.items()
        }
        patch = [
            {"op": "test", "path": "/rev", "value": remote.revision},
            *(
                {"op": "add", "path": f"/fields/{AZURE_FIELDS[field]}", "value": value}
                for field, value in changes.items()
            ),
        ]
        self.adapter._call(
            "update_work_item",
            {
                "action": "update",
                "project": self.project,
                "id": int(self.validate_ref(ref)),
                "updates": patch,
            },
        )

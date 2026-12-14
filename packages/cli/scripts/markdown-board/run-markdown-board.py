#!/usr/bin/env python3
"""Launch the optional Markdown provider through Codex Workflows' local tracker connection."""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from dataclasses import asdict
from pathlib import Path


def arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project-root", type=Path, required=True)
    parser.add_argument("--workflow-runtime", type=Path)
    parser.add_argument("--toolkit-root", type=Path)
    parser.add_argument("--vault-root", default="AI_Codex")
    parser.add_argument("--root", default="AI_Codex/Tickets")
    parser.add_argument("--lanes", type=json.loads)
    parser.add_argument("--templates", type=Path)
    parser.add_argument("--field-aliases", type=json.loads, default={})
    operation = parser.add_mutually_exclusive_group(required=True)
    operation.add_argument(
        "--preview",
        action="store_true",
        help="Report the proposed board paths and ignore policy.",
    )
    operation.add_argument(
        "--serve",
        action="store_true",
        help="Confirm the selected board and serve the tracker connection.",
    )
    operation.add_argument("--reassign-duplicate", type=Path)
    operation.add_argument("--import-preview", type=Path, metavar="MANIFEST")
    operation.add_argument("--import-apply", type=Path, metavar="MANIFEST")
    operation.add_argument("--sync-ref", metavar="LOCAL_ID")
    operation.add_argument("--preview-format", action="store_true")
    operation.add_argument("--apply-format", metavar="APPROVAL_DIGEST")
    parser.add_argument(
        "--format-item", action="append", default=[], metavar="LOCAL_ID"
    )
    parser.add_argument("--sync-config", type=Path)
    parser.add_argument("--sync-scope")
    parser.add_argument("--take-local", action="append", default=[])
    parser.add_argument("--take-source", action="append", default=[])
    parser.add_argument("--approve-digest")
    parser.add_argument("--merge", action="append", default=[], metavar="SELECTION")
    return parser.parse_args()


def preview(project: Path, root: Path, lanes: dict[str, str]) -> dict[str, object]:
    def ignore_status(lane: str) -> str:
        candidate = root / lane / "markdown-board-preview.md"
        checked = subprocess.run(
            (
                "git",
                "check-ignore",
                "-q",
                "--no-index",
                str(candidate.relative_to(project)),
            ),
            cwd=project,
            check=False,
            capture_output=True,
        )
        return {0: "ignored", 1: "not ignored"}.get(checked.returncode, "unverified")

    return {
        "root": str(root.relative_to(project)),
        "lanes": lanes,
        "sharing": "local",
        "ignore_status": {lane: ignore_status(lane) for lane in lanes.values()},
        "existing_lanes": [name for name in lanes.values() if (root / name).is_dir()],
    }


def serialize(value: object) -> object:
    # The installed provider emits Python dataclass keys. The upstream gateway reads parentId.
    match value:
        case list() as items:
            return list(map(serialize, items))
        case dict() as fields if (
            "id" in fields and "kind" in fields and "parent_id" in fields
        ):
            return {**fields, "parentId": fields["parent_id"]}
        case dict() as fields if "items" in fields:
            return {**fields, "items": serialize(fields["items"])}
        case _:
            return serialize(vars(value)) if hasattr(value, "__dict__") else value


def serve(store, handle_call, process_message, error_type, connector=None) -> int:
    from board_sync import synchronize

    for line in sys.stdin:
        try:
            message = json.loads(line)
        except json.JSONDecodeError:
            continue
        match message:
            case {
                "id": request_id,
                "method": "tools/call",
                "params": {"name": str(name), "arguments": dict() as parameters},
            }:
                try:
                    with store.transaction():
                        ref = parameters.get("ref")
                        if (
                            connector is not None
                            and name == "get_work_item"
                            and isinstance(ref, str)
                        ):
                            synchronize(store, ref, connector)
                        result = handle_call(name, parameters, store)
                        if (
                            connector is not None
                            and name == "transition_work_item"
                            and isinstance(ref, str)
                        ):
                            synchronize(store, ref, connector)
                            result = handle_call("get_work_item", {"ref": ref}, store)
                        value = serialize(result)
                    payload = {
                        "content": [
                            {"type": "text", "text": json.dumps(value, default=str)}
                        ]
                    }
                except error_type as error:
                    payload = {
                        "isError": True,
                        "content": [
                            {"type": "text", "text": json.dumps(error.to_dict())}
                        ],
                    }
                except (OSError, ValueError, TypeError, KeyError) as error:
                    payload = {
                        "isError": True,
                        "content": [
                            {
                                "type": "text",
                                "text": json.dumps(
                                    {
                                        "code": "board_storage_error",
                                        "message": str(error),
                                        "retryable": False,
                                    }
                                ),
                            }
                        ],
                    }
                print(
                    json.dumps({"jsonrpc": "2.0", "id": request_id, "result": payload}),
                    flush=True,
                )
            case _:
                response = process_message(line, store)
                if response:
                    print(response, flush=True)
    return 0


def main() -> int:
    options = arguments()
    project = options.project_root.resolve(strict=True)
    sys.path.insert(
        0, str((options.workflow_runtime or project / ".codex-workflows").resolve())
    )
    try:
        from board_files import confined
        from board_store import DEFAULT_LANES, MarkdownBoardStore, load_templates
        from scripts.integrations.contracts import IntegrationError
        from scripts.integrations.run_local_tracker import handle_call, process_message
        from sync_connector import SyncConnector
    except ModuleNotFoundError as error:
        print(
            f"Set up Codex Workflows and install the Markdown board's pinned YAML parser: {error}",
            file=sys.stderr,
        )
        return 2
    try:
        vault = confined(project, options.vault_root)
        root = confined(project, options.root)
        lanes = dict(options.lanes if options.lanes is not None else DEFAULT_LANES)
        if options.preview:
            print(json.dumps(preview(project, root, lanes), indent=2))
            return 0
        if options.toolkit_root is None:
            raise IntegrationError(
                "toolkit_not_found",
                "Set up Agile Backlog Toolkit and pass its installed directory.",
            )
        templates = load_templates(
            options.toolkit_root, options.templates, options.field_aliases
        )
        manifest = options.import_preview or options.import_apply
        store = MarkdownBoardStore(
            vault,
            root,
            lanes,
            templates,
            initialize=manifest is None and not options.preview_format,
        )
        if manifest is not None:
            return run_import(project, store, options, manifest)
        if bool(options.sync_config) != bool(options.sync_scope):
            raise IntegrationError(
                "sync_configuration_required",
                "Provide both --sync-config and --sync-scope.",
            )
        connector = (
            SyncConnector.load(
                confined(project, str(options.sync_config)), options.sync_scope
            )
            if options.sync_config
            else None
        )
        if options.sync_ref or options.preview_format or options.apply_format:
            if connector is None:
                raise IntegrationError(
                    "sync_configuration_required",
                    "Choose the configured synchronization source.",
                )
            return run_sync(store, connector, options)
        if options.serve:
            store.activate_templates()
            return serve(
                store, handle_call, process_message, IntegrationError, connector
            )
        with store.transaction(reconcile=False):
            value = serialize(
                store.reassign_duplicate(
                    confined(project, str(options.reassign_duplicate))
                )
            )
        print(json.dumps(value, default=str))
        return 0
    except (IntegrationError, OSError, ValueError, TypeError) as error:
        print(str(error), file=sys.stderr)
        return 2


def run_sync(store, connector, options: argparse.Namespace) -> int:
    from board_sync import synchronize
    from scripts.integrations.contracts import IntegrationError
    from sync_batch import apply_formatting_batch, formatting_batch
    from sync_rules import FIELDS

    local, source = frozenset(options.take_local), frozenset(options.take_source)
    if local & source or not (local | source) <= set(FIELDS):
        raise IntegrationError(
            "invalid_sync_resolution",
            "Choose one side per field: title, description, or state.",
        )
    selected = frozenset(options.format_item)
    if options.preview_format:
        report, _ = formatting_batch(store, connector, selected)
    else:
        with store.transaction():
            if options.apply_format:
                report = apply_formatting_batch(
                    store, connector, options.apply_format, selected
                )
            else:
                decisions = {
                    **dict.fromkeys(local, "local"),
                    **dict.fromkeys(source, "source"),
                }
                report = asdict(
                    synchronize(store, options.sync_ref, connector, decisions)
                )
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


def run_import(
    project: Path, store, options: argparse.Namespace, manifest: Path
) -> int:
    from board_files import confined, read_text
    from board_import import apply_import, output_preview, preview_import
    from import_sources import read_sources
    from scripts.integrations.contracts import IntegrationError

    request = json.loads(confined(project, str(manifest)).read_text(encoding="utf-8"))
    if read_text(store.journal) is not None:
        raise IntegrationError(
            "board_recovery_required",
            "Finish the pending board recovery before previewing an import.",
        )
    sources, issues = read_sources(project, store, request)
    merges = frozenset(options.merge)
    plan = preview_import(store, sources, issues, merges)
    if options.import_preview is not None:
        print(json.dumps(output_preview(store, plan), ensure_ascii=False, indent=2))
        return 0
    if options.approve_digest != plan.digest:
        raise IntegrationError(
            "import_preview_stale",
            "Apply requires the approval digest from the current preview.",
        )
    store._ensure_layout()
    with store.transaction(reconcile=False):
        refreshed = preview_import(store, sources, issues, merges)
        if refreshed.digest != options.approve_digest:
            raise IntegrationError(
                "import_preview_stale", "The board changed. Preview the import again."
            )
        result = apply_import(store, refreshed)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())

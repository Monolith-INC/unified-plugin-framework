#!/usr/bin/env python3
"""Install only the verified stock runtime; UPF owns separate host/tracker wiring."""
from pathlib import Path
import subprocess
import sys
import runpy
import json
from zipfile import ZipFile


def verify(archive, runtime, developer=False):
    """Verify the pinned files used by the selected runtime."""
    with ZipFile(archive) as bundle:
        expected = {name for name in bundle.namelist() if name.startswith("scripts/") and name.endswith(".py")}
        if not {"scripts/orchestrator/run_mcp_server.py", "scripts/integrations/run_gateway.py"} <= expected:
            return 1
        installed = {path.relative_to(runtime).as_posix() for path in (runtime / "scripts").rglob("*.py")}
        if expected != installed:
            return 1
        skills = {entry.filename for entry in bundle.infolist()
                  if not entry.is_dir() and entry.filename.startswith("skills/")}
        installed_skills = {path.relative_to(runtime).as_posix()
                            for path in (runtime / "skills").rglob("*") if path.is_file()}
        if not skills or skills != installed_skills:
            return 1
        files = (
            {entry.filename for entry in bundle.infolist() if not entry.is_dir()}
            if developer else expected | skills | {"codex-workflows-plugin.json"}
        )
        for name in sorted(files):
            path = runtime / name
            if not path.is_file() or path.resolve() != runtime.resolve() / name or path.read_bytes() != bundle.read(name):
                return 1
    return 0


def main():
    if len(sys.argv) == 5 and sys.argv[1] == "--owner-state":
        runtime, project = map(Path, sys.argv[2:4])
        host = sys.argv[4]
        sys.path.insert(0, str(runtime.resolve()))
        from scripts.installer import mcp
        try:
            config = mcp._snapshot(project, mcp.CONFIG_PATHS[host])
            receipt = mcp._snapshot(project, Path(".codex-workflows") / mcp.mcp_receipt_name(host))
            known = mcp.owned_mcp_servers(runtime.resolve(), project.resolve())
            owned = mcp._read_receipt(receipt, known)
            data = mcp._read_toml(config.text) if host == "codex" else mcp._read_object(config.text) if config.content else {}
            servers = mcp._server_map(data, "mcp_servers" if host == "codex" else "mcpServers")
            states = {}
            for name in known:
                if name in owned and owned[name] != str(runtime.resolve()):
                    states[name] = "conflict"
                    continue
                plan = lambda operation: mcp._plan(operation, project, known, servers, owned, (name,), runtime.resolve(), host=host)
                operations = ("verify", "install", "adopt", "repair")
                labels = ("verified", "absent", "adoptable", "repairable")
                states[name] = next((label for operation, label in zip(operations, labels)
                                     if not isinstance(plan(operation), mcp.Conflict)), "conflict")
            print(json.dumps({"states": states, "definitions": known}))
            return 0
        except (OSError, ValueError, KeyError):
            return 1
    if len(sys.argv) in (5, 6) and sys.argv[1] == "--owner-binding":
        runtime, project = map(Path, sys.argv[2:4])
        project = project.resolve()
        sys.path.insert(0, str(runtime.resolve()))
        from scripts.integrations.config import config_path, policy_markdown, write_config
        payload = json.loads(sys.argv[4])
        path = config_path(project)
        targets = (path, path.with_name(path.name + ".last-good"), path.with_name("selected-safeguards.generated.md"))
        if not path.parent.resolve().is_relative_to(project) or any(p.is_symlink() for p in targets):
            return 1
        if len(sys.argv) == 5 and any(p.exists() for p in targets):
            return 1
        if len(sys.argv) == 6:
            previous = json.loads(sys.argv[5])
            if not all(p.is_file() for p in targets):
                return 1
            if any(json.loads(p.read_text()) != previous for p in targets[:2]) or targets[2].read_text() != policy_markdown(previous):
                return 1
        write_config(project, payload)
        return 0
    if len(sys.argv) == 6 and sys.argv[1] == "--legacy-preview":
        archive, project = map(Path, sys.argv[2:4])
        host, python = sys.argv[4:6]
        project = project.resolve()
        sys.path.insert(0, str(archive.resolve()))
        from scripts.installer import mcp
        try:
            config = mcp._snapshot(project, mcp.CONFIG_PATHS[host])
            receipt = mcp._snapshot(project, Path(".codex-workflows") / mcp.mcp_receipt_name(host))
            if config.content is None or receipt.content is not None:
                return 1
            root = project / ".upf-tools/native-codex-workflows/0.5.33"
            expected = {"agentic-orchestrator": {"command": python, "args": ["-I", str(root / "scripts/orchestrator/run_mcp_server.py")]},
                        "workflow-integrations": {"command": python, "args": ["-I", str(root / "upf-gateway.py"), str(root / "scripts/integrations/run_gateway.py"), str(project), str(root / "upf-integrations.json")]}}
            data = mcp._read_toml(config.text) if host == "codex" else mcp._read_object(config.text)
            key = "mcp_servers" if host == "codex" else "mcpServers"
            servers = mcp._server_map(data, key)
            if host == "claude":
                expected = {name: {"type": "stdio", **entry} for name, entry in expected.items()}
            if any(servers.get(name) != entry for name, entry in expected.items()):
                return 1
            removed = mcp._render_config(host, config.text, data, servers, {name: value for name, value in servers.items() if name not in expected})
            print(json.dumps({"before": config.text, "retired": removed}))
            return 0
        except (OSError, ValueError, KeyError):
            return 1
    if len(sys.argv) >= 5 and sys.argv[1] == "--owner":
        runtime = Path(sys.argv[2]).resolve()
        sys.path.insert(0, str(runtime))
        sys.argv = [str(runtime / "scripts/installer/mcp.py"), *sys.argv[3:]]
        runpy.run_module("scripts.installer.mcp", run_name="__main__")
        return 1
    if len(sys.argv) == 4 and sys.argv[1] in ("--verify", "--verify-developer"):
        return verify(*map(Path, sys.argv[2:]), developer=sys.argv[1] == "--verify-developer")
    archive, work, project = map(Path, sys.argv[1:])
    with ZipFile(archive) as bundle:
        bootstrap = work / "bootstrap.py"
        bootstrap.write_bytes(bundle.read("scripts/installer/bootstrap.py"))
    driver = subprocess.run([sys.executable, "-I", str(bootstrap), str(archive),
        "--dest", str(project), "--install-dir", str(work / "runtime")], check=False, timeout=60)
    return driver.returncode


if __name__ == "__main__":
    sys.exit(main())

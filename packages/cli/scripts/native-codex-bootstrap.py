#!/usr/bin/env python3
"""Install only the verified stock runtime; UPF owns separate host/tracker wiring."""
from pathlib import Path
import subprocess
import sys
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
        files = (
            {entry.filename for entry in bundle.infolist() if not entry.is_dir()}
            if developer else expected | {"codex-workflows-plugin.json"}
        )
        for name in sorted(files):
            path = runtime / name
            if not path.is_file() or path.resolve() != runtime.resolve() / name or path.read_bytes() != bundle.read(name):
                return 1
    return 0


def main():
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

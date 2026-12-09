#!/usr/bin/env python3
"""Install only the verified stock runtime; UPF owns separate host/tracker wiring."""
from pathlib import Path
import subprocess
import sys
from zipfile import ZipFile


def main():
    archive, work, project = map(Path, sys.argv[1:])
    with ZipFile(archive) as bundle:
        bootstrap = work / "bootstrap.py"
        bootstrap.write_bytes(bundle.read("scripts/installer/bootstrap.py"))
    driver = subprocess.run([sys.executable, "-I", str(bootstrap), str(archive),
        "--dest", str(project), "--install-dir", str(work / "runtime")], check=False, timeout=60)
    return driver.returncode


if __name__ == "__main__":
    sys.exit(main())

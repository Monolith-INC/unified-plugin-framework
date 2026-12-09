#!/usr/bin/env python3
"""Launch the pinned runtime with a single project-scoped provider binding."""
import os
from pathlib import Path
import runpy
import sys


def main():
    launcher, project, config = map(Path, sys.argv[1:4])
    os.environ["CODEX_PROJECT_ROOT"] = str(project)
    os.environ["CODEX_WORKFLOWS_CONFIG"] = str(config)
    if len(sys.argv) == 5 and sys.argv[4] == "--probe":
        sys.path.insert(0, str(launcher.parents[2]))
        from scripts.integrations.gateway import handle_call
        from scripts.integrations.contracts import IntegrationError

        try:
            handle_call("tracker_get_work_item", {"ref": "upf-bootstrap-readiness-probe"}, project_root=project)
        except IntegrationError as error:
            if error.code == "work_item_not_found":
                print("UPF scoped read verified")
                return
            raise
        raise SystemExit("The synthetic missing-read probe unexpectedly resolved.")
    runpy.run_path(str(launcher), run_name="__main__")


if __name__ == "__main__":
    main()

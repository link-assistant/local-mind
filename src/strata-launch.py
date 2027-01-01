"""Process-local bridge to Strata Terminal's Python launch configuration."""

import json
import sys
from pathlib import Path

root, value, *argv = sys.argv[1:]
sys.path.insert(0, root)
sys.argv = [str(Path(root) / "strata.py"), *argv]
if sys.platform == "win32":
    sys.modules["_wmi"] = None  # Same startup precaution as strata.py.

from strata_cli.launch import runner
from strata_cli.cli import main

if argv[0] == "launch":
    recovery = json.loads(value)
    derive = runner.derive_config
    start = runner.Runner.start

    def configured(*args, **kwargs):
        # Strata atomically writes this dictionary to its own private file.
        config = derive(*args, **kwargs)
        config["reasoning_loop_recovery"] = recovery
        return config

    def start_checked(self):
        # Fail before binding if tuning or a different Terminal version lost
        # the setting. A reused server never calls start and is checked in JS.
        path = runner.launch_dir() / f"{self.name}.json"
        if (self.config_path != path or path.is_symlink()
                or runner.read_config(path).get("reasoning_loop_recovery") != recovery):
            raise runner.LaunchError("Strata recovery config changed before startup.",
                                     "Check the Terminal version and launch profile.", 6)
        return start(self)

    runner.derive_config = configured
    runner.Runner.start = start_checked

raise SystemExit(main(argv))

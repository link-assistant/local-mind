"""Process-local bridge to Strata Terminal's Python launch configuration."""

import faulthandler
import json
import os
import sys
from pathlib import Path

root, value, *argv = sys.argv[1:]
sys.path.insert(0, root)
sys.argv = [str(Path(root) / "strata.py"), *argv]
if sys.platform == "win32":
    sys.modules["_wmi"] = None  # Same startup precaution as strata.py.

verbose = os.getenv("LOCAL_MIND_DEBUG") == "1"


def watch_stage():
    # One stack trace per slow stage, without local variables or a deadline
    # on a legitimate multi-gigabyte download.
    if verbose:
        faulthandler.dump_traceback_later(60)


watch_stage()
import strata_cli
from strata_cli.launch import runner
from strata_cli.cli import main


def debug(message):
    if verbose:
        print(f"│ debug  {message}", file=sys.stderr, flush=True)


debug(f"Strata {getattr(strata_cli, 'PRODUCT_VERSION', 'unknown')} with Python {sys.version.split()[0]}")

if argv[0] == "launch":
    recovery = json.loads(value)
    derive = runner.derive_config
    start = runner.Runner.start

    # Terminal passes a quiet event printer for --output json. Forward the
    # human progress separately, leaving the one JSON document on stdout.
    emit = getattr(runner.Runner, "emit", None)
    if emit:
        last_stage = None

        def progress(self, stage, text, pct=None, level="info", **data):
            global last_stage
            if stage != last_stage:
                watch_stage()
                last_stage = stage
            # Local Mind still has to verify the running profile and port.
            ready = stage == "done" or (stage in ("start", "access") and pct == 100)
            if not ready or level != "info":
                percent = "" if pct is None else f" {pct:.0f}%"
                marker = "" if level == "info" else f" [{level}]"
                print(f"│ {stage}{percent}{marker}  {text}", file=sys.stderr, flush=True)
            return emit(self, stage, text, pct, level, **data)

        runner.Runner.emit = progress

    def configured(*args, **kwargs):
        # Strata atomically writes this dictionary to its own private file.
        config = derive(*args, **kwargs)
        config["reasoning_loop_recovery"] = recovery
        return config

    def start_checked(self):
        # Fail before binding if tuning or a different Terminal version lost
        # the setting. A reused server never calls start and is checked in JS.
        path = runner.launch_dir() / f"{self.name}.json"
        actual = None
        if self.config_path == path and not path.is_symlink():
            actual = runner.read_config(path).get("reasoning_loop_recovery")
        # Python also considers the JSON numbers 0 and 1 equal to booleans.
        if type(actual) is not type(recovery) or actual != recovery:
            raise runner.LaunchError("Strata recovery config changed before startup.",
                                     "Check the Terminal version and launch profile.", 6)
        debug(f"Verified recovery before starting {path.name}")
        return start(self)

    runner.derive_config = configured
    runner.Runner.start = start_checked

try:
    raise SystemExit(main(argv))
except KeyboardInterrupt:
    raise SystemExit(130) from None
finally:
    if verbose:
        faulthandler.cancel_dump_traceback_later()

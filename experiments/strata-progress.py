#!/usr/bin/env python3
"""Exercise the Local Mind CLI with real Terminal modules but no model download.

Set STRATA_PYTHON to this executable and LOCAL_MIND_STRATA_ROOT to the
Terminal tree. Invoke the issue 3 command in a temporary HOME. This wrapper
replaces the hardware-dependent run with a finite event and a typed refusal.
Set LOCAL_MIND_SLOW_PROBE=1 to exercise elapsed reminders and the verbose trace.
"""
import os
import runpy
import sys
import time

adapter = sys.argv.index("utf8") + 1
sys.argv = sys.argv[adapter:]
sys.path.insert(0, sys.argv[1])
from strata_cli.launch import runner


def offline(self):
    self.emit("engine", "Checking test engine")
    self.emit("model", "Preparing test model", 20)
    time.sleep(62 if os.environ.get("LOCAL_MIND_SLOW_PROBE") == "1" else 1)
    raise runner.LaunchError("Test engine unavailable", "Offline probe finished.", 6)


runner.Runner.run = offline
runpy.run_path(sys.argv[0], run_name="__main__")

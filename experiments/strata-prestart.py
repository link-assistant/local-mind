"""Check the recovery adapter with a local Strata Terminal source tree.

Run once per process with Python 3.10+ and the path containing strata.py.
No model or GPU is needed. The actual server start is replaced by a recorder.
"""

import contextlib
import io
import json
import os
from pathlib import Path
import runpy
import sys
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch


def check(root, work):
    os.environ.update(HOME=str(work), XDG_STATE_HOME=str(work), XDG_CONFIG_HOME=str(work))
    sys.path.insert(0, str(root))
    from strata_cli.launch import runner, settings
    from strata_control import tune_knobs

    adapter = Path(__file__).resolve().parents[1] / "src" / "strata-launch.py"
    started = []

    def record_start(instance):
        started.append(runner.read_config(instance.config_path))

    with patch.object(runner.Runner, "start", record_start):
        sys.argv = [str(adapter), str(root), '"recover"', "launch", "--help"]
        with contextlib.redirect_stdout(io.StringIO()):
            try:
                runpy.run_path(str(adapter), run_name="__main__")
            except SystemExit as exit_status:
                assert exit_status.code == 0
        model = settings.LaunchSettings(family="qwen4-35b-a3b", model="GSQ-RCO-IQ3_XXS",
                                        context=196608, access="local", port=9932)
        launch = runner.Runner(model, catalog=Mock())
        assert launch.profile == "launch-gsq-rco-iq3_xxs-192k"
        launch.config_path = work / "launch" / f"{launch.name}.json"
        with patch.object(runner, "launch_dir", return_value=launch.config_path.parent):
            config = runner.derive_config({"args": []}, model, bool_flags=tune_knobs.BOOL_FLAGS)
            runner.write_private(launch.config_path, config)
            launch.start()
            assert len(started) == 1 and started[0]["reasoning_loop_recovery"] == "recover"
            config.pop("reasoning_loop_recovery")
            runner.write_private(launch.config_path, config)
            try:
                launch.start()
            except runner.LaunchError:
                pass
            assert len(started) == 1
            print(json.dumps({"profile": launch.profile, "starts": len(started),
                              "recovery": started[0]["reasoning_loop_recovery"]}))


if __name__ == "__main__":
    with TemporaryDirectory() as tmp:
        check(Path(sys.argv[1]).resolve(), Path(tmp))

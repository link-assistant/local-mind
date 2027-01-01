#!/usr/bin/env python3
"""Run Local Mind with Terminal 0.2.29's own test engine and real runtime.

On POSIX activate a venv containing terminal/requirements.txt and run
python3 experiments/strata-runtime.py /path/to/Strata/terminal
from the Local Mind checkout. No production model or GPU is needed.
"""
import json
import os
from pathlib import Path
import runpy
import socket
import subprocess
import sys
from tempfile import TemporaryDirectory
from urllib.request import ProxyHandler, build_opener


def adapter():
    # STRATA_PYTHON points back here. Replace only the parts of Runner
    # that would install an engine or download model files.
    sys.argv = sys.argv[sys.argv.index("utf8") + 1:]
    sys.path.insert(0, sys.argv[1])
    from strata_cli.launch.runner import Runner

    def engine(self):
        self.emit("engine", "Using the Terminal test engine", 100)

    def model(self):
        self.emit("model", "Using the Terminal test tokenizer", 100)
        return Path(os.environ["TEST_MODEL"])

    Runner.ensure_engine = engine
    Runner.ensure_model = model
    Runner.ensure_drafter = lambda self, base: None
    Runner.fetch_missing_drafter = lambda self, base: base
    runpy.run_path(sys.argv[0], run_name="__main__")


def check(terminal, work):
    os.environ.update(HOME=work, XDG_STATE_HOME=work, XDG_CONFIG_HOME=work,
                      STRATA_DATA_DIR=work, LOCAL_MIND_STRATA_ROOT=str(terminal),
                      STRATA_PYTHON=str(Path(__file__).resolve()),
                      OPENBLAS_NUM_THREADS="1")
    sys.path[:0] = [str(terminal), str(terminal / "tests/terminal")]
    from test_runtime import RuntimeTests
    from strata_control import runtime

    case = RuntimeTests()
    profile = "launch-gsq-rco-iq3_xxs-192k"
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    try:
        case.setUp()
        os.environ["TEST_MODEL"] = str(case.config)
        command = ["node", "bin/local-mind.js", "launch", "strata",
                   "-c", "examples/strata.lino", "--port", str(port),
                   "--yes", "--no-tui", "--verbose"]
        path = Path(work) / "strata/launch" / f"{profile[7:]}.json"
        client = build_opener(ProxyHandler({}))
        for mode, extra in [("recover", []), ("stop", ["--reasoning-loop-recovery", "stop", "--restart"])]:
            subprocess.run(command + extra, check=True)
            assert json.loads(path.read_bytes())["reasoning_loop_recovery"] == mode
            with client.open(f"http://127.0.0.1:{port}/v1/models", timeout=5) as response:
                print("GET /v1/models", response.status, flush=True)
                assert response.status == 200
    except Exception:
        for folder in [Path(work), case.root]:
            for log in folder.rglob("*.log"):
                print(log.name, log.read_text()[-1800:], file=sys.stderr)
        raise
    finally:
        try:
            if runtime._read_state(profile) is not None:
                runtime.stop(profile, timeout=15)
        finally:
            case.doCleanups()


if __name__ == "__main__":
    if sys.argv[1] == "-I":
        adapter()
    else:
        with TemporaryDirectory() as home:
            check(Path(sys.argv[1]).resolve(), home)

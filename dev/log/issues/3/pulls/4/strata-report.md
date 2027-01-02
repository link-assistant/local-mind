## Terminal, Qwen4-35B-A3B

A wrapper needs the final JSON profile and URLs to verify readiness. A user running [this launch over a script](https://github.com/link-assistant/local-mind/issues/3) sees nothing during installation, tuning or loading with machine output. Without progress they cannot tell the difference between a long download and a stall.

## Reproduction on 0.2.29

On a machine already prepared for this model, compare the following command with and without the final output option. An uncached launch can download large files.

```sh
strata launch --family qwen4-35b-a3b --model GSQ-RCO-IQ3_XXS --port 9932 --context 196608 --access local --yes --no-tui --output json
```

A model-free demonstration from the terminal source directory is

```sh
python3 - <<'PY'
from strata_cli.launch.cmd import _printer
from strata_cli.launch.runner import Event
for machine in (False, True):
    _printer(machine)(Event("model", "preparing model", 20, "info", {}))
PY
```

Only the human call prints. [The command](https://github.com/Niko1221/Strata/blob/v0.2.29/terminal/strata_cli/launch/cmd.py#L1100) passes machine to the quiet printer. Also, `strata launch --help` offers no typed server recovery switch. [The server settings map](https://github.com/Niko1221/Strata/blob/v0.2.29/terminal/strata_cli/launch/runner.py#L657) handles idle unload. A recovery value belongs in the private config before the first listener, and cannot be passed as an engine flag.

## Workaround and suggestions

Use human output if no machine result is required. Our wrapper uses a process-local adapter to forward Runner events to stderr and set reasoning_loop_recovery in derive_config before start. Please consider an opt-in progress stream on stderr with flushing while keeping one JSON response on stdout, and a typed launch setting for false, stop and recover. Validate the setting before binding, account for it on reuse and require restart consent for a change. A fake Runner emitting a progress event before blocking would let a test assert delivery before JSON completion. This report concerns the missing interfaces. We cannot establish the cause of the user's refused connection from silence alone.

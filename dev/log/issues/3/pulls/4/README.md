# Launch investigation for issue 3 and PR 4

See the [dependency review and updated verification](dependency-review.md) for both follow-ups, including the [January 2 consumer and launcher checks](dependency-review.md#january-2-follow-up).

## Sequence and evidence

All times below are UTC on January 1, 2027. The [issue](issue-3.json) contains the command and observed behavior. There was no attached terminal transcript, engine log, screenshot, comment or sub-issue. The empty arrays here record the issue and review queries at intake. The [draft](pr-4.json) documents the starting revision.

- 16:13 through 17:41 — [Issue 1](issue-1.json) and [PR 2](pr-2.json) introduced four backends. At 16:57 the [review](issues-2-comments.json) raised first-start exposure, reuse, file targeting, modes and effort. Commit eefd598 moved recovery into configuration before startup. The [previous probe records](prior-probes.json) are extracted from the downloaded PR 2 solution log, with the full log's URL, digest and line numbers. Those runs replaced start with a recorder. They proved the first value, without exercising actual server ownership or connectivity.
- 18:42 — Commit 6b3e31b set 0.12.0. The package still declared two executables. The previous [case study](../../../1/pulls/2/README.md) describes why both shims passed its install check.
- 20:02 — The issue reports the second executable, a silent script, a refused connection and a JSON error after Ctrl+C on Terminal 0.2.29. No elapsed time, machine state or last completed stage was recorded. Native launch returned control to the reporter. The script added explicit recovery, which changes how Local Mind invokes Terminal.
- 20:15 — PR 4 opened. The baseline workflow for 7fa9752 succeeded. It had no reproduction for the live event stream or refused port.

## Reproduction and causes

1. Pack the base revision, install it in an empty prefix and list the bin directory. Both links were explicitly requested by the package manifest and recorded in the lockfile. [The updated offline install check failed](install-before.txt) on that behavior and [passed](install-after.txt) with just local-mind. Moving the arithmetic program into examples also takes it out of the package without discarding its tests.
2. With a clean temporary HOME, run the [issue command](issue-3.json) as `strata launch` with the recovery option removed and `--output json --plan` added. The [actual plan](strata-plan.json) from [v0.2.29](strata-version.json) estimated 39.7 GB before engine startup. The machine-specific free space and destination text are omitted. This estimate describes the probe, not the user's cache. [Runner.run](https://github.com/Niko1221/Strata/blob/v0.2.29/terminal/strata_cli/launch/runner.py#L3914-L3961) can reuse a service or prepare the engine and model, write config, tune, start and open access. It can return a non-serving result even with CLI status zero. A refused connection alone cannot distinguish a preparation delay, missing engine, wrong port or startup failure.
3. In [Terminal's command](https://github.com/Niko1221/Strata/blob/v0.2.29/terminal/strata_cli/launch/cmd.py#L1096-L1106), machine output selects the [quiet event printer](https://github.com/Niko1221/Strata/blob/v0.2.29/terminal/strata_cli/launch/cmd.py#L711-L740). Local Mind also captured stdout until exit. Simply mirroring stdout or unbuffering Python could never reveal those suppressed events. Run the offline experiment below to see the same two events disappear [before](before.txt) and arrive [after](after.txt), followed by the same deliberate exit 6.
4. The old wrapper parsed the interrupted child's empty stdout before considering cancellation. The test sends SIGINT only after observing a model event, while the double is still waiting. Status 130 and the absence of a JSON complaint prove both real-time delivery and the interruption path. The wrapper also maps SIGTERM to 143. Genuine malformed responses retain a separate diagnostic.
5. A ready plan previously sufficed to print the URLs. All supported [access modes](https://github.com/Niko1221/Strata/blob/v0.2.29/terminal/strata_cli/launch/access.py) advertise loopback. After the profile and recovery checks, verify that the advertised local port matches the requested port and accepts TCP within three seconds. Do not probe a public tunnel. Closing a test listener with the same ready plan must now fail without a success message. No evidence identifies the original stalled stage. Elapsed reminders, stages and opt-in version, byte-count and slow-stage traces make the next occurrence diagnosable.

## Alternatives and upstream status

- [Start](https://github.com/link-foundation/start/tree/fe12efef991ef4b51df54c425efe6e92e9e1692b/js) draws a timeline with distinct command, time and exit lines. Its [1.2.5 exports](start-exports.json) expose a process-owning CLI and an execution store. Importing the CLI would parse the caller's argv and install signal handlers. A second shell wrapper would complicate cancellation and protocol separation. The first draft used a local timeline and filed the [library request](https://github.com/link-foundation/start/issues/323) ([report](start-report.md), [search](start-search.json)).
- [command-stream](https://github.com/link-foundation/command-stream) 4.1.0 already supported exact argv, inherited output, bounded capture and caller interruption. The [search](command-stream-search.json) includes prior fixes. The upstream event was suppressed before command-stream received any bytes. The configuration libraries still provide the operations needed here.
- [Strata request 13127](https://github.com/Niko1221/Strata/issues/13127) covers progress alongside JSON and a typed pre-start setting ([report](strata-report.md), [search](Strata-search.json)). Until those interfaces exist, the process-local Python adapter forwards launch events to stderr, keeps stdout available for JSON and checks the private config before binding. Python's [unbuffered option](https://docs.python.org/3/using/cmdline.html#cmdoption-u) and [delayed traceback](https://docs.python.org/3/library/faulthandler.html#faulthandler.dump_traceback_later) support observation without timing out the launch. The previous effort discussion [8669](strata-8669.json) is closed. Effort selection is separate from startup.

## Acceptance inventory and repeatable checks

| Request | Implementation and verification |
| --- | --- |
| Sole global CLI and release preparation | Manifest, lock, example relocation, minor changeset, package-metadata and npm-registry tests check the packed surface, help, adapter and dry run. |
| Script and SSH visibility across all commands | Shared timeline prints logical plan, actual argv and overrides, elapsed wait and status on stderr. The CLI tests cover literal model names, stdout, stderr, nonzero status, closed-loop interruption, Ollama overrides and no inherited environment dump. Dry run stays JSON-only. |
| Live Strata work, useful failures and return to shell | Test the real adapter against a double and repeat against Terminal below. Preserve backend errors, detect missing listeners, keep runtime JSON private and leave the managed service independent. No full-model inference is claimed. |
| Audit PR 2 and all review points | Re-run tests/launch.test.js for exact issue options, Links Notation and CLI precedence, closed stdin and headless defaults, llama.cpp aliases, vLLM and Ollama mappings. Verify typed false/off, true, stop and recover, native omission, first-start check, exact profile, tuning neighbors, opt-in guarded reuse, numeric preservation, concurrent changes and rollback. README retains high/xhigh, end placement and stop behavior. Run under Node, Bun and Deno. |
| Investigate, document and report gaps in this PR | Intake records, version, source references, probes and upstream reports are together here. No other linked implementation issue was required. |

From the checkout, set `terminal` to the absolute terminal directory from the pinned Strata tag. Use a disposable HOME for the refusal probe. The pre-start experiment uses the real config builder and records the first start. The second uses Terminal's parser and event path with an intentional model-free failure.

```sh
python3 -I experiments/strata-prestart.py "$terminal"
HOME="$(mktemp -d)" LOCAL_MIND_STRATA_ROOT="$terminal" \
  STRATA_PYTHON="$PWD/experiments/strata-progress.py" \
  node bin/local-mind.js launch strata -c examples/strata.lino --yes --no-tui --verbose
```

## Testing startup and reuse with a running server

The [lifecycle probe](runtime.txt) uses Terminal 0.2.29's own test engine and tokenizer with its actual CLI, launch runner, runtime supervisor, HTTP server and restart logic. Run `python3 experiments/strata-runtime.py "$terminal"` in a Python 3.12 environment containing the dependencies from `terminal/requirements.txt`. The probe uses a temporary home, substitutes offline provisioning and picks a free loopback port in place of 9932. It stops its server on exit. The saved traces substitute placeholders for checkout paths and ephemeral restart guards.

The first command returned after starting the server with recover. An independent GET of `/v1/models` returned HTTP 200 after Local Mind exited. The second command found the existing profile, used the guarded restart to change recovery to stop and returned control. The second GET also returned 200. This exercises the script-to-service handoff. It cannot reproduce the reporter's cache, hardware, model loading or inference.

# Follow-up review

[Request](issues-4-comments.json) and verification plan, recorded before checking the updates

1. Inventory the runtime, development, example app, action, workflow and container dependencies. Compare active pins and overrides with stable releases, refresh the supported graphs and reconcile lockfiles, policy, docs and tests.
2. Check the current Start, Strata, command-stream and configuration APIs for usable features, open reports and regressions. Include a reproduction, workaround and implementation suggestion for each new upstream gap.
3. Verify the single installed CLI, literal commands, live output, existing backend options and config precedence, readiness, interruption and opt-in diagnostics against the [original inventory](README.md#acceptance-inventory-and-repeatable-checks).
4. Recheck first start, reuse consent, exact profile, accepted modes, omission and effort behavior from [PR 2](issues-2-comments.json).
5. Retain evidence, exercise regressions, audit the packaged result, review the full change, update PR 4 and check the same revision in CI and review. Preserve the changeset and keep the branch unmerged.

## What changed on January 1, 2027

The [version comparison](npm-versions.txt) covers the launcher, example app, artifact action, overrides and workflow tools. The [release tags](release-tags.txt) cover pinned GitHub Actions and external tools. I compared npm's latest stable versions, PyPI for shellcheck-py and GitHub releases, excluding prereleases and distinguishing the CodeQL Action from its bundles. The JavaScript-first Docker example uses scratch. Browser Commander 0.38.0 accepts the existing Playwright 1.66.1 browser pin. The release workflow uses the commit for create-pull-request 8.1.6.

I refreshed each npm lock within the dependency owners' ranges. For instance, lino-arguments 0.4.1 still brings in its own Links Notation 0.31.x while the launcher parses files with 0.36.0. Forcing all indirect dependencies to the same version could break those contracts. The app lock picks up js-yaml 4.4.0. The artifact action uses zip.js 2.38.0 and its archive round trip preserved nested, empty and binary files. [All three npm audits](audits.json) returned zero findings. The scheduled freshness check now reads all three package roots and reported no drift. The npm and frozen Deno locks include all four runtime dependencies.

[Start 1.3.0](https://github.com/link-foundation/start/pull/324) closed [our request](https://github.com/link-foundation/start/issues/323). Its timeline export supplies the actual header and footer, including the matching session, duration, exit and signal. Local Mind retains command-stream's process runner for inherited foreground descriptors, bounded JSON capture and forwarding the specific incoming signal. The Start helper streams through callbacks and accepts an AbortSignal. Neither the Start CLI nor a shell handles Local Mind arguments.

[command-stream 4.1.1](https://github.com/link-foundation/command-stream/releases/tag/js-v4.1.1) still logs the child environment during construction with global tracing enabled, even with per-command tracing off. See the [synthetic trace](command-stream-trace.txt), [reproduction and proposed change](command-stream-report.md) and [open report](https://github.com/link-foundation/command-stream/issues/282). Local Mind disables global tracing before importing the runner. The regression enables tracing and verbose mode with a sentinel. Only deliberate launch overrides should appear. The tests also check escaping of terminal controls without modifying the argument vector.

## Rechecking PR 2

The [failures](regressions-before.txt) and [passing launch tests](regressions-after.txt) cover three additional cases.

- A parser default looked like an explicit CLI value, overriding file access even when invalid. Apply loopback after resolving the file and CLI. The test checks all four backends, explicit local overrides and rejected public access. Review files with `access: lan` before upgrading.
- With only `bin/python/bin/python` present, recovery fell through to system Python. Match the fourth private path in [Terminal's launcher](https://github.com/Niko1221/Strata/blob/v0.2.49/terminal/bin/strata#L57-L63) and test which executable actually ran.
- A changed JSON number 0 passed Python's comparison to false. JavaScript caught it only after start. The adapter now compares both type and value. The fixture must exit 6 with no first-start record, just as when the key disappears.

## Reproduction and results

- Pack with `npm pack`, install the tarball under a fresh global prefix and list its bin directory. The [only executable and dry run](global-check.txt) matched for the issue arguments and `-c examples/strata.lino`.
- Repeat the [startup and lifecycle checks](README.md#testing-startup-and-reuse-with-a-running-server) with Python 3.12.3. Both [0.2.29](runtime-0.2.29.txt) and [0.2.49](runtime-0.2.49.txt) recorded one initial start with recover. Both returned HTTP 200 after the launcher exited and again after a guarded restart with stop. These are real Terminal services using a test engine. The original user's model, cache and hardware remain unknown. [Strata 13127](https://github.com/Niko1221/Strata/issues/13127) remains open.
- The [earlier session log](https://gist.github.com/konard/18c39f8af4fb404699620d1c631cbd56) downloaded via gh has SHA-256 `a8788755a79c1588ad9935dcdaaaf328e639d61abaa86448d8e60728d7d90d99`. The [stage reminders](previous-probe.txt) come from line 1511. To repeat with the installed CLI, set `LOCAL_MIND_SLOW_PROBE=1` in the [offline experiment](README.md#acceptance-inventory-and-repeatable-checks). The [new trace](slow-probe.txt) shows reminders, the blocked frame at one minute and intentional exit 6. Paths and ephemeral restart guards are replaced in the transcripts.
- Run the launch, package-metadata, npm-registry, visible-skips, issue-424, ci-issue-299 and ci-audit-regressions test files with Node, Bun and Deno. Deno's existing arithmetic-example symlink skip corresponds to [Deno 35545](https://github.com/denoland/deno/issues/35545). The symlink probe still reproduces it under 2.9.8. Node and Bun exercise that case and the packed Local Mind check also runs under Deno. Use the repository's automatic nodeModulesDir setting for Deno so it resolves its own Node types.

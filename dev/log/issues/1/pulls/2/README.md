# Case study for Local Mind issue 1, pull request 2

[Original request](issue.json) records the opening issue and discussion inventory on 2027-01-01. The initial branch added a marker to the JavaScript template. The only executable was an arithmetic example. There were no prior merged PRs, sub-issues or review comments to reconcile.

## Requirements, alternatives and verification

| Request | Choice and implementation plan | Reproduction or automated check |
| --- | --- | --- |
| Launch the exact Strata example | Keep the family and build as separate strings, map port, context and access directly. Avoid shell interpolation. | Compare the example with the argv array in `tests/launch.test.js`. Run the published bin against a temporary executable on PATH. |
| Configure every recovery value | Apply the typed server setting with a checked restart as described below. Preserve the native default on omission. | The five table cases check JSON types and the exact restart guards. Other cases cover no-op, refused reuse, changed files and rollback. |
| Install globally as `@link-assistant/local-mind` | Keep the library and original example executable. Add an executable npm bin and ship runtime dependencies. Trigger the existing release flow with a minor changeset. | `tests/package-metadata.test.js` checks the manifest and lock. `tests/npm-registry.test.js` packs, installs offline and invokes both shims. Also install the tarball with `npm install -g --prefix <temporary-directory> <archive>`. |
| Bun and ES modules | Write native JS modules with a Node shebang for npm. Bun can run the same source without a build. | Run `bun test tests/launch.test.js` and `node --test tests/launch.test.js`. |
| Terminal, SSH and no questions | Default to closed stdin. Pass both Strata switches, use native headless commands elsewhere and bind locally unless explicitly widened. | Check defaults and explicit switches in the argument matrix. The executable test verifies status and stderr. |
| Use command-stream | Use the literal command builder and inherited output for long-running servers. Capture only Strata JSON responses. | A shell-looking GGUF path is one argument. A child returning 23 makes the CLI return 23. |
| Configure with lino-arguments and links-notation | Parse named scalar links with Parser and resolve a declared schema using the pure resolver. CLI wins. Avoid ambient PORT and environment-file surprises. | Compare `examples/strata.lino` with the issue. Test quoted values, override, missing files, duplicate, nested and unknown keys. |
| Support llama.cpp and other popular engines | Use the server entry points in the table below. Reject settings with no corresponding behavior. | Tests assert executable, ordered arguments, access, context and environment. Run any example with `--dry-run` without installing a model. |
| Report missing functionality in our repositories | Inspect and exercise the three requested libraries, escalating reproducible gaps to their owners. | All three expose the needed operations. The limitation identified below belongs to a third-party launcher. No missing Link Foundation feature was identified. |
| Research, plan and deliver together | Preserve the issue, upstream evidence, decisions and tests under this PR. Use the existing JavaScript CI and one release fragment. | This directory and the diff for PR 2 contain the evidence and implementation. |

## Why recovery cannot be an engine flag

The [Strata Terminal guide](https://github.com/Niko1221/Strata/blob/0ad1f3d24c201765f14a0946cff9b4547b2c0daf/docs/TERMINAL_LAUNCH.md) documents `--set`. A command that returns success with an unrecognized setting can still silently miss the desired behavior if the wrapper ignores warnings. The following observations are from Niko1221/Strata revision `0ad1f3d24c201765f14a0946cff9b4547b2c0daf`.

| Source in the pinned terminal tree | Observation and consequence |
| --- | --- |
| `strata_cli/launch/runner.py` lines 1054–1087, 3633–3649 | The server option map handles idle unload. Unknown engine keys are filtered. Neither a speculative recovery switch nor global run defaults supplies the requested server field. |
| `serve/server.py` lines 14989–15001 | The reader accepts JSON false, true, "stop" and "recover". String "off" must become false. Qwen4 defaults to recovery in this revision. True requests recovery, and NemoChonk reduces recovery to stop. The separate Qwen4 Loop adapter controls a different feature. |
| `strata_cli/launch/cmd.py` lines 1385–1397 | JSON identifies the profile and URLs. Even a zero exit can mean no engine was started. Refuse a non-serving response. |
| `strata_cli/launch/runner.py` lines 1662–1673, 1852–1853, 3674–3680, 4084–4104 | Strata creates a private launch copy and may reuse an existing service. Use its returned profile and check the config basename. Editing the installed model file would affect other launches. |
| `strata_control/runtime.py` lines 1406–1465, 1495–1532 and `strata_control/management.py` lines 300–342 | The restart plan identifies current bytes, profile revision, owner and instance. Strata checks these before drain and supports a rollback snapshot on source migration. |

The wrapper first launches with JSON output when recovery is requested. It refuses a stale or changed plan, writes the requested field atomically in the private file and supplies the digest of the new bytes and the original identities to restart. A failed restart restores the original bytes only if the candidate is still on disk. Requests can reach the first server during this interval. A reused instance with a different value requires explicit restart permission. A direct launch option would avoid the second start if Strata adds one. [Upstream discussion 8669](https://github.com/Niko1221/Strata/issues/8669) illustrates why enabling recovery and observing a successful recovery on a particular prompt are separate tests.

## Backend selection and library evidence

GitHub repository metadata sampled on 2027-01-01 provides a rough popularity signal, independent of download counts or model quality. These three additional projects also have documented headless server interfaces.

| Project | Stars observed | Native interface verified |
| --- | ---: | --- |
| [llama.cpp](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md) | 141532 | llama-server accepts a model file, host, port, ctx-size and no-webui. |
| [vLLM](https://docs.vllm.ai/en/latest/cli/serve/) | 100013 | vllm serve takes a positional model, host, port and max-model-len. |
| [Ollama](https://docs.ollama.com/faq) | 192122 | ollama serve reads OLLAMA_HOST and OLLAMA_CONTEXT_LENGTH. Clients choose the model per request. |
| [Strata](https://github.com/Niko1221/Strata) | 72724 | Launch manages model acquisition and background runtime ownership. |

The installed [command-stream](https://github.com/link-foundation/command-stream) 4.1.0 builder supports direct argv, stream inheritance and status. Its shell template API is unnecessary here. Node's parseArgs handles strict tokenization. [lino-arguments](https://github.com/link-foundation/lino-arguments) 0.4.1 resolves CLI and configuration as independent layers. [links-notation](https://github.com/link-foundation/links-notation) 0.31.8 exposes structured links, so the wrapper can reject malformed option shapes before flattening loses the distinction.

The local tests use controlled executables and private temporary files. They exercise launcher behavior without a GPU, model download, network exposure or a claim about inference quality.

## CI findings on 9914fda

- [Release dry run](https://github.com/link-assistant/local-mind/actions/runs/53167914180) at log line 1848 and [the ready-for-review run](https://github.com/link-assistant/local-mind/actions/runs/53167962101) at line 984 rejected `ci-audit-coverage` because the example package was absent. All 22 inherited release entries target the template, including two major bumps. They are preserved unchanged in [template-changesets](template-changesets/) outside the active queue. The Local Mind minor changeset is the only pending release entry.
- [Security](https://github.com/link-assistant/local-mind/actions/runs/53167914191) at log lines 2546 and 3445 failed the graph probe and required-job check. Replaying the exact comparison returned a structured HTTP 403 from the dependency review API while the base commit remained readable. This leaves the graph setting unknown. The regression in `tests/dependency-graph.test.js` distinguishes this response from a bare 403, a rate limit or a missing permission. PRs report the refusal and still require the npm audits. The default branch requires an administrator to make dependency review accessible.

## Reproduction

In a fresh directory with npm, run

```sh
npm view start-command@1.2.5 exports --json
```

The only entries are the CLI and execution-store. The [CLI](https://github.com/link-foundation/start/blob/fe12efef991ef4b51df54c425efe6e92e9e1692b/js/src/bin/cli.js) handles argv, signals and process exit at module scope. Importing it from a launcher cannot safely render a command timeline in the caller. An import of `start-command/timeline` fails with ERR_PACKAGE_PATH_NOT_EXPORTED.

[Local Mind issue 3](https://github.com/link-assistant/local-mind/issues/3) needs live commands, progress and exit information on stderr while keeping JSON on stdout separate and passing literal argv to command-stream.

## Workaround and proposed API

We can render a local timeline around command-stream. Please export the existing header and finish formatting as a side-effect-free subpath and expose a library runner accepting file, argv, env overrides, output sinks, cancellation and an optional logger. Return status and signal without exiting the caller. Test that importing from Node or Bun leaves argv and signal handlers alone, streams before exit, and never interprets a model path as shell code.

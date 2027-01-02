## Reproduction

With Node 26.15.1 and command-stream 4.1.1, run the following in a test project with command-stream installed. No child needs to run. The example passes only synthetic data.

```sh
COMMAND_STREAM_TRACE=true node --input-type=module <<'JS'
import { command } from 'command-stream/process-runner';
command('node', ['-v'], {
  trace: false,
  env: { TEST_VALUE: 'demo-only' }
}).runner();
JS
```

The constructor prints `"TEST_VALUE": "demo-only"` along with `"trace": false` on stderr. The same happens with COMMAND_STREAM_VERBOSE=true when COMMAND_STREAM_TRACE is unset. A caller embedding the runner expects its per-command switch to keep child environment values out of diagnostics. This affects our [CLI integration](https://github.com/link-assistant/local-mind/pull/4).

## Workaround and proposed change

Set COMMAND_STREAM_TRACE=false in the host before loading the module. Use the host's own diagnostics. In src/$.process-runner-base.mjs, initialize options before logging, pass the runner to trace and omit env values from option summaries. Apply the per-command check to CommandBuilder.runner and the other runner trace sites as well. A regression test can launch a fresh Node and Bun process for each global flag and assert that stderr contains neither the sentinel nor per-command diagnostics when trace is false.

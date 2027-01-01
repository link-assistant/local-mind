import { randomUUID } from 'node:crypto';
import { setInterval, clearInterval } from 'node:timers';
import { command } from 'command-stream/process-runner';
import { createStartBlock, createFinishBlock } from 'start-command/timeline';

// Display argv without evaluating it. Keep a control character in a filename
// from starting a new timeline entry or issuing terminal escape sequences.
function display(value) {
  return /^[\w./:=+@,-]+$/.test(value)
    ? value
    : JSON.stringify(value).replace(
        /[\u007f-\u009f\u2028\u2029]/gu,
        (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`
      );
}

function describe({ file, args, env = {} }) {
  const assignments = Object.entries(env).map(
    ([key, value]) => `${key}=${display(value)}`
  );
  return [...assignments, display(file), ...args.map(display)].join(' ');
}

function failure(message, exitCode) {
  return Object.assign(new Error(message), { exitCode });
}

export function timeline(launch, verbose) {
  const origin = process.hrtime.bigint();
  const elapsed = () =>
    (Number(process.hrtime.bigint() - origin) / 1e9).toFixed(2);
  const log = (message) => console.error(`│ +${elapsed()}s ${message}`);
  const debug = (message) => {
    if (verbose) {
      log(`debug  ${message}`);
    }
  };
  log(`plan   ${describe(launch)}`);
  if (launch.recovery !== undefined) {
    log(
      `plan   Set reasoning_loop_recovery=${launch.recovery} before start, then inspect strata runtime restart --plan and check the listener.`
    );
    if (launch.args.includes('--restart')) {
      log(
        'plan   Allow Strata to replace conflicting settings. Restart a reused server if recovery differs.'
      );
    }
  }

  async function run(spec, capture = false) {
    const { file, args, env } = spec;
    // Use Start's formatters with command-stream's lower-level runner for
    // inherited foreground streams, bounded JSON and exact signal forwarding.
    const runner = command(file, args, {
      env: { ...process.env, ...env },
      stdin: 'ignore',
      stdout: capture ? 'pipe' : 'inherit',
      stderr: 'inherit',
      capture,
      captureLimit: 4 * 1024 * 1024,
      interruption: 'caller',
      trace: false,
    }).runner();
    let interrupted;
    function stop(signal) {
      interrupted = signal;
      log(`stop   Forwarding ${signal} to ${display(file)}`);
      runner.kill(signal);
    }
    const interrupt = () => stop('SIGINT');
    const terminate = () => stop('SIGTERM');
    process.on('SIGINT', interrupt);
    process.on('SIGTERM', terminate);
    const heartbeat =
      capture &&
      setInterval(() => {
        log(
          'wait   Strata is still running. Check strata launch --status or strata logs --follow in another terminal.'
        );
      }, 15000);
    try {
      debug(
        `stdin closed, stdout ${capture ? 'JSON' : 'inherited'}, stderr inherited`
      );
      const sessionId = randomUUID();
      const start = process.hrtime.bigint();
      const header = createStartBlock({
        sessionId,
        timestamp: new Date().toISOString(),
        command: describe(spec),
      });
      console.error(`${header}\n`);
      const result = await runner;
      const signal = interrupted || result.signal;
      const code = { SIGINT: 130, SIGTERM: 143 }[signal] ?? result.exitCode;
      const footer = createFinishBlock({
        sessionId,
        timestamp: new Date().toISOString(),
        durationMs: Number(process.hrtime.bigint() - start) / 1e6,
        exitCode: code,
        signal,
      });
      console.error(`\n${footer}`);
      if (signal || code === 130 || code === 143) {
        throw failure(`Interrupted ${display(file)}`, code || 1);
      }
      if (code === 127) {
        throw failure(`Cannot run ${display(file)}. Check your PATH.`, 127);
      }
      return result;
    } finally {
      if (heartbeat) {
        clearInterval(heartbeat);
      }
      process.off('SIGINT', interrupt);
      process.off('SIGTERM', terminate);
    }
  }
  return { run, log, debug };
}

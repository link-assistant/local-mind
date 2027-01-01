import { createConnection } from 'node:net';
import { strataTerminal } from './strata-terminal.js';
import { launchStrata } from './strata.js';
import { timeline } from './timeline.js';

async function strataJson(terminal, args, trace) {
  const result = await trace.run(
    {
      ...terminal,
      args: [...terminal.args, ...args],
    },
    true
  );
  const status = result.captureStatus?.stdout;
  if (status && status !== 'complete') {
    throw Object.assign(new Error(`Strata JSON output was ${status}`), {
      exitCode: result.exitCode || 1,
    });
  }
  const output = await result.text();
  trace.debug(`Received ${Buffer.byteLength(output)} bytes from Strata`);
  return parseResponse(output, result.exitCode, args[0], trace);
}

function parseResponse(output, exitCode, action, trace) {
  let response;
  try {
    response = JSON.parse(output);
  } catch {
    const problem = output.trim() ? 'invalid JSON' : 'no JSON';
    throw Object.assign(
      new Error(
        `Strata ${action} returned ${problem} (exit ${exitCode}). See stderr above or rerun with --verbose.`
      ),
      { exitCode: exitCode || 1 }
    );
  }
  if (exitCode || response?.ok !== true) {
    throw Object.assign(
      new Error(
        response?.message ||
          response?.error?.message ||
          response?.error ||
          'Strata command failed'
      ),
      { exitCode: exitCode || 1 }
    );
  }
  reportResponse(response, trace);
  return response;
}

function reportResponse(response, trace) {
  // Restart plans include private paths, identities and server arguments.
  // Only surface the fields needed to understand the launch.
  const { profile, reused, serving, state, changed, restarted, tuned } =
    response;
  trace.log(
    `result ${JSON.stringify({ profile, reused, serving, state, changed, restarted, tuned })}`
  );
  for (const notice of response.notices ?? []) {
    trace.log(`notice ${notice}`);
  }
}

function checkListener(urls, args, trace) {
  // All supported Strata access modes advertise a loopback URL. Never
  // probe a LAN address, tunnel or arbitrary host from a child response.
  const loopback = /^http:\/\/127\.0\.0\.1:(\d+)\/?$/;
  const endpoint =
    Array.isArray(urls) && urls.find((url) => loopback.test(url));
  const port = Number(loopback.exec(endpoint)?.[1]);
  const index = args.indexOf('--port');
  if (
    !port ||
    port > 65535 ||
    (index !== -1 && port !== Number(args[index + 1]))
  ) {
    throw new Error(
      'Strata did not return a loopback URL for the requested port. Check strata launch --status.'
    );
  }
  trace.log(`check  Connecting to ${endpoint}`);
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    socket.setTimeout(3000, () =>
      socket.destroy(new Error('connection timed out'))
    );
    socket.once('error', (error) =>
      reject(
        new Error(
          `Cannot connect to ${endpoint} (${error.message}). Check strata launch --status and strata logs --follow.`
        )
      )
    );
    socket.once('connect', () => {
      socket.destroy();
      resolve();
    });
  });
}

export async function execute(launch, verbose = false) {
  const trace = timeline(launch, verbose);
  if (launch.recovery === undefined) {
    return (await trace.run(launch)).exitCode;
  }
  const terminal = strataTerminal(launch.recovery, verbose);
  const urls = await launchStrata(
    launch,
    (args) => strataJson(terminal, args, trace),
    trace.log
  );
  await checkListener(urls, launch.args, trace);
  console.log(
    `Strata is serving at ${urls.join(', ')} (reasoning_loop_recovery=${launch.recovery})`
  );
  return 0;
}

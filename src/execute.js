import { command } from 'command-stream/process-runner';
import { strataTerminal } from './strata-terminal.js';
import { launchStrata } from './strata.js';

async function run(file, args, env, capture = false) {
  const runner = command(file, args, {
    env: { ...process.env, ...env },
    stdin: 'ignore',
    stdout: capture ? 'pipe' : 'inherit',
    stderr: 'inherit',
    capture,
  }).runner();
  const interrupt = () => runner.kill('SIGINT');
  const terminate = () => runner.kill('SIGTERM');
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', terminate);
  try {
    const result = await runner;
    if (result.exitCode === 127) {
      throw Object.assign(new Error(`Cannot run ${file}. Check your PATH.`), {
        exitCode: 127,
      });
    }
    return result;
  } finally {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', terminate);
  }
}

async function strataJson(terminal, args) {
  const result = await run(
    terminal.file,
    [...terminal.args, ...args],
    {},
    true
  );
  const output = await result.text();
  let response;
  try {
    response = JSON.parse(output);
  } catch {
    throw Object.assign(
      new Error(
        'Expected JSON from Strata. Check your Strata Terminal version.'
      ),
      { exitCode: result.exitCode || 1 }
    );
  }
  if (result.exitCode || response.ok !== true) {
    throw Object.assign(
      new Error(
        response.message ||
          response.error?.message ||
          response.error ||
          'Strata command failed'
      ),
      { exitCode: result.exitCode || 1 }
    );
  }
  return response;
}

export async function execute(launch) {
  if (launch.recovery === undefined) {
    return (await run(launch.file, launch.args, launch.env)).exitCode;
  }
  const terminal = strataTerminal(launch.recovery);
  const urls = await launchStrata(launch, (args) => strataJson(terminal, args));
  console.log(
    `Strata is serving at ${urls.join(', ')} (reasoning_loop_recovery=${launch.recovery})`
  );
  return 0;
}

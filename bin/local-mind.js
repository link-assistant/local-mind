#!/usr/bin/env node
import { readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL, URL } from 'node:url';

// Deno resolves a symlinked entry's imports from the bin directory (deno#35545).
const entry = pathToFileURL(realpathSync(new URL(import.meta.url)));
const args = process.argv.slice(2);
if (!args.length || args.includes('--help') || args.includes('-h')) {
  console.log(`Usage: local-mind launch <strata|llama.cpp|vllm|ollama> [options]

  --model NAME           Strata build, GGUF path or vLLM model (omit for Ollama)
  --port PORT            Server port (1–65535)
  --context TOKENS       Positive context length
  --access local|lan     Loopback by default. Strata also accepts tailscale or cloudflare.
  --family NAME          Strata model family
  --reasoning-loop-recovery off|false|true|stop|recover
                         Strata only. Applied before startup.
  --restart              Allow Strata to restart an existing server
  --yes --no-tui         Defaults for terminal and SSH
  -c, --config FILE      Links Notation settings (CLI overrides file)
  --verbose              Trace launch steps and Strata adapter details to stderr
  --dry-run              Print a JSON launch plan without executing
  -v, --version          Print the package version
  -h, --help             Show this help`);
} else if (args.length === 1 && ['--version', '-v'].includes(args[0])) {
  console.log(
    JSON.parse(readFileSync(new URL('../package.json', entry), 'utf8')).version
  );
} else {
  try {
    const { parseLaunch } = await import(new URL('../src/launch.js', entry));
    const { dryRun, launch, verbose } = parseLaunch(args);
    if (dryRun) {
      console.log(JSON.stringify(launch, null, 2));
    } else {
      const { execute } = await import(new URL('../src/execute.js', entry));
      process.exitCode = await execute(launch, verbose);
    }
  } catch (error) {
    console.error(`local-mind: ${error.message}`);
    process.exitCode = error.exitCode || 1;
  }
}

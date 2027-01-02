#!/usr/bin/env node

import { readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL, URL } from 'node:url';

// Resolve relative to the target even when Deno runs an extensionless bin link.
const entry = realpathSync(new URL(import.meta.url));
const base = pathToFileURL(entry);
const { add, multiply } = await import(new URL('../src/index.js', base));

const COMMANDS = {
  add,
  multiply,
};

function usage() {
  return [
    'Usage: example-package-name <command> <left> <right>',
    '',
    'Commands:',
    '  add       Add two numbers',
    '  multiply  Multiply two numbers',
    '',
    'Options:',
    '  --help     Show this help',
    '  --version  Show package version',
  ].join('\n');
}

function readVersion() {
  const packageUrl = new URL('../package.json', base);
  const packageJson = JSON.parse(readFileSync(packageUrl, 'utf8'));
  return packageJson.version;
}

function parseNumber(value, label) {
  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    throw new Error(`${label} must be a finite number`);
  }

  return parsed;
}

export function runCli(
  argv,
  { stderr = console.error, stdout = console.log } = {}
) {
  const [command, left, right] = argv;

  if (!command || command === '--help' || command === '-h') {
    stdout(usage());
    return 0;
  }

  if (command === '--version' || command === '-v') {
    stdout(readVersion());
    return 0;
  }

  const operation = COMMANDS[command];

  if (!operation) {
    stderr(`Unknown command: ${command}`);
    stderr(usage());
    return 1;
  }

  try {
    const leftNumber = parseNumber(left, 'left');
    const rightNumber = parseNumber(right, 'right');
    stdout(String(operation(leftNumber, rightNumber)));
    return 0;
  } catch (error) {
    stderr(error.message);
    return 1;
  }
}

function isCliEntryPoint() {
  if (!process.argv[1]) {
    return false;
  }

  try {
    return realpathSync(process.argv[1]) === entry;
  } catch {
    return false;
  }
}

if (isCliEntryPoint()) {
  process.exitCode = runCli(process.argv.slice(2));
}

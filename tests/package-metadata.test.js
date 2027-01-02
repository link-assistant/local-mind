import { describe, it, expect } from 'test-anywhere';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

import { runCli } from '../examples/example-package-name.js';
import { itUnless, sandboxed } from './helpers/skip.js';

const packageJson = JSON.parse(readFileSync('package.json', 'utf8'));
const lockJson = JSON.parse(readFileSync('package-lock.json', 'utf8'));

function windowsSymlinkSkipReason() {
  if (sandboxed || process.platform !== 'win32') {
    return null;
  }
  const fixture = mkdtempSync(join(tmpdir(), 'symlink-permission-'));
  try {
    symlinkSync(
      resolve('examples/example-package-name.js'),
      join(fixture, 'bin')
    );
    return null;
  } catch (error) {
    if (error.code === 'EPERM') {
      return 'Windows file symlinks require developer mode or administrator privileges';
    }
    throw error;
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
}

const symlinkSkipReason = windowsSymlinkSkipReason();

describe('publishable package metadata', () => {
  it('uses the local-mind package name', () => {
    expect(packageJson.name).toBe('@link-assistant/local-mind');
    expect(packageJson.publishConfig).toEqual({ access: 'public' });
    expect(lockJson.name).toBe('@link-assistant/local-mind');
    expect(lockJson.packages[''].name).toBe('@link-assistant/local-mind');
  });

  it('defines a globally installable CLI command', () => {
    expect(packageJson.bin).toEqual({
      'local-mind': 'bin/local-mind.js',
    });
    expect(lockJson.packages[''].bin).toEqual(packageJson.bin);
    expect(existsSync('examples/example-package-name.js')).toBe(true);
    expect(existsSync('bin/local-mind.js')).toBe(true);
  });

  it('runs package functions through the CLI command', () => {
    const stdout = [];
    const stderr = [];

    expect(
      runCli(['add', '2', '3'], {
        stderr: (line) => stderr.push(line),
        stdout: (line) => stdout.push(line),
      })
    ).toBe(0);

    expect(stdout).toEqual(['5']);
    expect(stderr).toEqual([]);
  });

  itUnless(sandboxed, symlinkSkipReason)(
    'runs both entry points through npm-style bin symlinks',
    () => {
      const dir = mkdtempSync(join(tmpdir(), 'local-mind #bin-'));
      try {
        const invoke = (entry, ...args) => {
          const link = join(dir, basename(entry, '.js'));
          if (!existsSync(link)) {
            symlinkSync(resolve(entry), link);
          }
          // An external link has no deno.json. Resolve the installed npm
          // dependencies from node_modules when launching a backend.
          const runtime = globalThis.Deno ? ['run', '-A'] : [];
          if (globalThis.Deno && args[0] === 'launch') {
            runtime.push('--node-modules-dir=manual');
          }
          const result = spawnSync(
            process.execPath,
            [...runtime, link, ...args],
            { encoding: 'utf8', timeout: 15000 }
          );
          expect(result.stderr).toBe('');
          expect(result.status).toBe(0);
          return result.stdout.trim();
        };
        const example = 'examples/example-package-name.js';
        const cli = packageJson.bin['local-mind'];
        expect(invoke(example, 'multiply', '6', '7')).toBe('42');
        for (const entry of [example, cli]) {
          expect(invoke(entry, '--version')).toBe(packageJson.version);
        }
        expect(
          JSON.parse(invoke(cli, 'launch', 'ollama', '--dry-run')).file
        ).toBe('ollama');
      } finally {
        rmSync(dir, { force: true, recursive: true });
      }
    }
  );

  it('publishes only the package runtime surface', () => {
    expect(packageJson.files).toEqual([
      'bin/',
      'src/',
      'CHANGELOG.md',
      'LICENSE',
      'README.md',
    ]);
  });
});

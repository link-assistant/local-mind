import assert from 'node:assert/strict';
import { describe, it } from 'test-anywhere';
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parse } from 'yaml';
import { sandboxed, itUnless, noPosixShell } from './helpers/skip.js';
import { downloadArtifactsWithRetry } from '../scripts/artifact-transport.mjs';
import { publishWithRetry } from '../scripts/publish-retry.mjs';
import { checkNpmTarballSize } from '../scripts/check-npm-tarball-size.mjs';
import { smokeTestPackage } from '../scripts/smoke-test-package.mjs';
import { prerequisites } from '../scripts/required-jobs.mjs';
import { scanners } from '../scripts/security-scope.mjs';
import { stalledUpdates } from '../scripts/check-dependabot-health.mjs';
import { nodeCli } from '../scripts/node-cli.mjs';

const read = (path) => readFileSync(path, 'utf8');
const workflow = (name) => parse(read(`.github/workflows/${name}.yml`));
function fixture(run) {
  const cwd = mkdtempSync(join(tmpdir(), 'ci-evidence-'));
  try {
    run(cwd);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

describe('release evidence', () => {
  it('keeps auth failures out of registry polling after a zero-count summary', async () => {
    const error = Object.assign(new Error('HTTP 403'), { nonRetryable: true });
    let probes = 0;
    const result = await publishWithRetry({
      publish: async () => ({
        success: false,
        output: '0 packages are already published.\nnpm error 403',
        error,
      }),
      verify: async () => {
        probes++;
        return false;
      },
      sleepFn: async () => {},
    });
    assert.equal(probes, 0);
    assert.equal(result.error, error);
  });
  it('explicitly denies unused native PTY scripts in the clean consumer', async () => {
    const stop = new Error('stop before network');
    let policy;
    await assert.rejects(
      smokeTestPackage({
        packageName: 'fixture',
        packageVersion: '1.2.3',
        maxAttempts: 1,
        stdout: () => {},
        runCommandFn: (_command, _args, { cwd }) => {
          policy = JSON.parse(read(join(cwd, 'package.json'))).allowScripts;
          throw stop;
        },
      }),
      /stop before network/
    );
    assert.deepEqual(policy, { 'node-pty': false });
  });
  itUnless(sandboxed)(
    'packs to a literal directory containing shell punctuation',
    () =>
      fixture((cwd) => {
        writeFileSync(
          join(cwd, 'package.json'),
          '{"name":"fixture","version":"1.0.0"}'
        );
        const destination = join(cwd, 'space & more');
        mkdirSync(destination);
        checkNpmTarballSize({ cwd, destination });
        assert.deepEqual(readdirSync(destination), ['fixture-1.0.0.tgz']);
      })
  );
  for (const header of [
    'other: patch',
    'fixture: minor\nfixture: major',
    'fixture: major\nother: minor',
  ]) {
    itUnless(sandboxed)(
      `preserves both fragments for invalid header ${header}`,
      () =>
        fixture((cwd) => {
          writeFileSync(
            join(cwd, 'package.json'),
            '{"name":"fixture","version":"1.0.0"}'
          );
          const dir = join(cwd, '.changeset');
          mkdirSync(dir);
          writeFileSync(join(dir, 'a.md'), '---\nfixture: patch\n---\nA\n');
          writeFileSync(
            join(dir, 'b.md'),
            `---\n${header}\n---\n'fixture': major\n`
          );
          const result = spawnSync(
            'node',
            [resolve('scripts/merge-changesets.mjs')],
            { cwd, encoding: 'utf8' }
          );
          assert.equal(result.status, 1);
          assert.match(result.stderr, /b\.md/);
          const count = spawnSync(
            'node',
            [resolve('scripts/check-changesets.mjs')],
            { cwd, encoding: 'utf8' }
          );
          assert.equal(count.status, header === 'other: patch' ? 0 : 1);

          assert.deepEqual(readdirSync(dir).sort(), ['a.md', 'b.md']);
        })
    );
  }
});

describe('workflow coverage', () => {
  it('only attributes skips to declared direct dependencies', () => {
    const jobs = Object.assign(
      {},
      ...['example-app', 'security', 'release'].map(
        (name) => workflow(name).jobs
      )
    );
    for (const [name, dependencies] of Object.entries(prerequisites)) {
      assert.deepEqual(
        [...dependencies].sort(),
        [jobs[name].needs].flat().sort(),
        name
      );
    }
  });

  it('retries eventual visibility while keeping the exact artifact and digest', async () => {
    let lists = 0;
    const seen = [];
    const client = {
      listArtifacts: async () => ({
        artifacts:
          ++lists === 1 ? [] : [{ name: 'bundle', id: 42, digest: 'abc' }],
      }),
      downloadArtifact: async (id, options) => {
        seen.push([id, options.expectedHash]);
        if (seen.length === 1) {
          throw Object.assign(
            new Error(
              'No artifacts found for ID: 42\nAre you trying to download from a different run?'
            ),
            { name: 'ArtifactNotFoundError' }
          );
        }
      },
    };
    await downloadArtifactsWithRetry(client, 'bundle', '.', {
      sleep: async () => {},
      log: () => {},
    });
    assert.equal(lists, 2);
    assert.deepEqual(seen, [
      [42, 'abc'],
      [42, 'abc'],
    ]);
  });
  it('scans the Python adapter and includes it in both event filters', () => {
    assert.deepEqual(scanners(['src/strata-launch.py']).languages, ['python']);
    for (const event of ['push', 'pull_request']) {
      assert.ok(workflow('security').on[event].paths.includes('**.py'));
    }
  });
  itUnless(sandboxed)(
    'schedules updates for each npm lock outside the restricted .github tree',
    () => {
      const config = parse(read('.github/dependabot.yml'));
      const npm = config.updates.find(
        (item) => item['package-ecosystem'] === 'npm'
      );
      const locks = spawnSync('git', ['ls-files', '-z', '*package-lock.json'], {
        encoding: 'utf8',
      });
      assert.equal(locks.status, 0);
      for (const file of locks.stdout.split('\0').filter(Boolean)) {
        assert.ok(!file.startsWith('.github/'));
        assert.ok(
          npm.directories.includes(
            `/${file.replace(/\/?package-lock\.json$/, '')}`
          ),
          file
        );
      }
    }
  );
  itUnless(sandboxed)(
    'validates multiline needs and all triggered workflow gates',
    () =>
      fixture((cwd) => {
        const file = join(cwd, 'workflow.yml');
        writeFileSync(
          file,
          'jobs:\n  lint: {}\n  test: {}\n  pipeline-status:\n    needs: [lint,\n            test]\n'
        );
        const result = spawnSync(
          'node',
          [
            '--trace-exit',
            'scripts/check-status-gate-covers-all-jobs.mjs',
            file,
            '.github/workflows/javascript-first-example.yml',
            '.github/workflows/rerun-unacquired.yml',
          ],
          { encoding: 'utf8' }
        );
        assert.equal(result.status, 0, result.stderr);
        assert.doesNotMatch(result.stderr, /exited the environment/);
        writeFileSync(file, read(file).replace('[lint,', '['));
        assert.equal(
          spawnSync('node', [
            'scripts/check-status-gate-covers-all-jobs.mjs',
            file,
          ]).status,
          1
        );
      })
  );
  itUnless(sandboxed, noPosixShell)(
    'distinguishes a blocked release from an unrelated required skip',
    () => {
      const result = spawnSync('bash', ['scripts/check-pipeline-status.sh'], {
        encoding: 'utf8',
        env: {
          ...process.env,
          NEEDS_JSON: JSON.stringify({
            test: { result: 'failure' },
            release: { result: 'skipped' },
            lint: { result: 'skipped' },
          }),
          REQUIRED_SUCCESS_JOBS: 'test release lint',
        },
      });
      assert.equal(result.status, 1);
      assert.match(result.stderr, /::notice.*release.*test/);
      assert.match(result.stdout, /Required checks did not run::lint\r?\n/);
      assert.match(result.stdout, /Failing jobs: test/);
    }
  );
});

describe('template safeguards', () => {
  it('checks every page for old and repeatedly rebased Dependabot PRs', () => {
    const pull = {
      state: 'open',
      user: { login: 'dependabot[bot]' },
      number: 5,
      created_at: '2026-12-01T00:00:00Z',
    };
    const now = Date.parse('2026-12-15T00:00:00Z');
    const banner = 'Dependabot is rebasing this PR';
    assert.deepEqual(
      stalledUpdates([[{ ...pull, body: banner.repeat(2) }]], now),
      []
    );
    assert.equal(
      stalledUpdates(
        [
          [],
          [
            pull,
            {
              ...pull,
              number: 6,
              created_at: '2026-12-14T00:00:00Z',
              body: banner.repeat(3),
            },
            { ...pull, user: { login: 'human' } },
          ],
        ],
        now + 1
      ).length,
      2
    );
    for (const invalid of [[], {}, [[{}]], [[{ ...pull, created_at: '?' }]]]) {
      assert.throws(() => stalledUpdates(invalid, now));
    }
  });

  itUnless(sandboxed)('runs Windows npm and secretlint without cmd.exe', () =>
    fixture((cwd) => {
      for (const [name, entry, dir] of [
        ['npm', 'npm/bin/npm-cli.js', cwd],
        [
          'secretlint',
          'secretlint/bin/secretlint.js',
          join(cwd, 'node_modules', '.bin'),
        ],
      ]) {
        const file = join(cwd, 'node_modules', entry);
        mkdirSync(resolve(file, '..'), { recursive: true });
        writeFileSync(file, '');
        assert.deepEqual(nodeCli(name, ['space & more'], 'win32', dir), [
          'node',
          [file, 'space & more'],
        ]);
      }
    })
  );

  itUnless(sandboxed, noPosixShell)(
    'rejects a working Bun of the wrong requested major',
    () =>
      fixture((cwd) => {
        const step = parse(
          read('.github/actions/setup-bun/action.yml')
        ).runs.steps.at(-1);
        const bun = join(cwd, 'bun');
        writeFileSync(bun, '#!/bin/sh\necho 1.5.0\n', { mode: 0o755 });
        for (const [version, status] of [
          ['1.x', 0],
          ['2.x', 1],
          ['1.5.0', 0],
          ['1.4.0', 1],
        ]) {
          const result = spawnSync('bash', ['-e', '-c', step.run], {
            env: {
              ...process.env,
              PATH: `${cwd}:${process.env.PATH}`,
              BUN_PATH: bun,
              REQUESTED: version,
            },
          });
          assert.equal(result.status, status, version);
        }
      })
  );
});

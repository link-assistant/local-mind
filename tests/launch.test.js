import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, it } from 'test-anywhere';
import * as start from 'start-command/timeline';
import * as bundled from '../src/start-formatters.js';
import { parseLaunch } from '../src/launch.js';
import { launchStrata } from '../src/strata.js';
import { itUnless, noPosixShell, sandboxed } from './helpers/skip.js';

const issue = [
  'launch',
  'strata',
  '--family',
  'qwen4-35b-a3b',
  '--model',
  'GSQ-RCO-IQ3_XXS',
  '--port',
  '9932',
  '--context',
  '196608',
  '--access',
  'local',
];
const recovery = '--reasoning-loop-recovery';
const parse = (...args) => parseLaunch(['launch', ...args]).launch;
const example = () => parse('strata', '--config', 'examples/strata.lino');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

it('ships the same timeline as Start for launches, failures and signals', () => {
  const session = { sessionId: 'test', timestamp: '2027-01-01T00:00:00Z' };
  const header = { ...session, command: 'ollama serve' };
  assert.equal(
    bundled.createStartBlock(header),
    start.createStartBlock(header)
  );
  for (const [exitCode, signal] of [
    [0],
    [23],
    [130, 'SIGINT'],
    [143, 'SIGTERM'],
  ]) {
    for (const durationMs of [0, 21, 15000, 115000]) {
      const result = { ...session, durationMs, exitCode, signal };
      assert.equal(
        bundled.createFinishBlock(result),
        start.createFinishBlock(result)
      );
    }
  }
});

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'local-mind-'));
  mkdirSync(join(dir, 'launch'));
  const path = join(dir, 'launch', 'gsq-rco-iq3_xxs-192k.json');
  const original =
    '{"port":9932,"args":["--max-context","196608"],"seed":9007199254740993}';
  writeFileSync(path, original);
  const launch = {
    profile: 'launch-gsq-rco-iq3_xxs-192k',
    reused: false,
    urls: ['http://127.0.0.1:9932'],
  };
  const plan = {
    profile: launch.profile,
    state: 'ready',
    changed: false,
    current_source_config: path,
    current_source_sha256: hash(original),
    current_owner_id: 'a'.repeat(32),
    current_instance_id: 'b'.repeat(32),
    current_profile_revision: 'c'.repeat(16),
  };
  return {
    dir,
    path,
    original,
    launch,
    plan,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

describe('launch settings', () => {
  it('preserves the original terminal command and adds recovery only when requested', () => {
    const expected = ['launch', ...issue.slice(2), '--yes', '--no-tui'];
    assert.deepEqual(parseLaunch(issue).launch.args, expected);
    const requested = parseLaunch([...issue, recovery, 'recover']).launch;
    assert.deepEqual(requested, {
      file: 'strata',
      args: [...expected, '--output', 'json'],
      recovery: 'recover',
    });
    assert.deepEqual(example(), requested);
    assert.equal(
      parse('strata', '-c', 'examples/strata.lino', recovery, 'off').recovery,
      false
    );
  });

  it('maps model paths, ports, contexts and access for headless servers', () => {
    const path = 'dir with spaces/$HOME; test.gguf';
    const args = ['--model', path, '--port', '9932', '--context', '196608'];
    assert.deepEqual(parse('llama.cpp', ...args, '--yes', '--no-tui'), {
      file: 'llama-server',
      args: [
        '--model',
        path,
        '--host',
        '127.0.0.1',
        '--port',
        '9932',
        '--ctx-size',
        '196608',
        '--no-webui',
      ],
    });
    assert.deepEqual(parse('vllm', ...args, '--access', 'lan'), {
      file: 'vllm',
      args: [
        'serve',
        path,
        '--host',
        '0.0.0.0',
        '--port',
        '9932',
        '--max-model-len',
        '196608',
      ],
    });
    assert.deepEqual(parse('ollama', ...args.slice(2)), {
      file: 'ollama',
      args: ['serve'],
      env: { OLLAMA_HOST: '127.0.0.1:9932', OLLAMA_CONTEXT_LENGTH: '196608' },
    });
  });

  it('rejects invalid or unsupported settings before spawning', () => {
    for (const args of [
      ['strata'],
      ['strata', '--model', '--port'],
      ['llama.cpp', '--model', 'x', recovery, 'off'],
      ['vllm', '--family', 'foo'],
      ['ollama', '--model', 'x'],
      ['unknown'],
      ['ollama', '--port', '0'],
      ['ollama', '--port', '65536'],
      ['ollama', '--access', 'public'],
      ['ollama', '--context', '1.5'],
      ['ollama', '--bad'],
      ['strata', '--model', 'x', recovery, 'wrap'],
    ]) {
      assert.throws(() => parse(...args));
    }
  });

  it('uses file access before the loopback default and lets explicit CLI access win', () => {
    const { path, cleanup } = fixture();
    try {
      writeFileSync(path, 'access: lan');
      for (const backend of ['strata', 'llama.cpp', 'vllm', 'ollama']) {
        const model = backend === 'ollama' ? [] : ['--model', 'test'];
        const fromFile = (...args) =>
          parse(backend, ...model, '-c', path, ...args);
        assert.deepEqual(
          fromFile(),
          parse(backend, ...model, '--access', 'lan')
        );
        assert.deepEqual(
          fromFile('--access', 'local'),
          parse(backend, ...model)
        );
      }
      writeFileSync(path, 'access: public');
      assert.throws(() => parse('ollama', '-c', path), /Unsupported --access/);
    } finally {
      cleanup();
    }
  });

  it('accepts quoted values, rejects unknown, duplicate or nested file settings', () => {
    const { dir, path, cleanup } = fixture();
    try {
      writeFileSync(path, 'model: "local path.gguf"');
      assert.equal(parse('llama.cpp', '-c', path).args[1], 'local path.gguf');
      for (const text of [
        'unknown: 1',
        'port: 1\nport: 2',
        'port: (a: 2)',
        'port: 1 2',
      ]) {
        writeFileSync(path, text);
        assert.throws(() => parse('ollama', '-c', path));
      }
      assert.throws(() => parse('ollama', '-c', join(dir, 'missing')));
    } finally {
      cleanup();
    }
  });
});

describe('Strata server configuration', () => {
  for (const [input, value] of [
    ['true', true],
    ['false', false],
    ['off', false],
    ['recover', 'recover'],
    ['stop', 'stop'],
  ]) {
    it(`applies ${input} to the private run config before a guarded restart`, async () => {
      const { path, original, launch, plan, cleanup } = fixture();
      launch.reused = true;
      const calls = [];
      try {
        const { urls, port } = await launchStrata(
          parseLaunch([...issue, recovery, input, '--restart']).launch,
          async (args) => {
            calls.push(args);
            return [launch, plan, { restarted: true, state: 'ready' }][
              calls.length - 1
            ];
          }
        );
        const updated = readFileSync(path, 'utf8');
        assert.match(updated, /"seed":\s*9007199254740993/);
        assert.deepEqual(JSON.parse(updated), {
          ...JSON.parse(original),
          reasoning_loop_recovery: value,
        });
        const restart = [
          'runtime',
          'restart',
          '--profile',
          launch.profile,
          '--output',
          'json',
        ];
        assert.deepEqual(calls[1], [...restart, '--plan']);
        assert.deepEqual(calls[2], [
          ...restart,
          '--allow-source-migration',
          '--if-source-sha256',
          hash(updated),
          '--if-profile-revision',
          plan.current_profile_revision,
          '--if-owner-id',
          plan.current_owner_id,
          '--if-instance-id',
          plan.current_instance_id,
        ]);
        assert.deepEqual(urls, launch.urls);
        assert.equal(port, 9932);
      } finally {
        cleanup();
      }
    });
  }

  it('refuses a reused server without opt-in and restores original bytes on restart failure', async () => {
    const { launch, plan, path, original, cleanup } = fixture();
    launch.reused = true;
    try {
      const run = async (args) => {
        if (args[0] === 'launch') {
          return launch;
        }
        if (args.includes('--plan')) {
          return plan;
        }
        throw new Error('restart failed');
      };
      await assert.rejects(launchStrata(example(), run), /--restart/);
      const optIn = parseLaunch([
        ...issue,
        recovery,
        'stop',
        '--restart',
      ]).launch;
      await assert.rejects(launchStrata(optIn, run), /restart failed/);
      assert.equal(readFileSync(path, 'utf8'), original);
      writeFileSync(path, '{}');
      await assert.rejects(launchStrata(optIn, run), /differs/);
      assert.equal(readFileSync(path, 'utf8'), '{}');
    } finally {
      cleanup();
    }
  });

  it('leaves concurrent edits intact if Strata rejects a restart', async () => {
    const { launch, plan, path, cleanup } = fixture();
    try {
      launch.reused = true;
      const responses = [launch, plan];
      const run = async () => {
        if (responses.length) {
          return responses.shift();
        }
        writeFileSync(path, '{"port":9933}');
        throw new Error('source_changed_after_preview');
      };
      await assert.rejects(
        launchStrata(
          parse('strata', '-c', 'examples/strata.lino', '--restart'),
          run
        ),
        /config changed/
      );
      assert.equal(readFileSync(path, 'utf8'), '{"port":9933}');
    } finally {
      cleanup();
    }
  });

  it('does not restart when already configured or report success without a server', async () => {
    const { launch, plan, path, cleanup } = fixture();
    try {
      writeFileSync(path, '{"reasoning_loop_recovery":"recover"}');
      plan.current_source_sha256 = hash(readFileSync(path));
      const responses = [launch, plan];
      await launchStrata(example(), async () => responses.shift());
      assert.equal(responses.length, 0);
      await assert.rejects(
        launchStrata(example(), async () => ({
          serving: false,
          message: 'No engine',
        })),
        /No engine/
      );
    } finally {
      cleanup();
    }
  });
});

it('rejects a mismatched listener before changing or restarting a reused server', async () => {
  const { launch, plan, path, original, cleanup } = fixture();
  try {
    const request = parse('strata', '-c', 'examples/strata.lino', '--restart');
    for (const url of ['http://127.0.0.1:9933', 'http://remote.invalid:9932']) {
      const responses = [
        { ...launch, reused: true, urls: [url] },
        plan,
        { restarted: true, state: 'ready' },
      ];
      await assert.rejects(
        launchStrata(request, async () => responses.shift()),
        /loopback URL for the requested port/
      );
      assert.equal(responses.length, 2);
      assert.equal(readFileSync(path, 'utf8'), original);
    }
  } finally {
    cleanup();
  }
});

it('rejects a mismatched profile source even on an approved restart', async () => {
  const { dir, launch, plan, original, cleanup } = fixture();
  try {
    launch.reused = true;
    const request = parse('strata', '-c', 'examples/strata.lino', '--restart');
    for (const name of [
      'gsq-rco-iq3_xxs-32k.json',
      'gsq-rco-iq3_xxs-192k.tune.json',
    ]) {
      const other = join(dir, 'launch', name);
      writeFileSync(other, original);
      const responses = [launch, { ...plan, current_source_config: other }];
      await assert.rejects(
        launchStrata(request, async () => responses.shift()),
        /unchanged, ready Strata launch config/
      );
      assert.equal(readFileSync(other, 'utf8'), original);
    }
  } finally {
    cleanup();
  }
});

itUnless(sandboxed, noPosixShell)(
  'executes literal argv over command-stream and propagates stderr and exit status',
  () => {
    const { dir, cleanup } = fixture();
    try {
      writeFileSync(
        join(dir, 'llama-server'),
        '#!/bin/sh\nprintf "%s\\n" "$@"\necho failed >&2\nexit 23\n',
        { mode: 0o700 }
      );
      const model = 'test $(echo unsafe); \u009b31m x.gguf';
      const args = ['launch', 'llama.cpp', '--model', model];
      const result = spawnSync('node', ['bin/local-mind.js', ...args], {
        env: {
          ...process.env,
          PATH: dir + delimiter + process.env.PATH,
          LOCAL_MIND_DEBUG: '',
        },
        encoding: 'utf8',
      });
      assert.equal(result.status, 23, result.stderr);
      assert.match(result.stderr, /plan +llama-server .*\n│ session /);
      assert.match(
        result.stderr,
        /│ start +.*Z\n│\n\$ llama-server .*\n\nfailed\n\n✗/
      );
      assert.match(
        result.stderr,
        /│ finish +.*Z\n│ duration +[\d.]+s\n│ exit +23/
      );
      assert.match(
        result.stderr,
        /│ session +([\da-f-]+)\n[\s\S]+│ session +\1\n/
      );
      assert.doesNotMatch(result.stderr, /debug |\u009b/);
      assert.match(result.stderr, /\\u009b31m/);
      assert.deepEqual(
        result.stdout.trim().split('\n'),
        parseLaunch(args).launch.args
      );
    } finally {
      cleanup();
    }
  }
);

itUnless(sandboxed, noPosixShell)(
  'shows only launch overrides and keeps dry runs machine readable',
  () => {
    const { dir, cleanup } = fixture();
    try {
      writeFileSync(
        join(dir, 'ollama'),
        '#!/bin/sh\ntest "$COMMAND_STREAM_TRACE" = true || exit 8\necho "$OLLAMA_HOST $OLLAMA_CONTEXT_LENGTH"\n',
        { mode: 0o700 }
      );
      const env = {
        PATH: dir + delimiter + process.env.PATH,
        LOCAL_MIND_DEBUG: '1',
        UNRELATED: 'hidden-environment-value',
        COMMAND_STREAM_TRACE: 'true',
        COMMAND_STREAM_VERBOSE: 'true',
      };
      const args = [
        'bin/local-mind.js',
        'launch',
        'ollama',
        '--context',
        '8192',
      ];
      const options = { env, encoding: 'utf8' };
      const dry = spawnSync(
        'node',
        [...args, '--dry-run', '--verbose'],
        options
      );
      assert.equal(dry.status, 0);
      assert.equal(dry.stderr, '');
      assert.equal(JSON.parse(dry.stdout).file, 'ollama');
      const result = spawnSync('node', args, options);
      assert.equal(result.status, 0, result.stderr);
      assert.match(
        result.stderr,
        /\$ OLLAMA_HOST=127\.0\.0\.1:11434 OLLAMA_CONTEXT_LENGTH=8192 ollama serve/
      );
      assert.match(result.stderr, /debug +stdin closed/);
      assert.doesNotMatch(result.stderr, /hidden-environment-value/);
      assert.match(result.stderr, /\n✓\n│ finish .*[\s\S]*│ exit +0\n/);
      assert.equal(result.stdout.trim(), '127.0.0.1:11434 8192');
    } finally {
      cleanup();
    }
  }
);

function installTerminal({ dir, path, launch, plan }) {
  const bin = join(dir, 'bin');
  const cli = join(dir, 'strata_cli');
  mkdirSync(bin);
  mkdirSync(join(cli, 'launch'), { recursive: true });
  const executable = join(bin, 'strata');
  writeFileSync(executable, '#!/bin/sh\necho "native $*"\n', {
    mode: 0o700,
  });
  symlinkSync(executable, join(dir, 'strata'));
  writeFileSync(join(dir, 'strata.py'), '');
  const neighbors = [
    'gsq-rco-iq3_xxs-192k.tune.json',
    'gsq-rco-iq3_xxs-32k.json',
    'other-192k.json',
  ].map((name) => join(dir, 'launch', name));
  for (const neighbor of neighbors) {
    writeFileSync(neighbor, '{"reasoning_loop_recovery":"stop"}');
  }
  // Minimal Terminal doubles expose the setting at the first possible
  // client request. This start must never need a corrective restart.
  writeFileSync(
    join(cli, 'launch', 'runner.py'),
    `
import json, os
from pathlib import Path
launch_dir = lambda: Path(os.environ["TARGET"]).parent
read_config = lambda path: json.loads(path.read_text())
derive_config = lambda: {"port": 9932}
class LaunchError(Exception):
    pass
class Runner:
    def emit(self, *args):
        pass
    name = "gsq-rco-iq3_xxs-192k"
    config_path = launch_dir() / (name + ".json")
    def start(self):
        (launch_dir() / "first").write_text(self.config_path.read_text())
`
  );
  writeFileSync(
    join(cli, 'cli.py'),
    `
import hashlib, json, os
from strata_cli.launch import runner

def main(args):
    r = runner.Runner()
    if args[:2] == ["launch", "--family"]:
        assert "--yes" in args and "--no-tui" in args
        r.emit("model", "Loading test model", 25)
        if os.environ.get("WAIT_FOR_SIGNAL"):
            import time
            time.sleep(5)
            return 8
        config = runner.derive_config()
        if os.environ.get("STALE") == "numeric":
            config["reasoning_loop_recovery"] = 0
        elif os.environ.get("STALE"):
            config.pop("reasoning_loop_recovery", None)
        r.config_path.write_text(json.dumps(config))
        try:
            r.start()
        except runner.LaunchError:
            print(json.dumps({"ok": False, "error": {"message": "Unavailable model"}}))
            return 6
        r.emit("access", "Ready: premature", 100)
        print(os.environ["LAUNCH"])
    elif args[:2] == ["runtime", "restart"] and args[-1] == "--plan":
        plan = json.loads(os.environ["PLAN"])
        plan["current_source_sha256"] = hashlib.sha256(r.config_path.read_bytes()).hexdigest()
        print(json.dumps(plan))
    else:
        return 5
`
  );
  const runtimeDir = join(bin, 'python', 'bin');
  mkdirSync(runtimeDir, { recursive: true });
  const bundled = join(runtimeDir, 'python');
  writeFileSync(bundled, '#!/bin/sh\nexec python3 "$@"\n', { mode: 0o700 });
  const env = {
    ...process.env,
    PATH: dir + delimiter + process.env.PATH,
    LOCAL_MIND_STRATA_ROOT: '',
    STRATA_PYTHON: '',
    STALE: '',
    LOCAL_MIND_DEBUG: '',
    WAIT_FOR_SIGNAL: '',
    TARGET: path,
    LAUNCH: JSON.stringify({ ok: true, ...launch }),
    PLAN: JSON.stringify({ ok: true, ...plan }),
  };
  return { neighbors, env, bundled };
}

for (const [signal, expected] of [
  ['SIGINT', 130],
  ['SIGTERM', 143],
]) {
  itUnless(sandboxed, noPosixShell)(
    `shows progress before completion and handles ${signal} without parsing an interrupted response`,
    async () => {
      const files = fixture();
      try {
        const { env } = installTerminal(files);
        const child = spawn(
          'node',
          [
            'bin/local-mind.js',
            ...issue,
            recovery,
            'recover',
            '--yes',
            '--no-tui',
          ],
          {
            env: { ...env, WAIT_FOR_SIGNAL: '1' },
          }
        );
        let stderr = '';
        let sent = false;
        child.stderr.on('data', (data) => {
          stderr += data;
          if (!sent && stderr.includes('Loading test model')) {
            sent = child.kill(signal);
          }
        });
        const [code] = await once(child, 'close');
        assert.equal(code, expected, stderr);
        assert.ok(sent);
        assert.match(stderr, /model 25% +Loading test model/);
        assert.ok(stderr.includes(`Forwarding ${signal}`), stderr);
        assert.match(
          stderr,
          new RegExp(`│ exit +${expected}\n│ signal +${signal}`)
        );
        assert.doesNotMatch(
          stderr,
          /Expected JSON|returned .*JSON|runtime restart --profile/
        );
      } finally {
        files.cleanup();
      }
    }
  );
}

itUnless(sandboxed, noPosixShell)(
  'applies recovery before the first start and confines writes to the exact profile',
  async () => {
    const files = fixture();
    const { dir, path, launch, cleanup } = files;
    const server = createServer((socket) => socket.destroy());
    try {
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const { port } = server.address();
      launch.urls = [`http://127.0.0.1:${port}`];
      const { neighbors, env, bundled } = installTerminal(files);
      const argv = issue.map((value) =>
        value === '9932' ? String(port) : value
      );
      const run = (...args) =>
        spawnSync(
          globalThis.Bun ? 'bun' : 'node',
          ['bin/local-mind.js', ...argv, ...args],
          { env, encoding: 'utf8' }
        );
      const first = join(dir, 'launch', 'first');
      for (const [mode, expected] of [
        ['recover', 'recover'],
        ['stop', 'stop'],
        ['false', false],
      ]) {
        const result = run(recovery, mode, '--verbose');
        assert.match(result.stderr, /plan +strata launch/);
        assert.ok(result.stderr.includes(bundled), result.stderr);
        assert.match(result.stderr, /\$ .*strata-launch\.py/);
        assert.match(result.stderr, /runtime restart --profile .*--plan/);
        assert.match(result.stderr, /debug +Verified recovery/);
        assert.match(result.stderr, /check +Connecting to/);
        assert.doesNotMatch(
          result.stderr,
          /current_server_argv|current_owner_id/
        );
        assert.equal(result.status, 0, result.stderr);
        assert.ok(result.stdout.includes(launch.urls[0]));
        assert.equal(
          JSON.parse(readFileSync(first)).reasoning_loop_recovery,
          expected
        );
        assert.equal(
          JSON.parse(readFileSync(path)).reasoning_loop_recovery,
          expected
        );
      }
      const before = readFileSync(path, 'utf8');
      const omitted = run();
      assert.equal(omitted.status, 0, omitted.stderr);
      assert.match(omitted.stdout, /^native launch .*--yes --no-tui/);
      assert.equal(readFileSync(path, 'utf8'), before);
      for (const neighbor of neighbors) {
        assert.equal(
          readFileSync(neighbor, 'utf8'),
          '{"reasoning_loop_recovery":"stop"}'
        );
      }
      await new Promise((resolve) => server.close(resolve));
      const refused = run(recovery, 'recover');
      assert.equal(refused.status, 1, refused.stderr);
      assert.match(refused.stderr, /Cannot connect .*ECONNREFUSED/);
      assert.equal(refused.stdout, '');
      assert.doesNotMatch(refused.stderr, /Ready: premature/);
      rmSync(first);
      env.STALE = '1';
      const failure = run(recovery, 'recover');
      assert.equal(failure.status, 6);
      assert.match(failure.stderr, /Unavailable model/);
      assert.equal(failure.stdout, '');
      assert.throws(() => readFileSync(first), /ENOENT/);
      env.STALE = 'numeric';
      const numeric = run(recovery, 'false');
      assert.equal(numeric.status, 6, numeric.stderr);
      assert.throws(() => readFileSync(first), /ENOENT/);
      env.STALE = '';
      env.LAUNCH = 'not a JSON response';
      const malformed = run(recovery, 'stop');
      assert.equal(malformed.status, 1);
      assert.match(malformed.stderr, /invalid JSON .*--verbose/);
    } finally {
      if (server.listening) {
        server.close();
      }
      cleanup();
    }
  }
);

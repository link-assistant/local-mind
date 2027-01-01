import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, it } from 'test-anywhere';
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

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'local-mind-'));
  mkdirSync(join(dir, 'launch'));
  const path = join(dir, 'launch', 'model.json');
  const original =
    '{"port":9932,"args":["--max-context","196608"],"seed":9007199254740993}';
  writeFileSync(path, original);
  const launch = {
    profile: 'launch-model',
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
      const calls = [];
      try {
        const urls = await launchStrata(
          parseLaunch([...issue, recovery, input]).launch,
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
      const responses = [launch, plan];
      const run = async () => {
        if (responses.length) {
          return responses.shift();
        }
        writeFileSync(path, '{"port":9933}');
        throw new Error('source_changed_after_preview');
      };
      await assert.rejects(launchStrata(example(), run), /config changed/);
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
      const model = 'test $(echo unsafe); x.gguf';
      const args = ['launch', 'llama.cpp', '--model', model];
      const result = spawnSync('node', ['bin/local-mind.js', ...args], {
        env: { ...process.env, PATH: dir + delimiter + process.env.PATH },
        encoding: 'utf8',
      });
      assert.equal(result.status, 23, result.stderr);
      assert.equal(result.stderr.trim(), 'failed');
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
  'launches the issue command through a Strata executable and reports the serving address',
  () => {
    const { dir, path, launch, plan, cleanup } = fixture();
    try {
      const executable = join(dir, 'strata');
      const env = {
        ...process.env,
        PATH: dir + delimiter + process.env.PATH,
        LAUNCH: JSON.stringify({ ok: true, ...launch }),
        PLAN: JSON.stringify({ ok: true, ...plan }),
      };
      writeFileSync(
        executable,
        `#!/bin/sh
case "$1 $2" in
  "launch --family") echo "$LAUNCH" ;;
  "runtime restart")
    case "$7" in
      --plan) echo "$PLAN" ;;
      --allow-source-migration) echo '{"ok":true,"restarted":true,"state":"ready"}' ;;
      *) exit 4 ;;
    esac ;;
  *) exit 5 ;;
esac
`,
        { mode: 0o700 }
      );
      const run = () =>
        spawnSync(
          globalThis.Bun ? 'bun' : 'node',
          ['bin/local-mind.js', ...issue, recovery, 'recover'],
          { env, encoding: 'utf8' }
        );
      const result = run();
      assert.equal(result.status, 0, result.stderr);
      assert.ok(result.stdout.includes(launch.urls[0]));
      assert.equal(
        JSON.parse(readFileSync(path)).reasoning_loop_recovery,
        'recover'
      );
      writeFileSync(
        executable,
        `#!/bin/sh
echo '{"ok":false,"error":{"message":"Unavailable model"}}'
exit 6
`
      );
      const failure = run();
      assert.equal(failure.status, 6);
      assert.match(failure.stderr, /Unavailable model/);
    } finally {
      cleanup();
    }
  }
);

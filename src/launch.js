import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { Parser } from 'links-notation';
import { resolveConfig } from 'lino-arguments/pure';

const string = { type: 'string' };
const flag = { type: 'boolean' };
const options = {
  family: string,
  model: string,
  port: string,
  context: string,
  access: string,
  'reasoning-loop-recovery': string,
  restart: flag,
};

function readOptions(path) {
  const values = Object.create(null);
  if (path === undefined) {
    return values;
  }
  const links = new Parser().parse(readFileSync(path, 'utf8'));
  for (const { id, values: children } of links) {
    const key = id?.replaceAll('_', '-');
    if (
      !Object.hasOwn(options, key) ||
      Object.hasOwn(values, key) ||
      children.length !== 1 ||
      children[0].values.length ||
      !children[0].id
    ) {
      throw new Error(
        `Expected a unique launch option and one value in ${path}: ${id}`
      );
    }
    values[key] = children[0].id;
  }
  return values;
}

function integer(name, value, max = Number.MAX_SAFE_INTEGER) {
  if (
    value !== undefined &&
    (!/^[1-9]\d*$/.test(value) || Number(value) > max)
  ) {
    throw new Error(`--${name} must be an integer from 1 to ${max}`);
  }
}

function checkName(name, value) {
  if (!value?.trim() || value.startsWith('-') || value.includes('\0')) {
    throw new Error(`Provide a valid --${name}`);
  }
}

function strataPlan(
  { family, model, context, access, reasoningLoopRecovery, restart },
  portArgs
) {
  if (family !== undefined) {
    checkName('family', family);
  }
  const modes = new Map([
    ['off', false],
    ['false', false],
    ['true', true],
    ['recover', 'recover'],
    ['stop', 'stop'],
  ]);
  if (
    reasoningLoopRecovery !== undefined &&
    !modes.has(reasoningLoopRecovery)
  ) {
    throw new Error(
      '--reasoning-loop-recovery must be off, false, true, stop or recover'
    );
  }
  return {
    file: 'strata',
    args: [
      'launch',
      ...(family ? ['--family', family] : []),
      '--model',
      model,
      ...portArgs,
      ...(context ? ['--context', context] : []),
      '--access',
      access,
      '--yes',
      '--no-tui',
      ...(restart ? ['--restart'] : []),
      ...(reasoningLoopRecovery === undefined ? [] : ['--output', 'json']),
    ],
    recovery: modes.get(reasoningLoopRecovery),
  };
}

function plan(backend, settings) {
  const {
    family,
    model,
    port,
    context,
    access,
    reasoningLoopRecovery,
    restart,
  } = settings;
  integer('port', port, 65535);
  integer('context', context);
  const allowed =
    backend === 'strata'
      ? ['local', 'lan', 'cloudflare', 'tailscale']
      : ['local', 'lan'];
  if (!allowed.includes(access)) {
    throw new Error(`Unsupported --access for ${backend}: ${access}`);
  }
  const portArgs = port ? ['--port', port] : [];
  if (backend !== 'ollama') {
    checkName('model', model);
  }
  if (backend === 'strata') {
    return strataPlan(settings, portArgs);
  }
  if (family !== undefined || reasoningLoopRecovery !== undefined || restart) {
    throw new Error(
      '--family, --reasoning-loop-recovery and --restart require Strata'
    );
  }
  const host = access === 'local' ? '127.0.0.1' : '0.0.0.0';
  if (backend === 'ollama') {
    if (model !== undefined) {
      throw new Error('ollama serve selects models per request. Omit --model.');
    }
    return {
      file: 'ollama',
      args: ['serve'],
      env: {
        OLLAMA_HOST: `${host}:${port ?? '11434'}`,
        ...(context ? { OLLAMA_CONTEXT_LENGTH: context } : {}),
      },
    };
  }
  return modelServer(backend, model, host, portArgs, context);
}

function modelServer(backend, model, host, portArgs, context) {
  const llama = ['llama.cpp', 'llama-cpp', 'llama-server'].includes(backend);
  if (!llama && backend !== 'vllm') {
    throw new Error(`Unknown backend: ${backend}`);
  }
  return {
    file: llama ? 'llama-server' : 'vllm',
    args: [
      llama ? '--model' : 'serve',
      model,
      '--host',
      host,
      ...portArgs,
      ...(context ? [llama ? '--ctx-size' : '--max-model-len', context] : []),
      ...(llama ? ['--no-webui'] : []),
    ],
  };
}

export function parseLaunch(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      ...options,
      config: { ...string, short: 'c' },
      'dry-run': flag,
      verbose: flag,
      yes: flag,
      'no-tui': flag,
    },
  });
  const [action, backend] = positionals;
  if (action !== 'launch' || positionals.length !== 2) {
    throw new Error(
      'Expected local-mind launch <backend>. See local-mind --help'
    );
  }
  const settings = resolveConfig({
    options,
    argv: values,
    configuration: readOptions(values.config),
  });
  // A parseArgs default would look like an explicit CLI override.
  settings.access ??= 'local';
  return {
    verbose: values.verbose || process.env.LOCAL_MIND_DEBUG === '1',
    dryRun: values['dry-run'],
    launch: plan(backend, settings),
  };
}

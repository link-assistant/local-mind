import { createHash, randomUUID } from 'node:crypto';
import {
  lstatSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute } from 'node:path';

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

function replaceConfig(path, expected, bytes) {
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temp, bytes, { flag: 'wx', mode: 0o600 });
    if (!lstatSync(path).isFile() || digest(readFileSync(path)) !== expected) {
      throw new Error(
        'Strata config changed during launch. Check the running profile.'
      );
    }
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

function readRunningConfig(profile, plan) {
  const path = plan.current_source_config;
  if (
    plan.profile !== profile ||
    plan.state !== 'ready' ||
    plan.changed !== false ||
    !plan.current_owner_id ||
    !plan.current_instance_id ||
    !plan.current_profile_revision ||
    !path ||
    !isAbsolute(path) ||
    basename(dirname(path)) !== 'launch' ||
    basename(path) !== `${profile.slice(7)}.json` ||
    !lstatSync(path).isFile()
  ) {
    throw new Error('Expected an unchanged, ready Strata launch config');
  }

  const original = readFileSync(path);
  if (digest(original) !== plan.current_source_sha256) {
    throw new Error('Strata config differs from the running instance');
  }
  return { path, original };
}

function listenerPort(urls, args) {
  // All supported Strata access modes advertise a loopback URL. Never
  // probe a LAN address, tunnel or arbitrary host from a child response.
  const loopback = /^http:\/\/127\.0\.0\.1:(\d+)\/?$/;
  const endpoint =
    Array.isArray(urls) &&
    urls.find((url) => typeof url === 'string' && loopback.test(url));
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
  return port;
}

// Strata filters --set through the engine flag list. Recovery belongs to
// the server and is read once at startup from the private launch JSON.
export async function launchStrata({ args, recovery }, run, log = () => {}) {
  const launch = await run(args);
  const { profile } = launch;
  if (launch.serving === false) {
    throw new Error(launch.message || 'Strata is not serving');
  }
  if (!/^launch-[a-z][a-z0-9_-]*$/.test(profile)) {
    throw new Error('Expected a Strata launch profile');
  }
  // Reject a different endpoint before a reused profile can be edited.
  const port = listenerPort(launch.urls, args);
  const restart = [
    'runtime',
    'restart',
    '--profile',
    profile,
    '--output',
    'json',
  ];
  const plan = await run([...restart, '--plan']);
  const { path, original } = readRunningConfig(profile, plan);
  // Preserve numeric tokens such as 64-bit seeds across the JSON rewrite.
  const config = JSON.parse(original.toString('utf8'), (key, value, context) =>
    typeof value === 'number' ? JSON.rawJSON(context.source) : value
  );
  if (config.reasoning_loop_recovery !== recovery) {
    if (launch.reused !== true) {
      throw new Error(
        'Strata did not start with the requested recovery setting'
      );
    }
    if (!args.includes('--restart')) {
      throw new Error(
        'Recovery change requires restarting a running server. Pass --restart to drain it.'
      );
    }
    config.reasoning_loop_recovery = recovery;
    const updated = JSON.stringify(config, null, 1);
    const hash = digest(updated);
    log(`update Applying recovery to reused profile ${profile}`);
    replaceConfig(path, plan.current_source_sha256, updated);
    try {
      const result = await run([
        ...restart,
        '--allow-source-migration',
        '--if-source-sha256',
        hash,
        '--if-profile-revision',
        plan.current_profile_revision,
        '--if-owner-id',
        plan.current_owner_id,
        '--if-instance-id',
        plan.current_instance_id,
      ]);
      if (!result.restarted || result.state !== 'ready') {
        throw new Error('Strata did not confirm the recovery restart');
      }
    } catch (error) {
      log(`restore Checking ${profile} before restoring its previous config`);
      replaceConfig(path, hash, original);
      throw error;
    }
  }
  return { urls: launch.urls, port };
}

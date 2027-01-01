import { existsSync, realpathSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';

const adapter = fileURLToPath(new URL('./strata-launch.py', import.meta.url));
const windows = process.platform === 'win32';

function terminalRoot() {
  if (process.env.LOCAL_MIND_STRATA_ROOT) {
    return realpathSync(process.env.LOCAL_MIND_STRATA_ROOT);
  }
  // Follow the installer's bin/strata symlink to the Terminal distribution.
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    const file = join(dir, windows ? 'strata.cmd' : 'strata');
    if (dir && existsSync(file)) {
      const bin = dirname(realpathSync(file));
      return existsSync(join(bin, 'strata.py')) ? bin : dirname(bin);
    }
  }
  return undefined;
}

export function strataTerminal(recovery, verbose) {
  const root = terminalRoot();
  if (
    !root ||
    !existsSync(join(root, 'strata.py')) ||
    !existsSync(join(root, 'strata_cli', 'launch', 'runner.py'))
  ) {
    throw new Error(
      'Recovery requires Strata Terminal. Put strata on PATH or set LOCAL_MIND_STRATA_ROOT to the directory containing strata.py.'
    );
  }
  const paths = windows
    ? ['python/python.exe', '.venv/Scripts/python.exe']
    : [
        'python/bin/python3',
        'bin/python/bin/python3',
        'python/bin/python',
        'bin/python/bin/python',
      ];
  const file =
    process.env.STRATA_PYTHON ||
    paths.map((path) => join(root, path)).find(existsSync) ||
    (windows ? 'python' : 'python3');
  return {
    file,
    env: verbose ? { LOCAL_MIND_DEBUG: '1' } : {},
    args: ['-I', '-u', '-X', 'utf8', adapter, root, JSON.stringify(recovery)],
  };
}

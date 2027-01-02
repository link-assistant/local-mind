import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Windows .cmd launchers require cmd.exe, which reinterprets arguments and
// triggers DEP0190. Invoke the installed JavaScript entry point directly.
// The caller may be Bun or Deno, so process.execPath need not be Node.
export function nodeCli(
  name,
  args,
  platform = process.platform,
  path = process.env.PATH ?? process.env.Path
) {
  if (platform !== 'win32') {
    return [name, args];
  }
  const entry =
    name === 'npm' ? 'npm/bin/npm-cli.js' : 'secretlint/bin/secretlint.js';
  for (const dir of path.split(';').filter(Boolean)) {
    const base = dir.replace(/^"|"$/g, '');
    const root = /[\\/]\.bin$/i.test(base) ? '..' : 'node_modules';
    const file = resolve(base, root, entry);
    if (existsSync(file)) {
      return ['node', [file, ...args]];
    }
  }
  throw new Error(`Cannot find ${entry} on PATH`);
}

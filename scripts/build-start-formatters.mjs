// Keep Start's CLI, log sanitizer and isolation helpers out of npm consumers.
import { readFileSync, writeFileSync } from 'node:fs';
import { format, resolveConfig } from 'prettier';

const file = 'src/start-formatters.js';
const { devDependencies } = JSON.parse(readFileSync('package.json', 'utf8'));
const version = devDependencies['start-command'];
const { outputs } = await Bun.build({
  target: 'node',
  entrypoints: ['formatters.js'],
  files: {
    'formatters.js':
      "export { createStartBlock, createFinishBlock } from 'start-command/timeline';",
  },
  external: ['command-stream/core'],
});
const bundle = await outputs[0].text();
// Bun retains an unused String.repeat initializer and a machine-specific path.
const source = bundle
  .replace(
    /^\/\/ .*output-blocks\.js/,
    `// Generated from start-command ${version} (Unlicense). Run bun scripts/build-start-formatters.mjs to update.`
  )
  .replace(/^var HANDOFF_SEPARATOR.*\n/gm, '')
  // Local Mind never passes Start CLI's isolation metadata (extraLines).
  .replace(
    /^function (?:parseIsolationMetadata|generateIsolationLines)\([^]*?^}\n/gm,
    ''
  )
  .replace(/^ {4}extraLines = \[\],?\n/gm, '')
  .replace(
    /^ {2}const metadata = parseIsolationMetadata\(extraLines\);[^]*?^ {2}}\n/gm,
    ''
  )
  .replace(/^var /gm, 'const ')
  .replaceAll('`\n`', "'\\n'");
if (source.includes('Isolation') || !source.startsWith('// Generated from')) {
  throw new Error('Unexpected Start bundle. Review the upstream formatters.');
}
const output = await format(source, {
  ...(await resolveConfig(file)),
  filepath: file,
});
if (process.argv.includes('--check')) {
  if (output !== readFileSync(file, 'utf8')) {
    throw new Error(
      'Regenerate Start with bun scripts/build-start-formatters.mjs'
    );
  }
} else {
  writeFileSync(file, output);
}

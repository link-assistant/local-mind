import { readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Registry overrides in these manifests resolve at the root. A nested
// selector (e.g. glob@>=9) must not flag older, unrelated dependency trees.
function* registryOverrides(overrides) {
  for (const [key, spec] of Object.entries(overrides)) {
    if (typeof spec === 'object') {
      yield* registryOverrides(spec);
    } else if (!spec.startsWith('file:') && !spec.startsWith('$')) {
      yield key.replace(/@[^@/]+$/, '');
    }
  }
}

export function toolPins() {
  const pins = [];
  for (const dir of [
    '.',
    'examples/universal-app',
    '.github/actions/artifact-transport',
  ]) {
    const { packages } = JSON.parse(
      readFileSync(`${dir}/package-lock.json`, 'utf8')
    );
    const { dependencies, devDependencies } = packages[''];
    const { overrides = {} } = JSON.parse(
      readFileSync(`${dir}/package.json`, 'utf8')
    );
    const names = new Set([
      ...Object.keys({ ...dependencies, ...devDependencies }),
      ...registryOverrides(overrides),
    ]);
    for (const name of names) {
      pins.push([name, packages[`node_modules/${name}`].version]);
    }
  }
  for (const file of readdirSync('.github/workflows').filter((name) =>
    /\.ya?ml$/.test(name)
  )) {
    const workflow = readFileSync(`.github/workflows/${file}`, 'utf8');
    for (const [, version] of workflow.matchAll(
      /bun-version:\s*['"]?(\d+\.\d+\.\d+)/g
    )) {
      pins.push(['bun', version]);
    }
    for (const line of workflow.split('\n')) {
      if (
        !/\b(?:npx|npm install)\s/.test(line) ||
        line.trim().startsWith('#')
      ) {
        continue;
      }
      for (const [, name, version] of line.matchAll(
        /(?:^|\s)((?:@[\w.-]+\/)?[\w.-]+)@(\d+\.\d+\.\d+)\b/g
      )) {
        pins.push([name, version]);
      }
    }
  }
  return pins;
}

const constraints = new Map([
  [
    'playwright@1.66.1',
    'Matches the digest-pinned browser image in example-app.yml',
  ],
]);

export async function compareTools(pins, fetchFn = fetch) {
  const results = [];
  for (const [name, version] of pins) {
    const pin = `${name}@${version}`;
    try {
      const response = await fetchFn(
        `https://registry.npmjs.org/${encodeURIComponent(name)}/latest`,
        { signal: AbortSignal.timeout(10000) }
      );
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      if (
        data.name !== name ||
        typeof data.version !== 'string' ||
        !/^\d+\.\d+\.\d+$/.test(data.version)
      ) {
        throw new Error('Invalid registry metadata');
      }
      if (version !== data.version) {
        const reason =
          constraints.get(`${pin}->${data.version}`) ?? constraints.get(pin);
        results.push({
          pin,
          latest: data.version,
          reason,
          status: reason ? 'constrained' : 'drift',
        });
      }
    } catch (error) {
      results.push({ pin, status: 'lookup failed', reason: error.message });
    }
  }
  return results;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const result of await compareTools(toolPins())) {
    console.log(result);
    if (result.status === 'lookup failed') {
      process.exitCode = 1;
    } else if (result.status === 'drift') {
      console.log(`::warning::Update ${result.pin} to ${result.latest}`);
    }
  }
}

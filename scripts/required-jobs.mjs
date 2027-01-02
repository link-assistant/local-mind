import { pathToFileURL } from 'node:url';

function flag(outputs, key) {
  const value = outputs?.[key];
  if (!['true', 'false'].includes(value)) {
    throw new Error(`Missing or invalid selection output ${key}`);
  }
  return value === 'true';
}

function securityJobs(needs, event) {
  const jobs = ['scope'];
  const scope = needs.scope?.outputs;
  const languages = JSON.parse(scope?.languages);
  if (
    !Array.isArray(languages) ||
    languages.some(
      (lang) => !['javascript-typescript', 'actions', 'python'].includes(lang)
    )
  ) {
    throw new Error('Invalid language selection');
  }
  if (languages.length) {
    jobs.push('codeql');
  }
  if (flag(scope, 'dependencies')) {
    jobs.push('dependency-graph');
    if (event !== 'push') {
      jobs.push('npm-audit');
    }
    const graph = needs['dependency-graph']?.outputs;
    const enabled = flag(graph, 'enabled');
    if (
      enabled
        ? graph.state !== 'enabled'
        : event !== 'pull_request' ||
          !['disabled', 'forbidden'].includes(graph.state)
    ) {
      throw new Error('Unconfirmed dependency graph decision');
    }
    if (enabled && event === 'pull_request') {
      jobs.push('dependency-review');
    }
  }
  return jobs;
}

function prJobs(needs, action) {
  const outputs = needs['detect-changes']?.outputs;
  const jobs = ['detect-changes', 'version-check', 'docker-build'];
  const code = flag(outputs, 'any-code-changed');
  if (flag(outputs, 'js-changed') || flag(outputs, 'python-changed')) {
    jobs.push('test-compilation');
  }
  if (flag(outputs, 'docs-changed')) {
    jobs.push('validate-docs');
  }
  if (flag(outputs, 'release-metadata-changed') || code) {
    jobs.push('changeset-check');
  }
  if (
    flag(outputs, 'test-input-changed') ||
    code ||
    action === 'ready_for_review'
  ) {
    jobs.push('test');
  }
  return jobs;
}

export function requiredJobs(needs, env) {
  const event = env.GITHUB_EVENT_NAME;
  if (env.STATUS_POLICY === 'security') {
    return securityJobs(needs, event);
  }
  const jobs = ['lint', 'check-file-line-limits'];
  if (event === 'pull_request') {
    return jobs.concat(prJobs(needs, env.PR_ACTION));
  }
  jobs.push('test-compilation');
  if (event === 'push') {
    jobs.push(
      'detect-changes',
      'validate-docs',
      'test',
      'npm-audit',
      'release-preflight',
      'release'
    );
  }
  if (event === 'workflow_dispatch') {
    if (env.RELEASE_MODE === 'changeset-pr') {
      jobs.push('changeset-pr');
    } else {
      jobs.push('test', 'npm-audit');
    }
    if (env.RELEASE_MODE === 'instant') {
      jobs.push('release-preflight', 'instant-release');
    }
  }
  if (
    ['release', 'instant-release'].some(
      (id) => needs[id]?.outputs?.published === 'true'
    )
  ) {
    jobs.push('docker-publish-config');
  }
  if (needs['docker-publish-config']?.outputs?.enabled === 'true') {
    jobs.push('docker-publish-build', 'docker-publish');
  }
  return jobs;
}

// Only explain a skip with a failed direct dependency. The gate always
// fails for that dependency, and a missing job remains a separate error.
const fastChecks = ['lint', 'test-compilation', 'check-file-line-limits'];
const releaseChecks = [
  ...fastChecks,
  'detect-changes',
  'changeset-check',
  'version-check',
  'docker-build',
  'test',
  'validate-docs',
  'release-preflight',
  'npm-audit',
];
export const prerequisites = {
  test: [...fastChecks, 'changeset-check', 'detect-changes'],
  release: releaseChecks,
  'instant-release': releaseChecks,
  'changeset-pr': fastChecks,
  'docker-publish-config': [
    'release',
    'instant-release',
    'release-preflight',
    'npm-audit',
  ],
  'docker-publish-build': ['docker-publish-config'],
  'docker-publish': [
    'docker-publish-build',
    'docker-publish-config',
    'npm-audit',
  ],
  'pages-deploy': ['web-build', 'pages-prerequisite'],
  'preview-regen': ['preview-tools'],
  'dependency-review': ['dependency-graph'],
};

function reportSkips(needs, required = '') {
  for (const job of new Set(required.split(/\s+/).filter(Boolean))) {
    if (needs[job] && needs[job].result !== 'skipped') {
      continue;
    }
    const deps = job.startsWith('rust-')
      ? ['javascript-first']
      : (prerequisites[job] ?? []);
    const blockers = deps.filter((name) => needs[name]?.result === 'failure');
    if (needs[job] && blockers.length) {
      console.error(
        `::notice::${job} blocked by failed checks: ${blockers.join(', ')}`
      );
    } else {
      console.log(job);
    }
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const needs = JSON.parse(process.env.NEEDS_JSON);
  if (process.argv[2] === 'skips') {
    reportSkips(needs, process.env.REQUIRED_SUCCESS_JOBS);
  } else {
    console.log(requiredJobs(needs, process.env).join(' '));
  }
}

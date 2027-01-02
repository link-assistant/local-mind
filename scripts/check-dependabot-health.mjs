import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

function openUpdate(pull) {
  if (!['open', 'closed'].includes(pull?.state)) {
    throw new Error('Invalid pull request state');
  }
  if (pull.state === 'closed' || pull.user === null) {
    return false;
  }
  if (!pull.user?.login?.trim()) {
    throw new Error('Missing author');
  }
  return pull.user.login === 'dependabot[bot]';
}

// Mirror the Python template's independent age and unfinished rebase limits.
// A green scheduled updater does not imply that its open PRs are moving.
export function stalledUpdates(pages, now = Date.now()) {
  if (!Array.isArray(pages) || !pages.length || !pages.every(Array.isArray)) {
    throw new Error('Expected paginated pull requests');
  }
  const stalled = [];
  for (const pull of pages.flat()) {
    if (!openUpdate(pull)) {
      continue;
    }
    const created = Date.parse(pull.created_at);
    if (
      !Number.isSafeInteger(pull.number) ||
      !Number.isFinite(created) ||
      !pull.created_at.endsWith('Z')
    ) {
      throw new Error('Missing Dependabot PR number or date');
    }
    const age = (now - created) / 86400000;
    const banners =
      (pull.body ?? '').split('Dependabot is rebasing this PR').length - 1;
    if (age > 14 || banners > 2) {
      stalled.push(
        `#${pull.number} open for ${age.toFixed(2)} days with ${banners} rebase banners`
      );
    }
  }
  return stalled;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const pages = JSON.parse(
    execFileSync(
      'gh',
      [
        'api',
        '--paginate',
        '--slurp',
        `repos/${process.env.GITHUB_REPOSITORY}/pulls?state=open&per_page=100`,
      ],
      { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
    )
  );
  const stalled = stalledUpdates(pages);
  if (process.env.CI_SCRIPTS_DEBUG === '1') {
    console.log(`Inspected ${pages.flat().length} open pull requests`);
  }
  for (const reason of stalled) {
    console.error(`::error::Check stalled Dependabot update ${reason}`);
  }
  if (stalled.length) {
    process.exitCode = 1;
  }
}

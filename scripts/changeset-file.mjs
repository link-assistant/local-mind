import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

/**
 * Validate a single changeset file
 * @param {string} filePath Full path to the changeset file
 * @param {string} packageName
 * @returns {{valid: boolean, type?: string, description?: string, error?: string, unrelated?: boolean}}
 */
export function validateChangesetFile(filePath, packageName) {
  try {
    const content = readFileSync(filePath, 'utf-8');

    const frontmatter = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
    const targets =
      frontmatter &&
      parse(frontmatter[1], {
        uniqueKeys: true,
        mapAsMap: true,
        maxAliasCount: 0,
      });
    const bump =
      targets instanceof Map && targets.size === 1 && targets.get(packageName);

    if (!['patch', 'minor', 'major'].includes(bump)) {
      return {
        valid: false,
        // Counting may skip plain notes and valid fragments owned by
        // another package. A broken header must never hide a pending bump.
        unrelated:
          !content.startsWith('---') ||
          (targets instanceof Map &&
            targets.size === 1 &&
            !targets.has(packageName) &&
            ['patch', 'minor', 'major'].includes([...targets.values()][0])),
        error: `Changeset must specify a version type: major, minor, or patch\nExpected format:\n---\n'${packageName}': patch\n---\n\nYour description here`,
      };
    }

    // Extract description (everything after the closing ---) and check it's not empty
    const description = content
      .slice(frontmatter[0].length)
      .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
      .trim();
    if (!description) {
      return {
        valid: false,
        error: 'Changeset must include a non-empty description of the changes',
      };
    }

    return {
      valid: true,
      type: bump,
      description,
    };
  } catch (error) {
    return {
      valid: false,
      error: `Failed to read changeset file: ${error.message}`,
    };
  }
}

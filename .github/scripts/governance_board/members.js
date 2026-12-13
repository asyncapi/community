const fs = require('node:fs');
const path = require('node:path');
const yaml = require('js-yaml');

/**
 * Files that can contain Governance Board (GB) members.
 * Maintainers live in MAINTAINERS.yaml, ambassadors live in AMBASSADORS_MEMBERS.yaml.
 * A GB member is a TSC member that is either of the two, so BOTH files must be checked.
 */
const MEMBER_FILES = ['MAINTAINERS.yaml', 'AMBASSADORS_MEMBERS.yaml'];

/**
 * YAML booleans are normally parsed as real booleans, but the repository has historically
 * also accepted the string "true", so both are supported.
 * @param {unknown} value
 * @returns {boolean}
 */
function isTrue(value) {
  return value === true || value === 'true';
}

/**
 * Reads a YAML list file. Any problem (missing file, invalid content) throws, so the workflow
 * fails loudly instead of silently deciding that nobody is a board member.
 * @param {string} filePath
 * @returns {object[]}
 */
function readYamlList(filePath) {
  const content = yaml.load(fs.readFileSync(filePath, 'utf8'));
  if (!Array.isArray(content)) {
    throw new TypeError(`Expected ${filePath} to contain a list`);
  }
  return content;
}

/**
 * Loads all current Governance Board members (isBoardMember: true) from the repository.
 *
 * @param {string} [rootDir] directory containing MAINTAINERS.yaml and AMBASSADORS_MEMBERS.yaml
 * @returns {object[]} unique members (by GitHub handle, case-insensitive)
 */
function loadBoardMembers(rootDir = process.cwd()) {
  const byHandle = new Map();

  for (const file of MEMBER_FILES) {
    for (const person of readYamlList(path.join(rootDir, file))) {
      if (!person || !person.github || !isTrue(person.isBoardMember)) continue;

      const key = String(person.github).toLowerCase();
      // The same person can be listed in both files, in that case merge the data
      byHandle.set(key, { ...byHandle.get(key), ...person });
    }
  }

  return [...byHandle.values()];
}

/**
 * Checks whether a GitHub user is a Governance Board member.
 * GitHub handles are case-insensitive.
 *
 * @param {string} login GitHub handle
 * @param {object[]} boardMembers result of loadBoardMembers
 * @returns {boolean}
 */
function isBoardMember(login, boardMembers) {
  if (!login) return false;
  const wanted = String(login).toLowerCase();
  return boardMembers.some((member) => String(member.github).toLowerCase() === wanted);
}

module.exports = {
  MEMBER_FILES,
  loadBoardMembers,
  isBoardMember,
};

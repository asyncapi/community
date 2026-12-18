const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  loadBoardMembers,
  isBoardMember,
} = require('../.github/scripts/governance_board/members');

function createRepoDir(maintainers, ambassadors) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-members-'));
  fs.writeFileSync(path.join(dir, 'MAINTAINERS.yaml'), maintainers);
  fs.writeFileSync(path.join(dir, 'AMBASSADORS_MEMBERS.yaml'), ambassadors);
  return dir;
}

describe('loadBoardMembers', () => {
  it('reads board members from both the maintainers and the ambassadors file', () => {
    const dir = createRepoDir(
      `
- github: maintainerBoard
  isTscMember: true
  isBoardMember: true
- github: maintainerTscOnly
  isTscMember: true
`,
      `
- github: ambassadorBoard
  isTscMember: true
  isBoardMember: true
- github: ambassadorNoBoard
  isTscMember: true
`
    );

    const logins = loadBoardMembers(dir).map((m) => m.github);
    expect(logins.sort()).toEqual(['ambassadorBoard', 'maintainerBoard']);
  });

  it('ignores entries where isBoardMember is false or missing', () => {
    const dir = createRepoDir(
      `
- github: a
  isBoardMember: false
- github: b
`,
      '[]'
    );
    expect(loadBoardMembers(dir)).toEqual([]);
  });

  it('merges a person that is listed in both files', () => {
    const dir = createRepoDir(
      `
- github: Both
  isBoardMember: true
  slack: U1
`,
      `
- github: both
  isBoardMember: true
  name: Both Person
`
    );

    const members = loadBoardMembers(dir);
    expect(members).toHaveLength(1);
    expect(members[0]).toMatchObject({ slack: 'U1', name: 'Both Person' });
  });

  it('fails loudly when a file is missing, instead of treating nobody as board member', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-members-'));
    expect(() => loadBoardMembers(dir)).toThrow();
  });
});

describe('isBoardMember', () => {
  const members = [{ github: 'PrinceRajpoot20' }];

  it('matches GitHub handles case-insensitively', () => {
    expect(isBoardMember('princerajpoot20', members)).toBe(true);
    expect(isBoardMember('PRINCERAJPOOT20', members)).toBe(true);
  });

  it('returns false for other people and empty values', () => {
    expect(isBoardMember('someone-else', members)).toBe(false);
    expect(isBoardMember(undefined, members)).toBe(false);
    expect(isBoardMember('', members)).toBe(false);
  });
});

describe('real repository data', () => {
  const members = loadBoardMembers(path.resolve(__dirname, '..'));

  it('has board members', () => {
    expect(members.length).toBeGreaterThan(0);
  });

  it('every board member is a TSC member', () => {
    // Charter: "The Board members MUST be TSC members"
    const notTsc = members.filter((m) => m.isTscMember !== true).map((m) => m.github);
    expect(notTsc).toEqual([]);
  });

  it('every board member has a Slack ID, needed to send them the election reminder', () => {
    const noSlack = members.filter((m) => !m.slack).map((m) => m.github);
    expect(noSlack).toEqual([]);
  });
});

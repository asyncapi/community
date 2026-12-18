const fs = require('fs');
const os = require('os');
const path = require('path');
const run = require('../.github/scripts/governance_board');

const COMMENT_DATE = '2026-12-13T10:00:00Z';
const AFTER_COMMENT_DATE = '2026-12-13T10:00:05Z';
const BEFORE_COMMENT_DATE = '2026-12-13T09:00:00Z';

function createRepoDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-guard-'));
  fs.writeFileSync(
    path.join(dir, 'MAINTAINERS.yaml'),
    `
- github: maintainerBoard
  isTscMember: true
  isBoardMember: true
- github: plainTscMember
  isTscMember: true
`
  );
  fs.writeFileSync(
    path.join(dir, 'AMBASSADORS_MEMBERS.yaml'),
    `
- github: ambassadorBoard
  isTscMember: true
  isBoardMember: true
`
  );
  return dir;
}

function setup({ login, body, type = 'User', existingComments = [] }) {
  const issues = {
    addLabels: jest.fn().mockResolvedValue({}),
    removeLabel: jest.fn().mockResolvedValue({}),
    createComment: jest.fn().mockResolvedValue({}),
    listComments: jest.fn(),
  };
  const github = {
    rest: { issues },
    paginate: jest.fn().mockImplementation(async () => existingComments),
  };
  const context = {
    repo: { owner: 'asyncapi', repo: 'community' },
    issue: { number: 42 },
    payload: { comment: { body, created_at: COMMENT_DATE, user: { login, type } } },
  };
  const core = { info: jest.fn(), warning: jest.fn() };
  const sleep = jest.fn().mockResolvedValue();

  return {
    issues,
    github,
    context,
    core,
    sleep,
    rootDir: createRepoDir(),
    pollAttempts: 3,
    pollIntervalMs: 1,
  };
}

const voteCreatedBy = (login, createdAt = AFTER_COMMENT_DATE) => ({
  user: { login: 'git-vote[bot]' },
  created_at: createdAt,
  html_url: 'https://github.com/asyncapi/community/issues/42#issuecomment-1',
  body: `## Vote created\n\n**@${login}** has called for a vote on \`Some topic\` (#42).`,
});

const runWith = ({ issues, ...args }) => run(args);

describe('Governance Board vote guard', () => {
  describe('board members', () => {
    it('adds the vote label on /vote (maintainer file)', async () => {
      const ctx = setup({ login: 'maintainerBoard', body: '/vote' });

      expect(await runWith(ctx)).toBe('allowed');
      expect(ctx.issues.addLabels).toHaveBeenCalledWith({
        owner: 'asyncapi',
        repo: 'community',
        issue_number: 42,
        labels: ['vote'],
      });
      expect(ctx.issues.createComment).not.toHaveBeenCalled();
    });

    it('recognises board members listed only in the ambassadors file', async () => {
      const ctx = setup({ login: 'ambassadorBoard', body: '/vote' });

      expect(await runWith(ctx)).toBe('allowed');
      expect(ctx.issues.addLabels).toHaveBeenCalled();
    });

    it('removes the vote label on /cancel-vote', async () => {
      const ctx = setup({ login: 'maintainerBoard', body: '/cancel-vote' });

      expect(await runWith(ctx)).toBe('allowed');
      expect(ctx.issues.removeLabel).toHaveBeenCalledWith({
        owner: 'asyncapi',
        repo: 'community',
        issue_number: 42,
        name: 'vote',
      });
    });

    it('does not add the label when GitVote runs /check-vote and ignores the later /vote', async () => {
      const ctx = setup({ login: 'maintainerBoard', body: '/check-vote\n/vote' });

      expect(await runWith(ctx)).toBe('allowed');
      expect(ctx.issues.addLabels).not.toHaveBeenCalled();
      expect(ctx.issues.removeLabel).not.toHaveBeenCalled();
    });

    it('adds the label for the /vote that GitVote runs after a line it does not accept', async () => {
      const ctx = setup({ login: 'maintainerBoard', body: '/cancel-vote\ufeff\n/vote' });

      expect(await runWith(ctx)).toBe('allowed');
      expect(ctx.issues.addLabels).toHaveBeenCalled();
      expect(ctx.issues.removeLabel).not.toHaveBeenCalled();
    });

    it('does not change the label when only a lookalike command was written', async () => {
      const ctx = setup({ login: 'maintainerBoard', body: '/vote\ufeff' });

      expect(await runWith(ctx)).toBe('allowed');
      expect(ctx.issues.addLabels).not.toHaveBeenCalled();
    });

    it('does not fail when the label to remove does not exist', async () => {
      const ctx = setup({ login: 'maintainerBoard', body: '/cancel-vote' });
      ctx.issues.removeLabel.mockRejectedValue(Object.assign(new Error('Not Found'), { status: 404 }));

      expect(await runWith(ctx)).toBe('allowed');
    });

    it('fails on unexpected errors while removing the label', async () => {
      const ctx = setup({ login: 'maintainerBoard', body: '/cancel-vote' });
      ctx.issues.removeLabel.mockRejectedValue(Object.assign(new Error('boom'), { status: 500 }));

      await expect(runWith(ctx)).rejects.toThrow('boom');
    });
  });

  describe('everybody else', () => {
    it('warns and cancels the vote that was created by their /vote', async () => {
      const ctx = setup({
        login: 'plainTscMember',
        body: '/vote',
        existingComments: [voteCreatedBy('plainTscMember')],
      });

      expect(await runWith(ctx)).toBe('denied');
      expect(ctx.issues.addLabels).not.toHaveBeenCalled();

      const bodies = ctx.issues.createComment.mock.calls.map(([arg]) => arg.body);
      expect(bodies).toHaveLength(2);
      expect(bodies[0]).toContain('@plainTscMember');
      expect(bodies[0]).toContain('only members of the [Governance Board]');
      expect(bodies[0]).toContain('@asyncapi/governance-board');
      expect(bodies[1]).toBe('/cancel-vote');
    });

    it('still cancels the vote when the explanation comment cannot be posted, and reports the failure', async () => {
      const ctx = setup({
        login: 'plainTscMember',
        body: '/vote',
        existingComments: [voteCreatedBy('plainTscMember')],
      });
      ctx.issues.createComment
        .mockRejectedValueOnce(new Error('rate limited')) // the explanation
        .mockResolvedValue({}); // the /cancel-vote

      await expect(runWith(ctx)).rejects.toThrow('rate limited');

      const bodies = ctx.issues.createComment.mock.calls.map(([arg]) => arg.body);
      expect(bodies).toHaveLength(2);
      expect(bodies[1]).toBe('/cancel-vote');
    });

    it('waits for GitVote and cancels as soon as the vote shows up', async () => {
      const ctx = setup({ login: 'plainTscMember', body: '/vote' });
      ctx.github.paginate
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([voteCreatedBy('plainTscMember')]);

      expect(await runWith(ctx)).toBe('denied');
      expect(ctx.sleep).toHaveBeenCalledTimes(1);
      expect(ctx.issues.createComment).toHaveBeenLastCalledWith(expect.objectContaining({ body: '/cancel-vote' }));
    });

    it('does NOT cancel a legitimate vote that was already running', async () => {
      // Board vote was created before the comment, GitVote answered "already a vote in progress" to the intruder
      const ctx = setup({
        login: 'plainTscMember',
        body: '/vote',
        existingComments: [voteCreatedBy('maintainerBoard', BEFORE_COMMENT_DATE)],
      });

      expect(await runWith(ctx)).toBe('denied');
      const bodies = ctx.issues.createComment.mock.calls.map(([arg]) => arg.body);
      expect(bodies).toHaveLength(1);
      expect(bodies).not.toContain('/cancel-vote');
      expect(ctx.core.warning).toHaveBeenCalled();
    });

    it('does NOT cancel a vote created by a board member right after their comment', async () => {
      const ctx = setup({
        login: 'plainTscMember',
        body: '/vote',
        existingComments: [voteCreatedBy('maintainerBoard', AFTER_COMMENT_DATE)],
      });

      await runWith(ctx);
      const bodies = ctx.issues.createComment.mock.calls.map(([arg]) => arg.body);
      expect(bodies).not.toContain('/cancel-vote');
    });

    it('stops waiting after the configured number of attempts', async () => {
      const ctx = setup({ login: 'plainTscMember', body: '/vote' });

      await runWith(ctx);
      expect(ctx.github.paginate).toHaveBeenCalledTimes(3);
      expect(ctx.sleep).toHaveBeenCalledTimes(2);
    });

    it('cancels the vote that GitVote starts when a /cancel-vote lookalike line comes first', async () => {
      // GitVote does not accept "/cancel-vote" followed by U+FEFF, so it runs the /vote on the next line
      const ctx = setup({
        login: 'plainTscMember',
        body: '/cancel-vote\ufeff\n/vote',
        existingComments: [voteCreatedBy('plainTscMember')],
      });

      expect(await runWith(ctx)).toBe('denied');
      const bodies = ctx.issues.createComment.mock.calls.map(([arg]) => arg.body);
      expect(bodies).toHaveLength(2);
      expect(bodies[0]).toContain('If a vote was started by your comment');
      expect(bodies[1]).toBe('/cancel-vote');
    });

    it('cancels the vote started after a /vote that ends with U+0085', async () => {
      const ctx = setup({
        login: 'plainTscMember',
        body: '/vote\u0085',
        existingComments: [voteCreatedBy('plainTscMember')],
      });

      expect(await runWith(ctx)).toBe('denied');
      const bodies = ctx.issues.createComment.mock.calls.map(([arg]) => arg.body);
      expect(bodies[bodies.length - 1]).toBe('/cancel-vote');
    });

    it('only warns on /cancel-vote, because it cannot be prevented', async () => {
      const ctx = setup({ login: 'plainTscMember', body: '/cancel-vote' });

      expect(await runWith(ctx)).toBe('denied');
      expect(ctx.issues.removeLabel).not.toHaveBeenCalled();
      const bodies = ctx.issues.createComment.mock.calls.map(([arg]) => arg.body);
      expect(bodies).toHaveLength(1);
      expect(bodies[0]).toContain('@asyncapi/governance-board');
      expect(ctx.github.paginate).not.toHaveBeenCalled();
    });

    it('treats a handle with different letter case as the same person', async () => {
      const ctx = setup({ login: 'MAINTAINERBOARD', body: '/vote' });
      expect(await runWith(ctx)).toBe('allowed');
    });
  });

  describe('ignored comments', () => {
    it('ignores comments without a command', async () => {
      const ctx = setup({ login: 'plainTscMember', body: 'I think we should vote on this' });

      expect(await runWith(ctx)).toBe('ignored');
      expect(ctx.issues.createComment).not.toHaveBeenCalled();
    });

    it('ignores /check-vote, anybody can use it', async () => {
      const ctx = setup({ login: 'plainTscMember', body: '/check-vote' });

      expect(await runWith(ctx)).toBe('ignored');
      expect(ctx.issues.createComment).not.toHaveBeenCalled();
    });

    it('ignores the bot account, so its own /cancel-vote does not create a loop', async () => {
      const ctx = setup({ login: 'asyncapi-bot-eve', body: '/cancel-vote' });

      expect(await runWith(ctx)).toBe('ignored');
      expect(ctx.issues.createComment).not.toHaveBeenCalled();
    });

    it('ignores GitHub Apps', async () => {
      const ctx = setup({ login: 'some-app[bot]', body: '/vote', type: 'Bot' });

      expect(await runWith(ctx)).toBe('ignored');
    });
  });
});

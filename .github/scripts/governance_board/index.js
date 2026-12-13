const { loadBoardMembers, isBoardMember } = require('./members');
const { parseVoteCommand } = require('./vote_commands');

const VOTE_LABEL = 'vote';
const GITVOTE_BOT = 'git-vote[bot]';
const VOTING_DOC_URL =
  'https://github.com/asyncapi/community/blob/master/docs/020-governance-and-policies/voting.md';
const BOARD_PAGE_URL = 'https://www.asyncapi.com/community/board';

/**
 * Accounts that are never checked. The bots post `/cancel-vote` themselves (see below) and must
 * not trigger this logic again, which would end up in an endless loop of comments.
 */
const IGNORED_ACTORS = ['asyncapi-bot-eve', 'asyncapi-bot', GITVOTE_BOT];

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Builds the comment posted when somebody who is not a Governance Board member tries to start or
 * cancel a vote.
 */
function buildDeniedMessage(actor, command) {
  const intro =
    `Hi @${actor}, only members of the [Governance Board](${BOARD_PAGE_URL}) can start or cancel votes. ` +
    `Please read more about the [voting process](${VOTING_DOC_URL}).`;

  if (command.type === 'vote') {
    return (
      `${intro}\n\n` +
      'If a vote was started by your comment, it will be cancelled automatically. ' +
      'If you think a vote is needed, please describe why and ask the board to run it: @asyncapi/governance-board'
    );
  }

  return (
    `${intro}\n\n` +
    'The vote can only be restored by the board, so @asyncapi/governance-board please check whether ' +
    'the vote that was in progress here must be started again.'
  );
}

/**
 * GitVote lets ANY repository collaborator start a vote and there is no configuration option to
 * change that, so we cancel the vote right after GitVote creates it.
 *
 * We cancel only a vote that was created because of the comment of this very user. That matters:
 * if a Governance Board vote is already running and somebody else writes `/vote`, GitVote just
 * answers "there is already a vote in progress" and we must NOT cancel the legitimate vote.
 * GitVote announces the creator in its comment: "**@user** has called for a vote on ...".
 *
 * @returns {Promise<boolean>} true when the cancel command was posted
 */
async function cancelUnauthorizedVote({ github, core, context, comment, actor, sleep, pollAttempts, pollIntervalMs }) {
  const { owner, repo } = context.repo;
  const issue_number = context.issue.number;
  const createdMarker = `**@${actor}** has called for a vote`.toLowerCase();
  const offendingCommentDate = new Date(comment.created_at).getTime();

  for (let attempt = 1; attempt <= pollAttempts; attempt++) {
    const comments = await github.paginate(github.rest.issues.listComments, {
      owner,
      repo,
      issue_number,
      since: comment.created_at,
      per_page: 100,
    });

    const voteCreated = comments.find(
      (c) =>
        c.user &&
        c.user.login === GITVOTE_BOT &&
        new Date(c.created_at).getTime() >= offendingCommentDate &&
        c.body.includes('Vote created') &&
        c.body.toLowerCase().includes(createdMarker)
    );

    if (voteCreated) {
      await github.rest.issues.createComment({ owner, repo, issue_number, body: '/cancel-vote' });
      core.info(`Vote started by non-board member @${actor} was cancelled (${voteCreated.html_url})`);
      return true;
    }

    if (attempt < pollAttempts) {
      await sleep(pollIntervalMs);
    }
  }

  core.warning(
    `No vote created by @${actor} was found, so nothing was cancelled. ` +
      'GitVote probably rejected the command (for example, because a vote is already in progress).'
  );
  return false;
}

/**
 * Handles the `/vote` and `/cancel-vote` commands written in issue or pull request comments.
 * Only Governance Board members are allowed to use them.
 *
 * - Board member: the `vote` label is added (`/vote`) or removed (`/cancel-vote`).
 * - Anybody else: a comment explains the rule and, for `/vote`, the started vote is cancelled.
 *
 * Called from `.github/workflows/vote-verifcation.yml` with `await run({ github, context, core })`.
 *
 * @returns {Promise<'ignored' | 'allowed' | 'denied'>} what happened, mainly useful for tests
 */
async function run({
  github,
  context,
  core,
  rootDir = process.cwd(),
  sleep = defaultSleep,
  pollAttempts = 12,
  pollIntervalMs = 5000,
}) {
  const comment = context.payload.comment;
  const actor = comment.user.login;

  if (comment.user.type === 'Bot' || IGNORED_ACTORS.includes(actor)) {
    core.info(`Comment from ${actor} is ignored`);
    return 'ignored';
  }

  const command = parseVoteCommand(comment.body);
  if (!command) {
    core.info('Comment has no /vote or /cancel-vote command');
    return 'ignored';
  }

  const { owner, repo } = context.repo;
  const issue_number = context.issue.number;

  if (isBoardMember(actor, loadBoardMembers(rootDir))) {
    core.info(`User ✅ @${actor} is a Governance Board member`);

    if (command.type === 'vote') {
      await github.rest.issues.addLabels({ owner, repo, issue_number, labels: [VOTE_LABEL] });
    } else {
      try {
        await github.rest.issues.removeLabel({ owner, repo, issue_number, name: VOTE_LABEL });
      } catch (error) {
        // The label may be missing already (for example, the vote was started before this label existed)
        if (error.status !== 404) throw error;
      }
    }
    return 'allowed';
  }

  core.info(`User ❌ @${actor} is not a Governance Board member`);
  await github.rest.issues.createComment({
    owner,
    repo,
    issue_number,
    body: buildDeniedMessage(actor, command),
  });

  if (command.type === 'vote') {
    await cancelUnauthorizedVote({ github, core, context, comment, actor, sleep, pollAttempts, pollIntervalMs });
  }

  return 'denied';
}

module.exports = run;
module.exports.run = run;
module.exports.buildDeniedMessage = buildDeniedMessage;

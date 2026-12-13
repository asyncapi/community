/**
 * Regex that mirrors the one GitVote uses to detect its commands
 * (https://github.com/cncf/gitvote/blob/main/src/cmd.rs).
 *
 * It is important to stay in sync with GitVote: if GitVote reacts to a comment, we must react to
 * it too. For example, a comment with several lines is still a valid command for GitVote as long
 * as the command is alone on its own line, and `/vote-<profile>` also starts a vote.
 *
 * Capture groups: 1 = "vote", 2 = profile name (optional), 3 = "cancel-vote"
 */
const COMMAND_REGEX = /^\/(?:(vote)(?:-([a-zA-Z0-9_-]+))?|(cancel-vote|check-vote))\s*$/m;

/**
 * Detects the GitVote command in a comment body.
 * `/check-vote` is intentionally not reported, because anyone is allowed to run it.
 *
 * @param {string | null | undefined} body comment body
 * @returns {{ type: 'vote' | 'cancel-vote', profile?: string } | null}
 */
function parseVoteCommand(body) {
  if (!body) return null;

  // GitVote treats Windows line endings like unix ones, so we normalise them as well
  const match = COMMAND_REGEX.exec(String(body).replace(/\r\n/g, '\n'));
  if (!match) return null;

  if (match[1]) {
    return { type: 'vote', profile: match[2] };
  }
  if (match[3] === 'cancel-vote') {
    return { type: 'cancel-vote' };
  }

  return null;
}

module.exports = {
  COMMAND_REGEX,
  parseVoteCommand,
};

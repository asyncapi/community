/**
 * Matches one line that is a `/vote` or `/cancel-vote` command, after trailing whitespace was removed.
 * Capture group 1 = profile name of `/vote-<profile>` (optional).
 */
const COMMAND_LINE_REGEX = /^\/(?:vote(?:-([a-zA-Z0-9_-]+))?|cancel-vote)$/;

/**
 * Detects the GitVote commands in a comment body.
 *
 * GitVote (https://github.com/cncf/gitvote/blob/main/src/cmd.rs) runs a command when it is alone on a
 * line: `^/(vote(-profile)?|cancel-vote|check-vote)\s*$`, written in Rust where `\s` is the Unicode
 * "White_Space" property and a line ends only at `\n`.
 *
 * This is a SECURITY check, so it must never detect less than GitVote does, otherwise somebody could
 * start a vote without being noticed. For that reason:
 * - Lines are split only at `\n`, exactly like GitVote, and nothing is allowed before the command.
 * - Trailing whitespace is a superset of what GitVote accepts: JavaScript trims U+FEFF and others, and
 *   U+0085 (which JavaScript does not treat as whitespace, but Rust does) is trimmed explicitly.
 * - The first `/vote` or `/cancel-vote` line is returned. `/check-vote` lines are skipped on purpose,
 *   because anyone may run them, and skipping them cannot hide a later `/vote` command.
 *
 * Detecting more than GitVote is harmless: the person gets an explanation, and a vote is cancelled
 * only when GitVote really created one for that person.
 *
 * @param {string | null | undefined} body comment body
 * @returns {{ type: 'vote' | 'cancel-vote', profile?: string } | null}
 */
function parseVoteCommand(body) {
  if (!body) return null;

  for (const rawLine of String(body).split('\n')) {
    const line = rawLine.replaceAll('\u0085', ' ').trimEnd();
    const match = COMMAND_LINE_REGEX.exec(line);
    if (!match) continue;

    return line.startsWith('/cancel-vote') ? { type: 'cancel-vote' } : { type: 'vote', profile: match[1] };
  }

  return null;
}

module.exports = {
  parseVoteCommand,
};

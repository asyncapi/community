/**
 * Two different questions need two different parsers, because GitVote
 * (https://github.com/cncf/gitvote/blob/main/src/cmd.rs) is written in Rust and JavaScript does not
 * treat text in exactly the same way:
 *
 * 1. `detectVoteCommand`: "COULD this comment start or cancel a vote?" Used to decide if somebody who is not on
 *    the board must be stopped. It is a SECURITY check, so it must never detect less than GitVote runs. It is
 *    deliberately broader, and detecting too much is harmless.
 * 2. `selectGitVoteCommand`: "WHICH command does GitVote really run?" Used for the `vote` label of board members,
 *    which must follow what GitVote does and nothing else.
 *
 * GitVote runs a command when it is alone on a line: `^/(vote(-profile)?|cancel-vote|check-vote)\s*$`, where
 * a line ends only at `\n`, and `\s` is the Unicode "White_Space" property. Only the FIRST such line counts.
 */

/** A line that is a `/vote` or `/cancel-vote` command, without trailing whitespace. */
const COMMAND_LINE_REGEX = /^\/(?:vote(?:-[a-zA-Z0-9_-]+)?|cancel-vote)$/;

/*
 * For GitVote's command lines the trailing whitespace is exactly the Unicode "White_Space" property that Rust's `\s`
 * matches (without `\n`, which only separates lines). Note that JavaScript's `\s` is not the same: it contains
 * U+FEFF but not U+0085.
 */

/** All three commands of GitVote, with exactly its whitespace rules. Group 1 = vote, group 2 = cancel-vote, group 3 = check-vote. */
const GITVOTE_COMMAND_REGEX =
  /^\/(?:(vote)(?:-[a-zA-Z0-9_-]+)?|(cancel-vote)|(check-vote))[\t\v\f\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]*$/;

/**
 * Could this comment start or cancel a vote? Conservative on purpose, see the explanation at the top.
 *
 * - Every line is checked, and a trailing-whitespace superset is accepted: everything JavaScript trims (such as
 *   U+FEFF) plus U+0085.
 * - `/check-vote` is ignored, because anybody may run it, and it cannot hide a later `/vote` command.
 * - When a comment contains both commands, `vote` wins, because it needs the stronger reaction (cancelling).
 *
 * @param {string | null | undefined} body comment body
 * @returns {{ type: 'vote' | 'cancel-vote' } | null}
 */
function detectVoteCommand(body) {
  if (!body) return null;

  const types = new Set();
  for (const rawLine of String(body).split('\n')) {
    const line = rawLine.replaceAll('\u0085', ' ').trimEnd();
    if (!COMMAND_LINE_REGEX.test(line)) continue;

    types.add(line.startsWith('/cancel-vote') ? 'cancel-vote' : 'vote');
  }

  if (types.has('vote')) return { type: 'vote' };
  if (types.has('cancel-vote')) return { type: 'cancel-vote' };
  return null;
}

/**
 * Which command does GitVote run for this comment? The same selection as GitVote: the first line that is a
 * command, with the exact whitespace rules of GitVote.
 *
 * @param {string | null | undefined} body comment body
 * @returns {'vote' | 'cancel-vote' | 'check-vote' | null}
 */
function selectGitVoteCommand(body) {
  if (!body) return null;

  for (const line of String(body).split('\n')) {
    const match = GITVOTE_COMMAND_REGEX.exec(line);
    if (!match) continue;

    if (match[1]) return 'vote';
    return match[2] ? 'cancel-vote' : 'check-vote';
  }

  return null;
}

module.exports = {
  detectVoteCommand,
  selectGitVoteCommand,
};

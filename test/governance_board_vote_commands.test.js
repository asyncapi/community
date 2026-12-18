const {
  detectVoteCommand,
  selectGitVoteCommand,
} = require('../.github/scripts/governance_board/vote_commands');

describe('detectVoteCommand (conservative: could this comment start or cancel a vote?)', () => {
  it.each([
    ['/vote', 'vote'],
    ['/vote\n', 'vote'],
    ['/vote-custom_profile', 'vote'],
    ['/cancel-vote', 'cancel-vote'],
    // GitVote detects the command when it is alone on any line of the comment
    ['Please run it\n/vote\nThanks', 'vote'],
    ['Please run it\r\n/vote\r\nThanks', 'vote'],
    ['text\n/cancel-vote', 'cancel-vote'],
    // Trailing whitespace of any kind that GitVote (Rust, Unicode White_Space) accepts, so it must be detected
    ['/vote ', 'vote'],
    ['/vote\t', 'vote'],
    ['/vote\u0085', 'vote'],
    ['/vote \u0085 \u00a0', 'vote'],
    ['/vote\u3000', 'vote'],
    ['/cancel-vote\u0085', 'cancel-vote'],
    // Not whitespace for GitVote, but detecting more than GitVote is harmless
    ['/vote\ufeff', 'vote'],
    // A /check-vote line (or one that only looks like it) must never hide a /vote line
    ['/check-vote\n/vote', 'vote'],
    ['/check-vote\ufeff\n/vote', 'vote'],
    ['text\r/check-vote\n/vote', 'vote'],
    // The same for a /cancel-vote line: it must never hide a later /vote line
    ['/cancel-vote\ufeff\n/vote', 'vote'],
    ['/cancel-vote\n/vote', 'vote'],
    ['/vote\n/cancel-vote', 'vote'],
  ])('detects %j as %s', (body, expectedType) => {
    expect(detectVoteCommand(body)).toEqual({ type: expectedType });
  });

  it.each([
    [null],
    [undefined],
    [''],
    ['I vote yes'],
    ['/votes'],
    ['/vote-'],
    ['please /vote now'],
    ['/Vote'],
    ['    /vote'],
    ['\u0085/vote'],
    ['/vote now'],
    // anybody can run it, so it is not guarded
    ['/check-vote'],
  ])('does not treat %j as a command to guard', (body) => {
    expect(detectVoteCommand(body)).toBeNull();
  });
});

describe('selectGitVoteCommand (exact: which command does GitVote run?)', () => {
  it.each([
    ['/vote', 'vote'],
    ['/vote-custom_profile', 'vote'],
    ['/cancel-vote', 'cancel-vote'],
    ['/check-vote', 'check-vote'],
    ['Please run it\n/vote\nThanks', 'vote'],
    ['Please run it\r\n/vote\r\nThanks', 'vote'],
    // Whitespace that GitVote accepts
    ['/vote \t', 'vote'],
    ['/vote\u0085', 'vote'],
    ['/vote\u00a0\u3000', 'vote'],
    // Only the FIRST command line counts
    ['/check-vote\n/vote', 'check-vote'],
    ['/vote\n/cancel-vote', 'vote'],
    ['/cancel-vote\n/vote', 'cancel-vote'],
    // A line that GitVote does not accept is skipped, the next line is used
    ['/cancel-vote\ufeff\n/vote', 'vote'],
    ['/check-vote\ufeff\n/vote', 'vote'],
    ['text\r/check-vote\n/vote', 'vote'],
  ])('selects %j as %s', (body, expected) => {
    expect(selectGitVoteCommand(body)).toBe(expected);
  });

  it.each([
    [null],
    [undefined],
    [''],
    ['I vote yes'],
    ['/votes'],
    ['/vote-'],
    ['please /vote now'],
    ['/Vote'],
    ['    /vote'],
    ['/vote now'],
    // U+FEFF is not whitespace for GitVote, so it does not run the command
    ['/vote\ufeff'],
    ['/cancel-vote\ufeff'],
  ])('selects nothing for %j', (body) => {
    expect(selectGitVoteCommand(body)).toBeNull();
  });
});

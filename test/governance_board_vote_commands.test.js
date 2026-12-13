const { parseVoteCommand } = require('../.github/scripts/governance_board/vote_commands');

describe('parseVoteCommand', () => {
  it.each([
    ['/vote', { type: 'vote', profile: undefined }],
    ['/vote\n', { type: 'vote', profile: undefined }],
    ['/vote-custom_profile', { type: 'vote', profile: 'custom_profile' }],
    ['/cancel-vote', { type: 'cancel-vote' }],
    // GitVote detects the command when it is alone on any line of the comment
    ['Please run it\n/vote\nThanks', { type: 'vote', profile: undefined }],
    ['Please run it\r\n/vote\r\nThanks', { type: 'vote', profile: undefined }],
    ['text\n/cancel-vote', { type: 'cancel-vote' }],
    // Trailing whitespace of any kind that GitVote (Rust, Unicode White_Space) accepts, so it must be detected
    ['/vote ', { type: 'vote', profile: undefined }],
    ['/vote\t', { type: 'vote', profile: undefined }],
    ['/vote\u0085', { type: 'vote', profile: undefined }],
    ['/vote \u0085 \u00a0', { type: 'vote', profile: undefined }],
    ['/vote\u3000', { type: 'vote', profile: undefined }],
    ['/cancel-vote\u0085', { type: 'cancel-vote' }],
    // Not whitespace for GitVote, but detecting more than GitVote is harmless
    ['/vote\ufeff', { type: 'vote', profile: undefined }],
    // A /check-vote line (or one that only looks like it) must never hide a /vote line
    ['/check-vote\n/vote', { type: 'vote', profile: undefined }],
    ['/check-vote\ufeff\n/vote', { type: 'vote', profile: undefined }],
    ['text\r/check-vote\n/vote', { type: 'vote', profile: undefined }],
  ])('detects %j', (body, expected) => {
    expect(parseVoteCommand(body)).toEqual(expected);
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
    expect(parseVoteCommand(body)).toBeNull();
  });
});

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
    // anybody can run it, so it is not guarded
    ['/check-vote'],
  ])('does not treat %j as a command to guard', (body) => {
    expect(parseVoteCommand(body)).toBeNull();
  });
});

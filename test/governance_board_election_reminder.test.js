const {
  LINKS,
  buildSlackMessage,
  filterMembers,
  fetchSlackEmail,
  sendReminders,
} = require('../.github/scripts/governance_board/election_reminder');
const { htmlMailContent } = require('../.github/workflows/mailing/content');

const jsonResponse = (data) => Promise.resolve({ json: () => Promise.resolve(data) });

const members = [
  { name: 'Alice', github: 'alice', slack: 'U1' },
  { name: 'Bob', github: 'bob', slack: 'U2' },
];

/** Fake Slack API: returns an email for users.info and ok for chat.postMessage */
function createFetch(overrides = {}) {
  return jest.fn((url, options = {}) => {
    if (url.startsWith('https://slack.com/api/users.info')) {
      const id = new URL(url).searchParams.get('user');
      if (overrides.users) return jsonResponse(overrides.users(id));
      return jsonResponse({ ok: true, user: { profile: { email: `${id.toLowerCase()}@example.com` } } });
    }
    if (url === 'https://slack.com/api/chat.postMessage') {
      if (overrides.post) return jsonResponse(overrides.post(JSON.parse(options.body)));
      return jsonResponse({ ok: true });
    }
    throw new Error(`Unexpected URL ${url}`);
  });
}

describe('buildSlackMessage', () => {
  it('greets the person and contains the election links and the deadlines', () => {
    const text = buildSlackMessage({ name: 'Alice' }, 2027);

    expect(text).toContain('Hi Alice');
    expect(text).toContain('April 2027');
    expect(text).toContain('60 days');
    expect(text).toContain('30 days');
    expect(text).toContain('2 weeks');
    LINKS.forEach((link) => expect(text).toContain(link.url));
  });
});

describe('boardElection email template', () => {
  it('renders subject, name, year and links', () => {
    const { subject, html } = htmlMailContent('boardElection', 'Alice', LINKS, 'Governance Board election 2027', {
      year: 2027,
    });

    expect(subject).toBe('Governance Board election: time to start preparing');
    expect(html).toContain('Hi Alice');
    expect(html).toContain('April 2027');
    LINKS.forEach((link) => expect(html).toContain(link.url));
  });
});

describe('fetchSlackEmail', () => {
  it('returns the email from the Slack profile', async () => {
    const fetchFn = createFetch();
    await expect(fetchSlackEmail('U1', 'token', fetchFn)).resolves.toBe('u1@example.com');
    expect(fetchFn.mock.calls[0][1].headers.Authorization).toBe('Bearer token');
  });

  it('fails when Slack returns an error', async () => {
    const fetchFn = createFetch({ users: () => ({ ok: false, error: 'user_not_found' }) });
    await expect(fetchSlackEmail('U1', 'token', fetchFn)).rejects.toThrow('user_not_found');
  });

  it('fails when the email is missing (missing Slack scope)', async () => {
    const fetchFn = createFetch({ users: () => ({ ok: true, user: { profile: {} } }) });
    await expect(fetchSlackEmail('U1', 'token', fetchFn)).rejects.toThrow('users:read.email');
  });
});

describe('filterMembers', () => {
  it('returns everybody when no filter is given', () => {
    expect(filterMembers(members, '')).toEqual(members);
    expect(filterMembers(members, undefined)).toEqual(members);
  });

  it('limits to the requested handles, ignoring case and spaces', () => {
    expect(filterMembers(members, ' BOB ')).toEqual([members[1]]);
    expect(filterMembers(members, 'alice,bob')).toEqual(members);
  });

  it('fails when nobody matches, instead of silently notifying nobody', () => {
    expect(() => filterMembers(members, 'stranger')).toThrow('None of the requested handles');
  });
});

describe('sendReminders', () => {
  const base = { slackToken: 'token', year: 2027, log: jest.fn() };

  it('sends Slack DM and email to every member with method "both"', async () => {
    const fetchFn = createFetch();
    const sendMail = jest.fn().mockResolvedValue({ success: true });

    const { sent, failed } = await sendReminders({ ...base, members, method: 'both', sendMail, fetchFn });

    expect(failed).toEqual([]);
    expect(sent).toHaveLength(4);

    // Slack DMs go to the Slack ID of every member
    const dmChannels = fetchFn.mock.calls
      .filter(([url]) => url === 'https://slack.com/api/chat.postMessage')
      .map(([, options]) => JSON.parse(options.body).channel);
    expect(dmChannels).toEqual(['U1', 'U2']);

    // Emails use the template and the address found in Slack
    expect(sendMail).toHaveBeenCalledWith(
      'u1@example.com',
      'boardElection',
      'Alice',
      LINKS,
      'Governance Board election 2027',
      { year: 2027 }
    );
    expect(sendMail).toHaveBeenCalledTimes(2);
  });

  it('sends only Slack DMs with method "slack"', async () => {
    const fetchFn = createFetch();
    const sendMail = jest.fn();

    const { sent } = await sendReminders({ ...base, members, method: 'slack', sendMail, fetchFn });

    expect(sent).toHaveLength(2);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('sends only emails with method "email"', async () => {
    const fetchFn = createFetch();
    const sendMail = jest.fn().mockResolvedValue({ success: true });

    await sendReminders({ ...base, members, method: 'email', sendMail, fetchFn });

    expect(
      fetchFn.mock.calls.some(([url]) => url === 'https://slack.com/api/chat.postMessage')
    ).toBe(false);
    expect(sendMail).toHaveBeenCalledTimes(2);
  });

  it('does not send anything in dry-run mode', async () => {
    const fetchFn = createFetch();
    const sendMail = jest.fn();

    const { sent, failed } = await sendReminders({ ...base, members, dryRun: true, sendMail, fetchFn });

    expect(sent).toEqual([]);
    expect(failed).toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('keeps going and reports failures when one member cannot be notified', async () => {
    const fetchFn = createFetch({
      post: ({ channel }) => (channel === 'U1' ? { ok: false, error: 'channel_not_found' } : { ok: true }),
    });
    const sendMail = jest.fn().mockResolvedValue({ success: true });

    const { sent, failed } = await sendReminders({ ...base, members, method: 'both', sendMail, fetchFn });

    expect(failed).toHaveLength(1);
    expect(failed[0]).toContain('alice');
    expect(failed[0]).toContain('channel_not_found');
    // Alice still got her email and Bob got everything
    expect(sent).toHaveLength(3);
  });

  it('reports a failed email when the mail provider does not confirm the delivery', async () => {
    const fetchFn = createFetch();
    const sendMail = jest.fn().mockResolvedValue(undefined); // the mailing module returns nothing on errors

    const { failed } = await sendReminders({ ...base, members, method: 'email', sendMail, fetchFn });

    expect(failed).toHaveLength(2);
  });

  it('reports members without a Slack ID', async () => {
    const fetchFn = createFetch();
    const sendMail = jest.fn();

    const { failed } = await sendReminders({
      ...base,
      members: [{ name: 'Carol', github: 'carol' }],
      sendMail,
      fetchFn,
    });

    expect(failed).toEqual([expect.stringContaining('no Slack ID')]);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

const { loadBoardMembers } = require('./members');

const GOVERNANCE_URL =
  'https://github.com/asyncapi/community/blob/master/docs/020-governance-and-policies/GOVERNANCE.md#election-of-the-governance-board';
const BOARD_PAGE_URL = 'https://www.asyncapi.com/community/board';

/**
 * Links used in the email and in the Slack message.
 * Format is the same the mailing module expects.
 */
const LINKS = [
  { title: 'Election process (GOVERNANCE.md)', url: GOVERNANCE_URL },
  { title: 'Current Governance Board members', url: BOARD_PAGE_URL },
];

/**
 * Message sent as Slack DM. Slack uses its own markdown flavour (*bold*, <url|text>).
 * @param {{ name: string }} member
 * @param {number} year
 * @returns {string}
 */
function buildSlackMessage(member, year) {
  return [
    `👋 Hi ${member.name},`,
    `It is April ${year}, so it is time to start preparing the next *Governance Board election*.`,
    'Board members serve 24-month terms and the elections are staggered, so some seats become available every year. ' +
      'Please check which seats are up for election and plan the process.',
    '*What must happen (counting back from the election date):*',
    '• *At least 60 days before*: call for candidates, published as a blog post and promoted in the community channels.',
    '• *No later than 30 days before*: candidate information must be sent to the Initiative.',
    '• *No later than 2 weeks before*: the list of candidates is published on the website.',
    `Election process: <${GOVERNANCE_URL}|GOVERNANCE.md>`,
    `Current board: <${BOARD_PAGE_URL}|asyncapi.com/community/board>`,
    'Thank you for your contribution! 🙏',
  ].join('\n');
}

/**
 * Emails are not stored in the repository (the YAML files are public), so, as the vote
 * notifications do, we read the email from the Slack profile of the person.
 *
 * @param {string} slackId
 * @param {string} slackToken
 * @param {typeof fetch} fetchFn
 * @returns {Promise<string>} email address
 */
async function fetchSlackEmail(slackId, slackToken, fetchFn = fetch) {
  const response = await fetchFn(`https://slack.com/api/users.info?user=${encodeURIComponent(slackId)}`, {
    headers: { Authorization: `Bearer ${slackToken}` },
  });
  const data = await response.json();

  if (!data.ok) {
    throw new Error(`Slack users.info failed: ${data.error}`);
  }
  // Without the `users:read.email` scope Slack answers ok, but without the email
  const email = data.user?.profile?.email;
  if (!email) {
    throw new Error('Slack did not return an email (is the users:read.email scope granted?)');
  }

  return email;
}

/**
 * Sends a direct message in Slack. Using the user ID as the channel opens a DM with the person.
 *
 * @param {string} slackId
 * @param {string} text
 * @param {string} slackToken
 * @param {typeof fetch} fetchFn
 */
async function sendSlackDM(slackId, text, slackToken, fetchFn = fetch) {
  const response = await fetchFn('https://slack.com/api/chat.postMessage', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${slackToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ channel: slackId, text }),
  });
  const data = await response.json();

  if (!data.ok) {
    throw new Error(`Slack chat.postMessage failed: ${data.error}`);
  }
}

/**
 * Sends the Slack DM to one member.
 */
async function sendSlackReminder(member, { slackToken, fetchFn, year }) {
  await sendSlackDM(member.slack, buildSlackMessage(member, year), slackToken, fetchFn);
}

/**
 * Sends the email to one member. The address is read from the Slack profile.
 */
async function sendEmailReminder(member, { slackToken, fetchFn, year, sendMail }) {
  const email = await fetchSlackEmail(member.slack, slackToken, fetchFn);
  const result = await sendMail(email, 'boardElection', member.name, LINKS, `Governance Board election ${year}`, {
    year,
  });
  if (!result?.success) {
    throw new Error(`mail provider error: ${JSON.stringify(result?.message)}`);
  }
}

/**
 * Notifies one member through the requested channels. Never throws, failures are returned.
 * @returns {Promise<{ sent: string[], failed: string[] }>}
 */
async function notifyMember(member, options) {
  const { method, dryRun, log } = options;
  const who = `${member.name || member.github} (@${member.github})`;
  const noSlackId = `${who}: no Slack ID in the YAML files`;

  if (dryRun) {
    log(`[dry-run] would notify ${who} by ${method}, Slack ID: ${member.slack || 'MISSING'}`);
    return { sent: [], failed: member.slack ? [] : [noSlackId] };
  }
  if (!member.slack) {
    return { sent: [], failed: [noSlackId] };
  }

  const channels = [];
  if (method === 'slack' || method === 'both') channels.push({ name: 'slack', send: sendSlackReminder });
  if (method === 'email' || method === 'both') channels.push({ name: 'email', send: sendEmailReminder });

  // The channels do not depend on each other, so one failing never stops the other
  const outcomes = await Promise.allSettled(channels.map((channel) => channel.send(member, options)));

  const sent = [];
  const failed = [];
  outcomes.forEach((outcome, index) => {
    const { name } = channels[index];
    if (outcome.status === 'fulfilled') {
      sent.push(`${who}: ${name}`);
    } else {
      failed.push(`${who}: ${name} (${outcome.reason.message})`);
    }
  });
  return { sent, failed };
}

/**
 * Sends the election reminder to every Governance Board member.
 *
 * A failure for one person never stops the others. All failures are collected and returned,
 * so the caller can make the workflow fail and alert maintainers.
 *
 * @param {object} options
 * @param {object[]} options.members Governance Board members
 * @param {'email' | 'slack' | 'both'} options.method
 * @param {boolean} options.dryRun when true nothing is sent, only logged
 * @param {string} [options.slackToken]
 * @param {Function} [options.sendMail] function from .github/workflows/mailing
 * @param {typeof fetch} [options.fetchFn]
 * @param {number} [options.year]
 * @param {(message: string) => void} [options.log]
 * @returns {Promise<{ sent: string[], failed: string[] }>}
 */
async function sendReminders({
  members,
  method = 'both',
  dryRun = false,
  slackToken,
  sendMail,
  fetchFn = fetch,
  year = new Date().getUTCFullYear(),
  log = console.log,
}) {
  const options = { method, dryRun, slackToken, sendMail, fetchFn, year, log };

  // A board has only a handful of members, so all of them can be notified at the same time
  const results = await Promise.all(members.map((member) => notifyMember(member, options)));

  return {
    sent: results.flatMap((result) => result.sent),
    failed: results.flatMap((result) => result.failed),
  };
}

/**
 * Limits the members to the GitHub handles from a comma-separated list. Used for safe testing.
 * An empty value means "everybody".
 *
 * @param {object[]} members
 * @param {string} [onlyGithub] for example "alice, bob"
 * @returns {object[]}
 */
function filterMembers(members, onlyGithub) {
  const wanted = String(onlyGithub || '')
    .split(',')
    .map((handle) => handle.trim().toLowerCase())
    .filter(Boolean);
  if (wanted.length === 0) return members;

  const filtered = members.filter((member) => wanted.includes(String(member.github).toLowerCase()));
  if (filtered.length === 0) {
    throw new Error(`None of the requested handles (${wanted.join(', ')}) is a Governance Board member`);
  }
  return filtered;
}

/**
 * Entry point used by `.github/workflows/board-election-reminder.yml` and for local tests:
 *
 *   DRY_RUN=true node .github/scripts/governance_board/election_reminder.js
 *
 * Environment variables:
 *   DRY_RUN          "true" to only print what would be sent (default: false)
 *   NOTIFY_METHOD    "email" | "slack" | "both" (default: both)
 *   ONLY_GITHUB      optional, comma-separated GitHub handles, limits the reminder to them (for testing)
 *   SLACK_TOKEN      Slack token, used to send DMs and to find the email of the person
 *   MAILJET_API_KEY / MAILJET_API_SECRET   used by the mailing module
 */
async function main() {
  const dryRun = String(process.env.DRY_RUN).toLowerCase() === 'true';
  const method = process.env.NOTIFY_METHOD || 'both';

  if (!['email', 'slack', 'both'].includes(method)) {
    throw new Error(`Unsupported NOTIFY_METHOD "${method}"`);
  }

  let members = loadBoardMembers();
  if (members.length === 0) {
    throw new Error('No Governance Board members (isBoardMember: true) found, nothing to remind');
  }
  console.log(`Found ${members.length} Governance Board members: ${members.map((m) => m.github).join(', ')}`);

  // Only for testing: ONLY_GITHUB="me,friend" limits the reminder to some of the members
  members = filterMembers(members, process.env.ONLY_GITHUB);
  console.log(`Reminder goes to: ${members.map((m) => m.github).join(', ')}`);

  let sendMail;
  if (!dryRun) {
    if (!process.env.SLACK_TOKEN) throw new Error('SLACK_TOKEN is required');
    // Loaded only when needed, because it needs node-mailjet and the API keys
    if (method !== 'slack') ({ sendMail } = require('../../workflows/mailing/index.js'));
  }

  const { sent, failed } = await sendReminders({
    members,
    method,
    dryRun,
    slackToken: process.env.SLACK_TOKEN,
    sendMail,
  });

  sent.forEach((item) => console.log(`✅ ${item}`));
  failed.forEach((item) => console.error(`❌ ${item}`));

  if (failed.length > 0) {
    // Makes the workflow fail, so the failure notification step is executed
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = {
  LINKS,
  buildSlackMessage,
  filterMembers,
  fetchSlackEmail,
  sendSlackDM,
  sendReminders,
};

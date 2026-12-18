# Governance Board automation

Two automations that depend on who the Governance Board (GB) members are.

**Source of truth for GB members:** `isBoardMember: true` in [`MAINTAINERS.yaml`](../../../MAINTAINERS.yaml) and
[`AMBASSADORS_MEMBERS.yaml`](../../../AMBASSADORS_MEMBERS.yaml). Both files must be read, because a GB member
can be a maintainer or an ambassador. This is implemented once, in [`members.js`](./members.js).

## 1. Only the GB can start and cancel votes

Workflow: [`vote-verifcation.yml`](../../workflows/vote-verifcation.yml) · Code: [`index.js`](./index.js)

[GitVote](https://github.com/cncf/gitvote) runs the votes. It allows **every repository collaborator** to start
(`/vote`) or cancel (`/cancel-vote`) a vote, and `.gitvote.yml` has no option to change it. That is why a workflow
runs on every comment containing one of the commands:

| Who writes | `/vote` | `/cancel-vote` |
| --- | --- | --- |
| GB member | `vote` label is added | `vote` label is removed |
| Anybody else | A comment explains the rule. The vote GitVote started is cancelled by the bot posting `/cancel-vote` | A comment explains the rule and pings `@asyncapi/governance-board`. It cannot be prevented, because GitVote cancels immediately |

Details worth knowing:

- [`vote_commands.js`](./vote_commands.js) has two parsers, because GitVote is written in Rust and does not read text exactly like JavaScript:
  - `detectVoteCommand` answers "could this comment start a vote?". It is used to stop people who are not on the board, so it is
    deliberately **broader** than GitVote and never narrower (any line, extra trailing whitespace such as `U+0085` or `U+FEFF`, a
    `/check-vote` or `/cancel-vote` line never hides a later `/vote`). Detecting a little too much is harmless: the person only gets an
    explanation, and a vote is cancelled only when GitVote really created one for them.
  - `selectGitVoteCommand` answers "which command does GitVote really run?" (the first command line, with GitVote's exact whitespace
    rules). It is used for the `vote` label of board members, so the label follows what GitVote does: for `/check-vote` followed by
    `/vote` GitVote runs only the first command, so no label is added.
- If the explanation comment cannot be posted, the vote is still cancelled and the run then fails, so the failure is visible.
- The bot cancels **only a vote created by the same person** (GitVote writes `**@user** has called for a vote`). If a
  legitimate GB vote is already running and somebody else writes `/vote`, GitVote answers "vote already in progress"
  and the running vote is left alone.
- The workflow waits up to 60 seconds for GitVote to create the vote before it cancels it.
- Comments from the bot accounts are ignored, otherwise its own `/cancel-vote` would trigger the workflow again.
- `/check-vote` is open for everybody and is not guarded.
- Not covered: a `/vote` written in the **description** of a new issue or pull request (GitVote reads it too).
  The workflow listens only to comments.

## 2. Yearly election reminder

Workflow: [`board-election-reminder.yml`](../../workflows/board-election-reminder.yml) · Code: [`election_reminder.js`](./election_reminder.js)

Every **1st of April, 09:00 UTC**, all GB members get a Slack DM and an email reminding them to prepare the board
election ([GOVERNANCE.md](../../../docs/020-governance-and-policies/GOVERNANCE.md#election-of-the-governance-board)
requires a call for candidates at least 60 days before the election).

- Emails are **not stored in the repository**. The email is read from the Slack profile of the member (Slack ID from
  the YAML files), the same way the vote notifications do. The Slack token needs the `users:read.email` scope.
- The email is sent with [`mailing`](../../workflows/mailing) (Mailjet). The text is the `boardElection` template in
  [`mailing/content.js`](../../workflows/mailing/content.js); the Slack text is in `election_reminder.js`.
- A failure for one member does not stop the others. Failures make the workflow fail, which posts to the CI-failure Slack channel.
- Secrets used: `SLACK_DM_TSC`, `MAILJET_PUBLIC_KEY`, `MAILJET_PRIVATE_KEY`, `SLACK_CI_FAIL_NOTIFY` (all already used by the vote notifications).

### Run it manually

In GitHub: **Actions → Remind Governance Board about the election → Run workflow**. `dry_run` is enabled by default
and only prints who would be notified.

Locally (dry run, sends nothing, needs no secrets):

```bash
npm ci
DRY_RUN=true node .github/scripts/governance_board/election_reminder.js
```

Really sending, limited to yourself with `ONLY_GITHUB` so the rest of the board is not spammed:

```bash
ONLY_GITHUB=your-github-handle NOTIFY_METHOD=slack SLACK_TOKEN=xoxb-... \
  node .github/scripts/governance_board/election_reminder.js
```

(`ONLY_GITHUB` works only for people who are GB members. In the workflow it is the `only_github` input.)

## Tests

```bash
npm test
```

Test files: `test/governance_board_*.test.js`.

# Protocol Zero Discord Support Bot

A private ticket desk for **PROTOCOL ZERO: BOOT | HACK | CTF**, organised by CyStar, IIT Madras. Participants select a support category, fill in a short form, and receive a private Discord text channel with the support team.

## What is included

- Registration & Eligibility, Team Formation, CTF & Technical Issues, and General Support categories.
- Subject, issue description, and optional team name / registration ID.
- Players can open as many tickets as they need at the same time, with no per-player cap or opening cooldown.
- Staff claim/release controls, participant or staff closure with a reason, and staff reopening.
- Closed tickets remain readable by the participant; staff can continue reviewing them.
- Private, staff-only transcript download, with messages and attachment links in JSON Lines format.
- SQLite persistence, persistent buttons, and recovery of interrupted creation and close/reopen operations.
- Staff activity logging and `/event` with the timeline from the supplied announcement.

## 1. Create and invite the bot

Use **Node.js 24.17.0 or newer**, as required by the pinned discord.js release.

1. Open the [Discord Developer Portal](https://discord.com/developers/applications) and create an application named **Protocol Zero Support**.
2. Under **Bot**, generate a token and save it locally in `.env`. Keep the token private.
3. Enable **Message Content Intent** under the bot's privileged gateway intents. This is needed for transcript content, including messages retrieved over REST. Server Members and Presence intents are not required. Bots that require verification may also need Discord approval for privileged intents.
4. Under the application's installation settings / OAuth2 URL Generator, use a **Guild Install** with the `bot` and `applications.commands` scopes.
5. Give the bot these permissions: **View Channels**, **Send Messages**, **Read Message History**, **Embed Links**, **Attach Files**, **Add Reactions**, **Manage Channels**, and **Manage Roles**. Manage Roles lets the bot edit channel permission overwrites. Administrator is not needed.
6. Invite it to your event server. Place its role above the support role, and ensure category overrides allow the same permissions.

## 2. Prepare the server

Create the following in Discord:

| Item | Suggested name | Purpose |
| --- | --- | --- |
| Staff role | `Protocol Zero Support` | Assign only to your organisers and support volunteers |
| Text channel | `#support-desk` | Public, visible to participants; the bot posts the ticket panel here |
| Category | `PROTOCOL ZERO • TICKETS` | Holds private ticket channels |
| Text channel | `#ticket-logs` | Private staff activity log |

For `#ticket-logs`, explicitly **deny View Channel to @everyone** and **allow View Channel to the support role and the bot**. Allow the bot to send messages. Do not grant other participant roles or individual participants access. `/setup` checks these settings, and the bot checks again before sending log entries.

The bot creates each ticket with explicit access for the participant, the configured support role, and itself. Discord server administrators can also access private channels because Administrator bypasses channel overwrites. Staff buttons check the support role again on every interaction; seeing a button alone does not grant permission to use it.

## 3. Configure and start

```sh
npm install
cp .env.example .env
```

Fill in `.env`:

```dotenv
DISCORD_TOKEN=your_private_bot_token
DISCORD_CLIENT_ID=your_application_id
DISCORD_GUILD_ID=your_server_id
DATA_DIR=./data
```

The application ID is under **General Information** in the Developer Portal. To copy the server ID, enable Discord **Developer Mode**, right-click the server, and select **Copy Server ID**.

Register the commands, then run the bot:

```sh
npm run deploy
npm start
```

`deploy` registers this application's server commands: `/setup`, `/panel`, `/event`, and `/ticket`. Re-run it after changing command definitions. It replaces this application's existing commands in the configured server, so use a dedicated application.

As an organiser with **Manage Server**, run:

```text
/setup support-role:@Protocol Zero Support ticket-category:PROTOCOL ZERO • TICKETS log-channel:#ticket-logs
/panel channel:#support-desk
```

Use the slash command's option picker to select the actual role and channels. Repeating `/panel` in the same channel updates its existing panel. Selecting a new channel creates a new panel; older panels remain usable until you remove them manually.

Participants can now select a category and submit a ticket. The bot mentions the owner and support role when it opens a ticket; the role is notified only if Discord permits it to be mentioned. Mark that role mentionable if you want role notifications without granting Mention Everyone to the bot.

## Commands and controls

| Command | Who can use it | Behaviour |
| --- | --- | --- |
| `/setup` | Manage Server | Save the staff role, ticket category, and private log channel |
| `/panel [channel]` | Manage Server | Post or update the category selector |
| `/event` | Everyone | Privately show the supplied event schedule and official website |
| `/ticket claim` | Support staff | Assign the current ticket to yourself |
| `/ticket release` | Assigned staff or administrator | Release the assignment |
| `/ticket close reason:...` | Ticket owner or support staff | Close with a resolution; keep the channel readable |
| `/ticket reopen` | Support staff | Restore participant messaging, including when they have other open tickets |
| `/ticket transcript` | Support staff | Privately download the current conversation |

The ticket message also has Claim/Release, Close, Reopen, and Transcript buttons. Close opens a resolution form. Commands remain available if someone deletes the ticket's control message; restarting the bot also restores missing control messages.

Existing tickets retain the support role they were created with when you change `/setup`. Move staff to that role or handle a deliberate access migration before removing it. Ticket access is defined by that role's membership; granting someone the role grants access to its tickets.

Upgrading from the earlier one-ticket version: restart the bot to remove the old database limit automatically, then run `/panel` to update the panel wording. Existing tickets and assignments are preserved.

## Hosting and records

- Run one bot instance on a machine or container that stays online. The bot uses an outbound Discord Gateway connection; no inbound web server or public URL is required.
- Keep `DATA_DIR` on persistent storage. It contains issue descriptions and participant IDs; limit filesystem access to organisers.
- Back up the database while the bot is stopped, including any SQLite `-wal` / `-shm` files if present. Losing the database loses the mapping between channels, participants, and ticket controls.
- Closed tickets are retained in Discord and in SQLite. There is no automatic deletion. Set your event's retention policy and export/delete records when appropriate.
- Each ticket uses a Discord channel. Category and server channel limits still apply. Move closed tickets into staff-managed archive categories **without syncing permissions**, or export and manually delete old channels to free space. A category can contain up to 50 channels. Deleted channels are marked deleted in the database on notification or the next restart; their saved ticket metadata remains.
- Transcripts contain up to the newest **5,000 messages**, bounded to approximately **7 MiB** of message data, plus metadata. The file states when it is truncated. Deleted messages and earlier edits are unavailable. Files are represented by Discord attachment URLs, which may expire; download important attachments separately. Transcripts are generated on request and are not automatically saved to disk or logs.
- Activity logs include ticket IDs, category, actor IDs, and channel links. They do not include the issue description or a transcript. Log delivery failures are recorded in the process output and do not prevent ticket handling.

## Customisation

Edit [src/event.js](src/event.js) for event dates, links, or support categories. The initial dates and rewards come from the announcement provided by the organiser; the official event page could not be retrieved during implementation. Edit [src/ui.js](src/ui.js) for panel wording, colours, or form labels. Restart and run `/panel` to refresh the public panel after editing its wording.

## Validation

```sh
npm run check
npm test
```

Tests cover persistence, multiple simultaneous tickets per player, migration from the old one-ticket limit, claims, independent close/reopen operations, permission overwrites, staff authorisation, cross-channel button misuse, input limits, Discord builder serialization, transcript pagination, and recovery with mocked Discord calls.

The database and environment tests can also run without installing dependencies:

```sh
npm run test:core
```

Before inviting participants, verify with separate staff and participant accounts:

1. Create a ticket; confirm a second participant cannot see it.
2. Have staff claim it; confirm the participant cannot claim or export it.
3. Close it with a reason; confirm the participant can read but cannot send messages. Have staff reopen it.
4. Export a transcript containing a participant message and an attachment.
5. Restart the process; confirm the same panel and ticket buttons still work.

## Troubleshooting

- **Disallowed intents / login fails:** enable Message Content Intent for the application, and check the token.
- **Commands do not appear:** confirm application/server IDs, reinstall with `applications.commands`, and run `npm run deploy`.
- **Missing Permissions:** check the bot role, category/channel overrides, and Manage Roles / Manage Channels. `/setup` validates the main requirements.
- **Ticket creation was interrupted:** restore Discord connectivity and restart the bot. Startup finds created channels by their `pz-ticket=...` topic or releases reservations with no matching channel. Do not edit that topic while creation is in progress. Other ticket submissions from the same player can proceed independently.
- **Close/reopen was interrupted:** restore permissions and retry the same action, or restart. The intended state is saved before permissions are changed.
- **npm install reports EAI_AGAIN:** package registry DNS could not be resolved. Run installation in a network-enabled environment. The source is ready for installation, but full runtime validation requires the dependency.

Implementation references: [discord.js documentation](https://discord.js.org/docs/packages/discord.js/14.28.0), [Discord permissions](https://docs.discord.com/developers/topics/permissions), and [Gateway / Message Content Intent](https://docs.discord.com/developers/events/gateway).

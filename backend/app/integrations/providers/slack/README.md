# Slack notifications

One Slack bot sends people direct messages about their tickets:

- **Assigned to you** and **you were mentioned**: sent at once.
- **A ticket you watch changed status or got a comment**: changes made close together
  arrive as one grouped message (see `APP_NOTIFY_BATCH_SECONDS`).

People are matched by email: a person gets messages only if their Grid email is also their
Slack email. With no bot token set, Grid sends nothing to Slack.

## Set it up

1. Go to api.slack.com/apps → **Create New App** → **From scratch**, name it (for example
   "Grid") and pick your workspace.
2. **OAuth & Permissions → Bot Token Scopes**, add:
   `chat:write`, `im:write`, `users:read`, `users:read.email`
3. **Install to Workspace** and approve.
4. Copy the **Bot User OAuth Token** (starts with `xoxb-`) into `backend/.env`:

   ```dotenv
   APP_SLACK_BOT_TOKEN=xoxb-...
   ```

5. Restart the backend.

The bot only sends messages; it needs no public URL and no other settings.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Nobody gets messages | `APP_SLACK_BOT_TOKEN` not set, or the backend was not restarted. |
| One person gets nothing | Their Grid email is not their Slack email. The backend log says "no Slack user with this email". |
| Watchers get changes late | That is the grouping wait. Lower `APP_NOTIFY_BATCH_SECONDS`, or set it to 0 to send every change at once. |

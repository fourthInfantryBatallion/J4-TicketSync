# J4-TicketSync

Two-way sync between a Trello board and a Discord forum channel.

## Behaviour

- **Discord → Trello:** a new forum post creates a card in the default list. The card title becomes `#<number> Title`, and the post is renamed to match. Thread messages become Trello comments.
- **Trello → Discord:** a new card creates a forum post. Comments are mirrored as messages; renames, labels and moves are synced.
- **Info message:** each thread has one bot message (Trello link, assignees; plus the description for Trello-created tickets). The bot edits it instead of posting new messages.
- **Labels** are forum tags. The **status** (Trello list) is also a tag; all lists starting with `Update` share one tag, `Update`.
- Threads are closed when the card moves to `Discarded` or an `Update…` list, or is archived.
- Cards in the list `Information` are ignored.

## Setup

### 1. Discord
1. Create an application and bot at https://discord.com/developers/applications and copy the bot token.
2. Enable the **Message Content** privileged intent.
3. Invite the bot with the scope `bot`.
4. In the forum channel give the bot role: **View Channel, Send Messages, Create Posts, Send Messages in Posts, Manage Threads, Manage Channels** (the last one lets it create tags). Otherwise renaming/tagging fails with `Missing Access` / `Missing Permissions`.
5. Copy the forum channel ID (Developer Mode → right click → Copy ID).

### 2. Trello
1. Get an API key, secret and token at https://trello.com/power-ups/admin (token with read/write).
2. Find the board ID and the ID of the default list (add `.json` to the board URL, or use the API).

### 3. Server
Requires Node.js >= 20 and a public HTTPS URL that proxies to the bot port (Trello needs it for webhooks), e.g. Caddy:

```
tickets.example.com {
    reverse_proxy 127.0.0.1:3170
}
```

```bash
sudo useradd -r -s /usr/sbin/nologin ticketbot
sudo git clone git@github.com:DavidReineke-main/J4-TicketSync.git /opt/trello-discord-bot
cd /opt/trello-discord-bot
sudo npm ci --omit=dev
sudo cp .env.example .env && sudo nano .env     # fill in the values
sudo mkdir -p data && sudo chown -R ticketbot:ticketbot data
sudo cp trello-discord-bot.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now trello-discord-bot
journalctl -u trello-discord-bot -f
```

On start the log should show `Discord logged in as …`, `HTTP listening on …` and `Trello webhook registered: <PUBLIC_URL>/trello`.

## Notes

- State (card ↔ thread links) lives in `data/state.json`. Keep it when migrating.
- Only the compiled JavaScript in `dist/` is included; edit it directly.
- Optional GitHub webhook: set `GITHUB_WEBHOOK_SECRET` and point a webhook at `PUBLIC_URL/github`.

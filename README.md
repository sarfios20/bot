# Measurement Tracker Telegram Bot

Telegram bot to track measurements over time: send all your values in a single message and export them to CSV. It ships with bioimpedance scale fields (weight, body fat, water, muscle, bone, BMI, BMR) but every user can configure their own fields with `/fields`.

Multi-user by design: anyone can use the bot and each Telegram user only sees their own data and field configuration.

## Features

- **One-message logging**: send `82.5 24.4 55.7 50.2 4.0 25.0 1600` and it's saved
- **Configurable fields per user**: add, rename, reorder or remove fields with an inline-button wizard (`/fields`); no commands to memorize
- **Optional validation**: each field can have a min/max range; out-of-range values must be sent twice to confirm
- **CSV export**: `/export`, `/export all`, `/export 30d`, `/export since 2026-01-01`
- **History**: `/history` shows your last 5 entries
- **Edit entries**: `/edit` lists your entries (paginated, with a jump-to-month shortcut); tap one to retype its values or delete it

Renaming a field keeps its history. Removing a field keeps past data, which still shows up in exports as an extra column.

## Commands

| Command | Description |
|---------|-------------|
| `/start`, `/help` | Instructions and your current expected format |
| `/fields` | Configure your fields (add / edit / remove / reset) |
| `/history` | Last 5 measurements |
| `/edit` | Browse, edit or delete a past entry |
| `/export [options]` | Export your data as CSV |
| `/cancel` | Cancel a pending confirmation or wizard |
| *message with numbers* | Save a measurement |

## Quick Start

```bash
npm install
cp .env.example .env   # set TELEGRAM_TOKEN and DATABASE_URL
npm run build
npm start
```

Tables are created automatically on startup (see `schema.sql` for reference). If a legacy fixed-column `measurements` table exists, its data is migrated to the new JSONB format on first boot; the old table is left untouched as a backup.

For development with hot-reload:

```bash
npm run dev
# in another terminal: node dist/index.js
```

## Deploying on Railway

1. Create a Railway project and import the GitHub repo
2. Add a PostgreSQL service
3. Set the environment variables on the bot service:
   - `TELEGRAM_TOKEN` (from BotFather)
   - `DATABASE_URL` (from the PostgreSQL service)
4. Start command: `npm install && npm run build && npm start`

## Stack

- Node.js + TypeScript
- [grammY](https://grammy.dev/) (bot framework, also provides the inline-keyboard wizard; no extra dependencies)
- PostgreSQL (`pg`), measurements stored as JSONB
- `csv-stringify` for exports

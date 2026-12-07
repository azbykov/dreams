#!/usr/bin/env bash
# Registers the bot's command menu with Telegram (setMyCommands) — this is
# what makes /start, /history etc. show up when a user types "/" in chat.
# Purely a UX affordance; the router in src/telegram/router.ts already
# handles these commands regardless of whether they're registered here.
#
# Run once after any change to the command list. Reads TELEGRAM_BOT_TOKEN
# from .dev.vars by default.
#
# Usage:
#   ./scripts/set-commands.sh                # reads .dev.vars
#   ./scripts/set-commands.sh .dev.vars.prod  # reads a different file

set -euo pipefail

FILE="${1:-.dev.vars}"

if [[ ! -f "$FILE" ]]; then
  echo "error: $FILE not found (copy .dev.vars.example to .dev.vars and fill in real values)" >&2
  exit 1
fi

TOKEN="$(grep -E '^TELEGRAM_BOT_TOKEN=' "$FILE" | head -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//')"
if [[ -z "$TOKEN" ]]; then
  echo "error: TELEGRAM_BOT_TOKEN not set in $FILE" >&2
  exit 1
fi

# Keep this list in sync with the `case` statement in src/telegram/router.ts
# and the command table in docs/06-telegram-ux.md.
PAYLOAD=$(cat <<'JSON'
{
  "commands": [
    { "command": "start",    "description": "Meet your dream companion" },
    { "command": "history",  "description": "Revisit your recent dreams" },
    { "command": "insights", "description": "See this week's patterns" },
    { "command": "style",    "description": "Choose your dream art style" },
    { "command": "time",     "description": "Set your morning check-in hour" },
    { "command": "pause",    "description": "Pause morning check-ins" },
    { "command": "resume",   "description": "Resume morning check-ins" },
    { "command": "cancel",   "description": "Abandon a dream mid-capture" },
    { "command": "privacy",  "description": "How your data is handled" },
    { "command": "export",   "description": "Download your dream journal" },
    { "command": "delete",   "description": "Permanently erase everything" }
  ]
}
JSON
)

response=$(curl -sS "https://api.telegram.org/bot${TOKEN}/setMyCommands" \
  -H "content-type: application/json" \
  -d "$PAYLOAD")

echo "$response"
if echo "$response" | grep -q '"ok":true'; then
  echo "commands registered"
else
  echo "error: Telegram rejected the command list (see response above)" >&2
  exit 1
fi

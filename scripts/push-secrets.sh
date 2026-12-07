#!/usr/bin/env bash
# Reads KEY=VALUE pairs from a .dev.vars-style file and pushes each one to
# Cloudflare as a Worker secret via `wrangler secret put`.
#
# Usage:
#   ./scripts/push-secrets.sh                # reads .dev.vars
#   ./scripts/push-secrets.sh .dev.vars.prod  # reads a different file
#   ./scripts/push-secrets.sh --dry-run       # show which keys would be pushed, no values, no push
#
# Only pushes keys that are actual Worker secrets (see env.ts) — plain
# deployment vars like ENVIRONMENT/PUBLIC_BASE_URL live in wrangler.toml
# [vars] and are intentionally skipped.

set -euo pipefail

DRY_RUN=false
FILE=".dev.vars"

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=true ;;
    *) FILE="$arg" ;;
  esac
done

if [[ ! -f "$FILE" ]]; then
  echo "error: $FILE not found (copy .dev.vars.example to .dev.vars and fill in real values)" >&2
  exit 1
fi

# Keys wrangler.toml expects as secrets (kept in sync with src/env.ts).
SECRET_KEYS=(
  TELEGRAM_BOT_TOKEN
  TELEGRAM_WEBHOOK_SECRET
  OPENAI_API_KEY
  SUPABASE_URL
  SUPABASE_SERVICE_KEY
  REPLICATE_API_TOKEN
)

is_secret_key() {
  local k="$1"
  for known in "${SECRET_KEYS[@]}"; do
    [[ "$k" == "$known" ]] && return 0
  done
  return 1
}

pushed=0
skipped=0

while IFS= read -r line || [[ -n "$line" ]]; do
  # strip comments and blank lines
  line="${line%%#*}"
  line="$(echo -n "$line" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
  [[ -z "$line" ]] && continue
  [[ "$line" != *"="* ]] && continue

  key="${line%%=*}"
  value="${line#*=}"
  # strip matching surrounding quotes, if present
  if [[ "$value" == \"*\" && "$value" == *\" ]]; then
    value="${value:1:-1}"
  elif [[ "$value" == \'*\' && "$value" == *\' ]]; then
    value="${value:1:-1}"
  fi

  if ! is_secret_key "$key"; then
    echo "skip   $key (not a Worker secret — belongs in wrangler.toml [vars] if needed)"
    skipped=$((skipped + 1))
    continue
  fi

  if [[ -z "$value" ]]; then
    echo "skip   $key (empty in $FILE)"
    skipped=$((skipped + 1))
    continue
  fi

  if $DRY_RUN; then
    echo "would push  $key"
    continue
  fi

  echo "push   $key"
  printf '%s' "$value" | npx wrangler secret put "$key" > /dev/null
  pushed=$((pushed + 1))
done < "$FILE"

if $DRY_RUN; then
  echo "dry run complete — no secrets were pushed"
else
  echo "done — pushed $pushed secret(s), skipped $skipped"
fi

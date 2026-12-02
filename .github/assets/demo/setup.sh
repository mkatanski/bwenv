#!/usr/bin/env bash
# Builds the throwaway sandbox that demo.tape records in: a project, a home directory and a fake
# vault (test/fake-bw.ts) seeded with made-up values. Then it deletes the secret files, so the demo
# starts where a fresh clone on a new machine starts. Nothing here touches a real vault.
#
# It prints the shell setup the demo needs; demo.tape runs it with eval, hidden.
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
root=/tmp/bwenv-demo

rm -rf "$root"
mkdir -p "$root/home" "$root/state" "$root/my-app"
cd "$root/my-app"
git init -q
printf '.env\n.dev.vars\n' > .gitignore
printf '{\n  "project": "my-app",\n  "variables": {}\n}\n' > bwenv.json
printf '{"status":"locked","session":"demo","folders":[],"items":[],"calls":[]}\n' > "$root/vault.json"

export HOME="$root/home" XDG_STATE_HOME="$root/state" BW_SESSION=demo
export BWENV_BW="$repo/test/fake-bw.ts" BWENV_FAKE_VAULT="$root/vault.json"
unset CLAUDECODE

add() { printf '%s' "$2" | bun "$repo/src/cli.ts" add "$1" "${@:3}" > /dev/null; }
add STRIPE_KEY sk_test_demo_4242 --file .env --how "Stripe dashboard → Developers → API keys"
add DATABASE_URL postgres://demo:demo@localhost:5432/my_app --file .env
add OPENAI_API_KEY sk-demo-0000 --file '~/.my-app-keys' --how "platform.openai.com → API keys"
add AUDIENCE_ID aud_demo_1234 --file .dev.vars

rm -f .env .dev.vars "$HOME/.my-app-keys"
rm -rf "$root/state"

cat <<SETUP
export HOME='$HOME' XDG_STATE_HOME='$XDG_STATE_HOME' BW_SESSION=demo
export BWENV_BW='$BWENV_BW' BWENV_FAKE_VAULT='$BWENV_FAKE_VAULT'
unset CLAUDECODE HISTFILE
bwenv() { bun '$repo/src/cli.ts' "\$@"; }
cd '$root/my-app'
PS1='\[\e[38;2;74;222;128m\]\$\[\e[0m\] '
SETUP

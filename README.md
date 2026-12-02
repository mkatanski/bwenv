<p align="center">
  <img src=".github/assets/header.png" alt="bwenv: local secret files, rebuilt from your vault" width="100%">
</p>

<p align="center">
  <b>Your <code>.env</code> files, rebuilt on demand from your own Bitwarden vault.</b><br>
  Lose the laptop, keep the secrets. And keep coding agents out of them.
</p>

<p align="center">
  <a href="https://github.com/mkatanski/bwenv/actions/workflows/ci.yml"><img src="https://github.com/mkatanski/bwenv/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-4ade80?style=flat-square&labelColor=10161d" alt="License: MIT"></a>
  <a href="https://bun.sh"><img src="https://img.shields.io/badge/runtime-Bun-e6edf3?style=flat-square&logo=bun&logoColor=white&labelColor=10161d" alt="Runtime: Bun"></a>
  <a href="https://bitwarden.com/help/cli/"><img src="https://img.shields.io/badge/vault-Bitwarden-175ddc?style=flat-square&logo=bitwarden&logoColor=white&labelColor=10161d" alt="Vault: Bitwarden"></a>
  <a href="docs/agent-guard.md"><img src="https://img.shields.io/badge/guard-Claude%20Code-d97757?style=flat-square&logo=claude&logoColor=white&labelColor=10161d" alt="Guard: Claude Code"></a>
</p>

<p align="center">
  <a href="#why">Why</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#install">Install</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#commands">Commands</a> ·
  <a href="#keeping-agents-out">Agents</a> ·
  <a href="#documentation">Docs</a>
</p>

<p align="center">
  <img src=".github/assets/demo.gif" alt="A terminal: bwenv list shows every secret missing in a fresh clone, bwenv sync writes them back from the vault, a value edited by hand is reported as a conflict and left alone" width="100%">
</p>

## Why

Local secrets live in files nobody backs up: `.env`, `.dev.vars`, `~/.something-keys`. A new
laptop, a fresh clone or one careless `rm` later, you are back in five dashboards, regenerating
keys.

bwenv splits the problem in two:

- **The project commits a `bwenv.json`** saying which variables it needs, which file each one goes
  in and how to get a new one. Never a value.
- **Your Bitwarden vault holds the values**, one item per variable.

The files on disk become a copy. Lose them, and `bwenv sync` writes them back.

## How it works

<p align="center">
  <img src=".github/assets/how-it-works.png" alt="Diagram. Restore: bwenv.json says what and where, the Bitwarden vault holds the values, bwenv sync writes .env, .dev.vars and ~/.my-app-keys, and a state file of hashes turns a hand edit into a conflict instead of an overwrite. Guard: an agent's tool call goes through the PreToolUse hook, which asks is-secret and blocks it." width="100%">
</p>

## Features

- **No command ever prints a value.** A value is typed into a hidden prompt or piped on stdin
  (`pbpaste | bwenv add X`), never passed as an argument, so it never lands in shell history.
- **Your edits are safe.** A value changed by hand is a conflict and is left alone, until you keep
  it (`bwenv update NAME --from-file`) or take the vault's (`--force`).
- **Nothing gets committed by accident.** bwenv refuses to write a project file that the
  repository's own `.gitignore` does not ignore.
- **Per-environment values.** Mark a variable `perEnvironment` and pick one with `--env`.
- **Shared files in your home directory**, like `~/.my-app-keys`, used by every checkout.
- **Whole files**, such as a list with one entry per line, kept byte for byte in a Secure Note.
- **History for free.** `update` keeps the old value in the item's password history, and `rm`
  sends items to the Bitwarden trash for 30 days.
- **A guard for coding agents.** Vault commands refuse to run for Claude Code, and a hook stops it
  from reading or editing a secret file.

## Install

You need [Bun](https://bun.sh) and the [Bitwarden CLI](https://bitwarden.com/help/cli/) (`bw`),
logged in once with `bw login`.

```bash
git clone https://github.com/mkatanski/bwenv.git
cd bwenv && bun install && bun link
bwenv help
```

`bun link` puts `bwenv` in `~/.bun/bin`, pointing at this checkout, so a `git pull` updates it.

## Quick start

In a project's git repository:

```bash
# 1. Name the project. Its vault items go in the folder bwenv/my-app.
printf '{\n  "project": "my-app",\n  "variables": {}\n}\n' > bwenv.json

# 2. The secret file must be git-ignored first, or bwenv refuses to write it.
echo .env >> .gitignore

# 3. Declare a variable and store its value: you type it into a hidden prompt.
bwenv add STRIPE_KEY --file .env --how "Stripe dashboard → Developers → API keys"

# 4. Commit the manifest. Never the file.
git add bwenv.json .gitignore && git commit -m "chore: declare the project's secrets"
```

On another machine, or in a fresh clone:

```bash
bwenv sync     # asks for the master password, writes every file
bwenv list     # what is declared, set or missing, without a single value
```

The full `bwenv.json` format, per-environment values and whole files are in
[docs/configuration.md](docs/configuration.md).

## Commands

```text
bwenv sync [--env <name>] [--file <path>] [--force]
bwenv add <NAME> [--file <path>] [--env <name>] [--from-file] [--how <text>] [--whole-file]
bwenv update <NAME> [--env <name>] [--from-file] [--force]
bwenv rm <NAME> [--env <name>] [--yes]
bwenv list [--file <path>] [--vault]
bwenv is-secret <path>
bwenv hook claude
bwenv help
```

| Command | What it does |
|---|---|
| `sync` | Writes the vault's values into the files. A value changed by hand is a **conflict** and is left alone: keep yours with `bwenv update NAME --from-file`, or take the vault's with `--force`. A value missing from the vault is reported, never deleted locally. |
| `add` | Creates the vault item and writes the file. A new name needs `--file` and is added to `bwenv.json`. `--from-file` sends the value already in the file. `--whole-file`: see [Whole files](docs/configuration.md#whole-files). |
| `update` | Replaces the value. The old one stays in the item's password history. `--force` applies to whole files only. |
| `rm` | Deletes the item, or with `--env` that environment's item only, to the Bitwarden trash (30 days). Without `--env` it also removes the line and the `bwenv.json` entry. |
| `list` | Declared variables per file, `set` or `missing`. Works with the vault locked. `--vault` adds `same`, `differs` or `not in vault`. |
| `is-secret` | Exit 0 if the path holds secrets, 1 if not. |
| `hook` | `bwenv hook claude`: the Claude Code `PreToolUse` hook, see [Keeping agents out](#keeping-agents-out). |

Exit codes: `0` done, `1` something needs your attention, `2` wrong usage.

How the vault is laid out, how bwenv unlocks it and what it remembers between runs:
[docs/vault.md](docs/vault.md).

## Keeping agents out

Coding agents read files and run shell commands, and a `.env` is one `cat` away. bwenv draws two
lines:

- **Agents never touch the vault.** When `CLAUDECODE=1` is set, `sync`, `add`, `update`, `rm` and
  `list --vault` refuse before calling `bw`, and print the command for you to run.
- **Agents never read a secret file.** `bwenv hook claude` is a Claude Code `PreToolUse` hook that
  blocks reading or editing a secret file, any shell command that reads one, a recursive search
  over a directory that holds one, and any call to `bw`.

Add it to `~/.claude/settings.json`:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Read|Edit|MultiEdit|Write|NotebookEdit|Grep|Bash",
        "hooks": [{ "type": "command", "command": "bwenv hook claude" }]
      }
    ]
  }
}
```

The hook is a guardrail against accidents, not a lock. What it blocks, what it lets through and
what counts as a secret: [docs/agent-guard.md](docs/agent-guard.md).

## Documentation

- [Configuration](docs/configuration.md): `bwenv.json`, per-environment values, whole files.
- [The vault](docs/vault.md): item layout, unlocking, the state file.
- [The agent guard](docs/agent-guard.md): the `CLAUDECODE` refusal and the Claude Code hook.
- [Designs](docs/designs/) and [plans](docs/plans/): why bwenv works the way it does.

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers the
setup, the checks and the manual smoke test against a real vault. Coding agents start with
[AGENTS.md](AGENTS.md).

## Security

Found a way bwenv could leak a value? Please report it privately, as
[SECURITY.md](SECURITY.md) describes, not in a public issue.

## License

[MIT](LICENSE) © Michał Katański

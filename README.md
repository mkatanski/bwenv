# bwenv

Local secret files (`.env`, `.dev.vars`, `~/.something-keys`), rebuilt on demand from a private
Bitwarden vault.

Each project commits a `bwenv.json` saying which variables it needs, which file each one goes in and
how to make one. The vault holds the values. The files on disk are a copy: lose them, and
`bwenv sync` writes them back.

Design and reasoning: `docs/designs/2026-11-02-bwenv.md`.

## Install

Requires [Bun](https://bun.sh) and the Bitwarden CLI (`bw`), logged in (`bw login`).

```bash
git clone git@github.com:mkatanski/bwenv.git ~/projects/mkatanski/bwenv
cd ~/projects/mkatanski/bwenv && bun install && bun link
bwenv help
```

`bun link` puts `bwenv` in `~/.bun/bin`, pointing at this checkout, so an edit here takes effect at
once.

## `bwenv.json`

```json
{
  "project": "my-app",
  "defaultEnvironment": "local",
  "variables": {
    "API_KEY": {
      "file": "~/.my-app-keys",
      "how": "the provider's dashboard → Settings → API Keys → Create Key"
    },
    "AUDIENCE_ID": {
      "file": ".dev.vars",
      "perEnvironment": true,
      "how": "the provider's dashboard → Audiences"
    }
  }
}
```

- `file`: `~/…` for a file in the home directory, shared by every checkout, or a path relative to
  `bwenv.json`, which belongs to that checkout. Absolute paths, and paths that leave the project or
  the home directory, are refused.
- `perEnvironment`: the value differs between environments. `--env` picks the environment, and the
  default is `defaultEnvironment` (`local` if unset).
- `how`: shown whenever the value is missing.

**A project file must be ignored by the repository's own `.gitignore`.** An ignore in
`~/.gitignore_global` does not count, because another clone would not have it. bwenv refuses to
write a file git would commit.

## Whole files

A variable can hold a whole text file instead of one `KEY=value` line, for a file that has to come
back exactly as it was, such as a list with one entry per line:

```bash
bwenv add TERMS --whole-file --file ~/.config/my-app/terms --from-file
```

- `bwenv.json` records it as `"wholeFile": true`. It must be the only variable in its file, and it
  cannot be `perEnvironment`.
- The vault keeps it in a **Secure Note** named like any item, `<project>/<NAME>`, so it is readable
  and editable in the Bitwarden apps. A custom field `bwenv` holds the hint.
- bwenv writes the file byte for byte. It refuses an empty file, a file that is not UTF-8 text, and
  anything over 7000 bytes.
- The value comes from `--from-file` or from stdin (`bwenv add TERMS --whole-file --file … < terms`),
  never from a prompt.
- A note keeps no earlier versions. So `update` stops when the note changed in Bitwarden since bwenv
  last wrote the file on this machine, or when it never synced the file here: run `bwenv sync` first,
  or `bwenv update NAME --force` to overwrite the note.
- `rm` sends the note to the trash and deletes the file.

## Commands

No command ever prints a value. A value is typed into a hidden prompt or piped on stdin
(`pbpaste | bwenv add X`), never passed as an argument, so it never lands in shell history.

| Command | What it does |
|---|---|
| `bwenv sync [--env e] [--file f] [--force]` | Writes the vault's values into the files. A value changed by hand is a **conflict** and is left alone: keep yours with `bwenv update NAME --from-file`, or take the vault's with `--force`. A value missing from the vault is reported, never deleted locally. |
| `bwenv add NAME [--file f] [--env e] [--from-file] [--how text] [--whole-file]` | Creates the vault item and writes the file. A new name needs `--file` and is added to `bwenv.json`. `--from-file` sends the value already in the file. `--whole-file`: see [Whole files](#whole-files). |
| `bwenv update NAME [--env e] [--from-file] [--force]` | Replaces the value. The old one stays in the item's password history. `--force` applies to whole files only. |
| `bwenv rm NAME [--env e] [--yes]` | Deletes the item, or with `--env` that environment's item only, to the Bitwarden trash (30 days). Without `--env` it also removes the line and the `bwenv.json` entry. |
| `bwenv list [--file f] [--vault]` | Declared variables per file, `set` or `missing`. Works with the vault locked. `--vault` adds `same`, `differs` or `not in vault`. |
| `bwenv is-secret PATH` | Exit 0 if the path holds secrets, 1 if not. |
| `bwenv hook claude` | Claude Code `PreToolUse` hook, see below. |

Exit codes: `0` done, `1` something needs your attention, `2` wrong usage.

## The vault

- Folder `bwenv/<project>`.
- One Login item per variable: `<project>/<NAME>`, or `<project>/<env>/<NAME>` for a
  `perEnvironment` variable. The username is the variable name and the password is the value.
- bwenv runs `bw sync` before reading.
- When `BW_SESSION` is not set, bwenv asks for the master password itself and keeps the session only
  for that run. To be asked once per shell instead, run `export BW_SESSION=$(bw unlock --raw)`.

State (`~/.local/state/bwenv/state.json`) records a hash of each value bwenv wrote, never the value,
plus the environment each file holds.

## Agents never touch the vault

When `CLAUDECODE=1` is set, `sync`, `add`, `update`, `rm` and `list --vault` refuse before calling
`bw` and print the command for the owner to run. `list`, `is-secret` and `hook` still work.

Hook it into Claude Code, in `~/.claude/settings.json`:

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

The hook blocks reading or editing a secret file, along with any shell command that reads one
(`cat`, `grep`, `cp`, redirections and the like), a recursive `grep` (or `rg --hidden`/`-u`) over a
directory that holds one (use `git grep`, which skips ignored files), or calls `bw`. It lets through `.`/`source`,
`bun --env-file`, `ls`, `test -f`, `git check-ignore` and `bwenv` itself.

A path counts as secret if it is:
- named `.env*` (except `.env.example`) or `.dev.vars*`;
- declared in a `bwenv.json`;
- or any file bwenv has ever written on this machine.

The hook is a guardrail against accidents, not a lock.

## Development

```bash
bun run check   # typecheck, lint, format check, tests
```

Tests run the real CLI against a fake `bw` (`test/fake-bw.ts`, selected with `BWENV_BW`). Three
things only the real vault can prove: the `bw` response shapes, the unlock prompt, and password
history on `update`. Check them by hand after changing `src/bitwarden.ts`:

```bash
mkdir -p /tmp/bwenv-smoke && cd /tmp/bwenv-smoke && git init -q && printf '.env\n' > .gitignore
printf '{\n  "project": "bwenv-smoke",\n  "variables": {}\n}\n' > bwenv.json
bwenv add SMOKE_TOKEN --file .env       # unlock prompt if no BW_SESSION, then the value: first-value
bwenv list --vault                      # SMOKE_TOKEN  set · same
bwenv update SMOKE_TOKEN                # second-value
bw get item bwenv-smoke/SMOKE_TOKEN | jq '[.passwordHistory[]?.password]'   # contains first-value once
printf 'SMOKE_TOKEN=handedit\n' > .env && bwenv sync    # conflict, exit 1
bwenv sync --force && bwenv list --vault                # same
printf '# terms\n/\\bx\\b/i\nlast\n' > terms.txt && printf 'terms.txt\nmax.txt\nbig.txt\n' >> .gitignore
bwenv add SMOKE_TERMS --whole-file --file terms.txt --from-file   # the note reads as plain text in the Bitwarden app
rm terms.txt && bwenv sync && printf '# terms\n/\\bx\\b/i\nlast\n' | cmp - terms.txt   # back byte for byte
head -c 7000 /dev/zero | tr '\0' a > max.txt && bwenv add SMOKE_MAX --whole-file --file max.txt --from-file   # accepted: the limit fits
head -c 7001 /dev/zero | tr '\0' a > big.txt && bwenv add SMOKE_BIG --whole-file --file big.txt --from-file   # refused, exit 2, before bw runs
bwenv rm SMOKE_TERMS && bwenv rm SMOKE_MAX
bwenv rm SMOKE_TOKEN                    # confirm; the item goes to the trash
bw delete folder "$(bw list folders --search bwenv/bwenv-smoke | jq -r '.[0].id')"; cd / && rm -rf /tmp/bwenv-smoke
```

# The agent guard

Coding agents read files and run shell commands. bwenv keeps them away from your secrets in two
ways: the vault commands refuse to run for an agent, and a Claude Code hook stops the agent from
reading or editing a secret file.

## Agents never touch the vault

When `CLAUDECODE=1` is set, `sync`, `add`, `update`, `rm` and `list --vault` refuse before calling
`bw` and print the command for the owner to run. `list`, `is-secret` and `hook` still work.

## The Claude Code hook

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
directory that holds one (use `git grep`, which skips ignored files), or calls `bw`. It lets through
`.`/`source`, `bun --env-file`, `ls`, `test -f`, `git check-ignore` and `bwenv` itself.

When it blocks, the agent is told why and pointed at `bwenv list`, which shows names without
values.

## What counts as a secret

A path counts as secret if it is:

- named `.env*` (except `.env.example`) or `.dev.vars*`;
- declared in a `bwenv.json`;
- or any file bwenv has ever written on this machine.

`bwenv is-secret PATH` applies the same rule: exit 0 if the path holds secrets, 1 if not. Other
tools and hooks can call it.

## What it is not

The hook is a guardrail against accidents, not a lock. An agent that sets out to read a file has
other ways to do it. What the guard does is keep an agent from stumbling into your secrets while it
greps, reads or edits its way through a project.

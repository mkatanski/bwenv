# AGENTS.md

Instructions for coding agents working on this repository. People should start with
[CONTRIBUTING.md](CONTRIBUTING.md); everything there applies here too.

## What this is

bwenv is a Bun + TypeScript CLI. It rebuilds local secret files (`.env`, `.dev.vars`,
`~/.something-keys`) from a Bitwarden vault, declared per project in `bwenv.json`, and ships a
Claude Code hook that keeps agents out of those files. User docs: [README.md](README.md) and
[docs/](docs/).

## Commands

```bash
bun install
bun run check        # typecheck + lint + format check + tests: must pass before you finish
bun test test/x.test.ts   # one test file
bun run format       # fix formatting
```

## Layout

- `src/cli.ts`: entry point, dispatches to `src/commands/<command>.ts`.
- `src/args.ts`: argument parsing and `USAGE`, the source of truth for commands and flags.
- `src/manifest.ts`: loads, validates and saves `bwenv.json`.
- `src/bitwarden.ts`: the only code that runs `bw`; also refuses vault commands under
  `CLAUDECODE=1`.
- `src/dotenv.ts`, `src/files.ts`, `src/whole-file.ts`: parse and write secret files, atomically.
- `src/state.ts`: hashes of written values, never the values.
- `src/sync-plan.ts`: decides what `sync` does per variable (write, unchanged, conflict, missing).
- `src/guard.ts`: `is-secret` and the Claude Code hook's judgement of tool calls and shell
  commands.
- `test/`: one file per area; `test/helpers.ts` builds sandboxes, `test/fake-bw.ts` is the fake
  Bitwarden CLI.

## Hard rules

- **Never run the real `bw`**, and never run a vault command (`sync`, `add`, `update`, `rm`,
  `list --vault`) against a real vault. They refuse under `CLAUDECODE=1` by design. If something
  needs the real vault, stop and ask the owner to run it.
- **Never read, print or edit a secret file** (`.env*`, `.dev.vars*`, anything a `bwenv.json`
  declares). Use `bwenv list` for names. Test fixtures use made-up values in sandboxes.
- A value must never reach stdout, stderr, an error message, the state file or a command-line
  argument. Any change near values keeps it that way and has a test that proves it.
- Tests drive the real CLI against `test/fake-bw.ts` via `BWENV_BW`. Do not mock modules.
- No `any` (use a precise type, a generic, or `unknown` at worst). No `eslint-disable`:
  `noInlineConfig` is on. Fix the types or the code, never the rule.
- `index.ts` files, if any appear, only re-export. No logic in them.
- `README.md` and `docs/` must match `USAGE` in `src/args.ts`. A user-visible change updates them.

## Workflow

- A new feature: a design in `docs/designs/YYYY-MM-DD-<topic>.md`, approved by the owner, then a
  plan in `docs/plans/`, then the code with tests. A small fix needs neither.
- Commits: `feat:`, `fix:`, `docs:`, `chore:`, `ci:` prefixes, plain words, no trailers or
  attribution lines.

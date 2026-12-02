# bwenv — whole-file variables

Status: design, awaiting approval · 2026-12-02

Extends `docs/designs/2026-11-02-bwenv.md` (called "the base design" below). Everything the base
design says still holds unless this document says otherwise.

## Why

The owner keeps a private list of terms that must never be committed to one of their projects, at
`~/.config/ghost-shift/forbidden-terms`: one term per line, `#` comments, some lines regular
expressions with backslashes. It exists only on this machine. Losing the machine loses the list,
which is the failure bwenv exists to prevent.

bwenv cannot hold it today. A bwenv file is a set of `KEY=value` lines, and a value must match
`^[A-Za-z0-9_\-.:/@+=,%]+$`. The list is many lines, with spaces and backslashes.

## Goals

- A variable can be marked **whole-file**: its value is the entire text of its file, and bwenv
  writes, compares and restores that file as one piece, byte for byte.
- `bwenv sync` restores a whole-file variable's file from the vault the same way it restores a
  `KEY=value` file, with the same conflict rules.
- `add`, `update`, `rm` and `list` (with and without `--vault`) work on whole-file variables.
- **Nothing changes for `KEY=value` variables.** Their manifest entries, vault items, files, state
  and command output stay exactly as they are. A project that does not use whole-file variables
  cannot tell the feature exists.

## Non-goals

- Binary files. A whole-file value is text.
- Formats bwenv would have to parse or merge, such as keys inside a JSON file or an `.npmrc`. A
  whole-file variable owns its whole file; bwenv never looks inside it.
- `perEnvironment` for whole-file variables. The one file that needs this has one version.
- Large files. The vault field has a size limit (see Constraints).

This replaces the base design's non-goal "Formats other than `KEY=value` lines" with the narrower
ones above. The base design gets a one-line note pointing here.

## Anti-goals

The base design's anti-goals all apply. Two of them need care here:

- **A value printed anywhere.** A whole-file value is never printed, in full or in part, including in
  a conflict report or a diff. Reports name the variable and the file only.
- **`sync` silently overwriting a hand edit.** A file edited by hand since bwenv last wrote it is a
  conflict, exactly as a hand-edited `KEY=value` line is today.

## Approaches considered

How to store a whole file in the vault (owner's choice, 2026-12-02):

| Approach | Trade-off | Decision |
|---|---|---|
| **Secure Note item, the file's text in `notes`** | Readable and editable in the Bitwarden apps, the largest size limit. No password history, and the text shows unmasked in the apps. A second item type in bwenv's vault code | **Chosen.** This is a new, separate feature, and being able to read and edit the list in Bitwarden is worth more to the owner than history and masking |
| Login item, the text in `login.password` | Keeps masking and password history, the same code path as today. The apps' single-line password field can drop newlines when someone edits the item there | Rejected |
| Login item, the text base64-encoded in `login.password` | Round-trips exactly, keeps masking and history. Unreadable in the apps | Rejected |

How the mode is chosen (owner's choice): **a flag on `add`, recorded in the manifest**. After that the
manifest says which kind a variable is, and no other command needs the flag.

The owner accepts two consequences of the Secure Note:

- `update` replaces the note's text and **the previous version is not kept** anywhere. (`rm` still
  sends the item to the trash for 30 days.)
- The text shows unmasked to anyone looking at the item in a Bitwarden app.

## Constraints

- Every constraint of the base design: Bun, no runtime dependencies, the owner's code rules, one-line
  Conventional Commits with no body or attribution, `--nointeraction --response`, the session only in
  `BW_SESSION`, item JSON only on stdin.
- **Size.** Bitwarden stores `notes` as an encrypted string of at most 10,000 characters, which leaves
  room for roughly 7,000 bytes of text. bwenv refuses a whole-file value above a fixed limit, chosen
  safely under that and checked in the smoke test, with a message naming the variable, the file, the
  file's size and the limit. If `bw` still refuses, its message is passed on, as today.
- **Text only.** bwenv refuses a value that is empty, is not valid UTF-8, or contains a NUL byte.
- **Exact content.** The file is written with exactly the vault's text: no trailing newline added
  or removed, line endings untouched. Today's stdin reading drops one trailing newline; for a
  whole-file value it must not.

## How it works

### The manifest

`VariableSpec` gains one optional field, `wholeFile: true`:

```json
{
  "project": "ghost-shift",
  "variables": {
    "FORBIDDEN_TERMS": {
      "file": "~/.config/ghost-shift/forbidden-terms",
      "how": "the terms that must never be committed, one per line",
      "wholeFile": true
    }
  }
}
```

- `wholeFile` defaults to `false`. When it is `false` or absent, nothing changes.
- A whole-file variable must be the **only** variable whose `file` resolves to that path. The
  manifest is refused otherwise, naming both variables.
- `wholeFile` together with `perEnvironment: true` is refused.
- The schema still has no arrays, so the rewritten manifest stays Prettier-stable.
- **A manifest that breaks these rules must not unprotect its files** *(my call)*. The guard reads
  manifests to decide which paths are secret and skips a manifest it cannot parse. So the new rules
  are enforced by the commands, not by the parsing the guard depends on: a broken rule makes `add`,
  `sync` and the rest refuse, while `is-secret` and the hook still treat every declared file as
  secret.

### The vault item

- Same folder (`bwenv/<project>`) and same name (`<project>/<NAME>`) as any variable.
- Type: **Secure Note** (`type: 2`, `secureNote: { type: 0 }`). `notes` holds the file's text and
  nothing else.
- The `how` text and the "Managed by bwenv · project … · file …" line, which a Login item keeps in
  `notes`, go into one custom **text** field named `bwenv`, so the item still explains itself when
  browsed by hand.
- **A kind mismatch is reported, never guessed around** *(builder's call, settled in the design)*.
  If the manifest says whole-file and the item with that name is not a Secure Note:
  - `add`, `update` and `rm`, which act on one variable, stop and say which item, what they found,
    what the manifest expects, and how to fix it (delete the item in Bitwarden, or fix the manifest);
  - `sync` and `list --vault` report it on that variable's row only, as a new outcome, and carry on
    with the other variables, as the base design does for everything that is not a conflict. One
    stray item must not block restoring every other file on a new machine.

  For a `KEY=value` variable nothing changes: an item of another type with its name behaves exactly
  as it does today.

### The local file

- Written whole, through the same temporary-file-and-rename path as today, mode `0600`.
- The same git rule: a file inside a work tree is written only if git ignores it.
- `is-secret` and the Claude Code hook need no change: the file is declared in a manifest and recorded
  in the state, which already make it secret.

### State

Unchanged in shape. The file's entry records `{ "<NAME>": "<sha256 of the whole text>" }`, so the
existing "changed by hand since bwenv wrote it" rule applies as is. The environment recorded is the
manifest's default environment.

### Commands

**`bwenv add <NAME> --whole-file --file <path> [--from-file] [--how <text>]`**

- `--whole-file` is required for a new whole-file variable, together with `--file`.
- For a name already in the manifest, the manifest decides the kind. `--whole-file` on a variable the
  manifest has as `KEY=value` is refused, and so is a whole-file variable without it.
- `--env` with a whole-file variable is refused.
- **The value:** with `--from-file`, the file's whole text. Otherwise stdin, read in full and kept
  exactly, when stdin is not a TTY (`bwenv add X --whole-file --file f < somefile`). On a TTY there is
  no prompt, since a hidden prompt cannot take many lines: bwenv stops and names both ways that work.
- Then the value checks (Constraints), the vault write, the file write and the manifest entry, in the
  base design's order.

**`bwenv update <NAME> [--from-file] [--force]`**: the value is read as in `add`. The note's text is
replaced and the file written. The output says Bitwarden keeps no earlier version of a note.

- **A note changed in Bitwarden is never overwritten by accident** (owner's decision, 2026-12-02).
  The note has no history, and the owner edits it in the Bitwarden app, so an `update` from a stale
  file would lose that edit for good. Before writing, `update` compares the note's current text with
  what bwenv last wrote to this file on this machine (the hash in the state). If they differ, or
  there is no record for the file, it refuses, says the note changed in Bitwarden or was never synced
  here, and names both ways on: `bwenv sync` to take the note's text first, or `--force` to overwrite
  it.
- `--force` is new for `update` and applies only to whole-file variables. On a `KEY=value` variable it
  is refused as wrong usage, as any unknown flag is today, so their behaviour does not change.

**`bwenv sync [--file <path>] [--force]`**: for a whole-file variable, the base design's table with
"value" meaning the file's whole text and "the key is absent" meaning the file does not exist. `--env`
does not apply to whole-file variables; `sync --env x` leaves them out and says so.

**`bwenv rm <NAME> [--yes]`**: deletes the item to the trash, deletes the file, and removes the
manifest entry. On a TTY it asks first, as today.

**`bwenv list [--file <path>] [--vault]`**: a whole-file variable shows `set` when its file exists
and is not empty, `missing` otherwise, with its `how` text. bwenv does not look for undeclared keys in
its file. `--vault` adds `same`, `differs` or `not in vault`, comparing whole texts.

### Messages

As in the base design: what to do next, naming the variable and the file, never the value.

### Testing

- Unit tests: the manifest rules (the field, the one-variable-per-file rule, the `perEnvironment`
  clash), the value checks (empty, NUL, invalid UTF-8, the size limit), exact content (trailing
  newline kept, CRLF kept, backslashes and `#` lines kept).
- Integration tests through the fake `bw`, which learns Secure Notes and custom fields: `add`
  (from a file, from stdin, refused on a TTY), `update` (including the refusal when the note changed
  in Bitwarden or was never synced, and `--force`), `sync` (write, unchanged, conflict, `--force`,
  missing), `rm`, `list` with and without `--vault`, and the kind mismatch both ways.
- **Every existing test passes unchanged.** That is the check that `KEY=value` variables did not
  move.
- The smoke test in the README gains a whole-file round trip against the real vault: a file with a
  backslash, a `#` line and a trailing newline comes back byte for byte, the note reads as plain text
  in the Bitwarden app, and a file just over the limit is refused before `bw` is called.

## First user

Ghost Shift's private list, 373 bytes today, far under the size limit. `add` does not create a
manifest (today it stops when there is none, and that stays), so Ghost Shift first gets a minimal
`bwenv.json` written by hand, `{ "project": "ghost-shift", "variables": {} }`, at its repository's
top. Then the owner runs, in the Ghost Shift checkout:

```bash
bwenv add FORBIDDEN_TERMS --whole-file --file ~/.config/ghost-shift/forbidden-terms --from-file \
  --how "the terms that must never be committed, one per line"
```

which creates the note and adds the variable to that `bwenv.json`. Committing the `bwenv.json` is
Ghost Shift's own change: it holds no value, only the variable's name, path and hint. Ghost Shift's CI keeps its
`FORBIDDEN_TERMS` GitHub secret, which bwenv does not touch: after editing the list, the owner runs
both `bwenv update FORBIDDEN_TERMS --from-file` and `gh secret set FORBIDDEN_TERMS < <the list>`.

## Left to the builder

- Where the new code lives in `src/`, and how commands branch on the variable's kind.
- The exact size limit, under the 10,000-character encrypted bound, confirmed by the smoke test.
- The fake `bw`'s handling of Secure Notes and custom fields.
- Output layout for whole-file variables in `list` and `sync`.

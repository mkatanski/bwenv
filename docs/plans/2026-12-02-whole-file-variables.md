# Whole-file variables Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a bwenv variable hold a whole text file, stored in a Bitwarden Secure Note, without
changing anything for `KEY=value` variables.

**Architecture:** A manifest flag `wholeFile` marks the variable; a new module `src/whole-file.ts`
reads, checks and writes whole-file values; `src/bitwarden.ts` learns Secure Notes; each command
branches on the flag and leaves its `KEY=value` path as it is.

**Tech Stack:** Bun 1.4.4, TypeScript, `bun:test`, the fake `bw` in `test/fake-bw.ts`.

**Spec:** `docs/designs/2026-12-02-bwenv-whole-files.md` (extends `docs/designs/2026-11-02-bwenv.md`).

## Global Constraints

- No runtime dependencies: only Bun and `node:*` built-ins.
- No `any` (use `unknown` and narrow); no `eslint-disable` of any kind; `index.ts` files only
  re-export; comments only where a test or a better name cannot carry the meaning.
- Commits: one Conventional Commits line, no body, no trailer, no attribution of any kind.
- `bun run check` (typecheck, lint, format check, tests) passes after every task.
- **Every existing test passes unchanged.** Do not edit an existing test's assertions; add new tests.
- No command ever prints a value, in full or in part.
- Exit codes: `0` done, `1` needs attention, `2` wrong usage.
- The whole-file size limit is `WHOLE_FILE_MAX_BYTES = 7000` (UTF-8 bytes), under the 10,000-character
  encrypted bound on `notes`; the owner's smoke test confirms it.
- A whole-file item: `type: 2`, `secureNote: { type: 0 }`, `notes` = the file's text and nothing else,
  `fields: [{ name: 'bwenv', value: <description>, type: 0 }]`, `login: null`. The description is
  exactly what a Login item puts in `notes` today: the `how` text, a blank line, then
  `Managed by bwenv · project <project> · file <file>` (or the managed line alone without `how`).
- Never run the real `bw`, and never run `bwenv sync/add/update/rm` or `list --vault` outside the
  tests: agents do not touch the vault. Tests use the fake `bw` only.

## Review Focus

1. **A CRLF file without a trailing newline, restored on a fresh machine** whose `~/.config/<dir>/`
   does not exist: `sync` writes it byte for byte, mode `0600`. Pinned in Task 6.
2. **Multi-byte text at the size limit:** the limit counts UTF-8 bytes, not characters; 3500 × `ż`
   (7000 bytes) passes, 3501 fails. Pinned in Task 3.
3. **`update` on a machine that never synced the file:** no state record, so `update` stops instead
   of overwriting a note it cannot vouch for. Pinned in Task 5.
4. **A whole-file path inside the project that git does not ignore:** `add` refuses before anything
   reaches Bitwarden. Pinned in Task 4.
5. **A `bwenv.json` that breaks the whole-file rules:** `is-secret` still treats its files as secret.
   Pinned in Task 1.

---

### Task 1: The manifest field and its rules

**Files:**
- Modify: `src/manifest.ts` (`VariableSpec`, `VARIABLE_KEYS`, `parseVariable`)
- Modify: `src/variable.ts` (`declaredTarget`)
- Test: `test/manifest.test.ts`, `test/whole-file.test.ts` (new)

**Interfaces:**
- Produces: `VariableSpec.wholeFile?: boolean`; `assertWholeFileRules(loaded: LoadedManifest, home: string): void`
  in `src/manifest.ts`, throwing `BwenvError` with code 2.

- [ ] **Step 1: Write the failing tests** in `test/manifest.test.ts`:
  - `parseManifest accepts wholeFile and refuses a non-boolean`: `{ file: '~/.t', wholeFile: true }`
    parses to a spec with `wholeFile: true`; `wholeFile: 'yes'` throws with `variables.T.wholeFile`
    and `must be true or false.` in the message.
  - `assertWholeFileRules refuses perEnvironment on a whole-file variable`: message contains
    `T holds a whole file, so it cannot be perEnvironment`.
  - `assertWholeFileRules refuses a second variable in a whole-file variable's file`: `T` whole-file
    on `.terms`, `A` on `./.terms`; message contains `T holds .terms whole, but A uses it too`.
  - `assertWholeFileRules accepts a manifest without whole-file variables`: two `KEY=value`
    variables in one file, no throw.

  And in the new `test/whole-file.test.ts` (sandbox and `runCli` from `test/helpers.ts`, `chmodSync(FAKE_BW, 0o755)` in `beforeAll`):
  - `is-secret still protects a whole-file variable's file when bwenv.json breaks the rules`:
    manifest `{ project: 'p', variables: { T: { file: '~/.terms', wholeFile: true, perEnvironment: true } } }`;
    `runCli(sandbox, ['is-secret', join(sandbox.home, '.terms')])` exits `0`.

- [ ] **Step 2: Run them to see them fail**

Run: `bun test test/manifest.test.ts test/whole-file.test.ts`
Expected: FAIL — `wholeFile` is an unknown field, `assertWholeFileRules` is not exported.

- [ ] **Step 3: Implement.** Add `wholeFile` to `VARIABLE_KEYS` and parse it like `perEnvironment`.
  Write `assertWholeFileRules`: for each `wholeFile: true` variable, refuse `perEnvironment: true`, and
  refuse any other variable whose `resolveFile(...)` equals its resolved path (paths compared after
  `resolveFile`). Messages:
  - `<NAME> holds a whole file, so it cannot be perEnvironment. Remove one of the two from <loaded.path>.`
  - `<NAME> holds <file> whole, but <OTHER> uses it too. A whole-file variable needs a file of its own.`

  Keep it out of `parseManifest` and `loadManifest`: the guard parses manifests and must keep
  seeing their files. Call it in `declaredTarget` after `loadManifest`.

- [ ] **Step 4: Run the tests**

Run: `bun run check`
Expected: PASS, every existing test included.

- [ ] **Step 5: Commit**

```bash
git add src/manifest.ts src/variable.ts test/manifest.test.ts test/whole-file.test.ts
git commit -m "feat: declare whole-file variables in bwenv.json"
```

---

### Task 2: Secure Notes in the vault

**Files:**
- Modify: `src/bitwarden.ts` (`VaultItem`, `toVaultItem`, `Vault`)
- Modify: `test/helpers.ts` (new `seedNotes`)
- Test: `test/bitwarden.test.ts`

**Interfaces:**
- Produces:
  - `VaultItem.kind: 'login' | 'note' | 'other'` (type 1, type 2, anything else) and
    `VaultItem.note: string | null` (a Secure Note's `notes`). `VaultItem.value` stays a Login's
    password only, exactly as today.
  - `Vault.createNote(folderId: string, name: string, text: string, description: string): Promise<void>`
  - `Vault.updateNote(item: VaultItem, text: string): Promise<void>`: edits `{ ...item.raw, notes: text }`.
  - `seedNotes(sandbox: Sandbox, project: string, notes: Record<string, string>): void` in
    `test/helpers.ts`, the Secure Note twin of `seedItems`.

- [ ] **Step 1: Write the failing tests** in `test/bitwarden.test.ts`:
  - `items reads a Secure Note's text as note, never as value`: seed `p/T` as a note with
    `'a\nb\n'`; the item has `kind: 'note'`, `note: 'a\nb\n'`, `value: null`. A seeded Login has
    `kind: 'login'`, `note: null`.
  - `createNote stores the text in notes and the description in a bwenv field`: the stored item has
    `type: 2`, `secureNote: { type: 0 }`, `login: null`, `notes` equal to the text,
    `fields: [{ name: 'bwenv', value: <description>, type: 0 }]`.
  - `updateNote replaces only the notes`: name, fields and folder unchanged.

- [ ] **Step 2: Run them to see them fail**

Run: `bun test test/bitwarden.test.ts`
Expected: FAIL — `kind`, `note`, `createNote`, `updateNote`, `seedNotes` do not exist.

- [ ] **Step 3: Implement** the interfaces above. The fake `bw` already stores and lists any item
  JSON; it needs no change.

- [ ] **Step 4: Run the tests**

Run: `bun run check`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/bitwarden.ts test/helpers.ts test/bitwarden.test.ts
git commit -m "feat: read and write secure notes in the vault"
```

---

### Task 3: Whole-file values

**Files:**
- Create: `src/whole-file.ts`
- Test: `test/whole-file.test.ts`

**Interfaces:**
- Consumes: `Target` (`src/variable.ts`), `VaultItem` (Task 2), `recordValues`, `loadState`,
  `saveState`, `hashValue` (`src/state.ts`), `writeSecretFile` (`src/files.ts`), `defaultEnvironment`.
- Produces, all in `src/whole-file.ts`:
  - `WHOLE_FILE_MAX_BYTES = 7000`
  - `wholeFileText(bytes: Uint8Array, name: string, source: string): string`: decodes with
    `new TextDecoder('utf-8', { fatal: true })`, returns the text exactly; throws `BwenvError` code 2:
    - empty: `<NAME>: <source> is empty. Nothing was written.`
    - a NUL byte or invalid UTF-8: `<NAME>: <source> is not UTF-8 text. bwenv keeps only text files whole. Nothing was written.`
    - over the limit: `<NAME>: <source> is <n> bytes; a whole file can be at most 7000. Nothing was written.`
  - `obtainWholeFileValue(ctx: Context, target: Target, command: 'add' | 'update', fromFile: boolean): Promise<string>`:
    with `fromFile`, the bytes of `target.path` (missing file: `BwenvError`
    `<file> does not exist, so --from-file has nothing to send.`, code 1), source `<file>`; else, on a
    TTY, `BwenvError` code 2
    `<NAME> holds a whole file, which cannot be typed at a prompt. Use --from-file, or pipe it in: <cmd> < <file>`
    where `<cmd>` is `bwenv add <NAME> --whole-file` or `bwenv update <NAME>`; else all of stdin as
    bytes, source `stdin`. Always through `wholeFileText`. Nothing is trimmed.
  - `writeWholeFile(target: Target, text: string, statePath: string): void`: `writeSecretFile(target.path, text)`,
    then records `{ [name]: text }` for the file under the manifest's default environment.
  - `mismatchMessage(name: string, item: VaultItem): string`:
    `<item.name> in Bitwarden is a <Login item | different kind of item>, but bwenv.json says <NAME> holds a whole file, which is kept in a Secure Note. Delete the item in Bitwarden, or fix bwenv.json.`
  - `noteText(name: string, item: VaultItem): string`: the note's text (`''` when `note` is null);
    throws `BwenvError(mismatchMessage(...))`, code 1, when `kind !== 'note'`.
  - `assertNoteUnchanged(target: Target, current: string, statePath: string, flags: { force: boolean; fromFile: boolean }): void`:
    returns when `force`, or when the state's hash for `target.name` in `target.path` equals
    `hashValue(current)`; otherwise throws `BwenvError` code 1:
    `<NAME> changed in Bitwarden since bwenv last wrote <file> here, or was never synced here, and Bitwarden keeps no earlier version of a note. Take Bitwarden's first: bwenv sync · Overwrite it: bwenv update <NAME>[ --from-file] --force`

- [ ] **Step 1: Write the failing tests** in `test/whole-file.test.ts` (pure functions, no sandbox):
  - `wholeFileText keeps the text exactly`: `'# a\r\n/\\bx\\b/i\r\nlast'` and `'a\n'` round-trip unchanged.
  - `wholeFileText refuses an empty file, a NUL byte and invalid UTF-8`: `new Uint8Array()`,
    `[0x61, 0x00]`, `[0xff]`; messages contain `is empty` and `is not UTF-8 text`; none contains the input.
  - `wholeFileText counts the limit in bytes`: `'ż'.repeat(3500)` passes, `'ż'.repeat(3501)` throws with `is 7002 bytes`.
  - `obtainWholeFileValue refuses a TTY without --from-file`: a `Context` with `isTTY: true`; rejects
    with code 2 and `cannot be typed at a prompt`.
  - `obtainWholeFileValue keeps stdin's trailing newline`: a `Context` whose `stdin` is
    `Readable.from([Buffer.from('a\n')])`, `isTTY: false`; resolves to `'a\n'`.
  - `assertNoteUnchanged`: passes after `writeWholeFile` of the same text; throws with
    `was never synced here` without a state record; passes with `force`.

- [ ] **Step 2: Run them to see them fail**

Run: `bun test test/whole-file.test.ts`
Expected: FAIL — `src/whole-file.ts` does not exist.

- [ ] **Step 3: Implement `src/whole-file.ts`** as specified in the Interfaces.

- [ ] **Step 4: Run the tests**

Run: `bun run check`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/whole-file.ts test/whole-file.test.ts
git commit -m "feat: read, check and write whole-file values"
```

---

### Task 4: `add --whole-file`

**Files:**
- Modify: `src/args.ts` (`Flags.wholeFile`, `--whole-file` for `add`, `USAGE`)
- Modify: `src/commands/add.ts`
- Test: `test/args.test.ts`, `test/whole-file.test.ts`

**Interfaces:**
- Consumes: Task 1 `assertWholeFileRules`; Task 2 `createNote`, `kind`; Task 3
  `obtainWholeFileValue`, `writeWholeFile`, `mismatchMessage`.
- Produces: `Flags.wholeFile: boolean`. USAGE's add line becomes
  `  bwenv add <NAME> [--file <path>] [--env <name>] [--from-file] [--how <text>] [--whole-file]`.

- [ ] **Step 1: Write the failing tests.** In `test/args.test.ts`: `add accepts --whole-file` (sets
  `flags.wholeFile`), and `--whole-file is wrong usage for sync`. In `test/whole-file.test.ts`,
  `describe('add')`, each with a sandbox whose manifest is `{ project: 'p', variables: {} }` unless said:
  - `add --whole-file --from-file stores the file in a Secure Note and declares it`: file
    `~/.config/x/terms` holds `'# terms\n/\\bacme\\b/i\nacme-widgets\n'`; exit 0; the vault item
    `p/T` has `type: 2` and `notes` equal to that text exactly; `bwenv.json` has
    `T: { file: '~/.config/x/terms', wholeFile: true }`; stdout and stderr do not contain `acme`.
  - `add --whole-file takes stdin exactly`: stdin `'a\nb\n'`, no `--from-file`; `notes` is `'a\nb\n'`
    and the file holds `'a\nb\n'`.
  - `add refuses --whole-file with --env` (code 2, `do not go together`), `add refuses --whole-file
    on a declared KEY=value variable` (code 2, `drop --whole-file`), `add refuses a declared
    whole-file variable without --whole-file` (code 2, `add --whole-file`).
  - `add refuses a whole-file variable in a file another variable uses`: manifest declares `A` in
    `.dev.vars`; `add T --whole-file --file .dev.vars --from-file` exits 2; the vault has no items.
  - `add refuses a whole-file path inside the project that git does not ignore` (Review Focus 4):
    `--file terms.txt` (not in `.gitignore`); exits non-zero; the vault has no items.
  - `add refuses a file that is not text before anything reaches Bitwarden`: the file holds a NUL;
    exit 2; the vault has no items.

- [ ] **Step 2: Run them to see them fail**

Run: `bun test test/args.test.ts test/whole-file.test.ts`
Expected: FAIL — `--whole-file` is an unknown flag.

- [ ] **Step 3: Implement.** In `newSpec`: `--whole-file` with `--env` throws code 2
  `--whole-file and --env do not go together: a whole-file variable has one version.`; otherwise
  `spec.wholeFile = true`. In `declaredSpec`: a declared `KEY=value` variable with the flag throws
  `<NAME> is a KEY=value variable in bwenv.json; drop --whole-file.`; a declared whole-file variable
  without it throws `<NAME> holds a whole file in bwenv.json; add --whole-file.` (both code 2). Run
  `assertWholeFileRules` on the manifest with the new spec in place before opening the vault. For a
  whole-file spec: an existing item with `kind !== 'note'` throws `mismatchMessage`, any other
  existing item keeps today's "already in Bitwarden" message; then `obtainWholeFileValue`,
  `createNote` with today's notes text as the description, `writeWholeFile`, the manifest entry, and
  today's output. The `KEY=value` path does not change.

- [ ] **Step 4: Run the tests**

Run: `bun run check`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/args.ts src/commands/add.ts test/args.test.ts test/whole-file.test.ts
git commit -m "feat: add whole-file variables with add --whole-file"
```

---

### Task 5: `update` and its guard against stale files

**Files:**
- Modify: `src/args.ts` (`--force` for `update`, `USAGE`)
- Modify: `src/commands/update.ts`
- Test: `test/args.test.ts`, `test/whole-file.test.ts`

**Interfaces:**
- Consumes: Task 2 `updateNote`; Task 3 `obtainWholeFileValue`, `writeWholeFile`, `noteText`,
  `assertNoteUnchanged`.
- Produces: USAGE's update line becomes `  bwenv update <NAME> [--env <name>] [--from-file] [--force]`.

- [ ] **Step 1: Write the failing tests.** In `test/args.test.ts`: `update accepts --force`. In
  `test/whole-file.test.ts`, `describe('update')`, with `T: { file: '~/.config/x/terms', wholeFile: true }`
  and the note seeded with `seedNotes`:
  - `update --from-file replaces the note after a sync`: `sync`, edit the file, `update T --from-file`
    exits 0; `notes` equals the edited file; stdout contains `keeps no earlier version of a note`.
  - `update stops when the note changed in Bitwarden since the last sync`: `sync`, then change the
    item's `notes` through `writeVault`, then `update T --from-file` exits 1, stdout+stderr contain
    `changed in Bitwarden`, `notes` keeps the Bitwarden edit; `update T --from-file --force` exits 0
    and replaces it.
  - `update stops on a machine that never synced the file` (Review Focus 3): no `sync` first; the file
    exists; `update T --from-file` exits 1 with `was never synced here`; `notes` unchanged.
  - `update --force on a KEY=value variable is wrong usage`: exit 2, `applies only to whole-file
    variables`, the Login's password unchanged.
  - `update stops when the item is a Login`: `p/T` seeded as a Login; exit 1; message contains `p/T`
    and `Secure Note`.

- [ ] **Step 2: Run them to see them fail**

Run: `bun test test/args.test.ts test/whole-file.test.ts`
Expected: FAIL — `--force` is an unknown flag for `update`.

- [ ] **Step 3: Implement.** `--force` on a `KEY=value` variable throws code 2
  `--force applies only to whole-file variables.` before the vault opens. For a whole-file variable:
  no item → `<NAME> is not in Bitwarden yet. Use: bwenv add <NAME> --whole-file`; then `noteText`,
  `assertNoteUnchanged`, `obtainWholeFileValue(ctx, target, 'update', fromFile)`, `updateNote`,
  `writeWholeFile`, and the output
  `Updated <NAME> in Bitwarden (<folder>) and in <file>. Bitwarden keeps no earlier version of a note.`
  The `KEY=value` path does not change.

- [ ] **Step 4: Run the tests**

Run: `bun run check`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/args.ts src/commands/update.ts test/args.test.ts test/whole-file.test.ts
git commit -m "feat: update whole-file variables and refuse to overwrite a changed note"
```

---

### Task 6: `sync` for whole files

**Files:**
- Modify: `src/commands/sync.ts`
- Test: `test/whole-file.test.ts`

**Interfaces:**
- Consumes: Task 1 `assertWholeFileRules`; Task 2 `kind`, `note`; Task 3 `mismatchMessage`;
  `decideSync` (`src/sync-plan.ts`).

- [ ] **Step 1: Write the failing tests** in `test/whole-file.test.ts`, `describe('sync')`:
  - `sync restores a whole file byte for byte on a fresh machine` (Review Focus 1): note
    `'# a\r\nb'`; `~/.config/x/` does not exist; exit 0; the file's bytes equal `'# a\r\nb'`; its
    mode is `0o600`; stdout contains `T  written` and not `# a`.
  - `a second sync is unchanged`: stdout contains `T  unchanged`, exit 0.
  - `sync leaves a hand-edited whole file alone, and --force takes Bitwarden's`: after a sync,
    edit the file; `sync` exits 1, stdout contains `conflict`, the file keeps the edit;
    `sync --force` exits 0 and restores the note's text.
  - `sync reports a missing note`: no item; exit 1; stdout contains `bwenv add T --whole-file --from-file`.
  - `sync reports a Login item where a note belongs on that row only`: manifest also declares
    `A: { file: '.dev.vars' }`; `p/A` and `p/T` both seeded as Logins; exit 1; `.dev.vars` is
    `A=<value>\n`; stdout's `T` row contains `Secure Note`.
  - `sync --env staging leaves whole-file variables out and says so`: with
    `defaultEnvironment: 'local'`; the file is not written; stdout contains `one version`.
  - `a KEY=value variable whose item is a Secure Note reads as missing, as before`: `A` in
    `.dev.vars`, `p/A` seeded as a note; stdout contains `A  not in Bitwarden`.

- [ ] **Step 2: Run them to see them fail**

Run: `bun test test/whole-file.test.ts`
Expected: FAIL — sync treats the whole file as `KEY=value` lines.

- [ ] **Step 3: Implement.** Call `assertWholeFileRules(loaded, ctx.home)` after `loadManifest`. A
  group whose variable is whole-file (it is the group's only variable) goes through a new
  `syncWholeFileGroup(group: FileGroup, run: SyncRun): GroupResult`:
  - header `<file> (whole file)`;
  - when `run.env !== run.defaultEnv`: the row `skipped — a whole-file variable has one version; sync it without --env`, no attention, nothing written;
  - an item with `kind !== 'note'`: the row is `mismatchMessage(...)`, attention;
  - otherwise `decideSync` with `local` = the file's text (`null` when missing or empty), `vault` =
    the note, the recorded hash, `--force`;
  - rows: `written`, `unchanged`,
    `conflict — changed by hand since the last sync. Keep yours: bwenv update <NAME> --from-file · Take Bitwarden's: bwenv sync --force`,
    and `not in Bitwarden[ — <how>]. Then: bwenv add <NAME> --whole-file --from-file`;
  - a write is `writeSecretFile(path, note)`; what landed is recorded under the default environment.

  `KEY=value` groups go through `syncGroup` exactly as today.

- [ ] **Step 4: Run the tests**

Run: `bun run check`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/commands/sync.ts test/whole-file.test.ts
git commit -m "feat: sync whole-file variables from their secure notes"
```

---

### Task 7: `list`, `rm` and the docs

**Files:**
- Modify: `src/commands/list.ts`, `src/commands/rm.ts`
- Modify: `README.md`, `docs/designs/2026-11-02-bwenv.md` (the non-goal line only)
- Test: `test/whole-file.test.ts`

**Interfaces:**
- Consumes: Task 1 `assertWholeFileRules`; Task 2 `kind`, `note`; Task 3 `mismatchMessage`.

- [ ] **Step 1: Write the failing tests** in `test/whole-file.test.ts`:
  - `describe('list')`: `list shows a whole file as set or missing, never its text`: before a sync,
    the row is `T  missing — <how>`; after, `T  set`; stdout never contains the text; the header is
    `~/.config/x/terms  (whole file)`; a file holding `A=1` is not reported as an undeclared key.
  - `list --vault compares whole texts`: `same` after a sync, `differs` after a hand edit,
    `not in vault` without an item, `not a Secure Note in vault` for a Login item.
  - `describe('rm')`: `rm deletes the note to the trash, the file and the manifest entry`: after a
    sync, `rm T --yes` exits 0; the item has a `deletedDate`; the file is gone; `bwenv.json` has no `T`;
    stdout contains `trash for 30 days`.
  - `rm stops when the item is a Login`: exit 1, the item not deleted, the file still there.

- [ ] **Step 2: Run them to see them fail**

Run: `bun test test/whole-file.test.ts`
Expected: FAIL — list parses the file as `KEY=value` lines; rm removes a line instead of the file.

- [ ] **Step 3: Implement.** Both commands call `assertWholeFileRules(loaded, ctx.home)` after
  `loadManifest`.
  - `list`: a whole-file group gets the header `<file>  (whole file)`, the row `set` when the file
    exists and is not empty (else `missing[ — <how>]`), no undeclared-key rows, and with `--vault`:
    `not in vault`, `not a Secure Note in vault`, `in vault` (no local file), `same` or `differs`.
  - `rm`: for a whole-file variable, an item named `itemName(project, name, null)` with
    `kind !== 'note'` throws `mismatchMessage` before anything is deleted; otherwise the item goes to
    the trash as today, then `assertIgnoredIfInRepo(path)`, the file is removed
    (`rmSync(path, { force: true })`), its state forgotten and its manifest entry dropped.
  - `README.md`: a "Whole files" section (the flag, the Secure Note, the 7000-byte limit, no history,
    `update --force`), the two new USAGE lines in the commands table, and smoke-test lines: a file with
    a backslash, a `#` line and a trailing newline comes back byte for byte after `sync`, the note reads
    as plain text in the Bitwarden app, and a 7001-byte file is refused before `bw` runs.
  - The base design's non-goal "Formats other than `KEY=value` lines…" gains: `Whole text files are
    the exception: see 2026-12-02-bwenv-whole-files.md.`

- [ ] **Step 4: Run the tests**

Run: `bun run check`
Expected: PASS, with every test that existed before this plan unchanged.

- [ ] **Step 5: Commit**

```bash
git add src/commands/list.ts src/commands/rm.ts README.md docs/designs/2026-11-02-bwenv.md test/whole-file.test.ts
git commit -m "feat: list and remove whole-file variables, and document them"
```

---

After this plan, two steps belong to the owner, because they touch the real vault: the README's
smoke test, and the first whole-file variable in Ghost Shift (design, "First user").

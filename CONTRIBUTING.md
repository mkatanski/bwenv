# Contributing to bwenv

Thanks for wanting to help. bwenv handles secrets, so the bar for a change is simple: it must never
print, log or leak a value, and it must never write a file git would commit.

- **A bug or an idea:** open an [issue](https://github.com/mkatanski/bwenv/issues/new/choose).
- **A security problem:** report it privately, see [SECURITY.md](SECURITY.md).
- **A bigger change:** open an issue first, so we can agree on the shape before you write it.

## Setup

You need [Bun](https://bun.sh). The Bitwarden CLI is only needed for the manual smoke test below.

```bash
git clone https://github.com/mkatanski/bwenv.git
cd bwenv
bun install
bun link        # puts `bwenv` in ~/.bun/bin, pointing at this checkout
```

## Checks

```bash
bun run check   # typecheck, lint, format check, tests
```

Pull requests run the same command in CI. `bun run format` fixes formatting.

The lint setup is strict on purpose: `typescript-eslint`'s strict type-checked rules, no `any`, and
inline `eslint-disable` comments are switched off. When a rule complains, change the types or the
code rather than the rule.

## Tests

Tests run the real CLI against a fake `bw` (`test/fake-bw.ts`, selected with `BWENV_BW`), inside a
throwaway sandbox with its own home, state directory and git repository (`test/helpers.ts`). They
never touch a real vault. A new behavior gets a test that drives the CLI the same way.

## The manual smoke test

Three things only the real vault can prove: the `bw` response shapes, the unlock prompt, and
password history on `update`. Check them by hand after changing `src/bitwarden.ts`:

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

## Designs and plans

A new feature starts as a short design in `docs/designs/` (why, goals, non-goals, the approaches
considered), then an implementation plan in `docs/plans/`. Read the existing ones to see the shape.
A small fix needs neither.

## Commits

Commit messages start with a prefix and say what changed in plain words:

- `feat:` a new behavior, `fix:` a bug fix, `docs:` documentation, `chore:` tooling and project
  files, `ci:` the workflow.
- Example: `fix: refuse --from-file when the file holds another environment`.

## Graphics and the demo

The images in the README live in `.github/assets/`:

- `python3 .github/assets/build.py [name…]` writes `header`, `how-it-works`, `mark` and
  `social-preview` as SVG files and renders each to the 2× PNG the README shows. It needs Python 3
  and Google Chrome (set `CHROME` if it is not in the usual macOS place). The pixel art, the colors
  and the layout are all in that script; edit it, not the SVG files.
- The SVG files embed the [Departure Mono](https://github.com/rektdeckard/departure-mono) font
  (SIL Open Font License, see `.github/assets/fonts/LICENSE`), so they render the same everywhere.
- `demo.gif` is recorded with [VHS](https://github.com/charmbracelet/vhs) from
  `.github/assets/demo/demo.tape`, against the fake `bw` in a sandbox under `/tmp/bwenv-demo` that
  `.github/assets/demo/setup.sh` builds: run `vhs .github/assets/demo/demo.tape` from the
  repository root.

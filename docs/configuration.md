# Configuration: `bwenv.json`

Each project commits a `bwenv.json` next to its code. It says which variables the project needs,
which file each one goes in and how to get a new value. It never holds a value.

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

## Fields

- `project`: the name the vault items are grouped under, see [The vault](vault.md).
- `defaultEnvironment`: the environment `--env` falls back to (`local` if unset).
- `variables`: one entry per variable, keyed by its name.
  - `file`: `~/…` for a file in the home directory, shared by every checkout, or a path relative to
    `bwenv.json`, which belongs to that checkout. Absolute paths, and paths that leave the project
    or the home directory, are refused.
  - `perEnvironment`: the value differs between environments. `--env` picks the environment, and
    the default is `defaultEnvironment` (`local` if unset).
  - `how`: shown whenever the value is missing.
  - `wholeFile`: the variable holds a whole file, see [Whole files](#whole-files).

**A project file must be ignored by the repository's own `.gitignore`.** An ignore in
`~/.gitignore_global` does not count, because another clone would not have it. bwenv refuses to
write a file git would commit.

`bwenv add NAME --file …` adds a new variable to `bwenv.json` for you, and `bwenv rm NAME` removes
it, so the file rarely needs editing by hand.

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
  last wrote the file on this machine, or when it never synced the file here: run `bwenv sync`
  first, or `bwenv update NAME --force` to overwrite the note.
- `rm` sends the note to the trash and deletes the file.

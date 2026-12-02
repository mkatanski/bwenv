# The vault

bwenv keeps every value in your own Bitwarden vault and talks to it through the Bitwarden CLI
(`bw`). Install it and log in once with `bw login`.

## Layout

- Folder `bwenv/<project>`.
- One Login item per variable: `<project>/<NAME>`, or `<project>/<env>/<NAME>` for a
  `perEnvironment` variable. The username is the variable name and the password is the value.
- A [whole-file variable](configuration.md#whole-files) is a Secure Note with the same name instead.
- `bwenv update` replaces the password, so the old value stays in the item's password history.
- `bwenv rm` sends items to the Bitwarden trash, where they stay for 30 days.

## Unlocking

- bwenv runs `bw sync` before reading.
- When `BW_SESSION` is not set, bwenv asks for the master password itself and keeps the session only
  for that run. To be asked once per shell instead, run `export BW_SESSION=$(bw unlock --raw)`.

## State

State (`~/.local/state/bwenv/state.json`, or `$XDG_STATE_HOME/bwenv/state.json` when that is
set) records a hash of each value bwenv wrote, never the value, plus the environment each file
holds. That is how `bwenv sync` tells a value you changed by hand (a **conflict**, left alone) from
one it can safely replace.

# Security policy

bwenv handles secrets, so a security report gets priority over everything else.

## Reporting a vulnerability

Report it privately through
[GitHub's advisory form](https://github.com/mkatanski/bwenv/security/advisories/new).
Please do not open a public issue, and never include a real secret value in a report: a made-up
value shows the problem just as well.

bwenv is maintained in spare time, but a security report always goes first. Once a fix is ready,
the advisory is published with credit to you, unless you would rather stay anonymous.

## Supported versions

bwenv has no releases yet. Only the latest commit on `main` is supported; update your checkout
before reporting.

## What counts

In scope, among others:

- bwenv printing, logging or otherwise leaking a value: in its output, in an error, in the state
  file, in shell history or in a process listing.
- bwenv writing a secret file somewhere git would commit it.
- A vault command (`sync`, `add`, `update`, `rm`, `list --vault`) running when `CLAUDECODE=1` is
  set.
- A file bwenv writes being readable by other users, or being left half-written.

A way to get past the Claude Code hook (`bwenv hook claude`) is worth reporting too, but keep in
mind that the hook is documented as a guardrail against accidents, not a lock: an agent that sets
out to read a file has other ways to do it. See [docs/agent-guard.md](docs/agent-guard.md).

Out of scope: weaknesses in Bitwarden or its CLI (`bw`) themselves. Report those to
[Bitwarden](https://bitwarden.com/help/security/).

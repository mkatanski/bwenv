# Records .github/assets/demo.gif, from the repository root:
#
#   vhs .github/assets/demo/demo.tape
#
# It runs against the fake Bitwarden CLI from the tests, in a sandbox under /tmp/bwenv-demo that
# setup.sh builds with made-up values. Nothing here touches a real vault.

Output .github/assets/demo.gif

Require bun
Require git

Set Shell "bash"
Set FontFamily "JetBrains Mono, JetBrainsMono Nerd Font Mono, Menlo, monospace"
Set FontSize 18
Set LineHeight 1.3
Set Width 1200
Set Height 600
Set Padding 32
Set Framerate 24
Set LoopOffset 20%
Set TypingSpeed 40ms
Set WindowBar Colorful
Set BorderRadius 10
Set Margin 0
Set WaitPattern /^\$$/
Set Theme { "name": "bwenv", "background": "#10161d", "foreground": "#e6edf3", "cursor": "#4ade80", "selection": "#283039", "black": "#0d1117", "red": "#ff6b4a", "green": "#4ade80", "yellow": "#facc15", "blue": "#60a5fa", "magenta": "#c084fc", "cyan": "#22d3ee", "white": "#e6edf3", "brightBlack": "#7d8590", "brightRed": "#ff8a70", "brightGreen": "#86efac", "brightYellow": "#fde047", "brightBlue": "#93c5fd", "brightMagenta": "#d8b4fe", "brightCyan": "#67e8f9", "brightWhite": "#ffffff" }

Hide
Type `eval "$(.github/assets/demo/setup.sh)"`
Enter
Wait
Type "clear"
Enter
Wait
Show

Sleep 500ms
Type "# a fresh clone: bwenv.json is here, the secret files are not"
Enter
Sleep 400ms
Type "bwenv list"
Enter
Wait
Sleep 3s

Hide
Type "clear"
Enter
Wait
Show
Type "bwenv sync    # vault -> files"
Enter
Wait
Sleep 3s

Hide
Type "clear"
Enter
Wait
Show
Type "bwenv list --vault"
Enter
Wait
Sleep 2.5s

Hide
Type "clear"
Enter
Wait
Show
Type "# edit a value by hand"
Enter
Sleep 300ms
Type "perl -pi -e 's/^STRIPE_KEY=.*/STRIPE_KEY=sk_test_mine/' .env"
Enter
Wait
Type "bwenv sync    # your edit is a conflict, never overwritten"
Enter
Wait
Sleep 3.5s

Type "bwenv is-secret .env    # what the Claude Code hook asks"
Enter
Wait
Sleep 3s

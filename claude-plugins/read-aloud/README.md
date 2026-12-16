# read-aloud

The Claude Code half of Herdr's [read-aloud](../../read-aloud/) plugin. At the end of each answered turn it saves Claude's final reply where the Herdr mod looks for it, so the speaker button in the tab bar can have it read out.

It writes `<Herdr's app folder>/read-aloud/replies/<terminal>.json`:

```json
{ "terminal": "t6q", "text": "<the final answer, as Markdown>", "at": 1796827488176, "turn": "<turn id>" }
```

- `<terminal>` is the herdr-core terminal Claude runs in, from `HC_TERMINAL_ID`, which herdr-core sets in every terminal it runs.
- Herdr's app folder is `$HERDR_APP_HOME`, else `~/.config/herdr-app` (`%USERPROFILE%\.config\herdr-app` on Windows).
- The file is replaced each turn, and removed when the session ends (exit, `/clear`, resume). A session only removes a reply it wrote itself.

It does nothing:

- outside a herdr-core terminal (no `HC_TERMINAL_ID`);
- in runs nobody watches: `claude -p` and SDK runs. A `claude -p` started from a session's shell inherits that terminal's id, and would otherwise replace the session's reply;
- for subagents, interrupted turns, refusals, errors and empty answers.

## Installing

Load the folder in every session by naming it in `CLAUDE_CODE_PLUGIN_DIRS`, in the `env` block of your user `settings.json`. Separate several folders with `;` on Windows, `:` elsewhere:

```json
{ "env": { "CLAUDE_CODE_PLUGIN_DIRS": "C:/path/to/herdr-plugins/claude-plugins/inline-images;C:/path/to/herdr-plugins/claude-plugins/read-aloud" } }
```

Or for one session: `claude --plugin-dir <path to this folder>`. Sessions already running pick it up when restarted.

For agents on another machine (a Herdr space on a remote machine), load it in that machine's Claude Code too. The reply is saved there, and the Herdr mod reads it from there.

Check it with `claude plugin validate <folder>` and `claude plugin test <folder>`.

## What it does on your machine

It writes one small JSON file per terminal under Herdr's app folder, and removes it when the session ends. It runs no programs and makes no network calls.

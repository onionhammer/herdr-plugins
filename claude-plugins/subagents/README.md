# subagents

A Claude Code mod that lists each subagent Claude starts under its Claude Code agent in Herdr's agents list, with tree lines, like the sub-agents Herdr already shows for terminals an agent starts with `hc run`. Click one to peek at what it is doing: its task, each tool call with a line of its result, and what it writes. The row shows the subagent's status and goes away when its run ends.

Claude Code's subagents (the Agent tool: Explore, Plan, general-purpose, a plugin's agents) run inside the `claude` process, so Herdr can't see them. This mod gives each one a small terminal of its own, which is what Herdr lists.

## How it works

- When a subagent starts, the mod runs `hc run --bg --no-notify --rm --parent $HC_TERMINAL_ID … -- tail -f <log>` (on Windows, a short Windows PowerShell script that does what `tail -f` does). herdr-core records Claude's terminal as the new terminal's parent, and Herdr draws it under that agent. A subagent's own subagents go under its terminal.
- The terminal is named after the task's description (`find-the-auth-code`), its title is `Explore: Find the auth code`, and it reports `working` to Herdr (OSC 7501), or `idle` for a teammate between turns.
- The mod writes the subagent's conversation to the log as Claude Code keeps it (the `session.append` event), so the terminal shows it live.
- When the run ends (`agent.report`), the mod ends the terminal and deletes the log. Every 4 seconds it also checks the session's agents and ends the terminals of subagents that were stopped. A `/clear` ends them all, and so does Claude exiting: they are its terminal's children.

It does nothing unless Claude Code runs in a herdr-core terminal (`$HC_TERMINAL_ID` set) with `hc` on the PATH. It works on whichever machine Claude runs on, remote ones included, since the terminal is started by that machine's `hc`.

## Installing

Load the folder in every session by naming it in `CLAUDE_CODE_PLUGIN_DIRS`, in the `env` block of your user `settings.json`. Separate several folders with `:` (`;` on Windows):

```json
{ "env": { "CLAUDE_CODE_PLUGIN_DIRS": "/path/to/herdr-plugins/claude-plugins/inline-images:/path/to/herdr-plugins/claude-plugins/subagents" } }
```

Or for one session: `claude --plugin-dir <path to this folder>`.

Check it with `claude plugin validate <folder>` and `claude plugin test <folder>`.

## What it does on your machine

- Runs `hc`: `hc run` to start a subagent's terminal, `hc kill` to end it, and `hc ls` / `hc get` when the mod reloads, to find the terminals it started before (they carry the labels `claude.subagent` and `claude.session`).
- Each terminal runs `tail -f` on a log in the mod's data folder (`<Claude config>/plugins/data/subagents…/logs/<agent id>.log`). The mod writes the log through `sh -c 'exec cat >> <log>'`, one per running subagent, and deletes it when the subagent's terminal ends.
- On Windows both are Windows PowerShell (`powershell.exe -NoProfile -NonInteractive -EncodedCommand …`), which every Windows has: in the terminal, a script that prints the log and then what is added to it; in the mod, one that appends what it is sent. The scripts are in [hooks/programs.ts](hooks/programs.ts). That is two PowerShell processes per running subagent, about 60 MB each.
- Model text and tool output are stripped of escape codes and other control characters before they reach the terminal, so a file or web page a subagent reads can't set your clipboard, the title or the status.
- The terminals pass no notes to Claude (`--no-notify`), so Claude never sees them.
- It makes no network calls.

## Limits

- A workflow's agents (the Workflow tool) are left out: nothing tells the mod when each one ends.
- A terminal shows what the subagent did since its terminal started. Thinking is left out, and so are reminders and attachments.
- Herdr can't show a subagent as needing you: a permission prompt shows on Claude's own row.

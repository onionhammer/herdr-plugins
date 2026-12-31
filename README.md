# herdr-plugins

Mods for [Herdr](https://herdr.dev). Each folder holds one plugin, laid out like `~/.config/herdr-app`: its `mods/<name>/` folders, plus a `RECIPE.md` that describes it well enough to rebuild from scratch.

| Plugin | What it does |
|---|---|
| [branch-picker](branch-picker/) | Switch, create and check out git branches from a popup (VS Code's "Checkout to…"), with a status-bar branch button and a dialog that cleans up merged branches. |
| [quick-terminal](quick-terminal/) | Ctrl+` opens a terminal under the shown tab (VS Code's terminal panel), one per space. Ctrl+` again hides it and leaves it running. |
| [terminal-switcher](terminal-switcher/) | Ctrl+Tab shows every terminal as a tile with its latest screen, most recently used first (Alt+Tab for terminals). With a space group shown, only that group's. Let go of Ctrl to go there. |
| [scratch-pad](scratch-pad/) | A page of notes for each space, in a Notes panel beside Files and Changes. Opened from the tab bar or with Ctrl+Shift+S, saved as you type to a markdown file. |
| [drag-split](drag-split/) | Drag a tab down onto the panes to split it into the shown tab, or drag a pane's header up onto the tab bar to give it a tab of its own. The terminals keep running through the move. |
| [space-groups](space-groups/) | Name groups of spaces (Personal, Work 1, Work 2) and show one group at a time: pills above the spaces list filter the spaces and agents lists (and the terminal switcher), new spaces join the shown group, and a dot says another group needs you. |
| [recent-spaces](recent-spaces/) | Ctrl+R lists the spaces you've closed, most recently used first, and reopens one with a terminal in its folder, on its machine, with its name back (VS Code's "Open Recent"). Type to filter. Ctrl+R again moves down, and letting go of Ctrl opens it. |
| [agents-overview](agents-overview/) | Cmd+A (Ctrl+A on Linux and Windows), or a grid button beside the agents list's Sort, swaps the main area for live terminal tiles of every agent that's working, needs you or has finished, each as large as the grid allows, zoomed out when several are side by side so each still shows about a pane's worth. No dialog: the tiles keep running and the sidebar stays usable. Each tile's title says which machine its agent runs on. Click a tile to go there (as with Ctrl+Tab); Cmd+A, the button or Esc goes back. |
| [read-aloud](read-aloud/) | A speaker toggle in the tab bar reads every Claude Code pane's replies aloud as they finish (the focused pane's last one right away; a pane in the background waits until you look at it) through your own speech server (Kokoro behind llama-swap, or any OpenAI-style `/v1/audio/speech`), with Markdown and code cleaned up for speech: paths are said as file names and hashes dropped, and an optional local model (Qwen on llama-swap) rewrites the reply for listening first, or sums a long one up in a few spoken sentences (`summarize`). Replies from several panes take turns, and a skip button skips the one being read. Click the speaker again to stop; the palette has the same switch. Needs the [read-aloud](claude-plugins/read-aloud/) Claude Code plugin, which saves the reply. |
| [tabard](tabard/) | Adds [tabard](https://github.com/wivuu/wivuu.tabard), the Claude Code profile switcher, to the + menu as its first agent. ⌘⇧T opens the menu from the keyboard, and 1 starts Tabard. A tab starts Claude Code with the folder's last profile, or tabard's picker in a new folder. |

### Claude Code plugins

[claude-plugins/](claude-plugins/) holds mods for Claude Code itself, each with a README that says how to load it.

| Plugin | What it does |
|---|---|
| [inline-images](claude-plugins/inline-images/) | Draws the images Claude reads (PNG, JPEG, GIF, WebP, MCP screenshots) inline in the transcript, under the tool call, in Ghostty and other kitty-protocol terminals, Herdr included. |
| [subagents](claude-plugins/subagents/) | Lists each subagent Claude starts under its agent in Herdr's agents list, as a terminal that shows its task, tool calls and replies live. Click one to peek; it goes away when the subagent's run ends. |
| [agent-summary](agent-summary/) | What each agent is working on ("#123 - Increasing font size") in the tab bar, pane headers, agents list and agents overview. Part of those plugins' mods, plus an edit to the tab bar. |
| [read-aloud](claude-plugins/read-aloud/) | Saves Claude's final reply of each turn for the herdr-core terminal it runs in, so Herdr's [read-aloud](read-aloud/) mod can speak it. |

## Installing

Ask the agent in Herdr: "add https://github.com/onionhammer/herdr-plugins/tree/main/branch-picker". It follows Herdr's own steps for adding a mod.

To install by hand:

1. Copy each folder under `<plugin>/mods/` into `~/.config/herdr-app/mods/`. Rename it if the name is taken.
2. Run `herdr-app check ~/.config/herdr-app/mods/<name>` for each one.
3. Open the plugin the way its `RECIPE.md` describes under **Built from**.

**tabard** also has a `programs.json` to merge into `~/.config/herdr-app/programs.json`, and a `program-icons/` folder to copy into `~/.config/herdr-app/`.

What these mods do on your machine:

- **branch-picker** runs `git`. It reads refs, runs `git switch` and `git stash`, and makes no network calls of its own.
- **branch-cleanup** runs `git fetch --all --prune`, which reaches your remotes. It runs `git branch -D` only on the branches you tick.
- **branch-status** runs `git rev-parse` and watches the repo's `.git` folder.
- **quick-terminal** starts shells with `hc run`, on another machine for a remote space. It rewrites the stack in the shown layout's file to show them. It ends a quick terminal when you close it or close its space. It needs nodes added to your own layout and a key in `keys.json`, as its `RECIPE.md` shows.
- **terminal-switcher** runs `hc read` on each terminal while its card is open, to show the previews. It needs a float added to your layout and two keys in `keys.json`, as its `RECIPE.md` shows. Those keys replace Herdr's Ctrl+Tab / Ctrl+Shift+Tab tab switching. It reads space-groups' shared state, if there is any, to list only the shown group.
- **scratch-pad** reads and writes its notes in `~/.config/herdr-app/scratch-pad/`, one markdown file per space, and watches that folder. It runs no programs and makes no network calls. It needs a block and a float added to your layout, a key in `keys.json`, and two lines changed in a clone of Herdr's tab bar for the button, as its `RECIPE.md` shows.
- **drag-split** moves terminals between panes and tabs with Herdr's own commands (`terminal.park`, `terminal.keep`, `pane.swap`, `tab.move`). It runs no programs, reads no files and makes no network calls. **drag-split-header** is a clone of Herdr's pane header that starts the drags. Both need changes to your layout, plus some lines added to a clone of Herdr's tab bar, as its `RECIPE.md` shows.
- **space-groups** keeps its groups in Herdr's shared state (`shared.json`). It runs no programs, reads no files and makes no network calls. **space-groups-spaces** and **space-groups-agents** are clones of Herdr's own spaces and agents lists with a filter added, so they run what those lists run: `git` reads of each space's refs, `hc machine ls`, and `hc machine rm` / `add` when you click Connect on a rebuilt machine. They need a block added to your layout, the spaces and agents blocks pointed at the clones, and two keys in `keys.json`, as its `RECIPE.md` shows.
- **recent-spaces** keeps the spaces you close in its own `localStorage`, and reads Herdr's `view.json` for the ones closed before it was installed. Before opening a space it checks the folder is still there: a file read on this computer, or `test -d` run on the space's machine. It makes no network calls. It needs a float added to your layout and a key in `keys.json`, as its `RECIPE.md` shows. That key, Ctrl+R, no longer reaches shells' reverse history search.
- **agents-overview** edits the shown layout's file to put the agents' terminals in its grid and, while they're zoomed out, to make the layout's text size smaller (put back when it closes), and reads `space-groups`' shared state, if there is any, to list only the shown group. It runs no programs and makes no network calls. It needs a stack and a float added to your layout, a key in `keys.json`, and a few lines in clones of Herdr's agents list, for the button, and spaces list, so a click on a space closes it (already in **space-groups-agents** and **space-groups-spaces**), as its `RECIPE.md` shows. That key, Cmd+A, no longer selects a terminal's text (Herdr's select-all on macOS). On Linux and Windows it's Ctrl+A, which no longer reaches shells' "start of line" or a tmux/screen prefix.
- **tabard** is a `programs.json` entry, an icon, and **tabard-menu**, a clone of Herdr's + menu that lists Tabard first. The menu checks which agents are installed on the space's machine, as Herdr's does. It runs `tabard` (and so `claude`) only when you pick it. It needs one line changed in a clone of Herdr's tab bar so the + button opens it, and a key in `keys.json` (⌘⇧T) to open it, as its `RECIPE.md` shows.
- **read-aloud** sends Claude's last reply to the speech server named in `~/.config/herdr-app/read-aloud/config.json` (a network call to that server, with its key if you set one), using `curl`. With `rewrite` set, it first sends the reply's text to that chat model, on the same server unless you name another, to be rewritten for listening (or, with `summarize`, summed up). It then plays the audio with the system's player: `powershell.exe` (Windows' own SoundPlayer), `afplay`, or one of `pw-play`, `paplay`, `aplay`, `ffplay`. It kills the player to stop. It reads the replies the Claude Code plugin saves under `~/.config/herdr-app/read-aloud/replies/`, by running `cat` on the agent's machine for a remote space, and keeps the audio in `~/.config/herdr-app/read-aloud/audio/` while it plays. The speaker button is some lines added to a clone of Herdr's tab bar. It needs a float added to your layout, as its `RECIPE.md` shows. The Claude Code plugin **read-aloud** writes one JSON file per terminal there and removes it when the session ends.
- **agent-summary** reads the titles, git branches and status messages Herdr already has. It runs no programs, reads no files and makes no network calls. It needs some lines changed in a clone of Herdr's tab bar, as its `RECIPE.md` shows.

## New features
Start with

> Read ~/.config/herdr-app/AGENTS.md

# Read aloud

Hear Claude's last reply instead of reading it. A speaker button sits in the header of each Claude Code pane. Click it and Claude's last answer is read out by a speech server you run yourself (Kokoro behind llama-swap, or any OpenAI-style `/v1/audio/speech` server). Click it again to stop. Markdown is cleaned up first, so the voice doesn't say "asterisk", read URLs letter by letter or recite code. The voice starts within about a second, even for long replies. The palette turns the whole feature on and off.

It comes in two halves: this Herdr mod, which has the button and the voice, and a small Claude Code plugin, [claude-plugins/read-aloud](../claude-plugins/read-aloud/), which saves Claude's final reply for the Herdr terminal it runs in. Herdr can't read a reply off the screen reliably, so the plugin hands it over.

## What you see

- **The speaker.** A 14 px speaker icon (`mods/read-aloud/speaker.svg`) in the pane header of every Claude Code pane, after the status dot and before the split / zoom / close buttons. It's always there, not only on hover, while the agent is idle or done. It's hidden while the agent is working or needs you, since its reply isn't finished. It's `dim`, turns `foreground` with a `hover` background under the pointer, and its tooltip says "Read Claude's last reply aloud".
- **While the reply loads** (the reply file is read and the first piece is made), the speaker becomes Herdr's 14 px spinner (`mods/workspace-chrome/spinner.svg`), spinning once every 900 ms, in `accent`.
- **While it speaks**, it's a 14 px rounded stop square (`mods/read-aloud/stop.svg`) in `accent`, pulsing between 45% and full opacity every 1.1 s. Its tooltip says "Stop reading". The loading and speaking icons show even if the agent starts working again.
- **Toasts** (Herdr's notifications), only when something needs saying:
  - turning it on or off: "Read aloud is on" / "Read aloud is off", for 4 s;
  - a reply that isn't there: "No reply saved for this terminal yet. …", which names the Claude Code plugin;
  - a speech server that refuses or can't be reached: "The speech server at <url>/audio/speech didn't answer: <its message>. Its settings are in <config path>."
- **Nothing else.** The copy that does the reading floats on the layout's root and draws nothing (a 0 × 0 float).

## How it behaves

- **Reading.** Click the speaker, or run "Read aloud: read the focused agent's last reply" from the palette (or a key bound to `read-aloud.read`), which reads the focused terminal's reply. Only one reply is read at a time: starting another stops the one playing.
  1. It reads the reply Claude Code saved for that terminal (below).
  2. It turns the Markdown into plain sentences (`speech.js`):
     - Fenced code blocks become "Code block skipped." (once for blocks in a row).
     - Inline code keeps its text without backticks. Bold, italics and strikethrough lose their markers.
     - Links keep their text. A bare URL is read as its host ("github.com").
     - Headings, list items and table rows each become a sentence. Table cells are read one after another, with commas between them. The `|---|` rows and horizontal rules go.
     - Blockquote markers and HTML tags go. Arrows are read as "to" / "from", and ≈ ≠ ≤ ≥ × as words.
  3. It cuts the text into pieces at sentence ends, a full stop, ! or ? followed by a space, so the dot in `auth.ts` doesn't end a sentence. The first piece is at most 220 characters so the voice starts quickly, and the rest at most 700. A sentence longer than a piece is cut at a comma or a space.
  4. Each piece goes to the speech server as a WAV, which is played. The next piece is fetched while one plays, so there's only the player's start-up between pieces (about 0.3 s on Windows).
- **Stopping.** Click the stop square, run "Read aloud: stop", or click any other pane's speaker. The player is killed at once. Turning the feature off also stops it.
- **On and off.** "Read aloud: turn on or off" in the palette (or `read-aloud.toggle`). Off, the speakers are gone and the read command only says it's off. It starts on, and the switch is kept across restarts.
- **Agent status:** `idle` and `done` panes show the speaker. `working` and `blocked` panes don't, unless that pane is the one being read.
- **Where the reply comes from.** The Claude Code plugin writes it at the end of every answered turn to `<app home>/read-aloud/replies/<terminal>.json`: `{ "terminal": "t6q", "text": "<the final answer>", "at": <ms>, "turn": "<turn id>" }`. `<terminal>` is the herdr-core terminal id (`HC_TERMINAL_ID`). It's replaced each turn and removed when the Claude session ends. Interrupted turns, subagents and `claude -p` runs leave it alone.
- **Agents on other machines.** For a terminal like `macstudio/t68`, the mod reads `${HERDR_APP_HOME:-$HOME/.config/herdr-app}/read-aloud/replies/t68.json` on that machine, by running `cat` there. The voice still plays on this computer. That machine's Claude Code needs the plugin too.

## Built from

- **`mods/read-aloud/`**: `main.js`, `speech.js`, `mod.json`, `speaker.svg`, `stop.svg`. `mod.json` is `{ "place": "none", "title": "Read aloud", "palette": [...] }` with three entries: "Read aloud: turn on or off" (`read-aloud.toggle`), "Read aloud: read the focused agent's last reply" (`read-aloud.read`), "Read aloud: stop" (`read-aloud.stop`).
  - **The controller** (`props.role: "controller"`, the only role) floats on the layout root and draws an empty `div()`. Floats are always shown, so it gets the three commands from `nextCommand()`.
  - **Shared state**:
    - `"read-aloud"`: `{ enabled }`, the switch. The controller sets `{ enabled: true }` the first time it starts.
    - `"read-aloud.now"`: `{ terminal, state: "loading" | "playing" }` or null. The controller sets it, and headers draw from it. It's reset to null when the controller starts.
    - `"read-aloud.ask"`: `{ terminal, at }`. The header's button writes it with `at: Date.now()`. The controller's `render` sees a new `at` and, after the render (`cx.timer.after(0, …)`), stops if that terminal is the one being read, or reads it. The `at` seen when the controller starts counts as old, so a restart doesn't replay a click.
  - **The settings** are in `<app home>/read-aloud/config.json`. The controller writes the defaults there the first time it starts, if the file is missing: `{ "url": "http://localhost:8100/v1", "key": "", "model": "tts", "voice": "af_heart", "speed": 1 }`. The file is read again on every reading, so edits apply at once. `key` is sent as `Authorization: Bearer <key>` when it's set. `speed` is sent only when it isn't 1.
  - **Fetching a piece**: `fs.writeFile` of `{ model, input, voice, response_format: "wav", speed? }` to `<app home>/read-aloud/audio/<run>-<i>.json`, then `exec("curl", ["-sS", "--fail-with-body", "--max-time", "120", "-o", <wav>, "-H", "Content-Type: application/json", "--data-binary", "@<json>", "-H", "Authorization: Bearer <key>", "<url>/audio/speech"])`. On failure it reads the body curl saved and shows `error.message` from it (OpenAI-style servers send `{ error: { message } }`), else the first 300 characters, else curl's stderr. Herdr's `fetch` has no binary body, which is why it uses curl.
  - **Playing a piece** writes the player's process id first, then plays to the end:
    - Windows: `exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "$PID | Out-File -Encoding ascii -LiteralPath '<pid>'; (New-Object System.Media.SoundPlayer '<wav>').PlaySync()"])`.
    - macOS and Linux: `exec("sh", ["-c", script, "sh", <pid>, <wav>])`, where the script runs `echo $$ > "$1"` and then `exec`s the first player it finds: `afplay`, `pw-play`, `paplay`, `aplay -q` or `ffplay -nodisp -autoexit -loglevel quiet`.
  - **Stopping** bumps a run counter, so a reading sees it isn't wanted any more. Then it reads the playing piece's pid file, waiting up to 2 s for the player to write it, and runs `taskkill /PID <pid> /T /F` on Windows or `kill <pid>` elsewhere. `close()` does the same on quit.
  - **Files.** A reading removes its pieces when it ends. The controller empties `audio/` when it starts, in case a quit or a reload cut a reading short.
  - From `herdr`, it uses `appHome`, `checking`, `exec`, `focused`, `nextCommand`, `notify`, `readTextFile`, `setShared` / `shared` and `window` (the platform), plus `fs/promises` (`mkdir`, `readdir`, `writeFile`, `unlink`).
- **The button** is in [drag-split](../drag-split/)'s pane header, `drag-split-header`, as `readAloud(t, p)`. It returns nothing unless `shared("read-aloud")?.enabled === true`, the pane has a terminal, and the pane is Claude Code's (`p.app === "claude-code"` or `p.program.key === "claude"`). It also returns nothing while the pane is `working` or `blocked`, unless `read-aloud.now` names this terminal. It's a `div` with `.p(3).rounded(4)`, the icon described above, `on_mouse_down("left")` and `on_click` that stop propagation (so a press never starts a pane drag or focuses the pane), and `setShared("read-aloud.ask", { terminal: p.terminal, at: Date.now() })` on click. It goes into the header's row after the done dot: `.when(Boolean(speaker), el => el.child(speaker))`. For another header, clone Herdr's `pane` (`herdr-app do mod.clone '{"name":"pane","as":"my-pane"}'`), add the same method and line, and point the layout's pane header at the clone.
- **The layout.** Add the controller to the root's `floating` list of a personal layout:

  ```json
  { "id": "read-aloud-keys", "content": { "mod": "read-aloud", "props": { "role": "controller" } }, "edge": "right", "align": "end" }
  ```
- **Keys** (optional): bind `read-aloud.read`, `read-aloud.stop` or `read-aloud.toggle` in `keys.json`'s `global`. None is bound by default.
- **The Claude Code plugin**: [claude-plugins/read-aloud](../claude-plugins/read-aloud/), loaded by Claude Code (its README says how).
- **Art.** `speaker.svg` and `stop.svg`, 16 × 16 strokes in `currentColor` like the header's own icons, and Herdr's `mods/workspace-chrome/spinner.svg`.

## Watch out

- **Sessions started before the Claude Code plugin was loaded have no reply file**, so their speaker answers "No reply saved…". Restart them (or `/resume`) once `CLAUDE_CODE_PLUGIN_DIRS` names the plugin.
- **Herdr's `playSound` can't be stopped** and doesn't say when a sound ends, so the mod runs the system's player as a process it can kill. Each piece is its own process. That's why there's a short gap between pieces, and why a piece longer than `exec`'s 10-minute cap couldn't play. Pieces are at most 700 characters, well under a minute of speech.
- **`System.Media.SoundPlayer` plays PCM WAV only.** Ask the server for `"response_format": "wav"`. Kokoro gives 24 kHz 16-bit mono.
- **A click before the player has written its pid** (its first ~0.35 s on Windows) is handled: stop waits for the file. Killing powershell.exe stops `PlaySync` at once.
- **Git Bash rewrites `/exit`** in `hc send t7 "/exit"` into a Windows path. Use `MSYS_NO_PATHCONV=1` when testing the plugin's session-end cleanup from a script.
- **The speaker shows on every idle Claude pane**, whether or not that session saved a reply. The header can't see the reply files.
- **The API key** sits in `config.json` in plain text, under your Herdr folder. Don't commit it. This repository only has the defaults.
- **Remote replies** are read with `sh` and `cat` on that machine, so a remote Windows machine isn't supported.

## Done when

- The palette's "Read aloud: turn on or off" shows "Read aloud is off" and the speakers go. Again: "Read aloud is on", and they're back.
- An idle Claude pane's header has the speaker. A working one doesn't.
- After a Claude turn in a session with the plugin loaded, `<app home>/read-aloud/replies/<terminal>.json` holds that turn's final answer. Quitting the session removes the file.
- Clicking the speaker shows the spinner, then the pulsing stop square, and the reply is spoken. The first words come within about a second. When it ends, the speaker is back and `read-aloud/audio/` is empty.
- Clicking the stop square silences it at once.
- A reply with a code block, a table and a link is read as sentences: "Code block skipped.", the cells with commas, the link's text.
- With a wrong `key`, the toast says "unauthorized: invalid or missing API key" (llama-swap's message) and names `config.json`.
- `herdr-app check ~/.config/herdr-app/mods/read-aloud` passes.

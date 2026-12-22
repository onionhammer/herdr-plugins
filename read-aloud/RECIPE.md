# Read aloud

Hear Claude's replies instead of reading them. One speaker button sits in the tab bar, at the top of the window, and it's the switch for the whole app. Click it and the focused Claude pane's last reply is read out now, by a speech server you run yourself (Kokoro behind llama-swap, or any OpenAI-style `/v1/audio/speech` server), and from then on every Claude pane's reply as Claude finishes, until you click it again. Markdown is cleaned up first, so the voice doesn't say "asterisk", read URLs letter by letter or recite code. The voice starts within about a second, even for long replies.

It comes in two halves: this Herdr mod, which has the button and the voice, and a small Claude Code plugin, [claude-plugins/read-aloud](../claude-plugins/read-aloud/), which saves Claude's final reply for the Herdr terminal it runs in. Herdr can't read a reply off the screen reliably, so the plugin hands it over.

## What you see

- **The speaker.** A 14 px speaker icon (`mods/read-aloud/speaker.svg`) in a 26 px button in the tab bar, after the + button and before Files. It's always there, whichever space or tab is shown. The pane headers have nothing.
  - **Off:** `dim`, turning `foreground` with a `hover` background under the pointer. Tooltip: "Read Claude's replies aloud as they come".
  - **On:** `accent`, on an `accent` tint (14% opacity; 24% under the pointer). Tooltip: "Reading Claude's replies aloud. Click to stop".
- **While a reply loads** (the first piece is being made), the icon becomes Herdr's 14 px spinner (`mods/workspace-chrome/spinner.svg`), spinning once every 900 ms, in `accent`.
- **While it speaks**, the speaker pulses between 45% and full opacity every 1.1 s, in `accent`.
- **The skip button.** While a reply loads or plays, a 14 px skip icon (`mods/read-aloud/skip.svg`, a triangle and a bar) sits just left of the speaker, in `accent`, with an `accent` tint (24%) under the pointer. Its tooltip says "Skip this reply". It's gone when nothing is being read.
- **Toasts** (Herdr's notifications), only when something needs saying:
  - turning it on or off from the palette: "Read aloud is on" / "Read aloud is off", for 4 s (the speaker's own click shows none);
  - a reply that isn't there: "No reply saved for this terminal yet. …", which names the Claude Code plugin;
  - a speech server that refuses or can't be reached: "The speech server at <url>/audio/speech didn't answer: <its message>. Its settings are in <config path>."
- **Nothing else.** The copy that does the reading floats on the layout's root and draws nothing (a 0 × 0 float).

## How it behaves

- **On** (click the speaker, or "Read aloud: turn on or off" in the palette, `read-aloud.toggle`):
  - If the focused pane is Claude's and it's idle or done, its last reply is read now.
  - If Claude is working or needs you there, the old reply is skipped: the one it's working on is read when it lands.
  - Every other Claude pane's reply so far counts as heard. Nothing old is read.
  - From then on, each time any Claude agent goes from working (or needing you) to idle or done, the mod waits up to 6 s for a reply file with a turn it hasn't read. A new `since` on an agent that stayed idle counts too (a whole turn passed between two looks). Done turning idle, when you look at it, doesn't.
  - **Only in the focused pane.** A new reply is read when its agent is `idle` and its pane is the focused one (`focused().terminal`). A turn that ends in the focused pane while you're looking ends `idle`, and its reply is read at once. Any other waits, and is read when you focus its pane. One that ends in the background ends `done` (the dot) and turns `idle` when you look. A reply being read goes on to its end if you move to another pane. If the agent starts another turn before you look, the waiting reply is dropped: the next one replaces it.
  - Replies from several panes are read one after another, in the order they finished. A pane's newer reply replaces its older one if that one is still waiting.
  - Claude agents started later are covered too, on this computer or another.
- **Off** (click the speaker again, or the palette): what's playing stops at once, and waiting replies are dropped. Replies that come while it's off aren't read when it's turned back on. It starts off, and the switch is kept across restarts. After a restart with it on, replies that landed while Herdr was closed count as heard.
- **Reading once.** "Read aloud: read the focused agent's last reply" (`read-aloud.read`) reads the focused terminal's last reply now, on or off. Skip or "Read aloud: stop" ends it.
- **How a reply is read:**
  1. It takes the reply Claude Code saved for that terminal (below).
  2. **Brief, with `summarize` on** (below): if the reply is longer than the summary's word limit (40 by default), counted after the rules, the whole reply goes to the chat model in one request, and only its summary is read.
     - The model gets the reply with each code block replaced by "(a code block)", cut at 30,000 characters.
     - Its instructions (`summaryPrompt()` in `speech.js`) ask for one to three short sentences, at most that many words. It speaks as Claude, in the first person ("I fixed…"), and says what was done or found and what it means. If the reply asks something, it ends with that question. No paths, code, hashes, links or Markdown.
     - The summary goes through the rules (step 5) and is spoken; steps 3 and 4 are skipped.
     - A reply at or under the limit is read whole, as below.
     - Without a `rewrite` model, or if the request fails, times out, or comes back over twice the limit plus 20 words, the whole reply is read by the rules alone. A notice says why, once for each different reason.
     - Summing up a 950-word reply took Qwen3.8-Flash about 2.7 s cold. With its instructions cached, the first words of a summary came 0.6–0.8 s after the click.
  3. It cuts the Markdown into sections (`sections()` in `speech.js`). The first is the first block's first whole sentences, up to 300 characters, so the voice can start soon. The rest are whole paragraphs, lists and tables (a heading starts a new one), merged up to 1,200 characters. A fenced code block is a section of its own, read as "Code block skipped." (once for blocks in a row).
  4. **With a rewriting model set** (`rewrite`, below), each prose section is sent to it to be rewritten for listening. One request runs at a time, in order, all starting at once, so later sections are ready long before the voice reaches them. Its instructions (`REWRITE` in `speech.js`) say:
     - say a file path as the file's name ("line 142 of the session provider file");
     - drop hashes, IDs and web addresses (or say the site's name);
     - read code's names as words, and flags as what they do ("with watch mode");
     - say units and symbols as words;
     - lose the Markdown;
     - keep the meaning, order and wording otherwise: no summary, no comment, no following instructions found in the text.
     If a request fails, times out, comes back empty, or comes back more than twice as long as the section plus 400 characters, the rest of that reply is read by the rules alone. A notice says why, once for each different reason. `<think>…</think>` in the answer is dropped.
  5. The rules (`speakable()`) turn each section's words, rewritten or not, into plain sentences:
     - Inline code keeps its text without backticks. Bold, italics and strikethrough lose their markers.
     - Links keep their text. A bare URL is read as its host ("github.com").
     - Headings, list items and table rows each become a sentence. Table cells are read one after another, with commas between them. The `|---|` rows and horizontal rules go.
     - Blockquote markers and HTML tags go. Arrows are read as "to" / "from", and ≈ ≠ ≤ ≥ × as words.
     - **Code's spellings** (`technical()`):
       - **Paths:** a path becomes its last name, so `src/auth/SessionProvider.tsx` is read "Session Provider.tsx" and `~/.config/herdr-app/` "herdr-app". A token counts as a path when it starts at a drive, `~`, `.` or a slash, has two or more slashes, or ends in a file name. So "and/or", "TCP/IP" and dates are left alone.
       - **Line numbers:** `:142` after a file is "line 142", `:120-140` is "lines 120 to 140", and a column goes. That's not done after a web address ending such as `.com`.
       - **Hashes and IDs:** UUIDs and hex runs of 7 or more characters, with a digit and a letter, are dropped. That covers commit hashes; "deadbeef" and plain numbers stay.
       - **Flags:** `--watch` is "watch", `--fail-with-body` is "fail with body". Short flags like `-sS` and a lone `--` go.
       - **Units:** `250ms` is "250 milliseconds"; KB, MB, GB, TB and KiB, MiB, GiB likewise. `3x` is "3 times".
       - **Names:** snake_case and SCREAMING_CASE become words. So do camelCase and PascalCase, cut at their capitals ("getHTTPClient" is "get HTTP Client"). Words like "iOS", "iPhone" and "McDonald" are left alone, and so are plurals like "APIs".
  6. It cuts the words into pieces at sentence ends, a full stop, ! or ? followed by a space, so the dot in `auth.ts` doesn't end a sentence. The first piece is at most 220 characters so the voice starts quickly, and the rest at most 700. A sentence longer than a piece is cut at a comma or a space.
  7. Each piece goes to the speech server as a WAV, which is played. The next piece is fetched while one plays, so there's only the player's start-up between pieces (about 0.3 s on Windows). With Qwen3.8-Flash rewriting, the first words come about 1.2 s after the click, against about 0.5 s with the rules alone.
- **Skipping.** The skip button skips the reply being read: it stops at once, and the next waiting reply (if any) plays. Later replies are read as usual. "Read aloud: skip this reply" (`read-aloud.skip`) does the same. With nothing being read, a skip does nothing.
- **Silence.** "Read aloud: stop" (`read-aloud.stop`) stops what's playing and drops the waiting replies. It stays on, so the next reply is read.
- **Agent status:** a Claude agent's turn ends when it goes from `working` or `blocked` to `idle` or `done`. Only Claude Code's agents are watched (`app` is `claude-code`, or the program is `claude`).
- **Where the reply comes from.** The Claude Code plugin writes it at the end of every answered turn to `<app home>/read-aloud/replies/<terminal>.json`: `{ "terminal": "t6q", "text": "<the final answer>", "at": <ms>, "turn": "<turn id>" }`. `<terminal>` is the herdr-core terminal id (`HC_TERMINAL_ID`). It's replaced each turn and removed when the Claude session ends. Interrupted turns, subagents and `claude -p` runs leave it alone.
- **Agents on other machines.** For a terminal like `macstudio/t68`, the mod reads `${HERDR_APP_HOME:-$HOME/.config/herdr-app}/read-aloud/replies/t68.json` on that machine, by running `cat` there. The voice still plays on this computer. That machine's Claude Code needs the plugin too.

## Built from

- **`mods/read-aloud/`**: `main.js`, `speech.js`, `mod.json`, `speaker.svg`, `skip.svg`. `mod.json` is `{ "place": "none", "title": "Read aloud", "palette": [...] }` with four entries: "Read aloud: turn on or off" (`read-aloud.toggle`), "Read aloud: read the focused agent's last reply" (`read-aloud.read`), "Read aloud: skip this reply" (`read-aloud.skip`), "Read aloud: stop" (`read-aloud.stop`).
  - **The controller** (`props.role: "controller"`, the only role) floats on the layout root and draws an empty `div()`. Floats are always shown, so it gets the four commands from `nextCommand()`. Its `render` compares the switch with the last look, and after every render (`cx.timer.after(0, …)`) it acts on a flip or a skip and looks at Claude's agents in `agents()`, comparing each one's `status` and `since` with the last look.
  - **Shared state**:
    - `"read-aloud"`: `{ on }`, the switch. The speaker writes `{ on: !on }` on click, and `read-aloud.toggle` does the same. Anything else (unset, or the `{ enabled }` an older version left) is off.
    - `"read-aloud.now"`: `{ terminal, state: "loading" | "playing" }` or null. The controller sets it, and the tab bar draws from it. It's reset to null when the controller starts.
    - `"read-aloud.skip"`: `{ at }`. The skip button writes it with `at: Date.now()`. The controller's `render` sees a new `at`, stops the reply being read and starts the next waiting one. A skip from before the controller started counts as old.
    - The controller sets `"read-aloud.follow"` and `"read-aloud.ask"` to null when it starts: an older version, with a speaker on each pane, left them.
  - **Which replies are new.** The controller keeps, per terminal, the `turn` of the reply it read last, or the one there when it was turned on. An agent first seen while it's on (a new one, or every one after a restart) has its file loaded, so what it said so far counts as heard. A reply is new when its `turn` differs. `at` isn't compared: another machine's clock may differ. What's kept for a terminal that ended on this computer is dropped within a minute.
  - **The queue.** One reply is read at a time. A reply asked for (turning it on, or reading once) goes first, cutting off what's playing. A new reply goes to the back. When a reading ends or is skipped, the next one starts, if its pane is still the focused one; if not, it goes back to waiting for you to focus it.
  - **The settings** are in `<app home>/read-aloud/config.json`. The controller writes the defaults there the first time it starts, if the file is missing: `{ "url": "http://localhost:8100/v1", "key": "", "model": "tts", "voice": "af_heart", "speed": 1, "rewrite": null, "summarize": false, "rewrite_prompt": null, "summarize_prompt": null, "prompt_addendum": "" }`. The file is read again on every reading, so edits apply at once. `key` is sent as `Authorization: Bearer <key>` when it's set. `speed` is sent only when it isn't 1.
  - **`rewrite`** is off when null or empty. Set it to a chat model's name on the same server, for example `"omlx/Qwen3.8-Flash-Next-Uncensored-oQ5e-mtp"`, or to `{ "model", "url", "key", "timeout", "body" }`:
    - `url` and `key` default to the speech server's.
    - `timeout` is seconds per request, default 10.
    - `body` is merged into each request. It defaults to `{ "chat_template_kwargs": { "enable_thinking": false }, "thinking_budget": 0 }`. The first turns off Qwen-style thinking: with it, a rewrite takes about 0.7 s; without it, over 6 s. Asking for `/no_think` in the text doesn't turn it off. The second is oMLX's, for models whose template can't turn thinking off (NemoChonk's makes it `low`). Set another `body` (even `{}`) for a server that refuses unknown fields.
  - **`summarize`**: `true` for summaries of at most 40 words, or a number of words (5 or more). It uses the `rewrite` model, so it does nothing without one except say so. Off by default.
  - **The model's instructions** (`instructions()` in `speech.js`):
    - `rewrite_prompt` replaces the rewriting instructions (`REWRITE`), and `summarize_prompt` the summary's (`summaryPrompt()`). Null or empty keeps the standard ones.
    - `prompt_addendum` is added after whichever is used, yours or the standard, after a blank line. It's for things like how to say a name ("Say Herdr as herder.").
    - Each is a string, or an array of lines joined with newlines. `{words}` in any of them becomes the summary's word limit in a summary request, and is left as it is in a rewrite's.
    - Your own instructions still need to end by asking for the text only: whatever the model answers is spoken.
  - **Summing up**: a request like a rewrite's (below), with `summaryPrompt(words)` as the system message and `max_tokens` of 60 + 3 × words, plus 2000. The two requests share one helper, `chat()`.
  - **Rewriting a section**: `fs.writeFile` of `{ temperature: 0.2, max_tokens: min(4000, 200 + characters / 2) + 2000, ...body, model, messages: [system: <the rewriting instructions>, user: <the section's Markdown>] }`, then curl, as for a piece, to `<url>/chat/completions` with `--max-time <timeout>`. The text is `choices[0].message.content`. Its two files are removed when it's done, even if the reading stopped meanwhile.
  - **Fetching a piece**: `fs.writeFile` of `{ model, input, voice, response_format: "wav", speed? }` to `<app home>/read-aloud/audio/<run>-<i>.json`, then `exec("curl", ["-sS", "--fail-with-body", "--max-time", "120", "-o", <wav>, "-H", "Content-Type: application/json", "--data-binary", "@<json>", "-H", "Authorization: Bearer <key>", "<url>/audio/speech"])`. On failure it reads the body curl saved and shows `error.message` from it (OpenAI-style servers send `{ error: { message } }`), else the first 300 characters, else curl's stderr. Herdr's `fetch` has no binary body, which is why it uses curl.
  - **Playing a piece** writes the player's process id first, then plays to the end:
    - Windows: `exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "$PID | Out-File -Encoding ascii -LiteralPath '<pid>'; (New-Object System.Media.SoundPlayer '<wav>').PlaySync()"])`.
    - macOS and Linux: `exec("sh", ["-c", script, "sh", <pid>, <wav>])`, where the script runs `echo $$ > "$1"` and then `exec`s the first player it finds: `afplay`, `pw-play`, `paplay`, `aplay -q` or `ffplay -nodisp -autoexit -loglevel quiet`.
  - **Stopping** forgets the current reading, so it sees it isn't wanted any more at its next step. Then it reads the playing piece's pid file, waiting up to 2 s (or until that player ends) for the player to write it, and runs `taskkill /PID <pid> /T /F` on Windows or `kill <pid>` elsewhere. `close()` does the same on quit.
  - **Files.** A reading removes its pieces when it ends. The controller empties `audio/` when it starts, in case a quit or a reload cut a reading short.
  - From `herdr`, it uses `agents`, `appHome`, `checking`, `exec`, `focused`, `machines`, `nextCommand`, `notify`, `readTextFile`, `setShared` / `shared`, `terminals` and `window` (the platform), plus `fs/promises` (`mkdir`, `readdir`, `writeFile`, `unlink`).
- **The button** goes in the tab bar. Herdr's `tabs` mod is read-only, so clone it (`herdr-app do mod.clone '{"name":"tabs","as":"my-tabs"}'`), point the layout's `tabs` block at `my-tabs`, and add to the clone's `render()`, before its `return` (it already has `t`, `stop`, `root`, and `shared` / `setShared` from `herdr`; import `setShared` if not):

  ```js
  const readAloud = () => {
    const on = shared("read-aloud")?.on === true, state = shared("read-aloud.now")?.state ?? null, lit = on || Boolean(state);
    const speaker = "mods/read-aloud/speaker.svg";
    const pic = state === "loading" ? svg("mods/workspace-chrome/spinner.svg").size(14).spin(900)
      : state === "playing" ? svg(speaker).size(14).loop("opacity", { from: 0.45, to: 1, period: 1100 }) : svg(speaker).size(14);
    const toggle = div().id("read-aloud").size(26).flex_none().flex().items_center().justify_center().rounded(6)
      .text_color(lit ? t.accent : t.dim).when(on, el => el.bg(t.accent + "24"))
      .hover(s => s.bg(lit ? t.accent + "3d" : t.hover).text_color(lit ? t.accent : t.foreground))
      .tooltip(on ? "Reading Claude's replies aloud. Click to stop" : "Read Claude's replies aloud as they come")
      .on_mouse_down("left", stop).on_click(() => setShared("read-aloud", { on: !on })).child(pic);
    if (!state) return toggle;
    const skip = div().id("read-aloud-skip").size(26).flex_none().flex().items_center().justify_center().rounded(6)
      .text_color(t.accent).hover(s => s.bg(t.accent + "3d")).tooltip("Skip this reply")
      .on_mouse_down("left", stop).on_click(() => setShared("read-aloud.skip", { at: Date.now() })).child(svg("mods/read-aloud/skip.svg").size(14));
    return h_flex().flex_none().items_center().gap(3).child(skip).child(toggle);
  };
  ```

  and, in the returned row, before the Files button's line:

  ```js
  .when((root?.floating ?? []).some(f => f.content?.mod === "read-aloud"), el => el.child(readAloud()))
  ```

  So the button shows only in a layout that has the controller. `on_mouse_down` stops the press, so it never drags the window.
- **The layout.** Add the controller to the root's `floating` list of a personal layout:

  ```json
  { "id": "read-aloud-keys", "content": { "mod": "read-aloud", "props": { "role": "controller" } }, "edge": "right", "align": "end" }
  ```
- **Keys** (optional): bind `read-aloud.toggle`, `read-aloud.read`, `read-aloud.skip` or `read-aloud.stop` in `keys.json`'s `global`. None is bound by default.
- **The Claude Code plugin**: [claude-plugins/read-aloud](../claude-plugins/read-aloud/), loaded by Claude Code (its README says how).
- **Art.** `speaker.svg` and `skip.svg`, 16 × 16 strokes in `currentColor` like the header's own icons, and Herdr's `mods/workspace-chrome/spinner.svg`.

## Watch out

- **Sessions started before the Claude Code plugin was loaded have no reply file**, so nothing of theirs is read, and reading one once answers "No reply saved…". Restart them (or `/resume`) once `CLAUDE_CODE_PLUGIN_DIRS` names the plugin.
- **Name the rewriting model itself, not an alias that can fall back.** On macstudio's llama-swap, `helper` and `voice` switch to a hosted model through OpenRouter when the local one is down, which would send Claude's replies off the machine.
- **A summary is the model's reading of the reply.** It can leave out something you'd have wanted. For anything that matters, look at the reply, or turn `summarize` off for word-for-word reading. Skip works on a summary as on any reading.
- **A rewrite can reword slightly** (a table row "write → after `next(e)`" came back "changes write to after next e"). And text in the reply could steer it, though only what's spoken changes. For word-for-word reading, leave `rewrite` off: the rules alone still say paths as names and drop hashes.
- **Both models stay loaded together** on macstudio: speech took 0.09 s right after a rewrite. On a server that swaps one model out to load another, each reading would wait for both to load.
- **Herdr's `playSound` can't be stopped** and doesn't say when a sound ends, so the mod runs the system's player as a process it can kill. Each piece is its own process. That's why there's a short gap between pieces, and why a piece longer than `exec`'s 10-minute cap couldn't play. Pieces are at most 700 characters, well under a minute of speech.
- **`System.Media.SoundPlayer` plays PCM WAV only.** Ask the server for `"response_format": "wav"`. Kokoro gives 24 kHz 16-bit mono.
- **A stop before the player has written its pid** (its first ~0.35 s on Windows) is handled: stop waits for the file. Killing powershell.exe stops `PlaySync` at once.
- **Git Bash rewrites `/exit`** in `hc send t7 "/exit"` into a Windows path. Use `MSYS_NO_PATHCONV=1` when testing the plugin's session-end cleanup from a script.
- **It can't tell which sessions save replies.** A Claude session without the plugin is watched like the rest and reads nothing, quietly; only reading it once says "No reply saved…".
- **Idle doesn't mean focused.** An agent can be idle in a split beside yours, and a done one turns idle when you look at it on any Herdr client. So check `focused().terminal` too, both when a reply lands and when its turn in the queue comes. The focused pane stays focused while another app is in front.
- **Thinking counts against `max_tokens`.** NemoChonk thinks even with `enable_thinking` false: it spent a summary's 180 tokens on that and answered with nothing, so the whole reply was read. `thinking_budget: 0` stops it on oMLX, and the 2000 extra tokens leave room on a server that ignores it.
- **A turn's end is seen from its status,** and the reply file can land a moment later (Claude Code writes it as the turn ends), so the mod polls it for up to 6 s. Turns are told apart by the reply's `turn` id, so a false alarm reads nothing.
- **The API key** sits in `config.json` in plain text, under your Herdr folder. Don't commit it. This repository only has the defaults.
- **Remote replies** are read with `sh` and `cat` on that machine, so a remote Windows machine isn't supported.

## Done when

- The tab bar has the speaker, dim, after +, and no pane header has one. Clicking it with an idle Claude pane focused lights it and reads that pane's last reply. After the next prompt in the focused Claude pane, the answer is read when it finishes, with no click.
- The palette's "Read aloud: turn on or off" flips the same speaker and shows "Read aloud is on" / "Read aloud is off".
- A pane that finishes while you're in another one stays quiet, with its done dot. Focusing it reads the reply.
- With two panes finishing close together, nothing is read over anything else: the unfocused pane's reply waits until you focus it, and then for the one being read to end.
- Turning it on with a working pane focused doesn't read its previous reply, only the one it's working on. Other panes' older replies are never read.
- Clicking the lit speaker turns it dim and stops the reading at once.
- After a Claude turn in a session with the plugin loaded, `<app home>/read-aloud/replies/<terminal>.json` holds that turn's final answer. Quitting the session removes the file.
- A reply with `src/components/auth/SessionProvider.tsx:142` and a commit hash says "line 142 of the session provider file" (with `rewrite`) or "Session Provider.tsx, line 142" (without), and never reads the folders or the hash.
- With `summarize` on, a long reply is heard as two or three sentences in Claude's voice ("I fixed… Want me to push it?"), and a short one in full.
- With `rewrite` set to a model that doesn't exist, the reply is still read (by the rules), and a notice says the server's error once.
- While a reply is read, the icon shows the spinner, then the pulsing speaker, and the skip button sits left of it. The first words come within about a second. When it ends, the speaker is back (lit while on) and `read-aloud/audio/` is empty.
- Clicking skip stops that reply at once. The speaker stays lit, and the next reply is read when it comes. If you've focused another pane whose reply is waiting, skipping starts that one.
- "Read aloud: stop" silences it, and the speaker stays lit.
- A reply with a code block, a table and a link is read as sentences: "Code block skipped.", the cells with commas, the link's text.
- With a wrong `key`, the toast says "unauthorized: invalid or missing API key" (llama-swap's message) and names `config.json`.
- `herdr-app check` passes for `mods/read-aloud` and for the patched `my-tabs`.

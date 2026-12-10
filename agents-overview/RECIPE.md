# Agents overview

Watch every busy agent at once. A grid button in the agents list's header, next to Sort, swaps the main area for a grid of live terminals: one tile for each agent that's working, needs you, or finished while you weren't looking. Each tile is as large as the grid allows. It's not a dialog: nothing is dimmed, the sidebar stays usable, and the tiles keep running. Click a tile and you're there, as with Ctrl+Tab: it switches space and tab if it has to, and the keyboard goes to that agent. The button again, the bar's ×, or Esc goes back to the panes. With a space group shown (the [space-groups](../space-groups/) plugin), only that group's agents get a tile.

## What you see

- **The button.** A 14 px grid icon (`mods/agents-overview/grid.svg`, Lucide's layout-grid) in the agents list's header, 10 px left of the Sort icon. It's `dim` and turns `foreground` on hover. While the overview is open it's `accent`. Its tooltip is "Overview: watch every busy agent at once", or "Back to the panes" while open. It only appears when the shown layout has the overview.
- **The overview** takes the place of the main area: the tab's panes and the quick terminal panel, if you have one. The tab bar, the sidebar, the Files / Changes panel and the status bar stay. Inside the same 8 px padding as the panes:
  - **The bar.** 30 px tall, on the layout's background. From left: the grid icon (15 px, `muted`), "Agents overview" in 13 px semibold `foreground`, and "in Personal" in `muted` while a space group is shown. Then a count for each status among the tiles, most urgent first, each with its glyph: "1 need you" (a `blocked` dot that pulses), "1 done" (a `done` dot), "2 working" (the spinner), "1 idle" (a ring, in `dim`). On the right, in 11 px `dim`: "Click a tile to go there", key caps `1–4` and `Esc`, "back", then a 14 px × (`mods/pane/close.svg`, `dim`, `hover` behind it on hover).
  - **The tiles**, 8 px apart, in rows. Each looks like a pane card: `background`, a 1 px `border` line, a 10 px radius, and an `accent` border while its terminal has the keyboard. The line is `done` around an agent that has finished and `blocked` around one that needs you.
    - **Its header**, 30 px, `background` with a 1 px `border` line under it, 12 px text: the tile's number (1–9, `dim`), the program's icon, the space's color chip with its initial (the sidebar's colors), the space's name in medium `foreground` (up to 220 px), where it runs, then "· " and the pane's name, the tab's name if someone named it, or the agent's own title (Claude Code's task name), in `dim`. Where it runs is on every tile, in 11 px: a 12 px monitor icon and "This computer" in `dim` for an agent here, or for one on another machine a chip with a server icon and the machine's name (up to 140 px) in semibold `foreground`, 18 px tall, a 5 px radius, `accent` at 20% with a 1 px `accent` line. The icons are Herdr's `mods/workspace-chrome/monitor.svg` and `server.svg`. On the right: how long it's been in this state ("12m"), and its status: the spinner while working, a "Needs you" pill in `blocked` or a "Done" pill in `done` (10.5 px bold `background` text on the solid color), or a ring when idle. A finished agent's header is filled with `done` at 30%. A blocked agent's header flashes: `blocked` over it, swinging between 10% and 55% every 0.9 s. In both, the line under the header takes the status color and the header's `dim` text turns `foreground`. The header turns `hover` under the pointer.
    - **Its terminal**: the agent's live terminal, with the layout's terminal padding.
  - **The grid's shape.** Rows share the height, and the tiles in a row share its width, so a last row with fewer tiles has wider ones. The column count is the one that gives the worst-off tile the most room, scored by the largest 16:10 box that fits in its terminal. For example, in a 2080 × 1110 area: 2 agents side by side, 3 or 4 in a 2 × 2 (the third alone across the bottom row), 5 or 6 in 3 × 2. In a narrow 920 × 1140 area: 2 or 3 stacked, 4 in 2 × 2.
  - **With no busy agent**, one card fills the grid: the grid icon (28 px, `dim`), "No agents at work" (or "No agents at work in Personal") in 14 px medium `muted`, and "Agents show up here while they work, when they need you and when they finish." in 12 px `dim`.
- **Nothing else.** The copy that takes the commands floats on the layout's root and draws nothing (a 0 × 0 float).

## How it behaves

- **Opening** (Cmd+A, the button, or the palette's "Agents overview"):
  1. It takes the agents that are `working`, `blocked` or `done`, in the agents list's space order. With a space group shown, only those in its spaces.
  2. It writes their tiles into the layout's grid, sized for the grid's last known size.
  3. It shows the overview and gives the bar the keyboard, so typing doesn't go into a hidden pane.
  It notes which space, tab and pane had the keyboard.
- **Going to an agent.** Click a tile's header or its terminal, or press 1–9. The overview closes, then `space.select {id}` if it's in another space, `tab.select {id}` if it's not the shown tab, and `pane.focus {pane}`.
- **Going back.** Cmd+A or the button again, the bar's ×, or Esc (while the bar has the keyboard) shows the panes, and the keyboard goes back to the pane that had it.
- **Going anywhere else closes it.** If another space, tab or pane gets the keyboard (a space or agent in the sidebar, a tab in the tab bar, Ctrl+Tab, a notification), the overview closes and you see where you went. A click on an agent in the agents list closes it even when that agent's pane already had the keyboard.
- **Each space group remembers it.** Switching groups with a pill (or Alt+PageUp/PageDown) shows each group as you left it. If the overview was open in Work when you switched to Personal, switching back to Work opens it again, filled afresh with Work's busy agents. A group where it was closed shows its panes. If both groups had it open, it stays open and swaps to the other group's agents, and the bar takes the keyboard back. Going to another group's space some other way (Alt+1…9, a notification) counts as going somewhere: the overview closes, and the group you left forgets it. All counts as a group. The memory is kept across restarts.
- **Tiles stay put while it's open.** An agent that stops working keeps its tile, highlighted as Done, so a finished agent's last screen stays where you were watching it. Herdr turns `done` into `idle` once an agent is looked at, and a tile counts as a look, so the overview keeps Done itself: an agent it saw working that then stops stays Done until you go to it, it works again, or the overview is opened afresh. An agent that becomes busy gets a tile. A tile goes when its agent does (the tab closes, or the program stops reporting a status). Each change rewrites the grid, and the shape is worked out again. Showing another space group starts over with that group's busy agents.
- **The next time it opens,** idle agents are left out again.
- **Resizing the window** reshapes the grid when another column count would give the tiles more room.
- **Agent status:**
  - `working`: a tile, with the spinner in its header.
  - `blocked`: a tile outlined in `blocked`, its header flashing, "Needs you".
  - `done` (finished while you weren't looking, or while the overview showed it working): a tile outlined in `done`, its header filled, "Done".
  - `idle`: no tile when it opens. A tile whose agent was already idle when the overview first saw it (after a restart with it open) has a ring.
- **Terminal sizes.** A terminal in a tile is resized to the tile, so the agent redraws at that width. When the overview closes, Herdr gives each terminal its pane's size again.
- **What's remembered.** Whether it's open is the stack's selected child, a layout click Herdr keeps across restarts. The groups it's open in and the grid's last measured size are kept in the controller's `localStorage`.

## Built from

- **`mods/agents-overview/`**: `main.js`, `mod.json` and `grid.svg`. `mod.json` is `{ "place": "none", "title": "Agents overview", "palette": [{ "title": "Agents overview", "command": "agents-overview.toggle", "words": "agents grid tiles watch working" }] }`. One mod, told apart by `props.role`:
  - `"controller"` floats on the layout root and draws an empty `div()`. Floats are always shown, so it gets `agents-overview.toggle`, `.open` and `.close` from `nextCommand()`. After every render (`cx.timer.after(0, …)`) and whenever the bar or the measure block reports a new size, it reconciles while the overview is open:
    1. If the shown space group changed, it handles that (below) and stops. Otherwise it notes whether the overview is open in this group (`""` for All), in `localStorage`.
    2. If `focused()` has no `pane` and its `terminal` is one of the tiles', a tile's terminal was clicked: go there.
    3. If `focused()`'s space or tab differs from when it opened, or it has another non-null pane: close. For 800 ms after a group pick it only notes the new focus, because the pick's `space.select` is still moving the keyboard.
    4. Otherwise it works out the tile list (the tiles still in `agents()` and in the shown group, plus the busy agents), the column count and each tile's outline color, and rewrites the grid if any changed.
  - **A group change** is a pick when `shared("space-groups").pick` (`{ group, at }`, stamped by space-groups' `show()`) names the new group and has an `at` it hasn't handled yet. On a pick, it opens the overview if the new group had it open, refills it if it's already open, or shows the panes if not. Anything else is a follow (space-groups showing the group of a space you went to): it closes the overview and forgets it for the group you left. Without the stamp (an older space-groups), every change counts as a follow.
  - `"bar"` is the bar. Its root's `on_size_change` reports the grid's width. It has a focus handle that it focuses when it sees the overview open, or the group change while it's open (again 250 ms later, once the pick's space has taken the keyboard), and handles `escape` and `1`–`9` in `on_key_down`.
  - `"tile"` is a tile's header, `props.terminal` its agent's address. A 30 s timer moves its duration on. The flash is a native loop, not a timer: an absolute `inset_0` child in `blocked` with `.loop("opacity", { from: 0.1, to: 0.55, period: 900 })`, added before the other children so it draws under them.
  - **Done, as shown.** A map of each agent's last status and a set of finished addresses sit at module scope, shared by every copy. Reading an agent's status through them adds it to the set when it was last seen `working` and is now neither `working` nor `blocked`, and removes it when it is. An `idle` agent in the set reads as `done`. Going to a tile removes its agent, and opening the overview clears both.
  - `"measure"` is a 0 px wide block beside the grid. Its `on_size_change` reports the grid's height.
  - `"empty"` is the card shown when the grid has no tiles.
  - Sizes go from the bar and the measure block to the controller through a small object at module scope, which every copy shares. The controller's own task waits on a promise there, which they resolve, so its `cx` reconciles. Sizes are divided by `settings().zoom`.
  - **The grid it writes.** Each tile, with `<s>` the address with every character outside `A–Z a–z 0–9 _ -` turned into `-`:

    ```json
    { "id": "ao-tile-<s>", "type": "column", "background": "background", "radius": 10,
      "border": { "width": 1, "color": "border" }, "focus": { "border": { "width": 1, "color": "accent" } },
      "children": [
        { "id": "ao-head-<s>", "type": "block", "size": { "px": 30 },
          "content": { "mod": "agents-overview", "props": { "role": "tile", "terminal": "<address>" } } },
        { "id": "ao-term-<s>", "type": "block", "content": { "terminal": "<address>" } } ] }
    ```

    The border's color is `"done"` or `"blocked"` for an agent in that state. The tiles go into rows, `{ "id": "ao-row-<i>", "type": "row", "gap": 8, "resizable": false, "children": [...] }`, which become the grid's children. With no tiles, the grid gets the empty card back.
  - **How it writes.** It reads the shown layout's file (`layouts/<shared("layout")>.json`), replaces only the grid's `children`, and writes it back with `writeTextFile(path, text, expected)`, trying again if the file changed in between. The window loads it in about 0.15 s. It waits (up to 2 s) until `layout()`'s grid has the new tile ids and outline colors, then shows the overview with `layout.select {stack, child: "agents-overview"}`. Closing is `layout.select` with the stack's other child.
  - From `herdr`, it uses `agents`, `spaces`, `focused`, `layout`, `run` (`layout.select`, `space.select`, `tab.select`, `pane.focus`), `readTextFile` / `writeTextFile`, `appHome`, `shared` (`layout`, `space-groups` and `space.colors`, all read only), `settings` (zoom), `nextCommand`, `notify`, `props` and `theme`.
- **The layout.** In a personal layout (clone `main` first: `herdr-app do layout.clone '{"name":"main","as":"my-main"}'`), wrap the node the overview should replace in a stack, with the overview as its second child. Here it's `main-area`, the column holding the tab block and the quick terminal panel. With only the tab block, wrap `main` instead. Move the old node's `size` (if any) to the stack:

  ```json
  { "id": "work-stack", "type": "stack", "active": "main-area", "children": [
      { "id": "main-area", "…": "as it was" },
      { "id": "agents-overview", "type": "column", "gap": 8, "children": [
          { "id": "agents-overview-bar", "type": "block", "size": { "px": 30 },
            "content": { "mod": "agents-overview", "props": { "role": "bar" } } },
          { "id": "agents-overview-body", "type": "row", "resizable": false, "children": [
              { "id": "agents-overview-grid", "type": "column", "gap": 8, "resizable": false, "children": [
                  { "id": "agents-overview-empty", "type": "block", "background": "background", "radius": 10,
                    "border": { "width": 1, "color": "border" },
                    "content": { "mod": "agents-overview", "props": { "role": "empty" } } } ] },
              { "id": "agents-overview-measure", "type": "block", "size": { "px": 0 },
                "content": { "mod": "agents-overview", "props": { "role": "measure" } } } ] } ] } ] }
  ```

  The ids `agents-overview` and `agents-overview-grid` are fixed in `main.js`. The stack's id and its other child's id can be anything: the mod finds the stack that holds `agents-overview`. Then add the controller to the root's `floating` list:

  ```json
  { "id": "agents-overview-keys", "content": { "mod": "agents-overview", "props": { "role": "controller" } }, "edge": "top", "align": "center" }
  ```
- **The button** goes in a clone of Herdr's agents list. Here it's `space-groups-agents` from the [space-groups](../space-groups/) plugin. In another layout, clone `agents` (`herdr-app do mod.clone '{"name":"agents","as":"my-agents"}'`) and point the `agents` block at it. Add:

  ```js
  function parentOf(node, id) {
    for (const child of node?.children ?? []) {
      if (child?.id === id) return node;
      const found = parentOf(child, id);
      if (found) return found;
    }
    return null;
  }
  function overview() {
    const stack = parentOf(layout(), "agents-overview");
    if (stack?.type !== "stack") return null;
    const kids = stack.children ?? [];
    const main = kids.find((c) => c?.id !== "agents-overview");
    return main ? { stack: stack.id, main: main.id, open: (stack.active ?? kids[0]?.id) === "agents-overview" } : null;
  }
  function leaveOverview() {
    const o = overview();
    if (o?.open) run("layout.select", { stack: o.stack, child: o.main });
  }
  ```

  In `render`, `const over = overview();`. In the header, wrap the Sort button in `h_flex().flex_none().gap(10).items_center()` and put the grid button before it: `div().id("ag-overview").text_size(11).text_color(over.open ? t.accent : t.dim)`, hovering to `t.accent` or `t.foreground`, `.on_click(() => run("agents-overview.toggle"))`, the tooltip above and `svg("mods/agents-overview/grid.svg").size(14)`, only `.when(Boolean(over), …)`. Call `leaveOverview()` first in each agent row's `on_click` (wide, rail and sub-agent rows).
- **Keys.** `keys.json`'s `"global": { "cmd-a": "agents-overview.toggle" }`: Cmd+A opens the overview, and closes it again. On macOS Herdr's default keys have `"cmd-a": "terminal.select_all"` in `terminal`, which wins over `global` while a terminal has the keyboard, so take that line out. On Linux and Windows, bind `ctrl-a` instead. `.open` and `.close` can be bound too.
- **Art.** `grid.svg` (Lucide layout-grid), and Herdr's `mods/workspace-chrome/spinner.svg`, `monitor.svg` and `server.svg`, and `mods/pane/close.svg`.

## Watch out

- **The outline can't flash.** It's a layout node's border, which has one color, so only the header (a mod) flashes. A status change rewrites the layout file to recolor it.
- **A mod can't draw a terminal.** Only a layout block can (`{ "terminal": "t7" }`), so the tiles are layout nodes the mod writes, not something it draws.
- **Don't use `layout.set` with the file's tree.** It replaces the layout's saved clicks with the file's values: the sidebar jumps back to its file width, for one. A file edit changes only the fields it touches, and it's just as quick (about 0.15 s). Showing and hiding are `layout.select` clicks, which leave the file alone.
- **Write `mod.json` before `main.js`.** Herdr docks a new mod folder into the layout unless its `mod.json` says `"place": "none"`.
- **The grid's size comes from two blocks.** A mod only knows its own size, so the bar (full width) measures the width and a 0 px wide block beside the grid measures the height. Before either has been shown once, it assumes 1600 × 900, and reshapes as soon as they report.
- **A click on a tile's terminal** gives that terminal block the keyboard: `focused()` then has a `terminal` and no `pane`. That's how the controller tells it was clicked. The click may reach the program too.
- **Go by pane, not terminal.** `pane.focus {terminal}` prefers a visible layout terminal block showing that address, which would be the tile. Close the overview first and focus the agent's `pane`.
- **The file is rewritten** with `JSON.stringify(tree, null, 2)`, so hand formatting in that layout file doesn't survive the first open, as with quick-terminal. Tiles stay in the file after it closes (hidden, they don't affect any terminal's size) and are replaced on the next open.
- **`herdr-app check` can't pass props,** so it only checks the controller. To check another role, check a copy whose default role is that one.
- **Cmd+A no longer selects a terminal's text.** On macOS it's Herdr's select-all in terminals, and the overview takes it. Bind `terminal.select_all` to another key in `terminal` (`cmd-shift-a`, say) if you use it.
- **On Linux and Windows, Ctrl+A is taken from terminals.** Shells and editors use it for "start of line" (bash, zsh, PSReadLine's select-all, Emacs keys), and tmux and screen setups use it as their prefix; a global binding wins over the program. Home still goes to the start of the line. Bind another key (`ctrl-shift-a`, say) if you need it.
- **One layout.** The overview lives in the layouts you add it to. In a layout without it, the button doesn't show and the command posts a warning toast.
- **Sub-agents without a pane** don't get tiles, as they're not in `agents()`. Their parent does.

## Done when

- `herdr-app check mods/agents-overview` passes, and so do copies defaulting to `bar`, `tile`, `empty` and `measure`. `herdr-app status` shows no errors, and lists `agents-overview-keys` with 0 × 0 bounds.
- With the layout changes, the window looks as before, plus the grid button left of Sort in the agents header.
- With two agents working, the button shows two tiles with their live screens, side by side in a wide window, and `hc get <address> --json` shows each terminal's `cols` shrunk to its tile. The bar reads "2 working". The button is `accent`.
- The button again shows the panes, with the keyboard where it was, and each terminal's `cols` back to its pane's.
- Clicking a tile in another space goes to that space, tab and pane, and the keyboard is in that agent.
- `herdr-app do pane.focus --terminal <a tile's address>` while it's open closes it and focuses that agent's pane.
- While it's open, clicking another space in the sidebar closes it and shows that space.
- An agent finishing while it's open keeps its tile, now outlined in `done` with a filled header saying Done, and stays that way until you go to it. An agent starting work gets a tile.
- An agent asking for permission gets a `blocked` outline and a flashing header saying "Needs you", and the bar's "need you" dot pulses.
- With no busy agents, it shows "No agents at work".
- With a space group shown, only that group's agents get tiles, and the bar says "in <group>".
- Open it in Work, click the Personal pill: Personal's panes show. Click Work: the overview is back with Work's agents. Open it in Personal too, and switching pills keeps it open with each group's agents.
- With it open in Work, `herdr-app do space.select --id <a Personal space>` closes it, and clicking the Work pill afterwards shows Work's panes.

// Agents overview: every agent that's working, needs you or has finished, as a
// grid of live terminals in place of the main area, each tile as large as the
// grid allows. Click a tile (its header or its terminal) to go there, as
// Ctrl+Tab does. The agents list's grid button, the palette, or a key bound to
// agents-overview.toggle opens and closes it.
//
// One mod, several copies, told apart by props.role:
//   "controller"  floats on the layout root and draws nothing. Floats are always
//                 shown, so it gets agents-overview.toggle / .open / .close. While
//                 the overview is open it keeps the tiles in step with the agents,
//                 goes to a tile whose terminal was clicked, and closes the
//                 overview when you go somewhere else.
//   "bar"         the strip above the tiles: counts, close. It measures the
//                 grid's width and takes the keyboard (Esc closes, 1-9 go).
//   "tile"        a tile's header (props.terminal: the agent's address).
//   "measure"     a 0 px wide block beside the grid that measures its height.
//   "empty"       what the grid shows when no agent is busy.
//
// The layout supplies a stack whose children are the main area and the overview
// (id "agents-overview"). The mod writes the children of "agents-overview-grid":
// rows of tiles, each a header block over a terminal block. It edits the layout
// file for that (only the grid's children; your clicks stay), and shows or hides
// the overview by selecting the stack's child, which is a click.
//
// With a space group shown (the space-groups plugin), only that group's agents.

import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  agents, appHome, focused, layout, nextCommand, notify, props, readTextFile, run,
  settings, shared, spaces, theme, writeTextFile,
} from "herdr";

const MOD = "agents-overview";
const OVERVIEW = "agents-overview";
const GRID = "agents-overview-grid";
const EMPTY_ID = "agents-overview-empty";
const TILE = "ao-tile-";
const HEAD = "ao-head-";
const TERM = "ao-term-";
const ROW = "ao-row-";

const GAP = 8; // px between tiles, as between panes
const HEAD_H = 30; // a tile's header, as a pane's
const ASPECT = 1.6; // the tile shape the grid aims for (width / height)
const WATCH = new Set(["working", "blocked", "done"]);
const ICON = `mods/${MOD}/grid.svg`;

// Shared by every copy (one module): the grid's size as the bar and the measure
// block see it, the controller's wake-up, and where the keyboard was when the
// overview opened (Esc and close give it back).
const bus = { width: 0, height: 0, wake: null, from: null };
function poke() {
  const wake = bus.wake;
  bus.wake = null;
  wake?.();
}

// ── the layout ────────────────────────────────────────────────────────────

function find(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const hit = find(child, id);
    if (hit) return hit;
  }
  return null;
}

function parentOf(node, id) {
  if (!node || typeof node !== "object") return null;
  for (const child of node.children ?? []) {
    if (child?.id === id) return node;
    const hit = parentOf(child, id);
    if (hit) return hit;
  }
  return null;
}

// The stack that holds the overview, the child it stands in for, and the grid.
// Null when the shown layout has no overview.
function nodes(tree = layout()) {
  const stack = parentOf(tree, OVERVIEW);
  if (stack?.type !== "stack") return null;
  const kids = stack.children ?? [];
  const main = kids.find((c) => c?.id !== OVERVIEW);
  const grid = find(tree, GRID);
  if (!main || !grid) return null;
  return { stack, main, grid, open: (stack.active ?? kids[0]?.id) === OVERVIEW };
}

const safe = (address) => address.replace(/[^A-Za-z0-9_-]/g, "-");

// The grid's tiles, row by row.
function gridTiles(grid) {
  return (grid?.children ?? [])
    .filter((r) => r?.type === "row")
    .map((r) => (r.children ?? []).filter((t) => String(t?.id ?? "").startsWith(TILE)));
}

// The tile ids the grid shows, row by row.
const gridRows = (grid) => gridTiles(grid).map((r) => r.map((t) => String(t.id)));

// The same with each tile's outline color, which says done or needs you.
const gridLook = (grid) => JSON.stringify(gridTiles(grid).map((r) => r.map((t) => [String(t.id), t.border?.color ?? "border"])));

// The addresses of the tiles shown, in grid order, for agents that are still
// agents. A tile's id carries its address; agents() has the real one.
function tileAddresses(tree = layout()) {
  const byId = new Map(agents().map((a) => [TILE + safe(a.address), a.address]));
  return gridRows(nodes(tree)?.grid).flat().map((id) => byId.get(id)).filter(Boolean);
}

// A tile's outline: the theme's "done" or "blocked" color for an agent that has
// finished or needs you, else the plain border.
function tone(address) {
  const a = agents().find((x) => x.address === address);
  const status = a ? shownStatus(a) : null;
  return status === "done" || status === "blocked" ? status : "border";
}

function tileNode(address) {
  const s = safe(address);
  return {
    id: TILE + s, type: "column", background: "background", radius: 10,
    border: { width: 1, color: tone(address) }, focus: { border: { width: 1, color: "accent" } },
    children: [
      { id: HEAD + s, type: "block", size: { px: HEAD_H }, content: { mod: MOD, props: { role: "tile", terminal: address } } },
      { id: TERM + s, type: "block", content: { terminal: address } },
    ],
  };
}

const EMPTY_NODE = {
  id: EMPTY_ID, type: "block", background: "background", radius: 10,
  border: { width: 1, color: "border" }, content: { mod: MOD, props: { role: "empty" } },
};

function rowsFor(list, cols) {
  const rows = [];
  for (let i = 0; i < list.length; i += cols) rows.push(list.slice(i, i + cols));
  return rows;
}

function gridChildren(list, cols) {
  if (!list.length) return [EMPTY_NODE];
  return rowsFor(list, cols).map((row, i) => ({
    id: ROW + i, type: "row", gap: GAP, resizable: false, children: row.map(tileNode),
  }));
}

// What gridLook() reads back once the window has these children.
const signature = (list, cols) => JSON.stringify(rowsFor(list, cols).map((r) => r.map((a) => [TILE + safe(a), tone(a)])));

// ── the grid's shape ──────────────────────────────────────────────────────

// The column count that gives every tile the most room. Rows share the height
// and the last row's tiles share the whole width, so the worst tile is a full
// row's. It's scored by the largest ASPECT-shaped box that fits in its terminal.
function bestCols(n, width, height) {
  if (n <= 1) return 1;
  let best = 1, score = -Infinity;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const w = (width - GAP * (cols - 1)) / cols;
    const h = (height - GAP * (rows - 1)) / rows - HEAD_H;
    const s = Math.min(w / ASPECT, h);
    if (s > score + 0.5) { best = cols; score = s; }
  }
  return best;
}

// ── agents ────────────────────────────────────────────────────────────────

// Space groups (the space-groups plugin): the group the sidebar shows, or null
// when it shows every space. The same reading as its lists, so they agree.
function shownGroup() {
  const g = shared("space-groups");
  const group = Array.isArray(g?.groups) ? g.groups.find((x) => x?.id === g.shown) : null;
  return group ? { ...group, has: (space) => g.of?.[space] === group.id } : null;
}

const inGroup = (group) => (a) => !group || group.has(a.space);

// The agents worth watching: working, needing you, or finished while you
// weren't looking. In the agents list's space order.
function busy(group = shownGroup()) {
  return agents().filter((a) => WATCH.has(a.status)).filter(inGroup(group)).map((a) => a.address);
}

// "done" turns "idle" as soon as the agent is looked at, and a tile is a look.
// So an agent seen working that then stops counts as done here until you go to
// it, it works again, or the overview is opened afresh. Shared by every copy.
const lastStatus = new Map();
const finished = new Set();
function shownStatus(a) {
  const was = lastStatus.get(a.address);
  if (a.status === "working" || a.status === "blocked") finished.delete(a.address);
  else if (was === "working") finished.add(a.address);
  lastStatus.set(a.address, a.status);
  return a.status === "idle" && finished.has(a.address) ? "done" : a.status;
}

const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// Space colors, as the spaces list keeps them in shared "space.colors".
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
function spaceColor(t, space) {
  const c = shared("space.colors")?.[space?.id];
  if (!c || space?.name === "~") return t.dim;
  return c.startsWith("#") ? c : (MARK[c] ?? t[c] ?? t.dim);
}

// ── going places ──────────────────────────────────────────────────────────

const focusNow = () => {
  const f = focused();
  return f ? { space: f.space, tab: f.tab, pane: f.pane ?? null } : null;
};

function showMain() {
  const n = nodes();
  if (n?.open) run("layout.select", { stack: n.stack.id, child: n.main.id });
}

// Back to the panes. `back`: the keyboard goes to the pane that had it when the
// overview opened (the bar may have taken it).
function closeOverview(back) {
  showMain();
  const from = bus.from;
  bus.from = null;
  if (back && from?.pane && from.tab === focused()?.tab) run("pane.focus", { pane: from.pane });
}

// The agent's space, tab and pane, as Ctrl+Tab goes there.
function go(address) {
  finished.delete(address);
  bus.from = null;
  showMain();
  const a = agents().find((x) => x.address === address);
  if (!a) return;
  const space = spaces().find((s) => s.id === a.space);
  if (space && !space.active) run("space.select", { id: space.id });
  const tab = space?.tabs.find((t) => t.id === a.tab);
  if (tab && !tab.active) run("tab.select", { id: tab.id });
  run("pane.focus", { pane: a.pane });
}

// ── drawing bits ──────────────────────────────────────────────────────────

// The flash of an agent that needs you.
const PULSE = { from: 0.25, to: 1, period: 900 };

const LABEL = { blocked: "Needs you", done: "Done", working: "Working", idle: "Idle" };

function badge(t, status) {
  if (status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).mx(1).flex_none().text_color(t.working).spin(900);
  if (status === "blocked" || status === "done") {
    const c = t[status];
    return div().flex_none().px(7).h(18).rounded(5).bg(c).text_size(10.5).font_bold().text_color(t.background)
      .flex().items_center().child(LABEL[status]);
  }
  if (status === "idle") return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
  return div().flex_none().text_size(11).text_color(t.dim).child("Ended");
}

function glyph(t, status) {
  if (status === "working") return svg("mods/workspace-chrome/spinner.svg").size(11).flex_none().text_color(t.working).spin(900);
  if (status === "idle") return div().size(7).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
  const dot = div().size(7).flex_none().rounded(4).bg(t[status] ?? t.dim);
  return status === "blocked" ? dot.loop("opacity", PULSE) : dot;
}

function programIcon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

// Where the agent runs: this computer, quietly, or another machine as a filled
// chip, so a remote agent can't be taken for a local one.
function machineChip(t, machine, quiet) {
  const chip = h_flex().flex_none().gap(4).items_center().text_size(11)
    .child(svg(`mods/workspace-chrome/${machine ? "server" : "monitor"}.svg`).size(12).flex_none())
    .child(div().max_w(140).truncate().child(machine ?? "This computer"));
  return machine
    ? chip.px(6).h(18).rounded(5).bg(t.accent + "33").border_1().border_color(t.accent).font_semibold().text_color(t.foreground)
    : chip.text_color(quiet);
}

const keyCap = (t, k) => div().px(5).rounded(4).border_1().border_color(t.border).text_color(t.muted).child(k);

// ── the mod ───────────────────────────────────────────────────────────────

export default class AgentsOverview extends View {
  init(_props, cx) {
    this.role = props()?.role ?? "controller";
    if (this.role === "bar") {
      this.handle = cx.focus_handle();
      this.wasOpen = false;
      return;
    }
    if (this.role === "tile") {
      // The header's "for 12m" moves on.
      cx.timer.every(30000, (cx) => cx.notify());
      return;
    }
    if (this.role !== "controller") return;
    this.wasOpen = false;
    this.chain = Promise.resolve(); // layout writes, one at a time
    this.writing = null; // the signature being written
    this.failed = null; // a signature whose write didn't take, not retried at once
    this.opening = false;
    // Space groups: each group (or "" for All) the overview was open in when you
    // last left it, the group shown at the last look, and the last group pick
    // already handled. See switched().
    this.openIn = {};
    this.lastGroup = undefined;
    this.pickSeen = shared("space-groups")?.pick?.at ?? null;
    this.settleUntil = 0; // until then, the keyboard moving is the group switch's doing
    try {
      const s = JSON.parse(localStorage.getItem("size") ?? "null");
      if (s?.width > 0 && s?.height > 0) { bus.width ||= s.width; bus.height ||= s.height; }
      const o = JSON.parse(localStorage.getItem("open") ?? "{}");
      if (o && typeof o === "object") for (const k of Object.keys(o)) if (o[k] === true) this.openIn[k] = true;
    } catch {}
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        try {
          if (command === "toggle") nodes()?.open ? closeOverview(true) : await this.open(cx);
          else if (command === "open") await this.open(cx);
          else if (command === "close") closeOverview(true);
        } catch (e) {
          notify({ title: "Agents overview", body: String(e?.message ?? e), level: "error" });
        }
      }
    });
    // The bar and the measure block report the grid's size.
    cx.spawn(async (cx) => {
      for (;;) {
        await new Promise((resolve) => (bus.wake = resolve));
        this.reconcile(cx);
      }
    });
  }

  // ── controller ──────────────────────────────────────────────────────────

  async open(cx) {
    const n = nodes();
    if (!n) {
      notify({ title: "Agents overview", body: `This layout has no "${OVERVIEW}" stack child: add it from the agents-overview recipe.`, level: "warning" });
      return;
    }
    if (n.open || this.opening) return;
    this.opening = true;
    try {
      bus.from = focusNow();
      this.failed = null; // a write that didn't take before gets another go
      // Fresh: only the agents busy now. Tiles stay put while it's open.
      lastStatus.clear();
      finished.clear();
      await this.write(cx, busy());
      const now = nodes();
      if (now) run("layout.select", { stack: now.stack.id, child: OVERVIEW });
    } finally {
      this.opening = false;
    }
  }

  // Notes whether the overview is open in a space group, kept across restarts.
  remember(group, open) {
    if (this.opening || Boolean(this.openIn[group]) === open) return;
    if (open) this.openIn[group] = true;
    else delete this.openIn[group];
    localStorage.setItem("open", JSON.stringify(this.openIn));
  }

  // The shown space group changed. Picked on purpose (a pill, Alt+PageUp/Down),
  // each group shows what it showed when you left it: the overview, freshly
  // filled with its agents, or its panes. Followed (Alt+1-9, a notification:
  // you went to a space in another group), you went somewhere, so the overview
  // closes, as it does for any other move.
  switched(cx, n, from, to) {
    this.lastGroup = to;
    const pick = shared("space-groups")?.pick;
    const stamped = typeof pick?.at === "number";
    const picked = stamped && pick.at !== this.pickSeen && (pick.group ?? "") === to;
    if (stamped) this.pickSeen = pick.at;
    if (!picked) {
      if (n.open) {
        this.remember(from, false);
        closeOverview(false);
      }
      return;
    }
    // The pick also selects a space in the group, which moves the keyboard.
    this.settleUntil = Date.now() + 800;
    if (!this.openIn[to]) {
      if (n.open) { bus.from = null; showMain(); }
      return;
    }
    if (!n.open) {
      this.open(cx).catch((e) => notify({ title: "Agents overview", body: String(e?.message ?? e), level: "error" }));
      return;
    }
    bus.from = focusNow();
    this.write(cx, busy());
  }

  size() {
    return { width: bus.width || 1600, height: bus.height || 900 };
  }

  // Makes the grid show `list`, then waits (up to 2 s) until the window has it.
  write(cx, list) {
    const { width, height } = this.size();
    const cols = bestCols(list.length, width, height);
    const sig = signature(list, cols);
    // Most calls find the grid as it should be: nothing to queue.
    if (!this.writing && gridLook(nodes()?.grid) === sig) return Promise.resolve();
    const job = this.chain.then(async () => {
      if (gridLook(nodes()?.grid) === sig || sig === this.failed) return;
      this.writing = sig;
      try {
        if (!(await this.writeFile(gridChildren(list, cols)))) return;
        const took = await this.until(cx, () => gridLook(nodes()?.grid) === sig, 2000);
        this.failed = took ? null : sig;
      } finally {
        this.writing = null;
      }
    }).catch((e) => {
      notify({ title: "Agents overview", body: `Couldn't update the layout: ${String(e?.message ?? e)}`, level: "error" });
    });
    this.chain = job;
    return job;
  }

  // Replaces the grid's children in the shown layout's file. A file edit changes
  // only what it touches, so clicks (sizes, what's shown, the stack's
  // selection) stay. Tries again if the file changed under it.
  async writeFile(children) {
    const name = shared("layout");
    if (!name) return false;
    const path = `${appHome()}/layouts/${name}.json`;
    for (let attempt = 0; attempt < 3; attempt++) {
      const text = await readTextFile(path);
      if (!text) return false;
      const tree = JSON.parse(text);
      const grid = find(tree, GRID);
      if (!grid) return false;
      if (JSON.stringify(grid.children ?? []) === JSON.stringify(children)) return true;
      grid.children = children;
      try {
        await writeTextFile(path, JSON.stringify(tree, null, 2) + "\n", text);
        return true;
      } catch {}
    }
    return false;
  }

  async until(cx, test, ms) {
    for (let waited = 0; waited < ms; waited += 50) {
      if (test()) return true;
      await cx.sleep(50);
    }
    return test();
  }

  // After every render and every size report: follow a change of space group;
  // while open, follow a click on a tile's terminal, close when the keyboard
  // went somewhere else, and keep the tiles in step.
  reconcile(cx) {
    const n = nodes();
    if (!n) return;
    const group = shownGroup();
    const gid = group?.id ?? "";
    this.lastGroup ??= gid;
    if (gid !== this.lastGroup) return this.switched(cx, n, this.lastGroup, gid);
    this.remember(gid, n.open);
    if (!n.open) {
      this.wasOpen = false;
      return;
    }
    if (!this.wasOpen) {
      // Opened here, or shown again by the layout (a restart with it open).
      this.wasOpen = true;
      bus.from ??= focusNow();
    }
    const tiles = tileAddresses();
    const f = focused();
    // A click on a tile's terminal gives that terminal block the keyboard.
    if (f && !f.pane && f.terminal && tiles.includes(f.terminal)) return go(f.terminal);
    // Another space, tab or pane got the keyboard (the sidebar, the tab bar,
    // Ctrl+Tab): back to the panes, which show it. Right after a group pick, the
    // keyboard is still landing in that group's space.
    const from = bus.from;
    if (Date.now() < this.settleUntil) bus.from = focusNow();
    else if (f && from && (f.space !== from.space || f.tab !== from.tab || (f.pane && f.pane !== from.pane))) return closeOverview(false);
    if (this.writing) return;
    // Tiles stay while their agent does, whatever its status; agents that get
    // busy join. Only the shown group's.
    const mine = new Set(agents().filter(inGroup(group)).map((a) => a.address));
    const keep = new Set(tiles.filter((a) => mine.has(a)));
    const want = new Set(busy(group));
    const list = agents().map((a) => a.address).filter((a) => keep.has(a) || want.has(a));
    this.write(cx, list);
  }

  // ── render ──────────────────────────────────────────────────────────────

  render(cx) {
    const t = theme();
    if (this.role === "bar") return this.bar(t, cx);
    if (this.role === "tile") return this.tile(t);
    if (this.role === "empty") return this.empty(t);
    if (this.role === "measure") {
      return div().id("ao-measure").size_full().on_size_change((size) => {
        const zoom = settings()?.zoom || 1;
        const height = Math.round(size.height / zoom);
        if (height > 0 && height !== bus.height) { bus.height = height; poke(); }
      });
    }
    // The controller draws nothing; it reacts once this render is over.
    cx.timer.after(0, (cx) => {
      this.reconcile(cx);
      // The last size seen, so the first tiles after a restart already fit.
      const size = bus.width > 0 && bus.height > 0 ? JSON.stringify({ width: bus.width, height: bus.height }) : null;
      if (size && size !== this.savedSize) { this.savedSize = size; localStorage.setItem("size", size); }
    });
    return div();
  }

  bar(t, cx) {
    const open = Boolean(nodes()?.open);
    // Opening hands it the keyboard, so Esc and 1-9 work and typing doesn't go
    // into the hidden pane.
    // A group pick that keeps it open selects that group's space, which moves
    // the keyboard to a pane: take it back once that has landed.
    const group = shownGroup();
    const gid = group?.id ?? "";
    if (open && (!this.wasOpen || gid !== this.focusGroup)) {
      const take = () => { if (nodes()?.open) this.handle.focus(); };
      cx.timer.after(0, take);
      if (this.wasOpen) cx.timer.after(250, take);
    }
    this.wasOpen = open;
    this.focusGroup = gid;
    const list = tileAddresses();
    const all = new Map(agents().map((a) => [a.address, a]));
    const counts = {};
    for (const address of list) {
      const a = all.get(address);
      const s = a ? shownStatus(a) : null;
      if (s) counts[s] = (counts[s] ?? 0) + 1;
    }
    const close = div()
      .id("ao-close")
      .flex_none()
      .p(4)
      .rounded(5)
      .text_color(t.dim)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip("Back to the panes")
      .on_click((_e, cx) => { cx.stop_propagation(); closeOverview(true); })
      .child(svg("mods/pane/close.svg").size(14));
    return h_flex()
      .id("ao-bar")
      .size_full()
      .px(6)
      .gap(10)
      .items_center()
      .text_size(12)
      .track_focus(this.handle)
      .on_size_change((size) => {
        const zoom = settings()?.zoom || 1;
        const width = Math.round(size.width / zoom);
        if (width > 0 && width !== bus.width) { bus.width = width; poke(); }
      })
      .on_click(() => this.handle.focus())
      .on_key_down((ev, cx) => {
        const k = ev.key;
        const plain = !ev.modifiers?.control && !ev.modifiers?.alt && !ev.modifiers?.platform;
        if (k === "escape") closeOverview(true);
        else if (plain && /^[1-9]$/.test(k) && list[Number(k) - 1]) go(list[Number(k) - 1]);
        else return;
        cx.stop_propagation();
      })
      .child(svg(ICON).size(15).flex_none().text_color(t.muted))
      .child(div().flex_none().text_size(13).font_semibold().text_color(t.foreground).child("Agents overview"))
      .when(Boolean(group), (el) => el.child(div().flex_none().max_w(160).truncate().text_color(t.muted).child(`in ${group.name}`)))
      .children(["blocked", "done", "working", "idle"].filter((s) => counts[s]).map((s) =>
        h_flex().flex_none().gap(5).items_center().text_color(s === "idle" ? t.dim : t.muted)
          .child(glyph(t, s))
          .child(`${counts[s]} ${s === "blocked" ? "need you" : s}`)))
      .child(div().flex_1())
      .when(list.length > 0, (el) => el.child(h_flex().flex_none().gap(6).items_center().text_size(11).text_color(t.dim)
        .child("Click a tile to go there")
        .child(keyCap(t, list.length > 1 ? `1–${Math.min(9, list.length)}` : "1"))
        .child(keyCap(t, "Esc")).child("back")))
      .child(close);
  }

  tile(t) {
    const address = props()?.terminal ?? "";
    const a = agents().find((x) => x.address === address) ?? null;
    const status = a ? shownStatus(a) : null;
    const blocked = status === "blocked";
    const loud = blocked || status === "done"; // filled, so quiet text goes brighter
    const quiet = loud ? t.foreground : t.dim;
    const space = a ? spaces().find((s) => s.id === a.space) : null;
    const tab = space?.tabs.find((x) => x.id === a.tab);
    const name = a?.space_name || space?.name || address;
    const detail = a ? (a.pane_name || (tab?.named ? tab.name : clean(a.title)) || a.program?.name || "") : "";
    // Another machine's agent has its name in its address (`vps/t7`).
    const machine = space?.machine ?? (address.includes("/") ? address.split("/")[0] : null);
    const index = tileAddresses().indexOf(address);
    const pic = programIcon(a?.program, 14, t.foreground);
    return h_flex()
      .id("ao-head")
      .size_full()
      .px(10)
      .gap(8)
      .items_center()
      .relative()
      .bg(status === "done" ? t.done + "4d" : t.background)
      .border_b(1)
      .border_color(loud ? t[status] : t.border)
      .text_size(12)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => go(address))
      // Needs you: the whole header flashes.
      .when(blocked, (el) => el.child(div().absolute().inset_0().bg(t.blocked).loop("opacity", { from: 0.1, to: 0.55, period: 900 })))
      .when(index >= 0 && index < 9, (el) => el.child(div().flex_none().w(10).text_size(11).text_color(quiet).child(String(index + 1))))
      .when(Boolean(pic), (el) => el.child(pic))
      .when(Boolean(space), (el) => el.child(h_flex().size(14).flex_none().rounded(4).bg(spaceColor(t, space)).items_center().justify_center()
        .text_size(9).font_bold().text_color("#ffffff").child([...(space.name ?? "?")][0]?.toUpperCase() ?? "?")))
      .child(div().flex_shrink_1().min_w(40).max_w(220).truncate().font_medium().text_color(status === "idle" ? t.muted : t.foreground).child(name))
      .child(machineChip(t, machine, quiet))
      .child(div().flex_1().min_w(0).truncate().text_color(quiet).child(detail ? `· ${detail}` : ""))
      .when(Boolean(a?.since), (el) => el.child(div().flex_none().text_size(11).text_color(quiet).child(duration(Date.now() - a.since))))
      .child(badge(t, status));
  }

  empty(t) {
    const group = shownGroup();
    return v_flex()
      .size_full()
      .items_center()
      .justify_center()
      .gap(8)
      .child(svg(ICON).size(28).text_color(t.dim))
      .child(div().text_size(14).font_medium().text_color(t.muted).child(group ? `No agents at work in ${group.name}` : "No agents at work"))
      .child(div().text_size(12).text_color(t.dim).child("Agents show up here while they work, when they need you and when they finish."));
  }
}

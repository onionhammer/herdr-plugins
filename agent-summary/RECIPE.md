# Agent summary

See what each agent is working on, as "#123 - Increasing font size", wherever Herdr names it: the tab bar, the pane's header, the agents list and the agents overview.

## What you see

- **The tab bar.** A tab nobody named, or named after its program ("Claude Code"), shows its agent's work. The shown tab gets up to 360 px, the others 220 px. A name you gave a tab stays.
- **The pane's header.** The work in place of "Claude Code" (up to 520 px), then the folder. On the right, while the agent works or needs you, what it's doing right now ("Reading main.js") in 11 px `dim`.
- **The agents list.** Each agent that isn't idle has two lines, 44 px tall: its space (and the tab's name, if you gave it one), machine, time and status, then its work across the row's whole width in 11.5 px `muted`. Grouped by space, where the header already names the space, the work is the row's only line unless the tab has a name.
- **The agents overview.** Each tile's header has the work in `foreground` after the space's name, and what the agent is doing right now on the right.
- **Hover** any of them for the full text, with what it's doing right now.

## How it behaves

- **Idle agents don't show it.** Only one that's working, needs you or has finished unseen does. An idle one shows as it did before, on one line in the agents list. Looking at a finished agent makes it idle.
- **The words** are the title the agent gives its terminal. Claude Code names its task there. A title that only says the program's name, a path or `user@host` doesn't count, and the agent then shows as it did before.
- **The number** is the pull request or issue the title mentions, moved to the front: "PR 519 security review" becomes "#519 - Security review". If the title mentions none, it's the number the git branch is named after (`issue-123`, `pr/123`, `erik/123-font-size`). With neither, there's no number.
- **A title stays as written** when it mentions several numbers or wouldn't read without its own ("Tests for #12").
- **What it's doing right now** is the message in the agent's status report (OSC 7501 `msg`).

## Built from

- **`summary.js`**, here, has no imports. `summary({ title, program, branch, status, report })` gives `{ text, task, number, now }` or null, and `details(summary, ...more)` gives the tooltip. A mod can't import from another mod's folder, so each one below has its own copy. Change it here, then copy it to them; the test fails when a copy in this repo differs.
- **`space-groups-agents`** ([space-groups](../space-groups/)), **`drag-split-header`** ([drag-split](../drag-split/)) and **`agents-overview`** ([agents-overview](../agents-overview/)) already use it. `report` comes from `terminals()`, `branch` from `panes()`.
- **The tab bar.** Herdr's `tabs` mod is read-only, so clone it (`herdr-app do mod.clone '{"name":"tabs","as":"my-tabs"}'`), point the layout's `tabs` block at `my-tabs`, and copy `summary.js` into `mods/my-tabs/`. Then, in the clone:

  ```js
  // imports: add terminals to the "herdr" import, and
  import { summary, details } from "./summary.js";

  // in render(), before `const item = …`
  const open = panes(), reports = new Map(terminals().map(x => [x.address, x.report]));

  // in item(), in place of the lines that set `program` and `name`
  const lead = open.find(p => p.tab === c.id && p.program?.agent), program = (lead ?? open.find(p => p.tab === c.id))?.program;
  const work = lead ? summary({ ...lead, report: reports.get(lead.terminal) }) : null;
  const auto = !c.named || c.name === program?.name;
  const name = auto && work ? work.text : /^tb\d+$/.test(c.name) ? program?.name ?? "Terminal" : c.name;

  // the name's div
  .when(Boolean(work), el => el.tooltip(details(work)))
  .child(div().max_w(auto && work ? (c.active ? 360 : 220) : 170).truncate().child(c.zoomed ? `${name} Z` : name))
  ```

## Limits

- It doesn't ask GitHub. An agent whose title and branch have no number shows none, even if its branch has a pull request.
- It's as good as the agent's title. An agent that doesn't set one shows as before.

## Check

- `node --test agent-summary/summary.test.mjs` passes.
- `herdr-app check` passes for the three mods and for the patched `my-tabs`.

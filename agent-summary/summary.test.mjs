// node --test agent-summary/summary.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const at = (path) => new URL(path, import.meta.url);
const source = readFileSync(at("summary.js"), "utf8");
const { summary, branchNumber, details } = await import(`data:text/javascript,${encodeURIComponent(source)}`);

const claude = { key: "claude", name: "Claude Code" };
const text = (title, branch) => summary({ title, branch, program: claude })?.text ?? null;

test("the title's number goes first", () => {
  assert.equal(text("Multiple team support (#145)"), "#145 - Multiple team support");
  assert.equal(text("PR 519 security review follow-up"), "#519 - Security review follow-up");
  assert.equal(text("c2c-exchange PR 1726 performance"), "#1726 - c2c-exchange performance");
  assert.equal(text("#123: increasing font size"), "#123 - Increasing font size");
  assert.equal(text("✳ Issue #7 login"), "#7 - Login");
});

test("a title that needs its number, or has several, stays as written", () => {
  assert.equal(text("Tests for #12"), "Tests for #12");
  assert.equal(text("Tests for PR 12 on Windows"), "Tests for PR 12 on Windows");
  assert.equal(text("Review PR 519", "fix/77-other"), "Review PR 519");
  assert.equal(text("Merge #12 and #13"), "Merge #12 and #13");
  assert.equal(text("PR 519"), "PR 519");
});

test("without one, the branch's number", () => {
  assert.equal(text("Increasing font size", "erik/123-font-size"), "#123 - Increasing font size");
  assert.equal(branchNumber("issue-42"), "42");
  assert.equal(branchNumber("erik/pr/42"), "42");
  for (const b of ["main", "2026-12-31", "release/1.2", "v2-login", "sprint-12", null]) assert.equal(branchNumber(b), null);
});

test("numbers that aren't references are left alone", () => {
  assert.equal(text("Upgrade to v0.18.0"), "Upgrade to v0.18.0");
  assert.equal(text("C#12 features"), "C#12 features");
});

test("null when the title says nothing", () => {
  for (const t of ["", null, "✳ Claude Code", "claude", "~/projects/x", "C:\\Users\\x", "erik@mac:~"]) assert.equal(text(t, "issue-1"), null);
});

test("null when idle", () => {
  const s = (status) => summary({ title: "Fix login (#7)", program: claude, status })?.text ?? null;
  assert.equal(s("idle"), null);
  for (const status of ["working", "blocked", "done"]) assert.equal(s(status), "#7 - Fix login");
});

test("now, only while it's busy", () => {
  const s = (status) => summary({ title: "Fix login", program: claude, status, report: { msg: "Reading\n main.js" } });
  assert.equal(s("working").now, "Reading main.js");
  assert.equal(s("done").now, null);
  assert.equal(details(s("working"), "~/x"), "Fix login\nReading main.js\n~/x");
});

test("the mods' copies are this file", () => {
  for (const m of ["agents-overview/mods/agents-overview", "space-groups/mods/space-groups-agents", "drag-split/mods/drag-split-header"]) {
    assert.equal(readFileSync(at(`../${m}/summary.js`), "utf8"), source, m);
  }
});

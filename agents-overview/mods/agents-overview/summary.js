// What an agent is working on, in one line: "#123 - Increasing font size".
//
// The words are the title the agent gives its terminal (Claude Code names its
// task there). The number is the pull request or issue that title mentions,
// else the one its git branch is named after. Nothing is looked up.
//
// The same file sits in every mod that shows it (a mod can't import from
// another): the original is agent-summary/summary.js in herdr-plugins.

const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}#]+/u, "").trim();
const capital = (s) => s.replace(/^\p{Ll}(?=\p{Ll}*(\s|$))/u, (c) => c.toUpperCase());

// The title when it says something: not the program's own name, a path or a prompt.
function telling(title, program) {
  const live = clean(title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const low = live.toLowerCase();
  if (!live || path || /^\S+@\S+/.test(live) || low === program?.name?.toLowerCase() || low === program?.key) return null;
  return live;
}

const KIND = "(?:pull request|PR|MR|issue)";
const MENTION = new RegExp(`\\(\\s*(?:${KIND}\\s*)?#(\\d+)\\s*\\)|\\b${KIND}\\s*#?(\\d+)\\b|(?<![\\p{L}\\p{N}/&])#(\\d+)\\b`, "giu");
// Words that need the number after them: "Tests for #12" can't lose it.
const LEANS = /(?:^|\s)(?:for|in|of|on|to|from|and|with|by|or|than|after|before|into|vs)$/i;

// The title's number, and the title without it. More than one number, or a
// title that wouldn't read without it, stays as written (number: null).
function split(title) {
  const found = [...title.matchAll(MENTION)];
  if (!found.length) return { number: null, rest: title, mentions: false };
  const whole = { number: null, rest: title, mentions: true };
  if (found.length > 1) return whole;
  const m = found[0];
  const before = title.slice(0, m.index).trim();
  const after = title.slice(m.index + m[0].length).replace(/^[\s:,\-\u2013\u2014\u00b7]+/, "").trim();
  if (!m[0].startsWith("(") && before && (!after || LEANS.test(before))) return whole;
  const rest = `${before} ${after}`.trim();
  return rest ? { number: m[1] ?? m[2] ?? m[3], rest: capital(rest), mentions: true } : whole;
}

// "issue-123", "erik/pr/123" or "fix/123-font-size", but not a date or a version.
export function branchNumber(branch) {
  const b = branch ?? "";
  return (/(?:^|[/_-])(?:issue|issues|pr|gh)[-_/]?(\d+)(?=$|[-_/])/i.exec(b) ?? /(?:^|\/)(\d+)[-_](?=[a-z])/i.exec(b))?.[1] ?? null;
}

// { text, task, number, now } or null when the agent is idle or hasn't said. `now` is what
// it's doing this moment ("Reading main.js"), while it works or needs you.
export function summary({ title, program, branch, status, report }) {
  const live = status === "idle" ? null : telling(title, program);
  if (!live) return null;
  const { number: own, rest, mentions } = split(live);
  const number = own ?? (mentions ? null : branchNumber(branch));
  const busy = status === "working" || status === "blocked";
  const now = busy && typeof report?.msg === "string" ? report.msg.replace(/\s+/g, " ").trim() : "";
  return { text: number ? `#${number} - ${rest}` : rest, task: rest, number, now: now || null };
}

// The tooltip: everything a row may have had to cut.
export const details = (s, ...more) => [s?.text, s?.now, ...more].filter(Boolean).join("\n");

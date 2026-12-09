// Claude's replies are Markdown. Read as-is, a voice says "asterisk asterisk",
// spells out URLs and reads code character by character. speakable() turns a
// reply into plain sentences; chunks() cuts them into pieces the speech server
// makes quickly, the first one short so the voice starts soon.

const CODE_BLOCK = "Code block skipped.";

// Symbols a voice would name oddly, or not at all.
const SYMBOLS = [
  [/\s*(?:→|->|=>|⟶)\s*/g, " to "],
  [/\s*(?:←|<-)\s*/g, " from "],
  [/\s*≈\s*/g, " about "],
  [/\s*≠\s*/g, " is not "],
  [/\s*≤\s*/g, " at most "],
  [/\s*≥\s*/g, " at least "],
  [/×/g, " by "],
  [/[✓✔✅]/g, ""],
  [/[✗✘❌]/g, ""],
  [/…/g, "..."],
  [/[•·]/g, ","],
];

function host(url) {
  const m = /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/\s]+@)?([^/:?#\s]+)/i.exec(url);
  return m ? m[1].replace(/^www\./, "") : "a link";
}

// One line of Markdown, as words.
function inline(line) {
  return line
    .replace(/<\/?[a-z][^>]*>/gi, " ") // HTML tags
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1") // images: their alt text
    .replace(/\[([^\]]+)\]\((?:[^()]|\([^)]*\))*\)/g, "$1") // links: their text
    .replace(/<?(https?:\/\/[^\s>)]+)>?/g, (_, url) => host(url))
    .replace(/`+([^`]+)`+/g, "$1") // inline code: its text
    .replace(/(\*\*|__)(.+?)\1/g, "$2") // bold
    .replace(/(^|[^\w*])[*_]([^*_\s][^*_]*?)[*_](?=[^\w*]|$)/g, "$1$2") // italics
    .replace(/~~(.+?)~~/g, "$1")
    .replace(/\\([\\`*_{}\[\]()#+\-.!|>])/g, "$1"); // escapes
}

// A sentence ends with punctuation, so the voice pauses between list items,
// headings and table rows.
function closed(text) {
  const t = text.trim();
  return !t || /[.!?:;,]$/.test(t) ? t : t + ".";
}

export function speakable(markdown) {
  const out = [];
  let paragraph = [];
  const flush = () => {
    if (paragraph.length) out.push(closed(paragraph.join(" ")));
    paragraph = [];
  };
  let fence = null;
  for (const raw of String(markdown ?? "").replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    const open = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (open && open[1][0] === fence[0] && open[1].length >= fence.length) fence = null;
      continue;
    }
    if (open) {
      flush();
      fence = open[1];
      if (out[out.length - 1] !== CODE_BLOCK) out.push(CODE_BLOCK);
      continue;
    }
    const text = line.trim();
    if (!text || /^([-*_])(\s*\1){2,}$/.test(text)) { flush(); continue; } // blank, or a rule
    if (/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(text)) continue; // a table's |---|
    if (text.startsWith("|")) { // a table row: its cells, one after another
      flush();
      const cells = text.replace(/^\||\|$/g, "").split("|").map((c) => inline(c).trim()).filter(Boolean);
      if (cells.length) out.push(closed(cells.join(", ")));
      continue;
    }
    const heading = /^#{1,6}\s+(.*)$/.exec(text);
    if (heading) { flush(); out.push(closed(inline(heading[1]))); continue; }
    const item = /^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/.exec(text);
    if (item) { flush(); out.push(closed(inline(item[1]))); continue; }
    paragraph.push(inline(text.replace(/^(>\s?)+/, "")));
  }
  flush();
  let text = out.join(" ");
  for (const [re, to] of SYMBOLS) text = text.replace(re, to);
  return text.replace(/\s+([.,!?;:])/g, "$1").replace(/\s{2,}/g, " ").trim();
}

// Sentences, grouped into pieces of at most `size` characters (the first one at
// most `first`). A sentence longer than a piece is cut at a comma or a space.
export function chunks(text, first = 220, size = 700) {
  // A sentence ends at . ! or ? followed by a space (not the dot in "auth.ts").
  const sentences = String(text).match(/[\s\S]+?(?:[.!?]+["')\]]*(?=\s|$)|$)\s*/g) ?? [];
  const pieces = [];
  let cur = "";
  const limit = () => (pieces.length ? size : first);
  const push = () => { if (cur.trim()) pieces.push(cur.trim()); cur = ""; };
  for (let s of sentences) {
    while (s.length > limit()) {
      if (cur) push();
      const max = limit();
      const cut = Math.max(s.lastIndexOf(", ", max), s.lastIndexOf(" ", max));
      const at = cut > max / 3 ? cut + 1 : max;
      cur = s.slice(0, at);
      push();
      s = s.slice(at);
    }
    if (cur.length + s.length > limit()) push();
    cur += s;
  }
  push();
  return pieces;
}

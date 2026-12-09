// Read aloud: speaks Claude's replies. The speaker on a Claude pane's header is
// a toggle: click it and that pane is followed. Its last reply is read now (or,
// if Claude is mid-turn, the reply it's working on once it lands), and every
// reply after that, until you click it again. Replies from several followed
// panes are read one after another. While a pane's reply is read, a skip
// button beside its speaker skips that reply; the pane stays followed. From
// the palette: "Read aloud: follow the focused agent" (the same toggle), "Read
// aloud: read the focused agent's last reply" (once), "Read aloud: skip this
// reply" (the one being read, whichever pane; the next waiting one starts),
// "Read aloud: stop" (silence now and drop the waiting ones, following stays
// on) and "Read aloud: turn on or off" (hides the speakers and stops everything).
//
// A followed pane's new reply is read only once you look at it. Herdr marks a
// turn that ends while you aren't looking "done" (the dot), and "idle" when you
// look: a reply that lands while its agent is done waits, and is read the moment
// it turns idle. One that ends while you're looking is read at once.
//
// Where the words come from: Herdr can't see Claude's reply, so the Claude Code
// plugin claude-plugins/read-aloud writes it at the end of each turn to
//   <app home>/read-aloud/replies/<terminal>.json      ({ text, at, turn })
// (on the agent's own machine, for a space on another one). A followed agent
// going from working to idle or done means a turn ended: its reply is read
// when the file has a turn not read yet.
//
// Where the voice comes from: an OpenAI-style speech server (POST
// <url>/audio/speech, e.g. Kokoro behind llama-swap), set in
//   <app home>/read-aloud/config.json   { url, key, model, voice, speed, rewrite }
// The reply is made fit to hear (speech.js) and cut into pieces; each piece is
// fetched with curl while the one before plays, so the voice starts within a
// second and long replies don't wait for the whole thing.
//
// Fit to hear: rules say a path as its file's name, drop hashes, read code's
// names as words and so on. With "rewrite" set to a chat model (on the same
// server unless it says otherwise), the model first rewrites the reply for
// listening, a section at a time (POST <url>/chat/completions), the first one
// short; later sections are rewritten while earlier ones play. If it fails or
// takes too long, the rest of that reply is read by the rules alone.
//   "rewrite": "<model>"  or  { model, url, key, timeout (seconds, 10), body }
// body is merged into each request; by default it turns off Qwen-style thinking.
//
// Brief: with "summarize" true (or a number of words, 40 by default) and a
// "rewrite" model, a reply longer than that is summed up by the model in a few
// spoken sentences, and only the summary is read. If that fails, the whole
// reply is read, by the rules.
//
// Playing: Windows' own player (System.Media.SoundPlayer, through
// powershell.exe), afplay on macOS, pw-play / paplay / aplay / ffplay on Linux.
// The player writes its process id first, so stopping kills it.
//
// One copy, the "controller", floats on the layout root and draws nothing:
// floats are always shown, so it gets read-aloud.toggle / .follow / .read /
// .skip / .stop. Shared state, for the pane header's buttons:
//   "read-aloud"         { enabled }                 the on/off switch
//   "read-aloud.follow"  { [terminal]: true }        the followed panes' terminals (kept across restarts)
//   "read-aloud.now"     { terminal, state } | null  what's being read: "loading" | "playing"
//   "read-aloud.ask"     { terminal, at }            a speaker's click: toggle following that
//                                                    terminal (or stop it, if it's read once)
//   "read-aloud.skip"    { terminal, at }            a skip button's click: skip that terminal's
//                                                    reply, if it's the one being read

import { View, div } from "gpui-kit";
import {
  agents, appHome, checking, exec, focused, machines, nextCommand, notify, readTextFile, setShared, shared,
  terminals, window,
} from "herdr";
import * as fs from "fs/promises";
import { REWRITE, briefOf, chunks, sections, speakable, summaryPrompt, wordCount } from "./speech.js";

const STATE = "read-aloud";
const FOLLOW = "read-aloud.follow";
const NOW = "read-aloud.now";
const ASK = "read-aloud.ask";
const SKIP = "read-aloud.skip";
const TITLE = "Read aloud";

const DEFAULTS = { url: "http://localhost:8100/v1", key: "", model: "tts", voice: "af_heart", speed: 1, rewrite: null, summarize: false };

// Merged into each rewrite request unless config.rewrite.body says otherwise:
// thinking takes seconds, and a rewrite doesn't need it.
const THINKING_OFF = { chat_template_kwargs: { enable_thinking: false } };

// A summary's most words, or null for reading the whole reply.
function summaryWords(config) {
  const n = config.summarize;
  if (n === true) return 40;
  return typeof n === "number" && n >= 5 ? Math.round(n) : null;
}

// The rewriting model's settings, or null when there isn't one.
function rewriter(config) {
  const r = typeof config.rewrite === "string" ? { model: config.rewrite } : config.rewrite;
  if (!r?.model) return null;
  const timeout = Number(r.timeout);
  return {
    model: String(r.model),
    url: String(r.url || config.url),
    key: r.key ?? config.key,
    timeout: timeout > 0 ? timeout : 10,
    body: r.body && typeof r.body === "object" ? r.body : THINKING_OFF,
  };
}

const slashes = (p) => (p ?? "").replace(/\\/g, "/");
const home = (...parts) => [slashes(appHome()).replace(/\/+$/, ""), "read-aloud", ...parts].join("/");

// Plays $2 after writing this shell's pid to $1 (exec keeps the pid for the player).
const PLAY_SH = `echo $$ > "$1"
for p in afplay pw-play paplay; do command -v "$p" >/dev/null 2>&1 && exec "$p" "$2"; done
command -v aplay >/dev/null 2>&1 && exec aplay -q "$2"
command -v ffplay >/dev/null 2>&1 && exec ffplay -nodisp -autoexit -loglevel quiet "$2"
echo "no audio player found (afplay, pw-play, paplay, aplay or ffplay)" >&2
exit 127`;

// A message for the person, as it is.
class Problem extends Error {}
const reason = (e) => (e instanceof Problem ? e.message : String(e?.message ?? e));

const NO_REPLY = "No reply saved for this terminal yet. Claude Code saves its last reply once the read-aloud Claude Code plugin is loaded (claude-plugins/read-aloud).";
const quotePs = (s) => `'${s.replace(/'/g, "''")}'`;
const isWindows = () => window()?.platform === "windows";
const settled = (status) => status === "idle" || status === "done";

// "t6q" is this computer's; "macstudio/t68" is t68 on macstudio.
function split(address) {
  const i = address.lastIndexOf("/");
  return i < 0 ? { machine: null, id: address } : { machine: address.slice(0, i), id: address.slice(i + 1) };
}

// The reply Claude Code saved for this terminal, or null.
async function loadReply(address) {
  const { machine, id } = split(address);
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return null;
  let text = null;
  if (!machine) {
    text = await readTextFile(home("replies", `${id}.json`));
  } else {
    const r = await exec("sh", ["-c", 'cat "${HERDR_APP_HOME:-$HOME/.config/herdr-app}/read-aloud/replies/$1.json" 2>/dev/null', "sh", id], { on: machine, timeout: 15000 });
    if (r.code === 0) text = r.stdout;
  }
  if (!text) return null;
  try {
    const reply = JSON.parse(text);
    return typeof reply?.text === "string" ? reply : null;
  } catch {
    return null;
  }
}

async function loadConfig() {
  const file = home("config.json");
  const text = await readTextFile(file);
  if (text == null) return { ...DEFAULTS, file, missing: true };
  let config;
  try {
    config = JSON.parse(text);
  } catch (e) {
    throw new Problem(`${file} isn't valid JSON: ${e?.message ?? e}`);
  }
  return { ...DEFAULTS, ...config, file, missing: false };
}

async function kill(pid) {
  try {
    if (isWindows()) await exec("taskkill", ["/PID", pid, "/T", "/F"], { timeout: 5000 });
    else await exec("kill", [pid], { timeout: 5000 });
  } catch {}
}

const follows = () => shared(FOLLOW) ?? {};

function setFollow(terminal, on) {
  const next = { ...follows() };
  if (on) next[terminal] = true;
  else delete next[terminal];
  setShared(FOLLOW, next);
}

export default class ReadAloud extends View {
  init(_props, cx) {
    this.run = 0; // numbers each reading, so a stopped one knows it is no longer wanted
    this.current = null; // { terminal, run } being read
    this.player = null; // { pidFile, done } while a piece plays
    this.queue = []; // { terminal, reply } waiting their turn
    this.seen = {}; // terminal → the turn id of the reply read last (or there when following began)
    this.prev = {}; // terminal → { status, since } at the last look, to see a turn end
    this.fetching = new Set(); // terminals whose new reply is being waited for
    this.pending = {}; // terminal → a new reply waiting for you to look at its pane
    this.pruned = Date.now(); // the last time follows of gone terminals were dropped
    this.askSeen = shared(ASK)?.at ?? 0; // an ask from before this start is history
    this.skipSeen = shared(SKIP)?.at ?? 0; // and so is a skip
    this.told = null; // the last model trouble told about, so it's said once
    if (checking()) return;
    if (shared(STATE) == null) setShared(STATE, { enabled: true });
    if (shared(NOW)) setShared(NOW, null);
    cx.spawn(async () => {
      await fs.mkdir(home("audio"), { recursive: true });
      // Pieces a reading cut short by a quit or a reload left behind.
      for (const name of await fs.readdir(home("audio")).catch(() => [])) await fs.unlink(home("audio", name)).catch(() => {});
      if ((await readTextFile(home("config.json"))) == null) {
        await fs.writeFile(home("config.json"), JSON.stringify(DEFAULTS, null, 2) + "\n");
      }
    });
    // Followed panes from before this start: their current reply has been heard.
    cx.spawn(async () => {
      for (const terminal of Object.keys(follows())) {
        const reply = await loadReply(terminal).catch(() => null);
        if (!(terminal in this.seen)) this.seen[terminal] = reply?.turn ?? null;
      }
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "toggle") this.toggle(cx);
        else if (command === "stop") cx.spawn((cx) => this.silence(cx));
        else if (command === "skip") cx.spawn((cx) => this.skip(cx, null));
        else if (command === "read" || command === "follow") {
          const terminal = focused()?.terminal;
          if (!this.enabled()) notify({ title: TITLE, body: "Read aloud is off. Turn it on from the palette first.", level: "info", timeout: 4000 });
          else if (!terminal) notify({ title: TITLE, body: "Focus Claude's terminal first.", level: "info", timeout: 4000 });
          else if (command === "read") cx.spawn((cx) => this.readOnce(cx, terminal));
          else cx.spawn((cx) => this.toggleFollow(cx, terminal));
        }
      }
    });
  }

  enabled() {
    return shared(STATE)?.enabled === true;
  }

  now(value) {
    const v = value ?? null;
    if (JSON.stringify(shared(NOW) ?? null) !== JSON.stringify(v)) setShared(NOW, v);
  }

  toggle(cx) {
    const on = !this.enabled();
    setShared(STATE, { ...(shared(STATE) ?? {}), enabled: on });
    if (!on) {
      this.pending = {};
      cx.spawn((cx) => this.silence(cx));
    }
    notify({
      title: on ? "Read aloud is on" : "Read aloud is off",
      body: on ? "Click the speaker on a Claude pane to have its replies read aloud." : "Turn it back on from the palette: Read aloud: turn on or off.",
      level: "info",
      timeout: 4000,
    });
  }

  // ── what to read ─────────────────────────────────────────────────────────

  // The header's speaker: follow this pane, or stop following it.
  async toggleFollow(cx, terminal) {
    if (follows()[terminal]) {
      setFollow(terminal, false);
      delete this.pending[terminal];
      this.queue = this.queue.filter((q) => q.terminal !== terminal);
      if (this.current?.terminal === terminal) {
        await this.stopCurrent(cx);
        this.pump(cx);
      }
      return;
    }
    // A pane read once (from the palette): the click stops it.
    if (this.current?.terminal === terminal) {
      await this.stopCurrent(cx);
      this.pump(cx);
      return;
    }
    setFollow(terminal, true);
    const agent = agents().find((a) => a.address === terminal);
    if (agent) this.prev[terminal] = { status: agent.status, since: agent.since };
    const reply = await loadReply(terminal).catch(() => null);
    this.seen[terminal] = reply?.turn ?? null;
    // Mid-turn, the last reply is old news: the one being worked on comes next.
    if (agent && !settled(agent.status)) return;
    if (reply) await this.readNow(cx, terminal, reply);
  }

  async readOnce(cx, terminal) {
    const reply = await loadReply(terminal).catch(() => null);
    if (!reply) return notify({ title: TITLE, body: NO_REPLY, level: "error" });
    if (reply.turn) this.seen[terminal] = reply.turn;
    await this.readNow(cx, terminal, reply);
  }

  // Asked for by a click: in front of the queue, cutting off what's playing.
  async readNow(cx, terminal, reply) {
    if (this.current) await this.stopCurrent(cx);
    this.queue = this.queue.filter((q) => q.terminal !== terminal);
    this.speak(cx, terminal, reply);
  }

  // A followed pane's new reply: after whatever is being read.
  enqueue(cx, terminal, reply) {
    this.queue = this.queue.filter((q) => q.terminal !== terminal);
    this.queue.push({ terminal, reply });
    this.pump(cx);
  }

  pump(cx) {
    if (this.current || this.closed || !this.enabled()) return;
    const next = this.queue.shift();
    if (next) this.speak(cx, next.terminal, next.reply);
  }

  // After each render: did a followed agent finish a turn?
  watch(cx) {
    const on = this.enabled();
    const follow = follows();
    for (const a of agents()) {
      if (!follow[a.address]) continue;
      const prev = this.prev[a.address];
      this.prev[a.address] = { status: a.status, since: a.since };
      // While it's off, only keep up, so turning it on doesn't read a turn from then.
      if (!on || !prev || !settled(a.status)) continue;
      // Working → idle or done is a turn's end. So is a new `since` while settled:
      // a whole turn passed between two looks. Done → idle (being looked at) isn't.
      if (!settled(prev.status) || (a.since != null && a.since !== prev.since)) {
        cx.spawn((cx) => this.fetchNew(cx, a.address));
      }
    }
    if (on) this.deliver(cx);
    if (Date.now() - this.pruned > 60000) this.prune();
  }

  // The turn just ended; Claude Code writes its reply as it does. Wait for it.
  async fetchNew(cx, terminal) {
    if (this.fetching.has(terminal)) return;
    this.fetching.add(terminal);
    try {
      for (let i = 0; i < 12; i++) {
        if (!follows()[terminal] || !this.enabled()) return;
        const reply = await loadReply(terminal).catch(() => null);
        if (reply?.turn && reply.turn !== this.seen[terminal]) {
          this.seen[terminal] = reply.turn;
          this.pending[terminal] = reply;
          this.deliver(cx);
          return;
        }
        await cx.sleep(500);
      }
    } finally {
      this.fetching.delete(terminal);
    }
  }

  // New replies whose pane you're looking at (its agent idle, not done) go to
  // the queue. Ones still unlooked at wait. A pane no longer followed, whose
  // agent is gone, or that started another turn first drops its reply.
  deliver(cx) {
    for (const terminal of Object.keys(this.pending)) {
      const agent = agents().find((a) => a.address === terminal);
      if (!follows()[terminal] || !agent || !settled(agent.status)) delete this.pending[terminal];
      else if (agent.status === "idle") {
        const reply = this.pending[terminal];
        delete this.pending[terminal];
        this.enqueue(cx, terminal, reply);
      }
    }
  }

  // Forget followed terminals of this computer that have ended. (Another
  // machine's are kept: it may just be out of reach.)
  prune() {
    this.pruned = Date.now();
    if (machines().find((m) => m.name == null)?.layout !== "ready") return;
    const live = new Set(terminals().map((t) => t.address));
    const follow = follows();
    const gone = Object.keys(follow).filter((t) => !split(t).machine && !live.has(t));
    if (!gone.length || !live.size) return;
    const next = { ...follow };
    for (const t of gone) { delete next[t]; delete this.seen[t]; delete this.prev[t]; delete this.pending[t]; }
    setShared(FOLLOW, next);
  }

  // ── reading ──────────────────────────────────────────────────────────────

  async speak(cx, terminal, reply) {
    const run = ++this.run;
    this.current = { terminal, run };
    const live = () => this.current?.run === run && !this.closed;
    const tag = `${Date.now().toString(36)}-${run}`;
    const files = [];
    this.now({ terminal, state: "loading" });
    try {
      const config = await loadConfig();
      await fs.mkdir(home("audio"), { recursive: true });
      // Each section's words, worked out one after another (the model takes one
      // request at a time well), starting now, ahead of the voice.
      const how = { rewriter: rewriter(config) };
      let parts = sections(reply.text);
      // Brief: a long reply's summary instead, when it can be had.
      const words = summaryWords(config);
      if (words && wordCount(speakable(reply.text)) > words) {
        const summary = await this.summaryOf(how, reply.text, words, `${tag}-s`);
        if (!live()) return;
        if (summary) parts = [{ markdown: summary, rewrite: false }];
      }
      let chain = Promise.resolve();
      const texts = parts.map((section, i) => {
        const p = chain.then(() => (live() ? this.wordsFor(section, how, `${tag}-r${i}`) : ""));
        chain = p.catch(() => {}); // also keeps a section no one waits for any more from going unheard
        return p;
      });
      // The pieces to speak, as their sections' words come; the first one short.
      const pieces = (async function* () {
        let started = false;
        for (const p of texts) {
          for (const piece of chunks(await p, started ? 700 : 220, 700)) {
            started = true;
            yield piece;
          }
        }
      })();
      let n = 0;
      const fetchPiece = async () => {
        const { value, done } = await pieces.next();
        return done ? null : this.synth(config, value, `${tag}-${n++}`, files);
      };
      let next = fetchPiece();
      next.catch(() => {}); // awaited below; this only keeps a failure from going unheard meanwhile
      for (let i = 0; ; i++) {
        const wav = await next;
        if (!live()) return;
        if (!wav) {
          if (i === 0) throw new Problem("Claude's last reply has nothing to read.");
          break;
        }
        next = fetchPiece();
        next.catch(() => {});
        if (i === 0) this.now({ terminal, state: "playing" });
        await this.play(wav, `${tag}-p${i}`, live, files);
        if (!live()) return;
      }
    } catch (e) {
      if (live()) notify({ title: TITLE, body: e instanceof Problem ? e.message : String(e?.message ?? e), level: "error" });
    } finally {
      for (const f of files) await fs.unlink(f).catch(() => {});
      if (this.current?.run === run) {
        this.current = null;
        this.now(null);
        this.pump(cx);
      }
    }
  }

  // A section's words to speak: rewritten for listening by the model, then
  // tidied by the rules; or the rules alone, for a code block, without a model,
  // or once the model has failed in this reading.
  async wordsFor(section, how, name) {
    if (section.rewrite && how.rewriter) {
      try {
        return speakable(await this.rewrite(how.rewriter, section.markdown, name));
      } catch (e) {
        how.rewriter = null;
        this.tell(`Reading the reply as written, without rewriting it for listening: ${reason(e)}`);
      }
    }
    return speakable(section.markdown);
  }

  // The reply summed up by the model in at most `words` words, or null (said
  // why) when there's no model or it fails; then the model isn't asked again in
  // this reading.
  async summaryOf(how, markdown, words, name) {
    if (!how.rewriter) {
      this.tell(`Reading the whole reply: summaries need a chat model. Set "rewrite" in ${home("config.json")}.`);
      return null;
    }
    try {
      const text = await this.chat(how.rewriter, summaryPrompt(words), briefOf(markdown), 60 + words * 3, name);
      // Well past what was asked for: it did something other than sum up.
      if (wordCount(text) > words * 2 + 20) throw new Problem(`${how.rewriter.model}'s summary came back far longer than ${words} words.`);
      return text;
    } catch (e) {
      how.rewriter = null;
      this.tell(`Reading the whole reply, as written: couldn't sum it up: ${reason(e)}`);
      return null;
    }
  }

  // Says what went wrong with the model, once for each different thing.
  tell(message) {
    if (message === this.told) return;
    this.told = message;
    notify({ title: TITLE, body: message, level: "info", timeout: 8000 });
  }

  // A section of Markdown, rewritten for listening by the chat model.
  async rewrite(rw, markdown, name) {
    const text = await this.chat(rw, REWRITE, markdown, Math.min(4000, 200 + Math.ceil(markdown.length / 2)), name);
    // Far longer than what it was given: it did something other than rewrite.
    if (text.length > markdown.length * 2 + 400) throw new Problem(`${rw.model}'s rewrite came back far longer than the reply.`);
    return text;
  }

  // One answer from the chat model. It can outlast a stopped reading, so it
  // removes its own files.
  async chat(rw, system, user, maxTokens, name) {
    const req = home("audio", `${name}.json`);
    const out = home("audio", `${name}.out`);
    try {
      return await this.ask(rw, system, user, maxTokens, req, out);
    } finally {
      await fs.unlink(req).catch(() => {});
      await fs.unlink(out).catch(() => {});
    }
  }

  async ask(rw, system, user, maxTokens, req, out) {
    await fs.writeFile(req, JSON.stringify({
      temperature: 0.2,
      max_tokens: maxTokens,
      ...rw.body,
      model: rw.model,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
    }));
    const url = `${rw.url.replace(/\/+$/, "")}/chat/completions`;
    const args = ["-sS", "--fail-with-body", "--max-time", String(rw.timeout), "-o", out,
      "-H", "Content-Type: application/json", "--data-binary", `@${req}`];
    if (rw.key) args.push("-H", `Authorization: Bearer ${rw.key}`);
    args.push(url);
    let r;
    try {
      r = await exec("curl", args, { timeout: (rw.timeout + 10) * 1000 });
    } catch (e) {
      throw new Problem(`couldn't run curl: ${e?.message ?? e}`);
    }
    const body = (await readTextFile(out).catch(() => null))?.trim() ?? "";
    let answer = null;
    try { answer = JSON.parse(body); } catch {}
    if (r.code !== 0) {
      const said = answer?.error?.message || body.slice(0, 300) || r.stderr.trim() || `curl exited with ${r.code}`;
      throw new Problem(`${rw.model} at ${url} didn't answer: ${said}`);
    }
    const text = String(answer?.choices?.[0]?.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
    if (!text) throw new Problem(`${rw.model} answered with no text.`);
    return text;
  }

  // One piece of text to a WAV file, by the speech server.
  async synth(config, text, name, files) {
    const req = home("audio", `${name}.json`);
    const wav = home("audio", `${name}.wav`);
    files.push(req, wav);
    const body = { model: config.model, input: text, voice: config.voice, response_format: "wav" };
    const speed = Number(config.speed);
    if (speed > 0 && speed !== 1) body.speed = speed;
    await fs.writeFile(req, JSON.stringify(body));
    const url = `${String(config.url).replace(/\/+$/, "")}/audio/speech`;
    const args = ["-sS", "--fail-with-body", "--max-time", "120", "-o", wav,
      "-H", "Content-Type: application/json", "--data-binary", `@${req}`];
    if (config.key) args.push("-H", `Authorization: Bearer ${config.key}`);
    args.push(url);
    let r;
    try {
      r = await exec("curl", args, { timeout: 130000 });
    } catch (e) {
      throw new Problem(`Couldn't run curl: ${e?.message ?? e}`);
    }
    if (r.code !== 0) {
      // The server's own words: OpenAI-style servers answer { error: { message } }.
      const body = (await readTextFile(wav).catch(() => null))?.trim() ?? "";
      let said = body.slice(0, 300);
      try { said = JSON.parse(body)?.error?.message || said; } catch {}
      const where = config.missing ? `Set "url" (and "key") in ${config.file}.` : `Its settings are in ${config.file}.`;
      throw new Problem(`The speech server at ${url} didn't answer: ${said || r.stderr.trim() || `curl exited with ${r.code}`}. ${where}`);
    }
    return wav;
  }

  // Plays a WAV to its end, or until stopCurrent() kills the player.
  async play(wav, name, live, files) {
    const pidFile = home("audio", `${name}.pid`);
    files.push(pidFile);
    const player = { pidFile, done: false };
    this.player = player;
    try {
      const r = isWindows()
        ? await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
            `$PID | Out-File -Encoding ascii -LiteralPath ${quotePs(pidFile)}; (New-Object System.Media.SoundPlayer ${quotePs(wav)}).PlaySync()`],
            { timeout: 600000 })
        : await exec("sh", ["-c", PLAY_SH, "sh", pidFile, wav], { timeout: 600000 });
      if (live() && r.code !== 0) {
        throw new Problem(`Couldn't play the audio: ${r.stderr.trim() || `the player exited with ${r.code}`}`);
      }
    } finally {
      player.done = true;
      if (this.player === player) this.player = null;
    }
  }

  // Stops what's being read; the queue waits.
  async stopCurrent(cx) {
    this.current = null;
    this.now(null);
    const player = this.player;
    // The player writes its pid as it starts: give it a moment to.
    for (let i = 0; player && !player.done && i < 40; i++) {
      const pid = (await readTextFile(player.pidFile).catch(() => null))?.trim();
      if (pid && /^\d+$/.test(pid)) return kill(pid);
      await cx.sleep(50);
    }
  }

  // A skip button (for its terminal) or "Read aloud: skip this reply" (null:
  // whatever is being read): stop this reading, and go on to the next waiting
  // one. Following stays as it is.
  async skip(cx, terminal) {
    if (!this.current || (terminal && this.current.terminal !== terminal)) return;
    await this.stopCurrent(cx);
    this.pump(cx);
  }

  // "Read aloud: stop", or turning it off: quiet now. Following stays as it is.
  async silence(cx) {
    this.queue = [];
    await this.stopCurrent(cx);
  }

  async close() {
    this.closed = true;
    this.queue = [];
    this.current = null;
    const pid = this.player && (await readTextFile(this.player.pidFile).catch(() => null))?.trim();
    if (pid && /^\d+$/.test(pid)) await kill(pid);
  }

  render(cx) {
    if (checking()) return div();
    const ask = shared(ASK);
    const asked = ask?.at && ask.at !== this.askSeen && typeof ask.terminal === "string" ? ask.terminal : null;
    if (asked) this.askSeen = ask.at;
    const skip = shared(SKIP);
    const skipped = skip?.at && skip.at !== this.skipSeen && typeof skip.terminal === "string" ? skip.terminal : null;
    if (skipped) this.skipSeen = skip.at;
    // React once this render is over.
    cx.timer.after(0, (cx) => {
      if (skipped) cx.spawn((cx) => this.skip(cx, skipped));
      if (asked && this.enabled()) cx.spawn((cx) => this.toggleFollow(cx, asked));
      this.watch(cx);
    });
    return div();
  }
}

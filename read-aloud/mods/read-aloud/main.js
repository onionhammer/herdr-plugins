// Read aloud: speaks Claude's last reply. Click the speaker on a Claude pane's
// header (or run "Read aloud: read the focused agent's last reply" from the
// palette) and its last answer is read out; click again (or "Read aloud: stop")
// to stop. "Read aloud: turn on or off" hides the speakers and stops a reading.
//
// Where the words come from: Herdr can't see Claude's reply, so the Claude Code
// plugin claude-plugins/read-aloud writes it at the end of each turn to
//   <app home>/read-aloud/replies/<terminal>.json      ({ text, at, ... })
// (on the agent's own machine, for a space on another one).
//
// Where the voice comes from: an OpenAI-style speech server (POST
// <url>/audio/speech, e.g. Kokoro behind llama-swap), set in
//   <app home>/read-aloud/config.json   { url, key, model, voice, speed }
// The reply is cleaned for speech (speech.js) and cut into pieces; each piece is
// fetched with curl while the one before plays, so the voice starts within a
// second and long replies don't wait for the whole thing.
//
// Playing: Windows' own player (System.Media.SoundPlayer, through
// powershell.exe), afplay on macOS, pw-play / paplay / aplay / ffplay on Linux.
// The player writes its process id first, so stopping kills it.
//
// One copy, the "controller", floats on the layout root and draws nothing:
// floats are always shown, so it gets read-aloud.toggle / .read / .stop. Shared
// state, for the pane header's button:
//   "read-aloud"      { enabled }                 the on/off switch
//   "read-aloud.now"  { terminal, state } | null  what's being read: "loading" | "playing"
//   "read-aloud.ask"  { terminal, at }            a header button's click: read that
//                                                 terminal's reply, or stop if it's the one reading

import { View, div } from "gpui-kit";
import {
  appHome, checking, exec, focused, nextCommand, notify, readTextFile, setShared, shared, window,
} from "herdr";
import * as fs from "fs/promises";
import { chunks, speakable } from "./speech.js";

const STATE = "read-aloud";
const NOW = "read-aloud.now";
const ASK = "read-aloud.ask";
const TITLE = "Read aloud";

const DEFAULTS = { url: "http://localhost:8100/v1", key: "", model: "tts", voice: "af_heart", speed: 1 };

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

const quotePs = (s) => `'${s.replace(/'/g, "''")}'`;
const isWindows = () => window()?.platform === "windows";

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

export default class ReadAloud extends View {
  init(_props, cx) {
    this.run = 0; // every start and stop bumps it; a reading goes on while it's still its own
    this.player = null; // { pidFile } while a piece plays
    this.seen = shared(ASK)?.at ?? 0; // an ask from before this start is history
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
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "toggle") this.toggle(cx);
        else if (command === "stop") cx.spawn((cx) => this.stop(cx));
        else if (command === "read") {
          const terminal = focused()?.terminal;
          if (!this.enabled()) notify({ title: TITLE, body: "Read aloud is off. Turn it on from the palette first.", level: "info", timeout: 4000 });
          else if (!terminal) notify({ title: TITLE, body: "Focus Claude's terminal first.", level: "info", timeout: 4000 });
          else cx.spawn((cx) => this.read(cx, terminal));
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
    if (!on) cx.spawn((cx) => this.stop(cx));
    notify({
      title: on ? "Read aloud is on" : "Read aloud is off",
      body: on ? "Claude's panes have a speaker button that reads its last reply." : "Turn it back on from the palette: Read aloud: turn on or off.",
      level: "info",
      timeout: 4000,
    });
  }

  // A header button was clicked: read that terminal's reply, or stop it.
  asked(cx, terminal) {
    if (!this.enabled() || typeof terminal !== "string" || !terminal) return;
    if (shared(NOW)?.terminal === terminal) cx.spawn((cx) => this.stop(cx));
    else cx.spawn((cx) => this.read(cx, terminal));
  }

  async read(cx, terminal) {
    await this.stop(cx);
    const run = ++this.run;
    const live = () => run === this.run && !this.closed;
    const tag = `${Date.now().toString(36)}-${run}`;
    const files = [];
    this.now({ terminal, state: "loading" });
    try {
      const reply = await loadReply(terminal);
      if (!live()) return;
      if (!reply) throw new Problem("No reply saved for this terminal yet. Claude Code saves its last reply once the read-aloud Claude Code plugin is loaded (claude-plugins/read-aloud).");
      const config = await loadConfig();
      const parts = chunks(speakable(reply.text));
      if (!parts.length) throw new Problem("Claude's last reply has nothing to read.");
      await fs.mkdir(home("audio"), { recursive: true });
      const fetchPiece = (i) => {
        const p = this.synth(config, parts[i], `${tag}-${i}`, files);
        p.catch(() => {}); // awaited below; this only keeps a failure from going unheard meanwhile
        return p;
      };
      let next = fetchPiece(0);
      for (let i = 0; i < parts.length; i++) {
        const wav = await next;
        if (!live()) return;
        next = i + 1 < parts.length ? fetchPiece(i + 1) : null;
        if (i === 0) this.now({ terminal, state: "playing" });
        await this.play(wav, `${tag}-${i}`, run, files);
        if (!live()) return;
      }
    } catch (e) {
      if (live()) notify({ title: TITLE, body: e instanceof Problem ? e.message : String(e?.message ?? e), level: "error" });
    } finally {
      for (const f of files) await fs.unlink(f).catch(() => {});
      if (live()) this.now(null);
    }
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

  // Plays a WAV to its end, or until stop() kills the player.
  async play(wav, name, run, files) {
    const pidFile = home("audio", `${name}.pid`);
    files.push(pidFile);
    const player = { pidFile };
    this.player = player;
    try {
      const r = isWindows()
        ? await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
            `$PID | Out-File -Encoding ascii -LiteralPath ${quotePs(pidFile)}; (New-Object System.Media.SoundPlayer ${quotePs(wav)}).PlaySync()`],
            { timeout: 600000 })
        : await exec("sh", ["-c", PLAY_SH, "sh", pidFile, wav], { timeout: 600000 });
      if (run === this.run && r.code !== 0) {
        throw new Problem(`Couldn't play the audio: ${r.stderr.trim() || `the player exited with ${r.code}`}`);
      }
    } finally {
      if (this.player === player) this.player = null;
    }
  }

  async stop(cx) {
    this.run++;
    this.now(null);
    const player = this.player;
    // The player writes its pid as it starts: give it a moment to.
    for (let i = 0; player && this.player === player && i < 40; i++) {
      const pid = (await readTextFile(player.pidFile).catch(() => null))?.trim();
      if (pid && /^\d+$/.test(pid)) return kill(pid);
      await cx.sleep(50);
    }
  }

  async close() {
    this.closed = true;
    this.run++;
    const pid = this.player && (await readTextFile(this.player.pidFile).catch(() => null))?.trim();
    if (pid && /^\d+$/.test(pid)) await kill(pid);
  }

  render(cx) {
    const ask = shared(ASK);
    if (ask?.at && ask.at !== this.seen) {
      this.seen = ask.at;
      // React once this render is over.
      cx.timer.after(0, (cx) => this.asked(cx, ask.terminal));
    }
    return div();
  }
}

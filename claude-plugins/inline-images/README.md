# inline-images

A Claude Code mod that draws the images Claude reads right in the transcript, under the tool call that read them, instead of a bare `[Image]`. It covers the Read tool on PNG, JPEG, GIF and WebP files, image results from MCP tools (browser screenshots, say), and folded "Read 3 files" lines.

Pictures are fitted to the terminal: at most 100 columns wide and 24 rows tall, never blown up much past their own size.

## Where it draws

- Terminals with the kitty graphics protocol: Ghostty, kitty. Also through Herdr.
- iTerm2 3.5 and later, under Claude Code's fullscreen rendering (`"tui": "fullscreen"`).
- Inside tmux only with `allow-passthrough` and `focus-events` on.
- The desktop app draws them too. VS Code and the mobile apps keep the plain row.

## Installing

Load the folder in every session by naming it in `CLAUDE_CODE_PLUGIN_DIRS`, in the `env` block of your user `settings.json`:

```json
{ "env": { "CLAUDE_CODE_PLUGIN_DIRS": "C:/path/to/herdr-plugins/claude-plugins/inline-images" } }
```

Or for one session: `claude --plugin-dir <path to this folder>`.

Check it with `claude plugin validate <folder>` and `claude plugin test <folder>`.

## What it does on your machine

- PNGs are drawn as they are. A JPEG, GIF, WebP or oversized PNG is converted to a PNG once, as the tool call finishes, by running `powershell.exe` with Windows' own image decoders (WPF/WIC; WebP needs the Webp Image Extension, which Windows 11 ships). That adds about 0.4 s to such a call. The image goes in on stdin and the PNG comes back on stdout: no files are written.
- On macOS and Linux there is no `powershell.exe`, so only PNGs are drawn.
- Converted PNGs are kept in the session's plugin state, not on disk and not past the session.
- It makes no network calls and reads no files of its own.

## Limits

- Images read before the mod loaded, and non-PNG images in a resumed session, are not drawn: they were never converted.
- An animated GIF shows its first frame.
- One row draws at most about 1.9 MB of images (the engine's cap is 2 MiB per drawing); the rest are left out.

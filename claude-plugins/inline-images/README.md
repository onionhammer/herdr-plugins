# inline-images

A Claude Code mod that draws the images Claude reads right in the transcript, under the tool call that read them, instead of a bare `[Image]`. It covers the Read tool on PNG, JPEG, GIF and WebP files, image results from MCP tools (browser screenshots, say), and folded "Read 3 files" lines.

Pictures are fitted to the terminal: at most 100 columns wide and 24 rows tall, never blown up much past their own size.

## A larger view

A picture opens by itself over the whole window, as large as the window allows (up to four times its inline size). Click it there or press Esc to go back. Three ways in:

- Click the picture. In a terminal this needs Claude Code's fullscreen rendering (`"tui": "fullscreen"`), which is what reports clicks.
- `/view-image` opens the newest picture, from the keyboard.
- In the desktop app, right-click the row and pick **View image larger**. Claude Code offers mods a right-click menu only there, not in a terminal.

A folded row's pictures share one size budget, so the larger view of a JPEG or GIF there is also sharper.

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

It decodes an image when its row is drawn, from the tool result Claude Code keeps. So it doesn't matter whether the mod was loaded when the image was read.

- **PNG** is drawn as it is, on any OS.
- **JPEG and GIF** are decoded inside the mod, on any OS, with no program run. JPEG uses a bundled copy of [jpeg-js](https://github.com/jpeg-js/jpeg-js) 0.4.4 (BSD-3-Clause, [hooks/vendor/](hooks/vendor/)), and GIF a small decoder in `hooks/decode.ts`. The pixels go to Claude Code as RGBA, scaled down to fit its 2 MiB cap (about 918×516 for a 16:9 screenshot). A 1568×882 JPEG takes about 0.2 s the first time, then comes from a cache of the last 32 images.
- **WebP**, and a **PNG too big** to send as it is, go to the system's own converter, which writes a PNG at most 1024 px a side:
  - Windows: `powershell.exe` with Windows' decoders (WPF/WIC; WebP needs the Webp Image Extension, which Windows 11 ships). The image goes in on stdin and the PNG comes back on stdout, with no files written. About 0.4 s.
  - macOS: `sips`, which macOS ships. The image and the PNG are temporary files in `$TMPDIR`, removed afterwards.
  - Linux: the first of ImageMagick (`magick`, `convert`), `dwebp` or `ffmpeg` that is installed, through temporary files in `$TMPDIR`. With none installed, these images aren't drawn.
- It makes no network calls and keeps nothing on disk.

The macOS and Linux converter paths are covered by tests with the programs mocked. They haven't been run on a Mac or a Linux machine.

## Limits

- An animated GIF shows its first frame.
- The larger view draws the same 1.9 MB at most, so a big JPEG is enlarged from its scaled-down pixels (about 918×516 for a 16:9 screenshot), not from the original.
- One row draws at most about 1.9 MB of images. Several images in one row share that budget, and JPEG/GIF pictures are scaled down to their share.

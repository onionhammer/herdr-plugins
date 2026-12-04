import type { EngineInterface, Register } from 'claude-code'

// How big a picture may be drawn, in terminal cells.
const MAX_COLS = 100
const MAX_ROWS = 24
// A terminal cell is about twice as tall as it is wide.
const CELL_ASPECT = 2
// Small images are not blown up past roughly this many pixels per column.
const PX_PER_COL = 10
// Image bytes one drawing may carry (the engine's cap is 2 MiB per tree).
const TREE_BYTES = 1_900_000
// Longest side of a PNG this mod converts, in pixels.
const MAX_DIM = 1280

type Found = { data: string; mime: string }
type Picture = { png: string; columns: number; rows: number; alt: string }
type Slot = { id: string; img: Found }

// Decodes any image Windows can (JPEG, GIF, WebP with the codec, BMP, TIFF,
// PNG) and re-encodes it as a PNG no larger than MAX_DIM a side. Reads base64
// on stdin, writes base64 on stdout. ASCII only: it is sent as -EncodedCommand.
const CONVERT_PS = [
  "$ErrorActionPreference = 'Stop'",
  "$ProgressPreference = 'SilentlyContinue'",
  'Add-Type -AssemblyName PresentationCore',
  '$b = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())',
  '$ms = New-Object IO.MemoryStream(,$b)',
  '$dec = [Windows.Media.Imaging.BitmapDecoder]::Create($ms, [Windows.Media.Imaging.BitmapCreateOptions]::None, [Windows.Media.Imaging.BitmapCacheOption]::OnLoad)',
  '$f = $dec.Frames[0]',
  `$max = ${MAX_DIM}`,
  '$s = [Math]::Min(1.0, [Math]::Min($max / $f.PixelWidth, $max / $f.PixelHeight))',
  '$src = $f',
  'if ($s -lt 1) { $src = New-Object Windows.Media.Imaging.TransformedBitmap($f, (New-Object Windows.Media.ScaleTransform($s, $s))) }',
  '$enc = New-Object Windows.Media.Imaging.PngBitmapEncoder',
  '$enc.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($src))',
  '$out = New-Object IO.MemoryStream',
  '$enc.Save($out)',
  '[Console]::Out.Write([Convert]::ToBase64String($out.ToArray()))',
].join('\n')

function encodeCommand(script: string): string {
  let bin = ''
  for (let i = 0; i < script.length; i++) {
    const c = script.charCodeAt(i)
    bin += String.fromCharCode(c & 0xff, c >> 8)
  }
  return btoa(bin)
}

const CONVERT_ARGV = [
  'powershell.exe',
  '-NoProfile',
  '-NonInteractive',
  '-ExecutionPolicy',
  'Bypass',
  '-EncodedCommand',
  encodeCommand(CONVERT_PS),
]

const byteLength = (b64: string) => Math.floor((b64.length * 3) / 4)
const isPng = (b64: string) => b64.startsWith('iVBORw0KGgo')
const drawsAsIs = (b64: string) => isPng(b64) && byteLength(b64) <= TREE_BYTES

function pngSize(b64: string): { width: number; height: number } | undefined {
  if (!isPng(b64)) return undefined
  const head = atob(b64.slice(0, 32))
  const u32 = (at: number) =>
    ((head.charCodeAt(at) << 24) |
      (head.charCodeAt(at + 1) << 16) |
      (head.charCodeAt(at + 2) << 8) |
      head.charCodeAt(at + 3)) >>>
    0
  const width = u32(16)
  const height = u32(20)
  return width > 0 && height > 0 ? { width, height } : undefined
}

// Image blocks in a tool's result, in a fixed order: Read's
// `{ type: 'image', file: { base64, type } }`, the API's
// `{ type: 'image', source: { data, media_type } }` and MCP's
// `{ type: 'image', data, mimeType }`.
function findImages(value: unknown, out: Found[] = [], depth = 0): Found[] {
  if (depth > 5 || out.length >= 8 || value === null || typeof value !== 'object') return out
  if (Array.isArray(value)) {
    for (const item of value.slice(0, 64)) findImages(item, out, depth + 1)
    return out
  }
  const o = value as Record<string, unknown>
  if (o.type === 'image') {
    const file = o.file as Record<string, unknown> | undefined
    const source = o.source as Record<string, unknown> | undefined
    if (file && typeof file.base64 === 'string') {
      out.push({ data: file.base64, mime: String(file.type ?? '') })
      return out
    }
    if (source && typeof source.data === 'string') {
      out.push({ data: source.data, mime: String(source.media_type ?? source.mediaType ?? '') })
      return out
    }
    if (typeof o.data === 'string') {
      out.push({ data: o.data, mime: String(o.mimeType ?? o.media_type ?? '') })
      return out
    }
  }
  for (const key of Object.keys(o)) findImages(o[key], out, depth + 1)
  return out
}

function fit(width: number, height: number, viewportColumns: number | undefined) {
  const maxCols = Math.max(10, Math.min(MAX_COLS, (viewportColumns ?? 80) - 8))
  let columns = Math.min(maxCols, Math.max(4, Math.ceil(width / PX_PER_COL)))
  let rows = Math.max(1, Math.round((columns * height) / width / CELL_ASPECT))
  if (rows > MAX_ROWS) {
    rows = MAX_ROWS
    columns = Math.max(1, Math.round((rows * CELL_ASPECT * width) / height))
  }
  return { columns: Math.min(255, columns), rows: Math.min(255, rows) }
}

async function toPng($: EngineInterface, b64: string): Promise<string | undefined> {
  const ran = await $.process.run(CONVERT_ARGV, { stdin: b64, timeoutMs: 20_000 })
  const png = ran.stdout.trim()
  return ran.exitCode === 0 && !ran.isStdoutTruncated && isPng(png) ? png : undefined
}

// The pictures to draw for these image slots, within one tree's byte budget.
// Reading the converted PNG from $.state subscribes the drawing to it.
async function pictures(
  $: EngineInterface,
  slots: Slot[],
  viewportColumns: number | undefined,
): Promise<Picture[]> {
  const out: Picture[] = []
  let budget = TREE_BYTES
  for (const { id, img } of slots) {
    const png = drawsAsIs(img.data)
      ? img.data
      : (await $.state.get({ plugin: 'inline-images', key: 'png', id })).value
    if (!png) continue
    const size = pngSize(png)
    if (!size || byteLength(png) > budget) continue
    budget -= byteLength(png)
    const kind = img.mime.replace('image/', '') || 'png'
    out.push({
      png,
      ...fit(size.width, size.height, viewportColumns),
      alt: `[image ${size.width}x${size.height} ${kind}]`,
    })
  }
  return out
}

const drawsPictures = (surface: string) => surface === 'terminal' || surface === 'desktop'

export const register: Register = on => {
  // Convert what the terminal can't draw as-is (JPEG, GIF, WebP, oversized
  // PNGs) once, as the tool call finishes, so the row draws it right away.
  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny !== undefined || ran.isError || ran.result === undefined) return ran

    for (const [i, img] of findImages(ran.result as unknown).entries()) {
      if (drawsAsIs(img.data)) continue
      try {
        const png = await toPng($, img.data)
        if (png) await $.state.set({ plugin: 'inline-images', key: 'png', id: `${e.tool_use_id}#${i}` }, png)
      } catch {
        // Undrawable here: the row shows as usual.
      }
    }
    return ran
  }).catch(($, e, next) => next(e))

  // A tool call's own row: the pictures under it.
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const { isRunning, isErrored, output, tool_use_id } = e.props
    if (!drawsPictures(e.surface) || isRunning || isErrored) return next(e)

    const images = findImages(output)
    if (images.length === 0) return next(e)

    const slots = images.map((img, i) => ({ id: `${tool_use_id}#${i}`, img }))
    const pics = await pictures($, slots, e.viewport?.columns)
    const row = await next(e)
    if (pics.length === 0) return row

    const { Box, Image } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {row}
        <Box flexDirection="column" paddingLeft={5}>
          {pics.map(p => (
            <Image source={{ png: p.png }} columns={p.columns} rows={p.rows} alt={p.alt} />
          ))}
        </Box>
      </Box>
    )
  })

  // A folded run of reads ("Read 3 files"): the pictures under its line. An
  // unfolded group draws ToolUse rows, which the hook above handles.
  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
    if (!drawsPictures(e.surface) || e.props.isExpanded) return next(e)

    const slots: Slot[] = []
    e.props.calls.forEach((call, n) => {
      if (call.isRunning || call.isErrored || call.isInterrupted) return
      findImages(call.output).forEach((img, i) =>
        slots.push({ id: `${call.tool_use_id ?? `call${n}`}#${i}`, img }),
      )
    })
    if (slots.length === 0) return next(e)

    const pics = await pictures($, slots, e.viewport?.columns)
    const row = await next(e)
    if (pics.length === 0) return row

    const { Box, Image } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {row}
        <Box flexDirection="column" paddingLeft={5}>
          {pics.map(p => (
            <Image source={{ png: p.png }} columns={p.columns} rows={p.rows} alt={p.alt} />
          ))}
        </Box>
      </Box>
    )
  })
}

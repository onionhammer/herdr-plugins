import type { EngineInterface, Register } from 'claude-code'

import { decodeGif, decodeJpeg, fitPixels, fromBase64, shrink, sniff, toBase64 } from './decode'
import type { Format, Rgba } from './decode'

// How big a picture may be drawn, in terminal cells.
const MAX_COLS = 100
const MAX_ROWS = 24
// A terminal cell is about twice as tall as it is wide.
const CELL_ASPECT = 2
// Small images are not blown up past roughly this many pixels per column.
const PX_PER_COL = 10
// Image bytes one drawing may carry (the engine's cap is 2 MiB per tree).
const TREE_BYTES = 1_900_000
// Image's limit on a side of raw RGBA pixels.
const MAX_SIDE = 2048
// Longest side of a PNG a system converter writes.
const CONVERT_DIM = 1024
// Decoded images kept, most recently drawn first.
const CACHE_SIZE = 32

type Found = { data: string; mime: string }
type Prepared =
  | { kind: 'png'; png: string; width: number; height: number }
  | { kind: 'rgba'; img: Rgba }
type Source = { png: string } | { rgba: string; width: number; height: number }
type Picture = { source: Source; columns: number; rows: number; alt: string }

const byteLength = (b64: string) => Math.floor((b64.length * 3) / 4)
const isPng = (b64: string) => b64.startsWith('iVBORw0KGgo')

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

function fitCells(width: number, height: number, viewportColumns: number | undefined) {
  const maxCols = Math.max(10, Math.min(MAX_COLS, (viewportColumns ?? 80) - 8))
  let columns = Math.min(maxCols, Math.max(4, Math.ceil(width / PX_PER_COL)))
  let rows = Math.max(1, Math.round((columns * height) / width / CELL_ASPECT))
  if (rows > MAX_ROWS) {
    rows = MAX_ROWS
    columns = Math.max(1, Math.round((rows * CELL_ASPECT * width) / height))
  }
  return { columns: Math.min(255, columns), rows: Math.min(255, rows) }
}

// A small LRU of promises, so a row drawn again (a scroll, a resize) decodes
// nothing, and two drawings of one image share one decode. Module state: a
// reload starts it empty, which only costs a decode.
const cache = new Map<string, Promise<unknown>>()
function remember<T>(key: string, make: () => Promise<T>): Promise<T> {
  let hit = cache.get(key) as Promise<T> | undefined
  if (hit) {
    cache.delete(key)
  } else {
    hit = make().catch(() => undefined as T)
  }
  cache.set(key, hit)
  while (cache.size > CACHE_SIZE * 2) cache.delete(cache.keys().next().value as string)
  return hit
}

const fingerprint = (b64: string) => {
  const mid = b64.length >> 1
  return `${b64.length}:${b64.slice(-40)}:${b64.slice(mid, mid + 40)}`
}

// PowerShell with Windows' own decoders (WPF/WIC): base64 in on stdin, PNG
// base64 out on stdout, no files. ASCII only: it is sent as -EncodedCommand.
const POWERSHELL_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$ProgressPreference = 'SilentlyContinue'",
  'Add-Type -AssemblyName PresentationCore',
  '$b = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())',
  '$ms = New-Object IO.MemoryStream(,$b)',
  '$dec = [Windows.Media.Imaging.BitmapDecoder]::Create($ms, [Windows.Media.Imaging.BitmapCreateOptions]::None, [Windows.Media.Imaging.BitmapCacheOption]::OnLoad)',
  '$f = $dec.Frames[0]',
  `$max = ${CONVERT_DIM}`,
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

const POWERSHELL_ARGV = [
  'powershell.exe',
  '-NoProfile',
  '-NonInteractive',
  '-ExecutionPolicy',
  'Bypass',
  '-EncodedCommand',
  encodeCommand(POWERSHELL_SCRIPT),
]

// For what the mod can't decode itself (WebP, a PNG too big to send as is):
// the system's own converter, writing a PNG of at most CONVERT_DIM a side.
async function convertWithSystem($: EngineInterface, b64: string, format: Format) {
  const { sysname } = await $.session.machine()
  if (sysname === 'Windows_NT') {
    const ran = await $.process.run(POWERSHELL_ARGV, { stdin: b64, timeoutMs: 20_000 })
    const png = ran.stdout.trim()
    return ran.exitCode === 0 && !ran.isStdoutTruncated && isPng(png) ? png : undefined
  }

  const tmp = ((await $.env.get('TMPDIR')) ?? '/tmp').replace(/\/+$/, '')
  const stem = `${tmp}/inline-images-${Date.now()}-${Math.random().toString(36).slice(2)}`
  const input = `${stem}.${format === 'other' ? 'img' : format}`
  const output = `${stem}.png`
  const box = `${CONVERT_DIM}x${CONVERT_DIM}>`
  const commands: string[][] =
    sysname === 'Darwin'
      ? [['sips', '-s', 'format', 'png', '-Z', String(CONVERT_DIM), input, '--out', output]]
      : [
          ['magick', `${input}[0]`, '-resize', box, output],
          ['convert', `${input}[0]`, '-resize', box, output],
          ...(format === 'webp' ? [['dwebp', '-quiet', input, '-o', output]] : []),
          ['ffmpeg', '-loglevel', 'error', '-y', '-i', input, '-frames:v', '1', output],
        ]
  try {
    await $.fs.write(input, { base64: b64 })
    for (const argv of commands) {
      try {
        const ran = await $.process.run(argv, { timeoutMs: 20_000 })
        if (ran.exitCode !== 0 || !(await $.fs.exists(output))) continue
        const { base64 } = await $.fs.read(output, { as: 'bytes' })
        if (isPng(base64)) return base64
      } catch {
        // Not installed, or it failed: try the next.
      }
    }
    return undefined
  } finally {
    await $.fs.remove(input).catch(() => undefined)
    await $.fs.remove(output).catch(() => undefined)
  }
}

// An image as Image can take it: a PNG small enough to send as is, or RGBA
// pixels decoded here (JPEG, GIF), or a PNG a system converter wrote.
async function prepare($: EngineInterface, data: string): Promise<Prepared | undefined> {
  const format = sniff(data)
  if (format === 'png' && byteLength(data) <= TREE_BYTES) {
    const size = pngSize(data)
    if (size) return { kind: 'png', png: data, ...size }
  }
  if (format === 'jpeg' || format === 'gif') {
    try {
      const bytes = fromBase64(data)
      const img = format === 'jpeg' ? decodeJpeg(bytes) : decodeGif(bytes)
      if (img) return { kind: 'rgba', img: shrink(img, TREE_BYTES / 4, MAX_SIDE) }
    } catch {
      // A JPEG this decoder can't read: the system may.
    }
  }
  const png = await convertWithSystem($, data, format)
  const size = png ? pngSize(png) : undefined
  return png && size && byteLength(png) <= TREE_BYTES ? { kind: 'png', png, ...size } : undefined
}

// The pictures for these images, within one drawing's byte budget: each
// RGBA picture is scaled to its share of what is left.
async function pictures(
  $: EngineInterface,
  images: Found[],
  viewportColumns: number | undefined,
): Promise<Picture[]> {
  const out: Picture[] = []
  let budget = TREE_BYTES
  for (const [i, found] of images.entries()) {
    const key = fingerprint(found.data)
    const prepared = await remember(key, () => prepare($, found.data))
    if (!prepared) continue
    const natural = prepared.kind === 'png' ? prepared : prepared.img
    const kind = sniff(found.data)
    const alt = `[image ${natural.width}x${natural.height} ${kind === 'other' ? found.mime || 'image' : kind}]`
    const cells = fitCells(natural.width, natural.height, viewportColumns)

    if (prepared.kind === 'png') {
      const bytes = byteLength(prepared.png)
      if (bytes > budget) continue
      budget -= bytes
      out.push({ source: { png: prepared.png }, ...cells, alt })
      continue
    }

    // Same sizing as shrink() below, so the key names exactly what it makes.
    const maxPixels = budget / (images.length - i) / 4
    const target = fitPixels(natural.width, natural.height, maxPixels, MAX_SIDE)
    const drawn = await remember(`${key}@${target.width}x${target.height}`, async () => {
      const small = shrink(prepared.img, maxPixels, MAX_SIDE)
      return { rgba: toBase64(small.data), width: small.width, height: small.height }
    })
    if (!drawn || drawn.width * drawn.height * 4 > budget) continue
    budget -= drawn.width * drawn.height * 4
    out.push({ source: drawn, ...cells, alt })
  }
  return out
}

const drawsPictures = (surface: string) => surface === 'terminal' || surface === 'desktop'

export const register: Register = on => {
  // A tool call's own row: the pictures under it.
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const { isRunning, isErrored, output } = e.props
    if (!drawsPictures(e.surface) || isRunning || isErrored) return next(e)

    const images = findImages(output)
    if (images.length === 0) return next(e)

    const pics = await pictures($, images, e.viewport?.columns)
    const row = await next(e)
    if (pics.length === 0) return row

    const { Box, Image } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {row}
        <Box flexDirection="column" paddingLeft={5}>
          {pics.map(p => (
            <Image source={p.source} columns={p.columns} rows={p.rows} alt={p.alt} />
          ))}
        </Box>
      </Box>
    )
  })

  // A folded run of reads ("Read 3 files"): the pictures under its line. An
  // unfolded group draws ToolUse rows, which the hook above handles.
  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
    if (!drawsPictures(e.surface) || e.props.isExpanded) return next(e)

    const images = e.props.calls.flatMap(call =>
      call.isRunning || call.isErrored || call.isInterrupted ? [] : findImages(call.output),
    )
    if (images.length === 0) return next(e)

    const pics = await pictures($, images, e.viewport?.columns)
    const row = await next(e)
    if (pics.length === 0) return row

    const { Box, Image } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {row}
        <Box flexDirection="column" paddingLeft={5}>
          {pics.map(p => (
            <Image source={p.source} columns={p.columns} rows={p.rows} alt={p.alt} />
          ))}
        </Box>
      </Box>
    )
  })
}

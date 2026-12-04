import { decode as decodeJpegBytes } from './vendor/jpeg-decoder.js'

export type Rgba = { width: number; height: number; data: Uint8Array }

export type Format = 'png' | 'jpeg' | 'gif' | 'webp' | 'other'

// The runtime has the ES2025 base64 methods; this build's TypeScript lib does not name them.
export const fromBase64 = (b64: string): Uint8Array =>
  (Uint8Array as unknown as { fromBase64(s: string): Uint8Array }).fromBase64(b64)
export const toBase64 = (bytes: Uint8Array): string =>
  (bytes as unknown as { toBase64(): string }).toBase64()

/** What the bytes are, from their first few (base64), whatever the label says. */
export function sniff(b64: string): Format {
  if (b64.startsWith('iVBORw0KGgo')) return 'png'
  if (b64.startsWith('/9j/')) return 'jpeg'
  if (b64.startsWith('R0lGOD')) return 'gif'
  if (b64.startsWith('UklGR') && atob(b64.slice(0, 16)).slice(8, 12) === 'WEBP') return 'webp'
  return 'other'
}

export function decodeJpeg(bytes: Uint8Array): Rgba {
  const { width, height, data } = decodeJpegBytes(bytes, {
    useTArray: true,
    formatAsRGBA: true,
    maxResolutionInMP: 50,
    maxMemoryUsageInMB: 512,
  })
  return { width, height, data }
}

/** The first frame of a GIF, as RGBA over its logical screen. */
export function decodeGif(b: Uint8Array): Rgba | undefined {
  if (b.length < 13 || b[0] !== 0x47 || b[1] !== 0x49 || b[2] !== 0x46) return undefined
  const u16 = (at: number) => b[at]! | (b[at + 1]! << 8)
  const width = u16(6)
  const height = u16(8)
  if (width === 0 || height === 0) return undefined

  let p = 13
  let globalTable: Uint8Array | undefined
  const screen = b[10]!
  if (screen & 0x80) {
    const n = 3 * (1 << ((screen & 7) + 1))
    globalTable = b.subarray(p, p + n)
    p += n
  }

  let transparent = -1
  while (p < b.length) {
    const block = b[p++]
    if (block === 0x21) {
      const label = b[p++]
      if (label === 0xf9 && b[p] === 4 && b[p + 1]! & 1) transparent = b[p + 4]!
      while (p < b.length) {
        const n = b[p++]!
        if (n === 0) break
        p += n
      }
    } else if (block === 0x2c) {
      const left = u16(p)
      const top = u16(p + 2)
      const w = u16(p + 4)
      const h = u16(p + 6)
      const flags = b[p + 8]!
      p += 9
      let table = globalTable
      if (flags & 0x80) {
        const n = 3 * (1 << ((flags & 7) + 1))
        table = b.subarray(p, p + n)
        p += n
      }
      if (!table) return undefined
      const minCodeSize = b[p++]!
      if (minCodeSize < 2 || minCodeSize > 11) return undefined

      const chunks: Uint8Array[] = []
      let total = 0
      while (p < b.length) {
        const n = b[p++]!
        if (n === 0) break
        chunks.push(b.subarray(p, p + n))
        total += n
        p += n
      }
      const packed = new Uint8Array(total)
      let at = 0
      for (const chunk of chunks) {
        packed.set(chunk, at)
        at += chunk.length
      }

      const indices = lzw(packed, minCodeSize, w * h)
      const rows = flags & 0x40 ? interlacedRows(h) : undefined
      const data = new Uint8Array(width * height * 4)
      for (let r = 0; r < h; r++) {
        const y = top + (rows ? rows[r]! : r)
        if (y >= height) continue
        for (let x = 0; x < w; x++) {
          const X = left + x
          if (X >= width) continue
          const k = indices[r * w + x]!
          if (k === transparent) continue
          const c = k * 3
          const d = (y * width + X) * 4
          data[d] = table[c] ?? 0
          data[d + 1] = table[c + 1] ?? 0
          data[d + 2] = table[c + 2] ?? 0
          data[d + 3] = 255
        }
      }
      return { width, height, data }
    } else {
      break
    }
  }
  return undefined
}

function interlacedRows(h: number): number[] {
  const rows: number[] = []
  for (const [start, step] of [[0, 8], [4, 8], [2, 4], [1, 2]] as const) {
    for (let y = start; y < h; y += step) rows.push(y)
  }
  return rows
}

// GIF's variable-width LZW. A corrupt stream ends early: the rest stays index 0.
function lzw(data: Uint8Array, minCodeSize: number, count: number): Uint8Array {
  const out = new Uint8Array(count)
  const clear = 1 << minCodeSize
  const end = clear + 1
  const prefix = new Int16Array(4096)
  const suffix = new Uint8Array(4096)
  const first = new Uint8Array(4096)
  const length = new Uint16Array(4096)
  for (let i = 0; i < clear; i++) {
    prefix[i] = -1
    suffix[i] = i
    first[i] = i
    length[i] = 1
  }

  let codeSize = minCodeSize + 1
  let next = end + 1
  let prev = -1
  let acc = 0
  let bits = 0
  let pos = 0
  let op = 0

  while (op < count) {
    while (bits < codeSize) {
      if (pos >= data.length) return out
      acc |= data[pos++]! << bits
      bits += 8
    }
    const code = acc & ((1 << codeSize) - 1)
    acc >>>= codeSize
    bits -= codeSize

    if (code === clear) {
      codeSize = minCodeSize + 1
      next = end + 1
      prev = -1
      continue
    }
    if (code === end) break

    if (prev === -1) {
      if (code >= clear) return out
      out[op++] = code
      prev = code
      continue
    }

    if (code > next || (code === next && next >= 4096)) return out
    if (next < 4096) {
      prefix[next] = prev
      suffix[next] = first[code < next ? code : prev]!
      first[next] = first[prev]!
      length[next] = length[prev]! + 1
      next++
      if (next === 1 << codeSize && codeSize < 12) codeSize++
    }

    // Write the code's string, last character first.
    const len = length[code]!
    const stop = Math.min(op + len, count)
    let k = code
    for (let s = op + len; s > stop; s--) k = prefix[k]!
    for (let i = stop - 1; i >= op; i--) {
      out[i] = suffix[k]!
      k = prefix[k]!
    }
    op = stop
    prev = code
  }
  return out
}

/** The size `width` x `height` comes to within `maxPixels` and `maxSide`; never larger. */
export function fitPixels(width: number, height: number, maxPixels: number, maxSide: number) {
  const scale = Math.min(1, Math.sqrt(maxPixels / (width * height)), maxSide / width, maxSide / height)
  return scale >= 1
    ? { width, height }
    : { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) }
}

/** Pixels, scaled down (area average) to at most `maxPixels` and `maxSide`. */
export function shrink(img: Rgba, maxPixels: number, maxSide: number): Rgba {
  const { width: sw, height: sh, data: src } = img
  const { width: dw, height: dh } = fitPixels(sw, sh, maxPixels, maxSide)
  if (dw === sw && dh === sh) return img
  const dst = new Uint8Array(dw * dh * 4)
  for (let y = 0; y < dh; y++) {
    const y0 = Math.floor((y * sh) / dh)
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * sh) / dh))
    for (let x = 0; x < dw; x++) {
      const x0 = Math.floor((x * sw) / dw)
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * sw) / dw))
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let yy = y0; yy < y1; yy++) {
        let i = (yy * sw + x0) * 4
        for (let xx = x0; xx < x1; xx++, i += 4) {
          r += src[i]!
          g += src[i + 1]!
          b += src[i + 2]!
          a += src[i + 3]!
        }
      }
      const n = (y1 - y0) * (x1 - x0)
      const o = (y * dw + x) * 4
      dst[o] = Math.round(r / n)
      dst[o + 1] = Math.round(g / n)
      dst[o + 2] = Math.round(b / n)
      dst[o + 3] = Math.round(a / n)
    }
  }
  return { width: dw, height: dh, data: dst }
}

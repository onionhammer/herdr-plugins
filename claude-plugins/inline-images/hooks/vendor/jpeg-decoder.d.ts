export type DecodeOptions = {
  colorTransform?: boolean
  useTArray?: boolean
  formatAsRGBA?: boolean
  tolerantDecoding?: boolean
  maxResolutionInMP?: number
  maxMemoryUsageInMB?: number
}

export type DecodedJpeg = { width: number; height: number; data: Uint8Array }

export function decode(jpegData: Uint8Array, options?: DecodeOptions): DecodedJpeg

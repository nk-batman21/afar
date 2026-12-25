import { encode, renderSVG, renderUnicodeCompact } from '../vendor/deps.js'

// The QR is shown on the computer's own screen, so the lowest error
// correction is enough and keeps the code small: easier to scan from a laptop.
const ECC = 'L'
/** In a terminal every module costs room, so the margin is half the standard's; a page has room for all of it. */
const QUIET = 2
const PAGE_QUIET = 4
const BLACK = 0x000000
const WHITE = 0xffffff
const UPPER_HALF = 0x2580

export type QrRaster = { columns: number; rows: number; cells: string }

/** The cells a terminal gives the pane's body, as the engine says them at each drawing. */
export type Room = { rows: number; columns: number }

/**
 * Whether the QR code can be seen whole in `room` with `above` rows over it. One cut by the pane's edge scans on no
 * phone, so it is never drawn (2026-12-13: two people saw 15 of its 35 rows, two corner squares among the missing).
 * Without a room (Desktop, the editor, mobile, which scroll a page) it always can.
 */
export function qrFits(data: string, room: Room | undefined, above = 0): boolean {
  if (!room) return true
  const total = encode(data, { ecc: ECC, border: 0 }).size + QUIET * 2
  return room.columns >= total && room.rows >= Math.ceil(total / 2) + above
}

/**
 * The QR as a terminal cell grid for the `Raster` element: each cell is an
 * upper half block whose foreground is the top module and background the
 * bottom one, in absolute black and white, so the code scans on any terminal
 * theme and no whitespace can be trimmed away.
 */
export function qrRaster(data: string): QrRaster {
  const { size, data: modules } = encode(data, { ecc: ECC, border: 0 })
  const total = size + QUIET * 2
  const rows = Math.ceil(total / 2)
  const isDark = (x: number, y: number) =>
    x >= QUIET && y >= QUIET && x < size + QUIET && y < size + QUIET && modules[y - QUIET]![x - QUIET] === true
  const words = new Uint32Array(total * rows * 3)
  let i = 0
  for (let row = 0; row < rows; row++) {
    for (let x = 0; x < total; x++) {
      words[i++] = UPPER_HALF
      words[i++] = isDark(x, row * 2) ? BLACK : WHITE
      words[i++] = isDark(x, row * 2 + 1) ? BLACK : WHITE
    }
  }
  return { columns: total, rows, cells: toBase64(new Uint8Array(words.buffer)) }
}

/** Half-block text rows: the fallback where neither Raster nor Svg is drawn. */
export function qrLines(data: string): string[] {
  return renderUnicodeCompact(data, { border: QUIET }).split('\n')
}

/** Vector QR for surfaces that draw `Svg` (Desktop, the editor, mobile). */
export function qrSvg(data: string): string {
  return renderSVG(data, { ecc: ECC, border: PAGE_QUIET, pixelSize: 6 })
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

import type { ElementTable, RenderElement } from 'claude-code'

import type { Look } from './look'
import { qrLines, qrRaster, qrSvg } from './qr'

/** A pairing code is 65 modules a side: any smaller and a phone has to come closer than its camera can focus. */
const PAGE_SIZE = 320

/**
 * A QR code in the form each surface draws: Raster cells in a terminal,
 * Svg on Desktop, the editor and mobile, half-block text where neither is.
 * Chosen by the surface, not by what the table holds: at run time every
 * table holds every element, and a Raster sent to Desktop arrives as an
 * empty box (2.1.287 to 2.1.335, 2026-12-08). The pairing QR keys its Raster
 * "qr"; another QR on the same pane passes its own key.
 */
export function Qr(props: { els: ElementTable; url: string; look: Look; surface?: string | undefined; alt: string; rasterKey?: string }): RenderElement {
  const { els, url, look, surface } = props
  // Taken before the checks below: every known table has Raster or Svg, so
  // TypeScript narrows the fallback branch to never, but a new surface may not.
  const { Box, Text } = els
  const isTerminal = surface === undefined ? !('Svg' in els) : surface === 'terminal'
  if (isTerminal && 'Raster' in els) {
    const qr = qrRaster(url)
    return <els.Raster key={props.rasterKey ?? 'qr'} columns={qr.columns} rows={qr.rows} cells={qr.cells} />
  }
  if (!isTerminal && 'Svg' in els) return <els.Svg source={qrSvg(url)} alt={props.alt} width={PAGE_SIZE} height={PAGE_SIZE} />
  return (
    <Box flexDirection="column">
      {qrLines(url).map(line => (
        <Text {...look.mono}>{line}</Text>
      ))}
    </Box>
  )
}

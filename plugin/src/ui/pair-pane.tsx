import type { ElementTable, RenderElement, UiPressArgument } from 'claude-code'

import type { KeepView, PairCopy, PairFailure, PairView, PrivacyView, RelayView } from '../../types'
import { KeepOffer } from './devices-pane'
import { lookFor, type Look } from './look'
import { PrivacyRows } from './privacy-rows'
import { qrFits, type Room } from './qr'
import { Qr } from './qr-view'
import { OWN_RELAY_ACTION, SetupRows, type SetupActions } from './setup-rows'
import { isPrivateHttp } from '../vendor/deps.js'

export type PairActions = {
  onCode: (code: string) => void
  onNewCode: () => void
  onCancel: () => void
  /** Copies the QR's link on the surface pressed (`$.ui.copy`). */
  onCopyLink?: (surface?: UiPressArgument['surface']) => void
  /** Gives the pane the terminal's whole window; absent where it has it, or where this Claude Code cannot. */
  onWholeWindow?: () => void
}

/**
 * Where the QR code goes: `page` over its link and buttons, on a surface that scrolls a page. In a terminal `under`
 * the tabs, the heading and the buttons, `first` under the buttons alone where the pane has room for little more, or
 * `none`. The buttons stand above it there, as the engine scrolls to the one that has the keys: below, it would
 * scroll the top of the code away.
 */
export type QrPlace = 'page' | 'under' | 'first' | 'none'
/** The tabs, the heading and the buttons, with a gap under each. */
const ABOVE_QR = 6

/** `isHelped`: the pane shows the helper's row above its tabs' body, which may be any height. */
export function qrPlace(url: string, room: Room | undefined, isHelped = false): QrPlace {
  if (!room) return 'page'
  if (!isHelped && qrFits(url, room, ABOVE_QR)) return 'under'
  return qrFits(url, room, 1) ? 'first' : 'none'
}

export const LINK_HEADING = 'Open this link on any device'
export const QR_NEEDS_WINDOW = 'The QR code is taller than this pane.'
export const QR_NEEDS_ROOM = 'This window is too small for the QR code. Make it taller, or zoom out (Ctrl and -, on a Mac Cmd and -): ' +
  'the code shows here as soon as it fits.'
export const QR_IN_BROWSER = 'Or type /afar dashboard to see it in a browser on this computer.'

/**
 * After Copy link. The link is the QR's own text, nothing more; it still
 * needs the 6-digit code typed here, so whoever opens it pairs nothing alone.
 */
export const LINK_COPIED = 'Link copied. Open it on another device, or paste it in the phone app under Pair with a link. ' +
  'The phone then shows a 6-digit code to type here.'
export const LINK_SELECT = 'This screen could not copy. Select the link under the QR code to copy it.'
/** Above the QR: laptops rarely scan, so its link is offered as plainly as the code itself. */
export const SCAN_HEADING = 'Scan with your phone, or open this link on any device'

/** One app on the phone holds every computer (web/src/app/pairing-link.ts), so whichever Afar it has can scan this code. */
export const SCAN_IN_APP = 'Already have Afar on the phone? Scan this from there (Scan code, or Pair another computer in Settings): ' +
  'one app holds all your computers.'

export const FAILURES: Record<PairFailure, string> = {
  expired: 'This code expired.',
  cancelled: 'Pairing was cancelled.',
  'relay-unreachable': "Can't reach the relay. Check your connection.",
  'relay-busy': 'The relay is full today. Try again after 00:00 UTC, or set up your own free relay: /afar relay',
  'room-limit': 'Too many computers were set up from this network this hour. Try again in an hour, or set up your own free relay: /afar relay',
  'relay-key': 'This relay asks for its access key and did not get the right one. Type /afar relay, choose Other, type its address, then the key.',
  'ticket-cap': 'Three pairing codes or links are already open for this computer. Use one, or wait up to 10 minutes for them to end.',
}

/** Said in `/afar status` while the shared relay is in use. */
export const OWN_RELAY_HINT = `${OWN_RELAY_ACTION}. Type /afar relay, or ask Claude to set up your own Afar relay.`


/** The Pair pane's body for one step. Pure: everything it needs is passed in. */
export function PairPane(props: {
  els: ElementTable
  view: PairView
  now: number
  actions: PairActions
  /** True once the engine is known to draw rich Text props (see ./look). */
  isRich?: boolean
  /**
   * False on a build whose terminal draws no Input (before 2.1.323). Asked of
   * the engine's version, not the table: at run time every table holds every
   * element, drawn or not. Absent, the table decides (tests).
   */
  hasField?: boolean
  /** The surface drawing the pane, `e.surface`; absent, the table decides (tests). */
  surface?: string
  /** Where the QR code fits (qrPlace); absent, on a page. */
  place?: QrPlace | undefined
  /** The Setup rows: under the QR before the first phone, the relay just chosen with a plain Change, keep-on at its default. */
  setup?: { relay: RelayView; keep?: KeepView; actions: SetupActions }
  /** No phone is paired yet: the Setup rows show under the QR (after, they are in the Setup tab). */
  isFirst?: boolean
  /** The Privacy row under the QR (Remote Control, an SSH session outside tmux) and what its button does. */
  privacy?: { view: PrivacyView; onTurnOff: () => void }
  /** What Copy link did for a QR; shown while that QR is. */
  copied?: PairCopy
}): RenderElement {
  const { els, view, now, actions } = props
  const { Box, Text, Button } = els
  const look = lookFor(props.isRich ?? false)

  switch (view.step) {
    case 'idle':
    case 'starting':
      return <Text {...look.dim}>Getting a pairing code…</Text>

    case 'scan': {
      const place = props.place ?? 'page'
      const buttons = (
        <Box flexDirection="row" gap={2}>
          {place === 'none' && actions.onWholeWindow && (
            <Button key="whole-window" hotkey="q" variant="primary" onPress={actions.onWholeWindow}>Show the QR code</Button>
          )}
          <Button key="new" hotkey="n" onPress={actions.onNewCode}>New code</Button>
          {actions.onCopyLink && (
            <Button key="copy-link" hotkey="c" plain onPress={press => actions.onCopyLink?.(press.surface)}>Copy link</Button>
          )}
          <Button key="cancel" hotkey="x" plain onPress={actions.onCancel}>Cancel</Button>
        </Box>
      )
      const qr = <Qr els={els} url={view.url} look={look} surface={props.surface} alt="Pairing QR code" />
      return (
        <Box flexDirection="column" gap={1}>
          {place === 'first' && <Box flexDirection="column">{buttons}{qr}</Box>}
          {place === 'none' && <Text>{actions.onWholeWindow ? QR_NEEDS_WINDOW : QR_NEEDS_ROOM}</Text>}
          {place === 'none' && !actions.onWholeWindow && !props.privacy?.view.isSshWithoutTmux && <Text {...look.dim}>{QR_IN_BROWSER}</Text>}
          {place === 'none' && buttons}
          <Text {...look.strong}>{place === 'none' ? LINK_HEADING : SCAN_HEADING}</Text>
          {place === 'under' && buttons}
          {(place === 'under' || place === 'page') && qr}
          {/* The QR's own link, the same one-time ticket, whole and selectable; Copy link below puts it on the clipboard. */}
          <Text>{view.url}</Text>
          {ownAppHost(view.url)
            ? (
              <Box flexDirection="column">
                <Text {...look.dim}>{SCAN_IN_APP}</Text>
                <Text {...look.dim}>{ownAppLine(appHost(view.url), !props.isFirst)}</Text>
                {isPlainHttpLink(view.url) && <Text {...look.dim}>{PLAIN_HTTP_LINE}</Text>}
              </Box>
            )
            : <Text {...look.dim}>{SCAN_IN_APP} The app only loads from {appHost(view.url)}: your sessions go through the relay below, end-to-end encrypted.</Text>}
          <Text {...look.dimFigures}>
            {view.computer} · {view.fingerprint} · expires in {countdown(view.expiresAt, now)}
          </Text>
          {place === 'page' && buttons}
          {props.copied?.url === view.url && <Text {...look.dim}>{props.copied.isCopied ? LINK_COPIED : LINK_SELECT}</Text>}
          {props.privacy && <PrivacyRows els={els} look={look} view={props.privacy.view} onTurnOff={props.privacy.onTurnOff} />}
          {props.setup && props.isFirst && (
            <SetupRows els={els} look={look} relay={props.setup.relay} keep={props.setup.keep} actions={props.setup.actions}
              surface={props.surface} isQuiet />
          )}
        </Box>
      )
    }

    case 'code':
      return (
        <Box flexDirection="column" gap={1}>
          <Text {...look.strong}>Type the code shown on {view.phone}</Text>
          <CodeEntry els={els} look={look} onCode={actions.onCode} hasField={props.hasField} />
          {view.isWrong && (
            <Text color="warning">
              That code doesn't match. {view.triesLeft} {view.triesLeft === 1 ? 'try' : 'tries'} left.
            </Text>
          )}
          <Text {...look.dimFigures}>Expires in {countdown(view.expiresAt, now)}</Text>
          <Button key="deny" hotkey="d" plain onPress={actions.onCancel}>Deny</Button>
        </Box>
      )

    case 'done': {
      const { relay, keep, actions: setUp } = props.setup ?? {}
      return (
        <Box flexDirection="column" gap={1}>
          <Text {...look.success}>{view.phone} added.</Text>
          <Text {...look.dim}>You can close this. Your phone now lists this computer's sessions.</Text>
          {keep && setUp?.keep && <KeepOffer els={els} keep={keep} actions={setUp.keep} look={look} />}
          {setUp && relay?.kind === 'shared' && <SetupRows els={els} look={look} relay={relay} actions={setUp} surface={props.surface} />}
        </Box>
      )
    }

    case 'failed':
      return (
        <Box flexDirection="column" gap={1}>
          <Text>{FAILURES[view.reason]}</Text>
          <Button key="retry" hotkey="r" variant="primary" onPress={actions.onNewCode}>New code</Button>
        </Box>
      )
  }
}

/**
 * The field for the phone's 6 digits. A build whose terminal draws no `Input`
 * (hasField false, or a table that lacks it) is told to type the same code as
 * a command instead; /afar code hands it to the same check, with the same
 * limit on tries.
 */
function CodeEntry(props: { els: ElementTable; look: Look; onCode: (code: string) => void; hasField?: boolean | undefined }): RenderElement {
  const { els, look, onCode } = props
  const { Text } = els
  if (!('Input' in els) || props.hasField === false) return <Text {...look.dim}>Type /afar code followed by the digits.</Text>
  return (
    <els.Input
      key="code"
      label="Code"
      placeholder="6 digits"
      submitLabel="Pair"
      autoFocus
      onSubmit={onCode}
    />
  )
}

function countdown(expiresAt: number, now: number): string {
  const left = Math.max(0, Math.ceil((expiresAt - now) / 1000))
  const minutes = Math.floor(left / 60)
  const seconds = String(left % 60).padStart(2, '0')
  return `${minutes}:${seconds}`
}

/**
 * Said under the QR when the relay serves the app itself: the address is the
 * person's own. Phones paired from an earlier address follow the relay and
 * keep working; adding Afar from this one is their choice.
 */
export function ownAppLine(host: string, hasPhones: boolean): string {
  const line = `The app now loads from your own address: ${host}.`
  return hasPhones ? `${line} Phones paired before keep working; adding Afar to their Home Screen from here is optional.` : line
}

/** Said of a relay on plain http on a private network: under the pairing QR, in /afar status and /afar relay. */
export const PLAIN_HTTP_LINE = 'Plain http on a private network: messages stay end-to-end encrypted, but someone on the network ' +
  'could change the app page itself. Use https for daily use (docs/private-network.md).'

/** Whether the QR opens the app on plain http on a private network (own-relay/app-origin.ts): then the phone hears it too. */
export const isPlainHttpLink = (url: string) => isPrivateHttp(url)

/** Whether the QR opens the app on its relay's own address (own-relay/app-origin.ts): the link's origin is its relay's. */
export function ownAppHost(url: string): boolean {
  try {
    const link = new URL(url)
    const relay = new URLSearchParams(link.hash.slice(1)).get('relay')
    return relay !== null && new URL(relay).origin === link.origin
  } catch {
    return false
  }
}

/** The phone app's address without its scheme, as a person types it: where Scan code is when the camera opens links elsewhere. */
function appHost(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return 'the Afar app'
  }
}

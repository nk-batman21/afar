import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, UiPressArgument } from 'claude-code'

import type {
  AccountRow, AccountsView, DevicesNote, FirstView, KeepView, OtherSession, PairCopy, PairedPhone, PaneTab, PairView, PrivacyView,
  RelayView, RevokeAsk,
} from '../types'
import { accountBoard } from './accounts/board'
import { sessionAccount } from './accounts/index'
import {
  accountRows, addAccount, bringHere, bringStart, DESKTOP_ROW, forgetAccount, movable, moveRows, moveSessions, otherSessions, preferAccount,
  restartHere, switchAccount, type Said,
} from './accounts/actions'
import { desktopWarning, startDesktopSwitch } from './accounts/desktop/switch'
import { canAsk, installBrowser } from './browser/index'
import { forget, readCareful, setCareful } from './browser/careful'
import { readDevtools } from './browser/devtools-switch'
import { acceptAtSetup, answerHelper, helperAsk } from './browser/helper-trust'
import { surveyProfiles } from './browser/discovery'
import { choiceLabels } from './browser/profile'
import { pairingInterest } from './bridge/hub'
import { relayBase } from './bridge/http'
import { createRelayClient } from './bridge/index'
import { loadConfig } from './config'
import { expireIdlePhones, takeExpiredLine } from './devices/expire'
import { finishRevocations, lateLine, revokeAllPhones, revokePhones } from './devices/revoke'
import { engineIsSupported, MIN_ENGINE } from './engine'
import { features } from './compat/features'
import { createIdentity } from './identity/index'
import { isKept, KEEP_ASK, keepOff, keepOn, keepView, markKept, notHere } from './launch/keep-reachable'
import { hostFolder, rememberHostRelay } from './launch/login-item'
import { claudeHome } from './launch/projects'
import { isHost } from './mirror/host'
import { welcomeSession } from './mirror/hidden'
import { installMirror, refreshPhones, watchPhones } from './mirror/index'
import { currentRelay, directCommand, relayText, routeStatus } from './route'
import { addPathFlow, addRelayPath, pairingIsStale, relayFlow, removeRelayPath, useRelay, type Ask, type Said as RelaySaid } from './own-relay/flow'
import { addedText, addPath, offerPaths, pathWords, relayOfPath, relayPaths, removePath } from './own-relay/paths'
import {
  asksFirst, backToWays, clearEndedSetup, confirmWay, reopenFirstChoice, endFirst, envRelayLine, firstChoice, firstStep, pickWay, quickStart,
  typeAddress,
  type FirstDeps,
} from './own-relay/first'
import { doctorChecks, doctorReport, statusWithHint } from './setup/doctor'
import { serveSetup, startSetup } from './setup/index'
import type { PairingShown } from './setup/serve'
import { SETUP_TOOL_NAMES } from './setup/tools'
import {
  answerRelay, freeEndedSetup, freeRelayRow, noticeRelay, refreshRelay, setUpRelay, watchRelay, whenRelayMoves, type SetupShown,
} from './own-relay/pane'
import { placePhones } from './own-relay/move'
import { recoveredText, recoverPhones } from './own-relay/recover'
import { installRelayTools, startRelayTools } from './own-relay/tools'
import { pairingOrigin, rememberPairedFrom } from './own-relay/app-origin'
import { remindAboutNet } from './own-relay/net-tool'
import { addIdentity, identitiesText, linkPath, linkPaths, removeIdentity, settleIdentities, type PathHooks } from './own-relay/net-accounts'
import { recheckRelayHere, updateRelayHereOnce, updateRelayNow } from './own-relay/upgrade'
import { afarLine, tellOnce, updateCommand, watchReleases } from './update/index'
import { tellOlderVersions } from './update/older'
import { isJustUpdated, watchReload } from './update/reload'
import { followEnvRelay } from './own-relay/follow'
import { hereInUse, IN_USE, relayOff, watchRetire } from './own-relay/off'
import { PUBLIC } from './config'
import { dashboardCommand, openDashboard } from './dashboard/index'
import type { DashboardActions } from './dashboard/routes'
import { setupFacts } from './setup/status'
import { registry } from './mirror/registry'
import { noteOnComputer, welcomeOnce } from './mirror/notices'
import { PairingSession, type PairingDeps } from './pairing/controller'
import { linkText, openLink, serveAsks, type LinkAnswer, type PathAsk } from './pairing/link'
import { tellLinkPairing } from './pairing/link-notice'
import { remoteControlState, turnOffRemoteControl } from './privacy/remote-control'
import { isSshWithoutTmux } from './privacy/ssh'
import type { PushDevice } from './push/subscriptions'
import { AfarPane } from './ui/afar-pane'
import { openPane, PANE } from './ui/open-pane'
import { FAILURES } from './ui/pair-pane'
import { setAccountStatus, statusText } from './ui/status'
import { afarLines } from './log-lines'

/** The first sweep for phones unused for 30 days, a minute after start; the hub repeats it hourly, and a returning phone is checked on arrival. */
const EXPIRE_AFTER_MS = 60_000
/**
 * How long after pairing every session reads the relay at the pairing pace, so
 * the new phone's first hello gets the session list at once (an idle session
 * otherwise reads every 15 to 60 seconds).
 */
const JUST_PAIRED_MS = 120_000
/** How long afar_pair_phone waits for the QR code to show before it answers that the pane is still making it. */
const PAIR_WAIT_MS = 15_000
const SCAN_TEXT = 'Scan the QR code in the Afar pane with your phone, or open the Afar app on it and tap Scan code.'
/** `/afar` once the code shows: the QR's own link too, as plain as the code, since a laptop rarely scans. */
const scanLinkText = (url: string) =>
  `Scan the QR code in the Afar pane with your phone, or open this link on any device:\n${url}\n` +
  'It works once, and the device then shows a 6-digit code to type in the Afar pane.'
const FIRST_TEXT = 'Choose in the Afar pane how your phone should reach this computer. The QR code follows.'

// Change a shape tag whenever its value's fields change: it declines what an
// earlier version stored, which outlives a reload.
const pair = atom({ plugin: 'afar', key: 'pair' } as const, { step: 'idle' } as PairView, {
  shape: 'pair-1',
})
const pairCopy = atom({ plugin: 'afar', key: 'pairCopy' } as const, { url: '', isCopied: false } as PairCopy, {
  shape: 'pair-copy-1',
})
// The same value src/mirror/index.ts refreshes; the state library reads only atoms made in the reading file.
const phones = atom({ plugin: 'afar', key: 'phones' } as const, [] as PairedPhone[], {
  shape: 'phones-2',
})
const clock = atom({ plugin: 'afar', key: 'clock' } as const, 0)
const tab = atom({ plugin: 'afar', key: 'tab' } as const, 'pair' as PaneTab)
const ask = atom({ plugin: 'afar', key: 'ask' } as const, { kind: 'none' } as RevokeAsk, { shape: 'ask-1' })
const note = atom({ plugin: 'afar', key: 'note' } as const, { kind: 'none' } as DevicesNote, { shape: 'note-1' })
const keep = atom({ plugin: 'afar', key: 'keep' } as const, { step: 'idle', isOn: false, isRunning: false } as KeepView,
  { shape: 'keep-1' })
const accounts = atom({ plugin: 'afar', key: 'accounts' } as const, [] as AccountRow[], { shape: 'accounts-1' })
const others = atom({ plugin: 'afar', key: 'others' } as const, [] as OtherSession[], { shape: 'others-1' })
const accountsView = atom({ plugin: 'afar', key: 'accountsView' } as const, { step: 'list' } as AccountsView,
  { shape: 'accounts-view-1' })
const relay = atom({ plugin: 'afar', key: 'relay' } as const, { kind: 'shared', host: '', level: 'ok' } as RelayView,
  { shape: 'relay-3' })
const first = atom({ plugin: 'afar', key: 'first' } as const, { step: 'none' } as FirstView, { shape: 'first-1' })
const privacy = atom({ plugin: 'afar', key: 'privacy' } as const, { remote: 'unknown', isSshWithoutTmux: false } as PrivacyView,
  { shape: 'privacy-1' })

// Module variables start over on a hot reload; a ticket simply dies with them.
let current: PairingSession | undefined
/** Who waits for the pairing to show its first step past starting (afar_pair_phone). */
const waitingForCode = new Set<(view: PairView) => void>()
let stopClock: (() => void) | undefined
// A render hook cannot wait, so what the engine draws is looked up once, at
// session.start, and plain props stand in until then (src/ui/look.ts).
let isRich = false
let hasField = true
/** Whether this build's terminal gives a pane the whole window (`placement: 'full'`). */
let hasFullPane = true

export function register(on: On): void {
  installMirror(on)
  installBrowser(on)
  // The setup tools, each bound to this session's pane (src/setup).
  on('tool.call', { tool: [...SETUP_TOOL_NAMES] }, async ($, e) => serveSetup($, (e as unknown as { tool: string }).tool, {
    openPairing: () => openPairing($),
    keepOn: () => confirmKeep($),
    keepOff: () => turnKeepOff($),
    dashboard: () => openDashboard($, dashboardActions($)),
  }) as never)
  // relay_status, relay_setup and relay_setup_here at tool.call, so Claude can check and set up the relay when asked in words.
  installRelayTools(on)
  on('session.start', async ($, e, next) => {
    if (!(await engineIsSupported($))) {
      $.ui.status(`afar needs Claude Code ${MIN_ENGINE} or newer · run claude update`)
      return next(e)
    }
    const engine = await features($)
    isRich = engine.richText
    hasField = engine.inputField
    hasFullPane = engine.fullPane
    await $.command.register({
      name: 'afar',
      description: 'Pair a phone or browser and control your sessions from it',
      argumentHint: '[status | doctor | update | relay | net [list | add [name] | remove <name>] | hide | show | keep-on | keep-off | pair link [path] | code <digits> | account [name | add <name>] | sessions | dashboard [stop] | chrome connect|status|stop]',
      // Hide takes effect mid-turn, not after it; the pane opens at once too.
      immediate: true,
    })
    // The background host draws nothing and has nobody to welcome; it still sweeps idle phones and finishes revokes.
    if (await isHost($)) {
      void finishRevocationsNow($)
      $.clock.after(EXPIRE_AFTER_MS, () => void expireIdle($).catch(() => {}))
      // A relay on this computer the phones moved away from turns off once they have all switched (own-relay/off.ts).
      watchRetire($)
      void recover($).catch(() => {})
      // The relay on this computer runs the programs this Afar runs; a path an environment variable newly names waits for a session.
      void isJustUpdated($).then(isNow => updateRelayHereOnce($, false, isNow)).catch(() => {})
      recheckRelayHere($)
      // After an update the host picks up the new code too (update/reload.ts); it keeps the phones' offer current.
      watchReload($)
      void tellOlderVersions($).catch(() => {})
      watchReleases($)
      // `afar-server pair-link` asks it for a pairing link, over SSH on a computer with no screen.
      void serveLinks($).catch(() => {})
      return next(e)
    }
    // A setup a reload ended still shows as under way: the Relay row is free and the first question back at its ways.
    await freeEndedSetup($).catch(() => {})
    await clearEndedSetup(firstDeps($)).catch(() => {})
    // The setup tools (afar_status, afar_pair_phone and the rest), so Claude can do each step when asked in words.
    await startSetup($, e.isInteractive).catch(() => {})
    // Claude can check and set up the relay when asked in plain words; setting up asks the person first.
    const isPersonHere = await canAsk($, e.isInteractive)
    await startRelayTools($, isPersonHere).catch(() => {})
    // A relay AFAR_RELAY_URL names that the phones are not on: the person is asked here, with nothing moved
    // before a yes; where nobody can answer, they stay (own-relay/follow.ts).
    if (isPersonHere) void followEnvRelay($, createIdentity($)).then(said => said && noteOnComputer($, said.text)).catch(() => {})
    watchRetire($)
    // After a move from the pane, a command or Claude, here or in another session: a code on screen is made again
    // on the new relay, a first question still open ends with the code made there, and a phone paired meanwhile on
    // the relay left moves too. The Relay row follows it (own-relay/pane.ts).
    whenRelayMoves(async () => {
      if (pairingIsStale((await read($, pair)).step, { text: '', isMoved: true })) void startPairing($)
      else await endFirst(firstDeps($))
      void recover($).catch(() => {})
    })
    watchRelay($)
    void recover($).catch(() => {})
    // A session under an added account says so first on its status line ("afar · Personal").
    setAccountStatus((await sessionAccount($))?.label)
    await refreshPhones($)
    watchPhones($)
    try {
      await welcomeOnce($, (await read($, phones)).length > 0)
    } catch { /* The welcome is a courtesy; pairing works without it. */ }
    // A relay published by Afar's built-in Tailscale that needs a sign-in again says so here, once a day at most.
    void remindAboutNet($).catch(() => {})
    // The relay on this computer runs copies of afar-core and afar-net: brought up to this Afar's, quietly (own-relay/upgrade.ts),
    // or at once when the person just updated Afar.
    void isJustUpdated($).then(isNow => updateRelayHereOnce($, isPersonHere, isNow)).catch(() => {})
    // A newer Afar on GitHub is said once on this computer (update/index.ts); after an update each session reloads when idle.
    if (isPersonHere) void tellOnce($).catch(() => {})
    watchReleases($, !isPersonHere)
    watchReload($)
    void tellOlderVersions($).catch(() => {})
    // A program rebuilt while this session runs reaches the relay too, with nobody restarting anything.
    recheckRelayHere($)
    void finishRevocationsNow($)
    $.clock.after(EXPIRE_AFTER_MS, () => void expireIdle($).catch(() => {}))
    return next(e)
  })

  // With a phone paired, /afar opens on Devices; pairing waits for the person.
  on('command.run', { command: 'afar' }, async ($, e, next) => {
    // hide and show belong to the mirror (src/mirror/index.ts), chrome to src/browser, whichever hook runs first.
    if (/^(hide|show)$/i.test(e.args.trim()) || /^chrome\b/i.test(e.args.trim())) return next(e)
    const code = /^code(?:\s+(.*))?$/i.exec(e.args.trim())
    if (code) return { text: await typedCode($, code[1] ?? '') }
    const word = e.args.trim().toLowerCase()
    if (word === 'keep-on') return { text: await askToKeep($) }
    if (word === 'keep-off') return { text: (await turnKeepOff($)).text }
    const link = /^pair\s+link(?:\s+(\S+))?$/i.exec(e.args.trim())
    if (link) return { text: await pairLink($, link[1]) }
    const net = /^net(?:\s+([\s\S]*))?$/i.exec(e.args.trim())
    if (net) return { text: await netCommand($, net[1]?.trim() ?? '') }
    if (word === 'status') return { text: await statusWithHint($, await refreshPhones($)) }
    if (word === 'update') {
      // Claude Code's CLI takes a while: the answer comes at once, the outcome as a line when it is done.
      void updateCommand($).then(text => noteOnComputer($, text)).catch(() => {})
      return { text: 'Afar is updating on this computer; the transcript says when it is done.' }
    }
    if (word === 'doctor') return { text: doctorReport(await doctorChecks($, { withSignIn: true })) }
    const dashboard = /^dashboard(?:\s+(.*))?$/i.exec(e.args.trim())
    if (dashboard) return { text: await dashboardCommand($, dashboard[1]?.trim() ?? '', dashboardActions($)) }
    const directArgs = /^direct(?:\s+(\S+))?$/i.exec(e.args.trim())
    if (directArgs) return { text: await directCommand($, directArgs[1]?.toLowerCase() ?? '') }
    const relayArgs = /^relay(?:\s+([\s\S]*))?$/i.exec(e.args.trim())
    if (relayArgs) return { text: await relayCommand($, relayArgs[1]?.trim() ?? '', e.origin) }
    const account = /^account(?:\s+(.*))?$/i.exec(e.args.trim())
    if (account) return { text: await accountCommand($, account[1]?.trim() ?? '') }
    if (word === 'sessions') {
      await openAccounts($, 'sessions')
      return { text: 'Sessions from your other accounts are in the Afar pane.' }
    }
    // A newer Afar, or how a folder install moves to GitHub's: a look in the background, said as a line when there is something.
    void afarLine($).then(line => (line ? noteOnComputer($, line) : undefined)).catch(() => {})
    const [list, expired] = await Promise.all([refreshPhones($), takeExpiredLine($)])
    // A phone removed for idleness is told on Devices, even when none is left.
    const isDevices = list.length > 0 || expired !== undefined
    // Before the first QR, the pane asks how the phone reaches this computer (own-relay/first.ts).
    if (!isDevices) await reopenFirstChoice($)
    const asking = isDevices ? undefined : await askFirst($)
    await Promise.all([
      refreshKeep($),
      refreshRelay($),
      refreshPrivacy($),
      update($, tab, () => (isDevices ? 'devices' : 'pair')),
      update($, ask, () => ({ kind: 'none' })),
      update($, note, (): DevicesNote => (expired ? { kind: 'revoked', text: expired, isRelayLate: false } : { kind: 'none' })),
    ])
    // The list of phones needs no more than the usual pane; its Pair buttons ask for the window themselves.
    await openPane($, isDevices ? undefined : 'whole-window')
    if (list.length) return { text: 'Your paired phones are in the Afar pane.' }
    if (expired) return { text: expired }
    if (asking) return { text: FIRST_TEXT }
    const [shown, named] = await Promise.all([shownSoon($, { step: 'idle' }), envRelayLine($).catch(() => undefined)])
    const text = shown.step === 'scan' ? scanLinkText(shown.url) : SCAN_TEXT
    return { text: named ? `${text} ${named}` : text }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const [view, now, open, list, asking, said, kept, rows, held, step, relayRow, firstView, privacyView, copied, helperRow] = await Promise.all([
      read($, pair), read($, clock), read($, tab), read($, phones), read($, ask), read($, note), read($, keep),
      read($, accounts), read($, others), read($, accountsView), read($, relay), read($, first), read($, privacy), read($, pairCopy),
      read($, helperAsk),
    ])
    return (
      <AfarPane
        els={$.ui.resolve(e)}
        tab={open}
        view={view}
        phones={list}
        ask={asking}
        note={said}
        keep={kept}
        now={now || Date.now()}
        isRich={isRich}
        hasField={hasField}
        surface={e.surface}
        room={e.surface === 'terminal' ? { rows: e.props.scroll.bodyRows, columns: e.props.bodyColumns } : undefined}
        onTab={next => void openTab($, next, e.surface)}
        relay={relayRow}
        onChangeRelay={() => void changeRelay($, inPane())}
        onAddPath={() => void setUpRelay($, deps => addPathFlow($, deps), undefined, inPane()).then(said => refreshRelay($, said))}
        onRelayAnswer={answerRelay}
        helper={{ ask: helperRow, onAnswer: answer => void answerHelper($, answer, helperRow) }}
        first={{
          view: firstView,
          actions: {
            onPick: way => void pickWay($, way, firstDeps($)),
            onType: () => void typeAddress(firstDeps($)),
            onBack: () => void backToWays(firstDeps($)),
            onConfirm: () => void confirmWay($, firstDeps($)),
          },
        }}
        privacy={{ view: privacyView, onTurnOff: () => void turnOffRemote($) }}
        copied={copied}
        pair={{
          onCode: code => void current?.submit(code).catch(() => {}),
          onNewCode: () => void startPairing($),
          onCancel: () => void current?.cancel(),
          onCopyLink: surface => void copyPairLink($, surface),
          // On the main screen (tmux, for one) the pane is as tall as it gets already.
          ...(hasFullPane && e.props.placement !== 'full' && e.viewport?.isFullscreen !== false && { onWholeWindow: () => void openPane($, 'whole-window', e.surface) }),
        }}
        devices={{
          onPairAnother: () => void openTab($, 'pair', e.surface),
          onRevoke: phone => void update($, ask, (): RevokeAsk => ({ kind: 'one', deviceId: phone.deviceId, label: phone.label })),
          onRevokeAll: () => void update($, ask, (): RevokeAsk => ({ kind: 'all', count: list.length })),
          onKeep: () => void update($, ask, () => ({ kind: 'none' })),
          onConfirm: () => void confirmRevoke($),
        }}
        keepActions={{
          onTurnOn: () => void update($, keep, row => keepStep(row, 'asking')),
          onConfirm: () => void confirmKeep($),
          onCancel: () => void update($, keep, row => keepStep(row, 'idle')),
          onTurnOff: () => void turnKeepOff($),
        }}
        accounts={{
          rows, others: held, view: step,
          actions: {
            onAdd: () => void update($, accountsView, (): AccountsView => ({ step: 'naming' })),
            onName: label => void nameAccount($, label),
            onSwitch: row => void (row.kind === 'desktop'
              ? update($, accountsView, (): AccountsView => ({ step: 'desktop', accountId: row.id, label: row.label }))
              : showSaid($, switchAccount($, row.id))),
            onDesktop: () => void confirmDesktop($),
            onForget: row => void update($, accountsView, (): AccountsView => ({ step: 'forget', accountId: row.id, label: row.label,
              folder: row.folder })),
            onConfirmForget: () => void confirmForget($),
            onSessions: () => void openAccounts($, 'sessions'),
            onPick: session => void update($, accountsView, (): AccountsView => ({ step: 'picked', session })),
            onBring: mode => void bring($, mode, false),
            onConfirm: () => void bring($, undefined, true),
            onRestart: () => void restart($),
            onBack: () => void stepBack($),
          },
        }}
      />
    )
  })
}

/**
 * `/afar account`: the Accounts tab; `add <label>` adds one, `remove <label>`
 * asks to forget one, and any other word switches to that account.
 */
async function accountCommand($: EngineInterface, args: string): Promise<string> {
  if (!args) {
    await openAccounts($, 'list')
    return 'Your Claude Code accounts are in the Afar pane.'
  }
  const add = /^add(?:\s+(.+))?$/i.exec(args)
  const desktop = (await accountRows($)).filter(r => r.kind === 'desktop')
  if (desktop.length && !/^remove\s/i.test(args)) {
    // In Claude Desktop the pane asks first: Desktop closes for the switch.
    const row = add ? undefined : desktop.find(r => r.label.toLowerCase() === args.toLowerCase())
    if (!add && !row) return `No Claude Desktop account is called ${args}. /afar account lists them.`
    if (add && !add[1]) {
      await openAccounts($, 'naming')
      return 'Name the new account in the Afar pane.'
    }
    if (row?.isCurrent) return `Claude Desktop already runs on ${row.label}.`
    await openAccounts($, 'list')
    await update($, accountsView, (): AccountsView => (row ? { step: 'desktop', accountId: row.id, label: row.label }
      : { step: 'desktop', label: add![1]!.trim() }))
    return 'Confirm in the Afar pane: Claude Desktop closes and opens again for the switch.'
  }
  if (add?.[1]) {
    const said = await addAccount($, add[1])
    await openAccounts($, 'list', said)
    return said.text
  }
  if (add) {
    await openAccounts($, 'naming')
    return 'Name the new account in the Afar pane.'
  }
  const remove = /^remove\s+(.+)$/i.exec(args)
  if (remove) {
    const row = (await accountRows($)).find(r => r.label.toLowerCase() === remove[1]!.trim().toLowerCase())
    if (!row || row.isDefault || row.isCurrent) return `No account called ${remove[1]!.trim()} can be removed here.`
    await openAccounts($, 'list')
    await update($, accountsView, (): AccountsView => ({ step: 'forget', accountId: row.id, label: row.label, folder: row.folder }))
    return `Choose Remove in the Afar pane to forget ${row.label}.`
  }
  const said = await switchAccount($, args)
  await update($, accountsView, (): AccountsView => ({ step: 'list', note: said.text, isError: said.isError }))
  return said.text
}

/** The Accounts tab at a step, its rows read again; the sessions step looks through the other accounts. */
async function openAccounts($: EngineInterface, step: 'list' | 'naming' | 'sessions', said?: Said): Promise<void> {
  if (step === 'list' && !said) {
    const warning = await desktopWarning($).catch(() => undefined)
    if (warning) said = { text: warning, isError: true }
  }
  const view: AccountsView = step === 'sessions' ? { step, isLoading: true }
    : step === 'naming' ? { step } : { step, ...(said && { note: said.text, isError: said.isError }) }
  await Promise.all([
    update($, tab, (): PaneTab => 'accounts'),
    update($, accountsView, () => view),
    accountRows($).then(rows => update($, accounts, () => rows)).catch(() => {}),
  ])
  await openPane($)
  // Reading the other accounts' transcripts can take a moment: the pane says so meanwhile, and the command answers at once.
  if (step === 'sessions') void lookThroughOthers($)
}

async function lookThroughOthers($: EngineInterface): Promise<void> {
  const found = await otherSessions($).catch(() => undefined)
  await update($, others, () => found ?? [])
  await update($, accountsView, (now): AccountsView => (now.step !== 'sessions' ? now : found
    ? { step: 'sessions', isLoading: false }
    : { step: 'sessions', isLoading: false, note: "Afar couldn't look through your other accounts.", isError: true }))
}

async function showSaid($: EngineInterface, saying: Promise<Said>): Promise<void> {
  const said = await saying.catch((): Said => ({ text: 'That did not work, so nothing changed.', isError: true }))
  await openAccounts($, 'list', said)
}

async function nameAccount($: EngineInterface, label: string): Promise<void> {
  if ((await read($, accounts)).some(r => r.kind === 'desktop')) {
    await update($, accountsView, (): AccountsView => ({ step: 'desktop', label: label.trim() }))
    return
  }
  const said = await addAccount($, label)
  if (!said.isAdded) {
    await update($, accountsView, (): AccountsView => ({ step: 'naming', note: said.text }))
    return
  }
  await openAccounts($, 'list', said)
}

/** The Claude Desktop switch or add the pane asked about, started once: Desktop closes for it. */
async function confirmDesktop($: EngineInterface): Promise<void> {
  const taken: { step?: Extract<AccountsView, { step: 'desktop' }> } = {}
  await update($, accountsView, (now): AccountsView => {
    taken.step = now.step === 'desktop' ? now : undefined
    return taken.step ? { step: 'working', text: 'Getting Claude Desktop ready to switch…' } : now
  })
  const step = taken.step
  if (!step) return
  const said = await startDesktopSwitch($, step.accountId
    ? { kind: 'switch', accountId: step.accountId.slice(DESKTOP_ROW.length) } : { kind: 'add', label: step.label })
    .catch((): Said => ({ text: "Afar couldn't start the switch, so nothing changed.", isError: true }))
  await openAccounts($, 'list', said)
}

async function confirmForget($: EngineInterface): Promise<void> {
  const step = await read($, accountsView)
  if (step.step !== 'forget') return
  await openAccounts($, 'list', await forgetAccount($, step.accountId))
}

/**
 * Copy or Move the picked session here; `isConfirmed` once the organization question was answered yes.
 * The work is taken in the same write that shows it under way: a second press meanwhile starts nothing.
 */
async function bring($: EngineInterface, mode: 'copy' | 'move' | undefined, isConfirmed: boolean): Promise<void> {
  const taken: { work?: { session: OtherSession; mode: 'copy' | 'move' } } = {}
  await update($, accountsView, now => {
    const start = bringStart(now, mode, isConfirmed)
    taken.work = start?.work
    return start?.view ?? now
  })
  const { work } = taken
  if (!work) return
  const next = await bringHere($, work.session, work.mode, isConfirmed)
    .catch((): AccountsView => ({ step: 'sessions', isLoading: false, note: "Afar couldn't bring the conversation over.", isError: true }))
  await update($, accountsView, () => next)
}

/** Restart here, taken the same way: two presses never open two terminals on one conversation. */
async function restart($: EngineInterface): Promise<void> {
  const taken: { step?: Extract<AccountsView, { step: 'restart' }> } = {}
  await update($, accountsView, (now): AccountsView => {
    taken.step = now.step === 'restart' && !now.isOpened ? now : undefined
    return taken.step ? { step: 'working', text: 'Opening a new terminal…' } : now
  })
  const { step } = taken
  if (!step) return
  const next = await restartHere($, step).catch((): AccountsView => ({ ...step, note: "Afar couldn't open a new terminal.", isError: true }))
  await update($, accountsView, () => next)
}

/** Back one step: to the list, or to the sessions, looked through again after something was brought over. */
async function stepBack($: EngineInterface): Promise<void> {
  const step = (await read($, accountsView)).step
  if (step === 'picked' || step === 'confirm') await update($, accountsView, (): AccountsView => ({ step: 'sessions', isLoading: false }))
  else if (step === 'restart') await openAccounts($, 'sessions')
  else await openAccounts($, 'list')
}

/**
 * `/afar relay`: the relay and its load at once, then one question in the
 * background (own-relay/flow.ts). `use <address>` and `reset` skip the question;
 * `off` turns the relay on this computer off (own-relay/off.ts), asking in the
 * background whether its built-in Tailscale node signs out too. `update`
 * brings the relay on this computer up to this Afar now, only as typed at the
 * computer (own-relay/upgrade.ts).
 */
async function relayCommand($: EngineInterface, args: string, origin: { kind: string } | undefined): Promise<string> {
  if (/^update$/i.test(args)) {
    const said = await updateRelayNow($, origin)
    void said.done?.catch(() => {})
    return said.text
  }
  if (/^off$/i.test(args)) {
    if (await hereInUse($)) return IN_USE
    // Its question is asked on the pane's Relay row, as /afar relay's are.
    await Promise.all([refreshRelay($).catch(() => {}), update($, tab, (): PaneTab => 'setup')])
    await openPane($)
    void setUpRelay($, deps => relayOff($, deps), undefined, inPane())
    return 'Afar is turning off the relay on this computer; the transcript says when it is done.'
  }
  // Another path to this computer, beside the relay in use (own-relay/paths.ts); typed here only, never from a phone.
  const path = pathWords(args)
  if (path) {
    const said = path.verb === 'add'
      ? await addRelayPath($, createIdentity($), path.address, path.isKeyAsked)
      : await removeRelayPath($, createIdentity($), path.address)
    await refreshRelay($).catch(() => {})
    return said.text
  }
  const use = /^use\s+(\S+)$/i.exec(args)
  if (use || /^reset$/i.test(args)) {
    const said = await useRelay($, createIdentity($), use?.[1] ?? PUBLIC.relayUrl)
    await relayChanged($, said)
    return said.text
  }
  if (args) {
    return 'Type /afar relay to choose a relay, /afar relay use <address> to move to one (https, or http on a private network), /afar relay reset to go back to ' +
      'the shared relay, /afar relay add <address> [--key] to make this computer reachable on another relay too, /afar relay remove <address> to stop, ' +
      '/afar relay update to update the relay on this computer now, or /afar relay off to turn it off.'
  }
  const now = await currentRelay($)
  if (now.kind !== 'env') {
    // Its questions are asked on the pane's Setup tab, not in a dialog that would hold the session as a turn does.
    await Promise.all([refreshRelay($).catch(() => {}), update($, tab, (): PaneTab => 'setup')])
    await openPane($, 'whole-window')
    void changeRelay($, inPane())
  }
  return relayText(now)
}

/**
 * Runs `/afar relay`'s question, the pane showing it is open; once at a time.
 * The dashboard gives the way already picked, its signal and its page's asker;
 * the pane its own asker, its questions then drawn on the Relay row (`isInPane`).
 */
async function changeRelay($: EngineInterface, how: { chosen?: string; signal?: AbortSignal; ask?: Ask } & SetupShown = {}):
  Promise<RelaySaid> {
  const { chosen, signal, ...shown } = how
  const said = await setUpRelay($, deps => relayFlow($, deps, chosen), signal, shown)
  // Keeping the shared relay chose it too: a first question still open ends with the QR there (a move ends it in relayChanged).
  if (!said.isError && !said.isMoved && !signal?.aborted && !(await asksFirst($))) await endFirst(firstDeps($))
  return said
}

/** After a move: a code on screen (or the first question) is made again on the new relay, and the relay row says what happened. */
async function relayChanged($: EngineInterface, said: RelaySaid): Promise<void> {
  if (said.isMoved) await noticeRelay($, true)
  await refreshRelay($, said)
}

/** Phones listening on a relay this computer left move to the one in use (own-relay/recover.ts), with a line here. */
async function recover($: EngineInterface): Promise<void> {
  for (const done of await recoverPhones($, createIdentity($))) await noteOnComputer($, recoveredText(done))
}

/** A setup started in the pane, or by /afar relay with the pane open: its steps and questions go on the Relay row. */
function inPane(): SetupShown {
  return { isInPane: true, canType: hasField }
}

/** The first question's hold on its atom, the pairing and the Relay row (own-relay/first.ts), bound to this session. */
function firstDeps($: EngineInterface): FirstDeps {
  return {
    take: async edit => {
      const taken: { was?: FirstView } = {}
      await update($, first, now => {
        const next = edit(now)
        taken.was = next ? now : undefined
        return next ?? now
      })
      return taken.was
    },
    pair: () => void startPairing($).catch(() => {}),
    // Under the QR the Relay row then names the relay chosen; its "pair with /afar" note would only repeat the screen.
    setUp: async (run, signal) => {
      const said = await setUpRelay($, run, signal, { ...inPane(), last: 'qr' })
      if (said.isMoved) await refreshRelay($).catch(() => {})
      return said
    },
    free: signal => freeRelayRow($, signal),
  }
}

/**
 * The question before the first QR, while it is due (own-relay/first.ts):
 * the step it shows, kept while a setup it started is under way. Undefined,
 * and the question put away, once a phone was paired or a relay chosen.
 */
async function askFirst($: EngineInterface): Promise<FirstView | undefined> {
  if (!(await asksFirst($))) {
    await update($, first, (now): FirstView => (now.step === 'none' ? now : { step: 'none' }))
    return undefined
  }
  return firstStep($, firstDeps($), await read($, first))
}

/** The code typed as /afar code, for a pane with no field for it; it goes through the same check as the field. */
async function typedCode($: EngineInterface, digits: string): Promise<string> {
  const typed = digits.replace(/\s/g, '')
  if (!/^\d{6}$/.test(typed)) return 'Type /afar code followed by the 6 digits shown on your phone.'
  if ((await read($, pair)).step !== 'code') return 'No phone is waiting for a code. Run /afar to start pairing.'
  await current?.submit(typed)
  const view = await read($, pair)
  if (view.step === 'done') return `${view.phone} added.`
  if (view.step === 'code' && view.isWrong) return `That code doesn't match. ${view.triesLeft} ${view.triesLeft === 1 ? 'try' : 'tries'} left.`
  if (view.step === 'failed') return FAILURES[view.reason]
  return 'Pairing was cancelled.'
}

/**
 * `/afar keep-on`: says once what it does and waits for the person's yes in
 * the Devices tab; nothing is written before it.
 */
async function askToKeep($: EngineInterface): Promise<string> {
  const refused = await notHere($)
  if (refused) return refused
  if (await isKept($)) {
    await refreshKeep($)
    return 'This computer already stays reachable from your phone. /afar keep-off turns it off.'
  }
  const view = await keepView($, { step: 'asking' })
  await Promise.all([
    update($, keep, () => view),
    update($, tab, () => 'devices'),
    update($, ask, () => ({ kind: 'none' })),
  ])
  await openPane($)
  return KEEP_ASK + ' Choose Turn on in the Afar pane to go ahead.'
}

/** The person said yes (in the pane, or to afar_keep_on's question): the login item is written and the host started. */
async function confirmKeep($: EngineInterface): Promise<{ isOn: boolean; text: string }> {
  await update($, keep, row => keepStep(row, 'working'))
  const done = await keepOn($).catch(() => ({ isOn: false, text: "Afar couldn't turn it on, so nothing was changed." }))
  const view = await keepView($, { note: done.text, isError: !done.isOn })
  await update($, keep, () => view)
  return done
}

/** The row at another step, without the last note. */
function keepStep(row: KeepView, step: KeepView['step']): KeepView {
  return { step, isOn: row.isOn, isRunning: row.isRunning }
}

async function turnKeepOff($: EngineInterface): Promise<{ isOff: boolean; text: string }> {
  const done = await keepOff($)
  const view = await keepView($, { note: done.text, isError: !done.isOff })
  await update($, keep, () => view)
  return done
}

/** The keep row as it stands, when the Devices tab opens. */
async function refreshKeep($: EngineInterface): Promise<void> {
  const view = await keepView($)
  await update($, keep, (row): KeepView => (row.step === 'idle' ? view : { ...row, isOn: view.isOn, isRunning: view.isRunning }))
}

/** The Privacy row as it stands, when the pane opens: Remote Control's state and an SSH session outside tmux. */
async function refreshPrivacy($: EngineInterface): Promise<void> {
  const [remote, isSsh] = await Promise.all([remoteControlState($).catch(() => 'unknown' as const), isSshWithoutTmux($).catch(() => false)])
  await update($, privacy, (): PrivacyView => ({ remote, isSshWithoutTmux: isSsh }))
}

/** The Privacy row's button: asked on this computer, then `disableRemoteControl` in the person's settings. */
async function turnOffRemote($: EngineInterface): Promise<void> {
  await update($, privacy, (row): PrivacyView => ({ remote: row.remote, isSshWithoutTmux: row.isSshWithoutTmux, isAsking: true }))
  const done = await turnOffRemoteControl($).catch(() => ({ isOff: false, text: "Afar couldn't turn Remote Control off, so nothing changed." }))
  // Claude Code reads the changed file a moment later: the row says off at once after a write.
  const remote = done.isOff ? 'off' : await remoteControlState($).catch(() => 'unknown' as const)
  await update($, privacy, (row): PrivacyView => ({ remote, isSshWithoutTmux: row.isSshWithoutTmux, note: done.text, isError: !done.isOff }))
}

/** Phones not seen for 30 days go, as a revoke would remove them. */
async function expireIdle($: EngineInterface): Promise<void> {
  const config = await loadConfig($)
  const identity = createIdentity($)
  const removed = await expireIdlePhones($, identity, createRelayClient($, identity, config.relayUrl))
  if (removed.length) await refreshPhones($)
}

/** Pair opens a fresh code unless one is already showing. */
async function openTab($: EngineInterface, next: PaneTab, surface: string): Promise<void> {
  // Before anything waits: see openPane.
  if (next === 'pair') await openPane($, 'whole-window', surface)
  const expired = next === 'devices' ? await takeExpiredLine($) : undefined
  if (next === 'devices' || next === 'setup') await refreshKeep($).catch(() => {})
  if (next === 'setup' || next === 'pair') await refreshRelay($).catch(() => {})
  await Promise.all([
    update($, tab, () => next),
    update($, note, (): DevicesNote => (expired ? { kind: 'revoked', text: expired, isRelayLate: false } : { kind: 'none' })),
  ])
  const step = (await read($, pair)).step
  if (next === 'pair' && step !== 'scan' && step !== 'code' && step !== 'starting' && !(await askFirst($))) void startPairing($)
  if (next === 'accounts') await openAccounts($, 'list')
}

/**
 * The dashboard's views and actions (dashboard/routes.ts), each the pane's or
 * a command's own function bound to this session, so both always agree.
 */
function dashboardActions($: EngineInterface): DashboardActions {
  return {
    facts: () => setupFacts($),
    sessions: async () => (await registry($).list()).map(s => ({ sessionId: s.sessionId, title: s.title, status: s.status,
      ...(s.folder && { folder: s.folder }) })),
    accounts: () => accountRows($),
    pairView: () => read($, pair),
    startPairing: () => startPairing($),
    submitCode: async code => { await current?.submit(code) },
    revoke: async phone => {
      await update($, ask, (): RevokeAsk => ({ kind: 'one', deviceId: phone.deviceId, label: phone.label }))
      await confirmRevoke($)
      return `${phone.label} removed.`
    },
    relayRow: () => read($, relay),
    relayWays: async () => {
      const step = await firstChoice($)
      return step.step === 'choose' ? step.ways : []
    },
    relay: {
      run: (way, page, signal) => changeRelay($, { chosen: way, signal, ask: page }),
      free: signal => freeRelayRow($, signal),
      quickStart: async () => { if (await asksFirst($)) await quickStart($, firstDeps($)) },
    },
    relayOff: async (page, signal) => (await hereInUse($)) ? { text: IN_USE, isError: true }
      : setUpRelay($, deps => relayOff($, deps), signal, { ask: page }),
    switchAccount: name => switchAccount($, name),
    addAccount: label => addAccount($, label),
    otherSessions: () => otherSessions($),
    bring: (session, mode) => bringHere($, session, mode, true),
    restart: view => restartHere($, view),
    board: () => accountBoard($),
    movable: () => movable($),
    moves: async () => moveRows(),
    prefer: id => preferAccount($, id),
    forget: id => forgetAccount($, id),
    move: (sessions, id, stopOld) => moveSessions($, sessions, id, stopOld),
    chromeProfiles: async () => {
      const seen = await surveyProfiles($)
      const names = choiceLabels(seen.map(entry => entry.profile))
      return Promise.all(seen.map(async (entry, i) => {
        const devtools = entry.isConnected ? await readDevtools($, entry.profile) : undefined
        const careful = entry.isConnected ? await readCareful($, entry.profile).catch(() => undefined) : undefined
        return {
          id: entry.profile.instanceId, name: names[i]!, isConnected: entry.isConnected,
          ...(devtools !== undefined && { devtools }), ...(careful && { careful }),
        }
      }))
    },
    chromeCareful: async (id, on) => {
      const profile = (await surveyProfiles($)).find(entry => entry.isConnected && entry.profile.instanceId === id)?.profile
      if (!profile) return 'That Chrome profile is not connected now.'
      await setCareful($, profile, on)
      return `Careful mode is ${on ? 'on' : 'off'} in Chrome profile ${profile.profileName || profile.profileDir || 'Chrome'}.`
    },
    chromeForget: async (id, entry) => {
      const profile = (await surveyProfiles($)).find(seen => seen.isConnected && seen.profile.instanceId === id)?.profile
      if (!profile) return 'That Chrome profile is not connected now.'
      await forget($, profile, entry)
      const what = 'site' in entry ? entry.site : `${entry.kind} on ${entry.host}`
      return `Forgot "Always allow ${what}" in Chrome profile ${profile.profileName || profile.profileDir || 'Chrome'}.`
    },
  }
}

/** Relay entries a revoke could not reach before, deleted now; giving up on one says so in the transcript. */
async function finishRevocationsNow($: EngineInterface): Promise<void> {
  try {
    const config = await loadConfig($)
    const line = await finishRevocations($, createRelayClient($, createIdentity($), config.relayUrl))
    if (!line) return
    afarLines.add(line)
    $.ui.log(line)
  } catch { /* The next start tries again. */ }
}

async function confirmRevoke($: EngineInterface): Promise<void> {
  const asking = await read($, ask)
  if (asking.kind === 'none') return
  await update($, ask, () => ({ kind: 'none' }))
  const config = await loadConfig($)
  const identity = createIdentity($)
  const relay = createRelayClient($, identity, config.relayUrl)
  // Remove all means every phone paired now, one paired from another terminal since the pane drew included;
  // the note below gives the real count.
  const result = asking.kind === 'one'
    ? await revokePhones($, identity, relay, [asking.deviceId])
    : await revokeAllPhones($, identity, relay)
  const removed = asking.kind === 'one' ? `${asking.label} removed.` : `${result.removed} ${result.removed === 1 ? 'phone' : 'phones'} removed.`
  const text = [removed, lateLine(result.lateRelays)].filter(Boolean).join(' ')
  await update($, note, (): DevicesNote => ({ kind: 'revoked', text, isRelayLate: result.isRelayLate }))
  await refreshPhones($)
}

/**
 * afar_pair_phone: the pane open on Pair as `/afar` opens it, and a code made
 * unless one is showing; the step it reached, once past starting or after
 * PAIR_WAIT_MS. Before the first QR, the question the pane asks instead.
 * The pairing itself goes on without the tool.
 */
async function openPairing($: EngineInterface): Promise<PairingShown> {
  const asking = await askFirst($)
  await Promise.all([
    refreshRelay($).catch(() => {}),
    update($, tab, (): PaneTab => 'pair'),
    update($, ask, (): RevokeAsk => ({ kind: 'none' })),
    update($, note, (): DevicesNote => ({ kind: 'none' })),
  ])
  await openPane($, 'whole-window')
  if (asking) return { step: 'choose-relay', isSettingUp: asking.step === 'working' }
  const now = await read($, pair)
  if (now.step === 'scan' || now.step === 'code') return now
  return shownSoon($, now)
}

/** Starts a code unless one is on its way (`now`), and gives the step it reached once past starting, or after PAIR_WAIT_MS. */
function shownSoon($: EngineInterface, now: PairView): Promise<PairView> {
  return new Promise<PairView>(resolve => {
    const timer = $.clock.after(PAIR_WAIT_MS, () => void read($, pair).then(tell, () => tell(now)))
    function tell(view: PairView): void {
      waitingForCode.delete(tell)
      timer.cancel()
      resolve(view)
    }
    waitingForCode.add(tell)
    if (now.step !== 'starting') void startPairing($).catch(() => {})
  })
}

/**
 * The Pair tab's Copy link: the QR's own link on the clipboard of the surface
 * pressed, or, where that surface cannot copy, shown there to select.
 */
async function copyPairLink($: EngineInterface, surface?: UiPressArgument['surface']): Promise<void> {
  const view = await read($, pair)
  if (view.step !== 'scan') return
  const done = await $.ui.copy({ text: view.url, ...(surface && { surface }) }).catch(() => ({ isCopied: false as const }))
  await update($, pairCopy, (): PairCopy => ({ url: view.url, isCopied: done.isCopied }))
}

/** A new code, on the relay saved right now: one saved by another session since this pane drew included. */
async function startPairing($: EngineInterface): Promise<void> {
  await current?.cancel()
  const session = new PairingSession(await pairingDeps($, view => show($, view)))
  current = session
  await session.start()
}

/**
 * What a pairing needs, on the relay saved right now, or on `via`, another
 * path of this computer's (own-relay/net-accounts.ts). A link
 * (pairing/link.ts) opens no session once paired: the background host that
 * answers it has none.
 */
async function pairingDeps($: EngineInterface, shown: (view: PairView) => Promise<void>, byLink = false, via?: string): Promise<PairingDeps> {
  const saved = await loadConfig($)
  const config = via ? { ...saved, relayUrl: via } : saved
  const base = relayBase(config.relayUrl)
  const identity = createIdentity($)
  const relay = createRelayClient($, identity, config.relayUrl)
  // A relay of the person's own that serves the app is where the QR opens it (own-relay/app-origin.ts).
  const appOrigin = await pairingOrigin($, config)
  const session = byLink ? undefined : await $.session.id().catch(() => undefined)
  return {
    relay,
    identity,
    appOrigin,
    after: (ms, fn) => {
      const timer = $.clock.after(ms, fn)
      return () => timer.cancel()
    },
    now: Date.now,
    show: shown,
    onPaired: async phone => {
      await rememberPairedFrom($, appOrigin, saved.appOrigin).catch(() => {})
      await pairingInterest($, base, 'paired:' + phone.deviceId, Date.now() + JUST_PAIRED_MS).catch(() => {})
      // Routed to the relay it paired on: one of a Tailscale identity's addresses is read through its relay (own-relay/paths.ts).
      await placePhones($, [phone.deviceId], relayOfPath(await relayPaths($).catch(() => []), base)).catch(() => {})
      // Every other path this computer has, registered there and told over the relay it paired on (own-relay/paths.ts).
      await offerPaths($, identity, relayBase(saved.relayUrl), [phone.deviceId], base).catch(() => {})
      if (byLink) await tellLinkPairing($, identity, config.relayUrl, phone.label)
      if (!(await isHost($))) await refreshPhones($)
      // The relay moved while its code was on screen: the phone follows it at once (own-relay/recover.ts).
      await recover($).catch(() => {})
    },
    forget: async deviceId => { await revokePhones($, identity, relay, [deviceId]) },
    ...(session && { session: () => welcomeSession($, session) }),
    ...(byLink && { byLink: true as const }),
  }
}

/** A one-time link on `via` (a path's address or a Tailscale identity's name), else on the relay in use. */
async function linkOn($: EngineInterface, via?: string): Promise<LinkAnswer> {
  const path = await linkPath($, via).catch(() => undefined)
  if (!path) return { error: 'unknown-path' }
  const answer = await openLink(async shown => new PairingSession(await pairingDeps($, shown, true, via ? path.url : undefined)), path.relay)
  return 'url' in answer ? { ...answer, relay: path.url } : answer
}

/** `/afar pair link [path]`: a one-time link for a browser, held by this session (pairing/link.ts). */
async function pairLink($: EngineInterface, via?: string): Promise<string> {
  return linkText(await linkOn($, via), Date.now())
}

/**
 * `/afar net [list | add [name] | remove <name>]`: the Tailscale identities
 * publishing the relay on this computer (own-relay/net-accounts.ts). Typed
 * here only: no phone runs it, and each sign-in page shows only to the person.
 */
async function netCommand($: EngineInterface, args: string): Promise<string> {
  if (!args || /^list$/i.test(args)) return identitiesText($)
  const add = /^add(?:\s+(\S+))?$/i.exec(args)
  if (add) return addInPane($, add[1]?.toLowerCase() ?? '')
  const remove = /^remove\s+(\S+)$/i.exec(args)
  if (remove) return removeIdentity($, remove[1]!.toLowerCase(), pathHooks($))
  return '/afar net [list | add [name] | remove <name>]'
}

/**
 * `/afar net add`: the identity's steps on the pane's Relay row, its sign-in
 * page drawn there as a link and a QR code, until it publishes or the wait
 * ends; the command answers with the first page to open.
 */
function addInPane($: EngineInterface, name: string): Promise<string> {
  return new Promise<string>(answer => {
    void setUpRelay($, deps => new Promise<RelaySaid>(ended => {
      void addIdentity($, name, { progress: deps.progress, log: deps.log, paths: pathHooks($), done: text => ended({ text }) }).then(answer)
    }), undefined, inPane()).then(said => answer(said.text), () => answer("Afar couldn't set up the Tailscale identity."))
  })
}

/**
 * Each published Tailscale identity's address as a path of this computer's
 * (own-relay/paths.ts): the first a relay, the others aliases of it.
 */
function pathHooks($: EngineInterface): PathHooks {
  const primary = async () => relayBase((await loadConfig($)).relayUrl)
  return {
    add: async (url, same) => addedText(url, await addPath($, createIdentity($), await primary(), url, same ? { same } : {})),
    remove: async url => removePath($, createIdentity($), await primary(), url),
  }
}

/** What the background host answers besides links: the paths a link can use, a Tailscale identity's setup, and the helper the setup named. */
function hostAnswers($: EngineInterface) {
  return {
    link: (via?: string) => linkOn($, via),
    paths: async () => (await linkPaths($)).map(path => path.url),
    net: async (name: string) => ({ net: name, text: await addIdentity($, name.toLowerCase(), { paths: pathHooks($) }) }),
    path: (ask: PathAsk) => pathAsk($, ask),
    helper: (path: string) => acceptAtSetup($, path),
  }
}

/**
 * `afar-server.sh path add|remove|list`: `/afar relay add|remove` and the
 * paths of `/afar status`, for a server where nobody types into a session. A
 * relay's access key comes in the ask, read from a file only this user reads.
 */
async function pathAsk($: EngineInterface, ask: PathAsk): Promise<Record<string, unknown>> {
  if (ask.verb === 'list' || !ask.url) return { text: await routeStatus($, []) }
  const said = ask.verb === 'add'
    ? await addRelayPath($, createIdentity($), ask.url, ask.key !== undefined, async () => ask.key ?? '')
    : await removeRelayPath($, createIdentity($), ask.url)
  return { text: said.text, ...(said.isError && { error: 'refused' }) }
}

/** How often the background host looks for a Tailscale identity signed in meanwhile. */
const SETTLE_MS = 60_000

/**
 * The background host answers `afar-server pair-link` (pairing/link.ts), and
 * counts as keep-on: a server's setup starts it without a session, and
 * `/afar keep-off` then removes it as usual.
 */
async function serveLinks($: EngineInterface): Promise<void> {
  const where = await claudeHome($)
  if (!where) return
  await markKept($).catch(() => {})
  // A team relay and its key, from the service: a later keep-on from a session without them keeps them.
  await rememberHostRelay($).catch(() => {})
  serveAsks($, hostFolder(where), where.separator, hostAnswers($))
  // An identity whose sign-in finished while nobody waited is published here (own-relay/net-accounts.ts).
  $.clock.every(SETTLE_MS, () => void settleIdentities($, pathHooks($)).catch(() => {}))
}

/** Brings the pane forward holding the keys, with the ring on the code field; a surface that refuses either is left as it is. */
async function focusCode($: EngineInterface): Promise<void> {
  try {
    await openPane($)
    await $.ui.focus({ requestId: PANE, key: 'code' })
  } catch {
    // The field still takes a click, and /afar code still works.
  }
}

/** Shows a step and keeps the countdown ticking only while a ticket is open. */
async function show($: EngineInterface, view: PairView): Promise<void> {
  const before = (await read($, pair)).step
  await update($, pair, () => view)
  // A phone just scanned: the code is typed next, so the pane takes the keys and its field the ring.
  // Without it, a pane that answered the relay question first has given the keys back to the prompt,
  // and digits typed at once go to Claude instead (autoFocus only acts as a pane takes the keys).
  if (view.step === 'code' && before !== 'code') void focusCode($)
  if (view.step !== 'starting') for (const tell of [...waitingForCode]) tell(view)
  const isTicking = view.step === 'scan' || view.step === 'code'
  if (isTicking && !stopClock) {
    const timer = $.clock.every(1000, () => void update($, clock, () => Date.now()))
    stopClock = () => timer.cancel()
  } else if (!isTicking && stopClock) {
    stopClock()
    stopClock = undefined
  }
}

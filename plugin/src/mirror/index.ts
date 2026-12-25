import { atom, update } from 'claude-code'
import type { EngineInterface, On } from 'claude-code'
import type { PairedPhone } from '../../types'
import { sessionAccount, sessionEmail } from '../accounts/index'
import { terminalEnded } from '../manage/terminal-exit'
import { noteEnvironment } from '../launch/environments'
import { isSpareFolder } from '../launch/places'
import { sessionEnvironment, startsInDesktop, type Environment } from '../launch/route'
import { features } from '../compat/features'
import { recentRows, sessionFacts } from '../compat/session'
import { isAlsoVisible } from '../privacy/remote-control'
import { relayBase } from '../bridge/http'
import { loadConfig } from '../config'
import type { Identity } from '../contracts/identity'
import { engineIsSupported } from '../engine'
import { createIdentity } from '../identity/index'
import { pairedPhones, PRESENCE_CHECK_MS } from '../devices/presence'
import { permissionDialog, PHONE_DECLINED } from './approvals'
import { answerApp } from './app-asks'
import { answerAsk, asksOpen, NO_HOOK_BUDGET, servePhoneCards, type PhoneMay } from './asks'
import { engineWaits, STOP_HERE, type Shown } from './engine-waits'
import { isHost, startHost, stopHost } from './host'
import { linkDesktopStart } from '../launch/desktop'
import { HIDDEN, hideHelperSession } from './hidden'
import { noteOnComputer } from './notices'
import { holdEnvRelay } from '../own-relay/follow'
import { onRelayRestart } from '../own-relay/upgrade'
import { seenMark, shortenFolder, type Summary } from './registry'
import { transcriptActivity } from './activity'
import { openCall } from './open-call'
import { recoverWork } from './recover'
import { mirrorSession } from './session'
import { renamedTo } from './rename'
import { installCompacting } from './compacting'
import { installStream } from './stream'
import { installTasks } from './tasks'
import type { PushDevice } from '../push/subscriptions'
import { installBand } from '../ui/band'
import { hiddenText, statusText } from '../ui/status'
import { APP_TOOL, appAsk } from '../views/app-asks'
import type { Question } from '../views/decision'
import { replyEnd } from '../views/reply'

type Dependencies = { identity?: Identity; relayUrl?: string }
/** session.state's input (2.1.335), written out: older declarations do not have it. */
type SessionStateChange = { status: 'busy' | 'waiting' | 'idle'; waitingFor?: string }
type State = {
  active?: ReturnType<typeof mirrorSession>
  initializing?: Promise<void>
  /** Looks for another relay chosen with `/afar relay`, here or in another terminal. */
  follow?: { cancel(): void }
  /** Parked in a spare folder: looks for the project Claude Code takes it to (leaveSpare). */
  parked?: { cancel(): void }
  checkedHelper?: boolean
  generation: number
  titles: Map<string, string>
  deps: Dependencies
  /** Started by Afar with no window (launch/headless.ts): nobody is at the computer to ask. */
  isWindowless?: boolean
  /** There, the file its runner reads a turn's start from (launch/headless.ts BEAT_VARIABLE). */
  beat?: string
  /**
   * Claude Code's latest session.state, kept as it is heard, mirror started or
   * not, and how many have been heard: one heard while start() runs is newer
   * than what start() read before it.
   */
  told?: SessionStateChange
  toldCount: number
  /** What Claude Code waits on that no card of the mirror's stands for (engine-waits.ts). */
  waits?: ReturnType<typeof engineWaits>
}

/** Takes this session off the phones for good (`/afar hide`, or a phone's Hide): its mirror ends, the status line says so. */
async function hideHere($: EngineInterface, state: State): Promise<void> {
  await $.store.set(HIDDEN + await $.session.id(), true)
  state.generation++
  state.initializing = undefined
  state.waits?.close()
  const previous = state.active
  state.active = undefined
  await previous?.close(true).catch(() => {})
  const hidden = hiddenText(await namedStatus($))
  $.ui.status(hidden)
  shown.status = hidden
}

/** True when this session was hidden from phones with `/afar hide`. */
export async function isHidden($: EngineInterface): Promise<boolean> {
  return (await $.store.get(HIDDEN + await $.session.id())) === true
}

/** The paired phones the Afar pane's Devices tab lists (hooks/register.tsx names the same value). */
const phones = atom({ plugin: 'afar', key: 'phones' } as const, [] as PairedPhone[], {
  shape: 'phones-2',
})

/**
 * The paired phones as the pane and status line show them, read again from the
 * identity store: after pairing, a revoke, or a phone removed for 30 days unused.
 */
export async function refreshPhones($: EngineInterface, onlyChanges = false): Promise<PairedPhone[]> {
  const list = pairedPhones((await createIdentity($).devices()) as PushDevice[], Date.now())
  const drawn = JSON.stringify(list)
  // Unchanged on most of watchPhones' checks: the pane and status line then stay as they are.
  if (!onlyChanges || drawn !== shown.phones) await update($, phones, () => list)
  const isNamed = await namedStatus($)
  const status = await isHidden($).catch(() => false) ? hiddenText(isNamed) : statusText(list, isNamed)
  if (!onlyChanges || status !== shown.status) $.ui.status(status)
  shown.phones = drawn
  shown.status = status
  return list
}

/** Whether this engine puts the plugin's name before its status line; a host that cannot say its version does not. */
async function namedStatus($: EngineInterface): Promise<boolean> {
  const engine = await features($).catch(() => undefined)
  return engine?.isKnown === true && engine.statusNamed
}

/** What this session last drew, so a check that finds nothing new draws nothing. */
const shown: { phones?: string; status?: string } = {}

/** The Chrome profile this session's browser tools use (src/browser), for a mirror that starts after the pick. */
let chrome: Summary['chrome']
/** Tells the running mirror; set while one is installed. */
let tellChrome: ((link: Summary['chrome']) => void) | undefined

/** The session's Chrome profile and whether its helper answers, or none: phones show it in the session sheet. */
export function noteChrome(link: Summary['chrome']): void {
  chrome = link
  tellChrome?.(link)
}

let watching: { cancel(): void } | undefined

/**
 * Looks at the paired phones every few seconds, so the status line and the
 * Devices tab follow a phone opening or closing Afar ("connected", "not
 * connected") in every session, not only the one its pings reach.
 */
export function watchPhones($: EngineInterface): void {
  watching?.cancel()
  watching = $.clock.every(PRESENCE_CHECK_MS, () => void refreshPhones($, true).catch(() => {}))
}

/** The status line: hidden here, or the paired phones. */
async function showStatus($: EngineInterface, state: State) {
  const devices = (await (state.deps.identity ?? createIdentity($)).devices().catch(() => [])) as PushDevice[]
  const isNamed = await namedStatus($)
  const status = await isHidden($) ? hiddenText(isNamed) : statusText(pairedPhones(devices, Date.now()), isNamed)
  $.ui.status(status)
  shown.status = status
}

/**
 * Where phones say the session runs: `background` when Afar started it with
 * no window (launch/headless.ts sets AFAR_HEADLESS), so nothing shows on the
 * computer; `vscode` in the VS Code extension (launch/route.ts).
 */
export function surfaceOf(surface: string | null | undefined, headless: string | undefined,
  environment?: Environment): 'cli' | 'desktop' | 'background' | 'vscode' {
  if (headless === '1') return 'background'
  return surface === 'desktop' || environment === 'desktop' ? 'desktop' : environment === 'vscode' ? 'vscode' : 'cli'
}

/** The end of Claude's last answer in the transcript, for a session the list shows before its next turn. */
export async function lastReply($: EngineInterface): Promise<string | undefined> {
  try {
    // Only a turn that ended on an answer: a last row with tools in it was mid-turn narration.
    const last = (await recentRows($, 20)).at(-1)
    return last?.role === 'assistant' && !last.toolUses.length && last.text.trim() ? replyEnd(last.text) : undefined
  } catch {
    return undefined // The list then shows the session's state until its next answer.
  }
}

async function start($: EngineInterface, state: State, current: number) {
  if (!(await engineIsSupported($))) return
  // Only at startup, so an explicit /afar show can bring this session back.
  if (!state.checkedHelper) {
    const hidden = await hideHelperSession($)
    state.checkedHelper = true
    if (hidden) return
  }
  const isHostHere = await isHost($)
  // A relay AFAR_RELAY_URL names that the phones are not on: this computer stays where they are until the
  // person says yes on the computer (own-relay/follow.ts; register.tsx asks).
  if (!state.deps.relayUrl) await holdEnvRelay($, state.deps.identity ?? createIdentity($)).catch(() => undefined)
  // The background host (`/afar keep-on`) holds the relay for the computer and is no session of the phone's list.
  if (isHostHere) {
    const config = await loadConfig($)
    const follow = state.deps.relayUrl ? undefined : async () => (await loadConfig($)).relayUrl
    if (current === state.generation) startHost($, state.deps.identity ?? createIdentity($), state.deps.relayUrl ?? config.relayUrl, follow)
    return
  }
  const heard = state.toldCount
  const [id, info, cwd, root, surface, config, home, profile, reply, engine, account, headless, alsoVisible, beat, environment] = await Promise.all([
    $.session.id(), sessionFacts($), $.session.cwd(), projectRoot($), $.session.surface(), loadConfig($),
    $.env.get('HOME'), $.env.get('USERPROFILE'), lastReply($), features($), sessionAccount($),
    $.env.get('AFAR_HEADLESS').catch(() => undefined), isAlsoVisible($).catch(() => false),
    $.env.get('AFAR_HEADLESS_BEAT').catch(() => undefined), sessionEnvironment($),
  ])
  const email = await sessionEmail($, environment === 'desktop' || surface === 'desktop').catch(() => undefined)
  // Desktop and VS Code are then offered on the phone's new-session screen even with none open.
  void noteEnvironment($, environment).catch(() => {})
  if (current !== state.generation || info.isHosted || info.isWorkspaceRemote || id.startsWith('session_')) return
  if ((await $.store.get(HIDDEN + id)) === true || current !== state.generation) return
  // Its last real activity, and how far a device opened it: a restart keeps both as they were.
  const [activeAt, seenAt] = await Promise.all([transcriptActivity($, id, cwd), seenMark($, id).catch(() => undefined)])
  if (current !== state.generation) return
  // After a reload the session is busy with /reload-plugins as this starts, and idle again before the mirror is up: that
  // word, heard with no mirror to take it, is the one to start on.
  const said = state.toldCount !== heard ? state.told : info.state
  const instance = mirrorSession($, state.deps.identity ?? createIdentity($), state.deps.relayUrl ?? config.relayUrl, {
    sessionId: id, title: state.titles.get(id) ?? '', folder: shortenFolder(isSpareFolder(root) ? cwd : root, home || profile),
    surface: surfaceOf(surface, headless, environment),
    ...(reply && { lastReply: reply }),
    // A phone's message waits for the turn to end here, not for the step under way: the phone says so.
    ...(!engine.promptWait && { waitsForTurn: true }),
    // Under a profile other than the default, so a phone can group sessions by account.
    ...(account && { account: account.id }),
    // The account's email, so each session shows which sign-in it runs on.
    ...(email && { email }),
    ...(chrome && { chrome }),
    // Remote Control shows it on the Claude account too: the phone labels it (privacy/remote-control.ts).
    ...(alsoVisible && { alsoVisible: true }),
    // Its project folder shows on the phone's Files panel, and a phone's files are saved there (files/).
    hasFiles: true,
    ...(activeAt && { activeAt }),
    ...(activeAt && seenAt && { seenAt: Math.min(seenAt, activeAt) }),
    status: said?.status === 'busy' ? 'working' : said?.status ?? 'idle',
  }, said?.waitingFor === 'permission prompt', async () => { await refreshPhones($) },
  // Hide from phones in a phone's session sheet: as `/afar hide`, with a line here saying which phone asked.
  async by => {
    await hideHere($, state)
    await noteOnComputer($, `${by} hid this session from your phones. /afar show brings it back.`)
  }, title => state.titles.set(id, title))
  state.active = instance
  state.waits?.close()
  const isCovered = () => instance.isWaiting() || asksOpen() > 0
  state.waits = engineWaits((ms, run) => $.clock.after(ms, run), isCovered, (shown, ended) => {
    if (state.active === instance) void showWait($, instance, shown, ended, state.deps.identity).catch(() => {})
  })
  state.waits.heard(said)
  state.isWindowless = headless === '1'
  state.beat = state.isWindowless && beat ? beat : undefined
  await instance.start()
  // The agents and background commands still at work, which a reload of the mod (or a move, a hide and show) left this
  // module without: back on the phones once found, not held for, as they take reads of the transcripts.
  void recoverWork($, instance, () => state.active === instance).catch(() => {})
  state.follow?.cancel()
  if (!state.deps.relayUrl) state.follow = $.clock.every(RELAY_CHECK_MS, () => void followRelay($, state).catch(() => {}))
  state.parked?.cancel()
  state.parked = isSpareFolder(cwd) ? $.clock.every(SPARE_CHECK_MS, () => void leaveSpare($, state).catch(() => {})) : undefined
}

/**
 * A wait only the computer can answer, on a card on the phones: what waits, and
 * for a tool call a Cancel, which stops the turn as the composer's Stop does.
 * Nothing on it can allow the call.
 */
async function showWait($: EngineInterface, instance: ReturnType<typeof mirrorSession>, shown: Shown, ended: Promise<void>,
  identity: Identity | undefined) {
  const call = shown.isCall && await openCall($)
  const question = [shown.text, ...(call ? [call] : []), ...(shown.isCall ? [STOP_HERE] : [])].join('\n\n')
  const asked: Question = { header: 'Claude Code', question, options: [], multiSelect: false }
  const said = await instance.question(permissionDialog($, instance.url, instance.keys, identity, NO_HOOK_BUDGET), asked, ended,
    new AbortController().signal, 'show', shown.isQuiet, shown.isCall)
  if (said === PHONE_DECLINED) await instance.stopTurn()
}

/**
 * How long a permission request in a session with no window waits for a
 * phone. Nobody can answer it on the computer, and the runner keeps the
 * process for as long as a turn waits (launch/headless.ts).
 */
export const WINDOWLESS_WAIT_MS = 20 * 60_000
/** What Claude reads, and the phone's thread shows under the call, when no phone answered in time. */
export const WINDOWLESS_REFUSAL = 'No answer came from a phone within 20 minutes, and this session has no window to ask in, ' +
  'so Afar refused this call. Ask again from the phone to try it.'

/**
 * Asks with a signal that also ends after `ms`: a request still unanswered
 * then is refused with WINDOWLESS_REFUSAL. One the engine took back answers nothing.
 */
export async function refuseUnanswered<T>(after: (ms: number, run: () => void) => { cancel(): void }, ms: number,
  signal: AbortSignal, ask: (signal: AbortSignal) => Promise<T | undefined>): Promise<T | { behavior: 'deny'; message: string } | undefined> {
  const limit = new AbortController()
  const stop = () => limit.abort()
  let isLate = false
  if (signal.aborted) limit.abort()
  signal.addEventListener('abort', stop, { once: true })
  const timer = after(ms, () => { isLate = true; limit.abort() })
  try {
    const decision = await ask(limit.signal)
    if (decision !== undefined && !limit.signal.aborted) return decision
    return isLate && !signal.aborted ? { behavior: 'deny', message: WINDOWLESS_REFUSAL } : undefined
  } finally {
    timer.cancel()
    signal.removeEventListener('abort', stop)
  }
}

/**
 * Tells the runner of a session with no window that a turn starts, so its idle
 * time counts from now: a phone's prompt shows nothing in the output it reads
 * until Claude's first answer.
 */
export function turnBegins($: EngineInterface, beat: string | undefined): void {
  if (beat) void $.fs.write(beat, String(Math.floor(Date.now() / 1000))).catch(() => {})
}

/** The longest one of the mod's questions waits for the mirror starting: a hook's sleep spends its own 10 s budget. */
export const MIRROR_WAIT_MS = 2_000
/** Waits for the mirror that is starting, MIRROR_WAIT_MS at most. */
async function mirrorStarted($: EngineInterface, starting: Promise<void>) {
  const done = new AbortController()
  await Promise.race([starting, $.clock.sleep(MIRROR_WAIT_MS, { signal: done.signal })]).catch(() => {})
  done.abort()
}

/** How often a session looks whether `/afar relay` chose another relay. */
const RELAY_CHECK_MS = 10_000

/**
 * Another relay was chosen: this session's mirror starts again there. It
 * waits while a decision is open, which would otherwise fall back to the
 * computer's dialog. Phones see no change: the session keeps its entry.
 */
async function followRelay($: EngineInterface, state: State) {
  const active = state.active
  if (!active || state.initializing || active.isWaiting()) return
  const { relayUrl } = await loadConfig($)
  if (relayBase(relayUrl) === relayBase(active.url) || active !== state.active || active.isWaiting()) return
  state.generation++
  state.active = undefined
  await active.close(false, true).catch(() => {})
  await ready($, state)
}

/** How often a parked session looks whether it was taken to a project. */
export const SPARE_CHECK_MS = 1_500

/**
 * A session parked in a spare folder was given to the person: its mirror starts
 * again under the project it now runs in, where phones list it.
 */
async function leaveSpare($: EngineInterface, state: State) {
  const active = state.active
  if (!active || state.initializing || active.isWaiting() || isSpareFolder(await $.session.cwd()) || active !== state.active) return
  state.parked?.cancel()
  state.parked = undefined
  state.generation++
  state.active = undefined
  await active.close(false, true).catch(() => {})
  await ready($, state)
}

/**
 * The folder the session belongs to, as Claude Code's own lists file it: where
 * it started, or where `/cd` or a worktree move took it. A shell `cd` moves
 * the working folder alone.
 */
async function projectRoot($: EngineInterface): Promise<string> {
  try {
    return await $.session.root() || await $.session.cwd()
  } catch {
    return $.session.cwd()
  }
}

function ready($: EngineInterface, state: State) {
  if (state.initializing) return state.initializing
  if (state.active) return Promise.resolve()
  const current = state.generation
  state.initializing = start($, state, current).catch(() => {
    if (state.generation === current) state.active = undefined
  }).finally(() => { if (state.generation === current) state.initializing = undefined })
  return state.initializing
}

export function installMirror(on: On, deps: Dependencies = {}) {
  const state: State = { generation: 0, titles: new Map(), deps, toldCount: 0 }
  tellChrome = link => state.active?.chrome(link)
  // Before the relay on this computer starts again with a newer program, the phones open now say it is back soon.
  onRelayRestart(() => {
    const link = state.active?.link
    if (!link?.present()) return false
    link.now({ v: 1, type: 'relay.restart' })
    return true
  })
  // The mod's questions the pane asks on its Relay row, with no dialog (own-relay/pane.ts): a card on each paired phone.
  servePhoneCards(() => state.active && { url: state.active.url, keys: state.active.keys, identity: state.deps.identity,
    question: state.active.question })
  // A `-p` run (the host) raises it with no surface as it starts, before any prompt (2.1.287 and 2.1.335).
  on('session.start', { surface: ['terminal', 'desktop', null] }, async ($, e, next) => {
    // A session a device asked Claude Desktop to open tells the asking side its id (launch/desktop.ts), first: the
    // device waits on it, and it needs only the store, not the mirror's start. A Desktop session can start with no
    // surface yet, so its entrypoint counts too (launch/route.ts).
    void startsInDesktop($, e.surface).then(isDesktop => (isDesktop ? linkDesktopStart($) : undefined)).catch(() => {})
    await ready($, state)
    return next(e)
  })
  on('classic.SessionStart', async ($, e, next) => {
    if (e.session_title !== undefined) state.titles.set(e.session_id, e.session_title)
    // The classic start still fires when /clear replaces a session in this process.
    await ready($, state)
    if (e.session_id === state.active?.sessionId) {
      if (e.session_title !== undefined) state.active.title(e.session_title)
      state.active.setMode(e.permission_mode)
    }
    // /clear and /resume change the session without the session.start that set the status line.
    if (e.source !== 'startup' && await engineIsSupported($)) await showStatus($, state).catch(() => {})
    return next(e)
  })
  on('classic.UserPromptSubmit', ($, e, next) => {
    turnBegins($, state.beat)
    if (state.active?.sessionId === e.session_id) {
      if (e.session_title !== undefined) state.active.title(e.session_title)
      state.active.setMode(e.permission_mode)
    }
    return next(e)
  })
  // A turn that died on an API error, a rate limit among them: stream.ts holds the one StopFailure hook.
  on('classic.PostModelSwitch', ($, e, next) => {
    if (state.active?.sessionId === e.session_id) state.active.modelChanged()
    return next(e)
  })
  on('command.run', { command: 'rename' }, async ($, e, next) => {
    const session = state.active
    const result = await next(e)
    // The command's own answer says what it named the session (rename.ts): an old
    // CommandOutput row can render again on scroll, so rows are no proof.
    const title = renamedTo(result, e.args.trim())
    if (session === state.active && title) {
      if (session) session.title(title)
      else state.titles.set(await $.session.id(), title)
    }
    return result
  })
  // session.state arrived in 2.1.335, and an older build refuses a whole module
  // that names an event it does not know; the namespace pattern is fine on every
  // build. Older builds keep the status from turn.start, turn.complete and the
  // permission hooks.
  on('session.*', { status: ['idle', 'busy', 'waiting'] }, ($, e, next) => {
    if (next.event === 'session.state') {
      const change = e as unknown as SessionStateChange
      state.told = change
      state.toldCount++
      state.waits?.heard(change)
      if (change.status === 'busy') turnBegins($, state.beat)
      state.active?.setStatus(change.status === 'busy' ? 'working' : change.status, change.waitingFor === 'permission prompt')
    }
    return next(e)
  })
  // A tool server's request for input: its dialog comes after this hook, so the phones' card of that wait says it.
  on('classic.Elicitation', ($, e, next) => {
    state.waits?.elicited({ server: e.mcp_server_name, message: e.message, url: e.url })
    return next(e)
  })
  on('classic.PermissionRequest', async ($, e, next) => {
    const active = state.active
    if (!active) return next(e)
    if (active.sessionId === e.session_id) active.setMode(e.permission_mode)
    const dialog = permissionDialog($, active.url, active.keys, state.deps.identity, next.budget)
    // With no window nothing is asked on the computer: the phone alone answers, for WINDOWLESS_WAIT_MS at most, then
    // the request is refused; Claude Code refuses one no hook answers, so nothing is ever granted by default.
    const asked = state.isWindowless ? { ...dialog, native: async () => true } : dialog
    const decision = await (state.isWindowless
      ? refuseUnanswered((ms, run) => $.clock.after(ms, run), WINDOWLESS_WAIT_MS, next.signal, signal => active.permission(asked, e, signal))
      : active.permission(asked, e, next.signal)).catch(() => undefined)
    if (decision && !next.signal.aborted) return { decision }
    return next(e)
  })
  // Every question the mod asks (mirror/asks.ts), which reaches no PermissionRequest hook:
  // offered to the phones beside Claude Code's dialog, to answer or only to show.
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    const isOwn = next.origin.plugin === 'afar'
    // One asked as the session starts (AFAR_RELAY_URL's move, own-relay/follow.ts) waits a moment for the mirror.
    if (isOwn && !state.active && state.initializing) await mirrorStarted($, state.initializing)
    const active = state.active
    const phones = active && ((asked: Question, onComputer: Promise<unknown>, phone: PhoneMay) => active.question(
      // Every askAnywhere question the phones only show reads a refused dialog as no answer: a phone may cancel it.
      permissionDialog($, active.url, active.keys, state.deps.identity, next.budget), asked, onComputer, next.signal, phone, false,
      phone === 'show'))
    return answerAsk(e, isOwn, () => next(e), phones) as never
  })
  on('session.end', async ($, e, next) => {
    state.follow?.cancel()
    state.follow = undefined
    state.parked?.cancel()
    state.parked = undefined
    state.waits?.close()
    state.generation++
    state.initializing = undefined
    state.titles.delete(e.sessionId)
    const previous = state.active
    state.active = undefined
    await terminalEnded($, e.sessionId).catch(() => {})
    if (previous?.sessionId === e.sessionId) await previous.close().catch(() => {})
    await stopHost()
    return next(e)
  })
  // `/afar hide` and `/afar show`; the rest of /afar is the pane's (hooks/register.tsx).
  on('command.run', { command: 'afar' }, async ($, e, next) => {
    const word = e.args.trim().toLowerCase()
    if (word === 'hide') {
      await hideHere($, state)
      return { text: 'This session no longer shows on your phones. /afar show brings it back.' }
    }
    if (word === 'show') {
      // The startup marker may still be in flight when the first command runs.
      const id = await $.session.id()
      await state.initializing
      state.checkedHelper = true
      await $.store.delete(HIDDEN + id)
      await ready($, state)
      await showStatus($, state)
      return { text: 'This session shows on your phones again.' }
    }
    return next(e)
  })
  installStream(on, () => state.active)
  // A question the Claude app shows on a card of its own while its tool runs: on the phones too, beside the call.
  // After the stream's own hook, which then sees a phone's No as the call's end.
  on('tool.call', { tool: APP_TOOL }, async ($, e, next) => {
    const asked = state.active && appAsk((e as { tool: string }).tool, e)
    if (!asked) return next(e)
    return answerApp((ms, run) => $.clock.after(ms, run), asked, () => next(e), () => {
      const active = state.active
      return active && { refusal: active.appRefusal, isWaiting: active.isWaiting, ask: (question, ended) => active.appQuestion(
        permissionDialog($, active.url, active.keys, state.deps.identity, next.budget), question, ended, next.signal) }
    }, next.signal) as never
  })
  installTasks(on, () => state.active)
  // A compaction of the main conversation shows on every device while it runs (mirror/compacting.ts).
  installCompacting(on, () => state.active)
  // The computer's Yes and No for a request no Claude Code prompt shows, above the prompt box (mirror/approvals.ts).
  installBand(on)
}

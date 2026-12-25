import type { EngineInterface } from 'claude-code'
import type { Identity } from '../contracts/identity'
import { bellRang, hasPairingInterest } from '../bridge/hub'
import { relayLoad, type LoadLevel } from '../bridge/load'
import { createRelayClient } from '../bridge/index'
import { expireIdlePhones, expireIfIdle } from '../devices/expire'
import { revokePhones } from '../devices/revoke'
import { relayBase } from '../bridge/http'
import { phonePlaces, routeOf } from '../own-relay/move'
import { serveStopAsk } from '../accounts/moves'
import { approvals } from './approvals'
import { sessionCommands } from './commands'
import { phoneControls } from './controls'
import { MAIL_WATCH_MS, retirePeerFrames } from './handoff'
import { isLive, relayLink } from './link'
import { noteSeen, pollInterval, registry, type Summary } from './registry'
import { createTransport, loadNotice } from './transport'
import { setRelayStatus } from '../ui/status'
import { updateRelayHereOnce } from '../own-relay/upgrade'
import { isSharedRelay } from '../config'
import type { PushKind } from '../push/subscriptions'
import { quietPushes } from '../push/quiet'
import { rememberPlan, usageAlerts } from '../push/usage'
import { forgetStop, fullWindow, rememberStop, resetLine, RESET_GRACE_MS } from '../push/limit-reset'
import { forgetDetails } from '../views/step-detail'
import { AWAY, type AppAsk } from '../views/app-asks'
import { forgetTasks } from './tasks'
import { forgetAgents } from './agents'
import { agentsUpdate, forgetBackground, keepBackground, stopTurn, workingBackground } from './background'

/** How often the hub looks for phones unused for 30 days, beside the sweep at session start. */
const IDLE_SWEEP_MS = 60 * 60 * 1000

/**
 * The turn running in a session, and the rows phones show for it: its prompt
 * (or the carried prompt it runs) and prompts it took in mid-turn. A phone's
 * stop names the row it showed running, so one naming another turn's row came
 * after that turn ended. A turn that shows no row (started with no text)
 * takes any stop, as every turn did before stops named one.
 */
export function runningTurn() {
  let id: string | undefined
  let rows: Set<string> | undefined
  return {
    set(turnId: string | undefined) {
      id = turnId
      rows = undefined
    },
    show(rowId: string) {
      if (id) (rows ??= new Set([id])).add(rowId)
    },
    /** The running turn, unless `rowId` names a row of another. */
    named(rowId?: string) {
      return rowId === undefined || !rows || rows.has(rowId) ? id : undefined
    },
  }
}

export function mirrorSession($: EngineInterface, identity: Identity, url: string, initial: Summary, pending = false,
  phonesChanged: () => Promise<void> = async () => {}, hide?: (by: string) => Promise<void>, rememberTitle?: (title: string) => void) {
  const owner = crypto.randomUUID()
  const book = registry($)
  // A session that becomes the hub, a newer one taking over after an update among them, brings the relay here up to
  // its own programs: a hot reload or a hand-over starts no session, where that update otherwise begins (own-relay/upgrade.ts).
  const transport = createTransport($, identity, url, undefined, undefined, () => void updateRelayHereOnce($, false).catch(() => {}))
  let ping = 0
  /** Set while the relay's day is near its end or this computer used its share: phones then get what closed ones get. */
  let shed = false
  let level: LoadLevel = 'ok'
  const writer = relayLink({ now: Date.now, after: (ms, fn) => $.clock.after(ms, fn) },
    () => isLive(ping > Date.now() - 60_000, shed, transport.isCovered()), batch => transport.send(batch), () => transport.textPace())
  let summary = initial
  const { sessionId } = initial
  const turn = runningTurn()
  let activity = Date.now()
  let heartbeat = activity
  let saved = Promise.resolve()
  let ended = false
  /** A phone said not to wait on questions only the computer can allow, until the person's next message. */
  let isAway = false
  let ticking = false
  let lastMail = -Infinity
  let lastSweep = -Infinity
  let lastPoll = -Infinity
  // The start sweep covers the first minute; the hub looks again each hour after.
  let lastIdleSweep = Date.now()
  const relay = () => createRelayClient($, identity, url)
  let timer: { cancel(): void } | undefined
  /** The mailbox watch (MAIL_WATCH_MS), beside the tick. */
  let mailTimer: { cancel(): void } | undefined
  /** The push due when the window this session stopped on resets. */
  let resetTimer: { cancel(): void } | undefined
  /** This session's limit-stop entry is written and taken back one step at a time, so a forget never overtakes a remember. */
  let stopBook: Promise<unknown> = Promise.resolve()
  const bookStop = (work: () => Promise<unknown>) => (stopBook = stopBook.then(work).catch(() => {}))
  /** Counts "working again", so a limit stop still being worked out can tell it came too late. */
  let resumed = 0
  /** This terminal's plan figures as last kept; the same again means no fresh API reply. */
  let lastPlan: string | undefined
  let mode: string | undefined
  let publishedMode: string | undefined
  let settingsRevision = 0
  /** The level the main loop's last step asked for, or a phone's change set; none on a model without effort. */
  let effort: string | undefined
  const controls = phoneControls($, () => publishedMode)
  const pushes = quietPushes({ after: (ms, run) => $.clock.after(ms, run) }, note => { if (!ended) transport.push.schedule(note) })

  const backgroundChanged = () => {
    writer.link.now(agentsUpdate(sessionId))
    setBackground(workingBackground(sessionId))
    keepBackground($, sessionId)
  }

  const commands = sessionCommands($, identity, owner, {
    summary: () => summary, turn: rowId => turn.named(rowId), ended: () => ended,
    active: () => { activity = Date.now() }, ping: () => { ping = Date.now() },
    relayLoad: async () => { const load = await relayLoad($, url); return load.level === 'ok' ? undefined : loadNotice(load, url) },
    answer: (m, deviceId) => decisions.answer(m, deviceId), send: writer.link.now, hold: writer.hold, streamed: writer.streamed,
    offerDecisions: (deviceId, once) => decisions.offerOpen(deviceId, once),
    rev: writer.rev, sentDuringPage: writer.sentDuringPage,
    controls, mode: () => mode,
    setMode: changeMode,
    effort: () => effort, setEffort: changeEffort, modelChanged,
    seen,
    retitle: setTitle,
    backgroundChanged,
    async expireIfIdle(deviceId, pairing) {
      const removed = await expireIfIdle($, identity, relay, deviceId, pairing)
      if (removed) void phonesChanged().catch(() => {})
      return removed
    },
    async revokePhone(deviceId) {
      await revokePhones($, identity, relay(), [deviceId])
      void phonesChanged().catch(() => {})
    },
    ...(hide && { hide }),
  })
  transport.answerPings(deviceId => commands.answerPing(deviceId))
  const decisions = approvals(sessionId, {
    notify: (text, isStillDue) => notify('decision', text, summary.title, isStillDue),
    readAnswers: reader => commands.readMail(true, reader),
    changed: () => decisionsChanged(),
    asking: async () => { await Promise.all([writer.flush(), saved]) },
  })
  /** The status this mirror, not the engine, put aside to show the session "waiting" for a decision. */
  let beforeDecision: string | undefined
  /** The engine's last word was waiting: its own prompt was up. */
  let wasPrompt = false
  /** A turn started or ended since the last summary sent: its new `activeAt` goes with the status change that follows. */
  let isActiveUnsent = false
  /** Each phone's route as the last tick read it (own-relay/move.ts). */
  let routes: Record<string, string> | undefined

  /** A phone heard on another relay since the last tick no longer reads where this session's decisions went. */
  async function reofferMoved() {
    const next = await phonePlaces($)
    const prior = routes
    routes = next
    if (!prior) return
    const base = relayBase(url)
    for (const deviceId of new Set([...Object.keys(prior), ...Object.keys(next)])) {
      if (routeOf(prior, deviceId, base) !== routeOf(next, deviceId, base)) decisions.reoffer(deviceId)
    }
  }

  /**
   * A decision waiting on a person shows the session as waiting on every build,
   * also one of the mod's questions asked at an idle prompt (`/afar relay`).
   * Before 2.1.335 no session.state says so, and a phone drops a waiting decision
   * as soon as a session.update or its session list says the session is not waiting.
   */
  function decisionsChanged() {
    if (ended) return
    if (decisions.pending() && (summary.status === 'working' || summary.status === 'idle')) {
      beforeDecision = summary.status
      update({ status: 'waiting' })
    } else if (!decisions.pending() && beforeDecision) {
      const before = beforeDecision
      beforeDecision = undefined
      if (summary.status === 'waiting') update({ status: before })
    }
    void save().catch(() => {})
  }

  function notify(kind: PushKind, text: string, title = summary.title, isStillDue?: () => boolean) {
    if (ended) return
    pushes.send({ sessionId, kind, title, text }, isStillDue)
  }

  function save(claim = false) {
    // With the thread's revision now: a device whose other tab took what the relay held while it was away sees it is
    // behind from the next list (a ping's answer), and reads the thread again.
    const snapshot = { ...summary, rev: writer.rev() }
    const updated = activity
    const decisionPending = pending || decisions.pending()
    const isTurn = turn.named() !== undefined
    saved = saved.catch(() => {}).then(() => book.write(owner, snapshot, updated, claim, decisionPending, isTurn))
    return saved
  }
  /**
   * A device showed the thread with its activity up to `at` (the `activeAt` it held): kept on the summary and
   * for this computer's next process, so the session reads as seen on every device.
   */
  function seen(at: number) {
    const seenAt = Math.min(at, summary.activeAt ?? at)
    if (ended || seenAt <= (summary.seenAt ?? 0)) return
    update({ seenAt })
    void noteSeen($, sessionId, seenAt).catch(() => {})
  }
  /** Before the engine published its mode, classic hooks and the phone's /plan carried it. */
  function changeMode(next: string | undefined) {
    if (!next || next === mode) return
    mode = next
    void shareSettings().catch(() => {})
  }
  /** No engine read or event says the effort: each main-loop step does, and a phone's change. */
  function changeEffort(next: string | undefined) {
    if (next === effort) return
    effort = next
    void shareSettings().catch(() => {})
  }
  /**
   * The model changed: the level heard from the last step was the old model's, and no read says the new one's
   * (another model may think at another level), so phones show none until the next step says it.
   */
  function modelChanged() {
    effort = undefined
    void shareSettings().catch(() => {})
  }
  /** The session sheet's rows to every phone watching, after a change on the computer. */
  async function shareSettings() {
    const revision = ++settingsRevision
    if (ended || !writer.link.present()) return
    const [rows, usage] = await Promise.all([controls.rows(mode, effort), controls.usage()])
    if (!ended && revision === settingsRevision) {
      writer.link.now({ v: 1, type: 'config.state', sessionId, rows, ...(usage && { usage }), ...(hide && { canHide: true }) })
    }
  }
  /** How many commands it left in the background still run: on the summary, so a phone's list says so after the turn. */
  function setBackground(count: number) {
    if (ended || count === (summary.background ?? 0)) return
    const { background: _previous, ...rest } = summary
    summary = count ? { ...rest, background: count } : rest
    update({})
  }
  function update(change: Partial<Summary>) {
    if (ended) return
    summary = { ...summary, ...change }
    isActiveUnsent = false
    activity = Date.now()
    writer.link.now({ v: 1, type: 'session.update', session: summary })
    void save().catch(() => {})
  }

  function setTitle(title: string) {
    if (ended || title === summary.title) return
    rememberTitle?.(title)
    update({ title })
  }

  /** The mailbox read under way, from the tick or the watch: one at a time, so mail is acted on in the order it came. */
  let mailing: Promise<void> | undefined
  function readMail() {
    return mailing ??= commands.readMail().finally(() => { mailing = undefined })
  }
  let isWatching = false
  /**
   * While a phone has Afar open, mail the reading session handed this one is
   * taken within MAIL_WATCH_MS: a busy session's tick waits on several reads
   * first, each behind its main thread. One read a look, none with no phone.
   */
  async function watchMail() {
    if (ended || isWatching || mailing || !(writer.link.present() || pending || decisions.pending())) return
    isWatching = true
    try {
      if (await commands.hasMail()) await readMail()
    } finally { isWatching = false }
  }

  /** The hub's sweeps, before a read: idle phones each hour, the mailbox every 5 s. */
  async function maintain() {
    const time = Date.now()
    if (time - lastIdleSweep >= IDLE_SWEEP_MS) {
      lastIdleSweep = time
      const removed = await expireIdlePhones($, identity, relay()).catch(() => [])
      if (removed.length) void phonesChanged().catch(() => {})
    }
    if (time - lastSweep < 5000) return
    await commands.expire()
    lastSweep = time
  }
  /** Whether the last tick found the relay read by held polls, and a decision waiting: for readOn. */
  let isHeldRead = false
  let isDecidingNow = false
  /**
   * With held polls the next read starts the moment one ends, with none of a
   * tick's reads first: on a busy session each waits for its main thread, and
   * a phone's next message (a pull to refresh) would wait for all of them.
   * Ticks go on every second meanwhile; a read refused (lease gone) ends it.
   */
  function readOn() {
    if (ended || !isHeldRead) return
    void transport.poll(sessionId, 0, commands.receive, maintain, false, isDecidingNow)
      .then(isRead => { if (isRead) readOn() }, () => {})
  }

  async function tick() {
    if (ticking || ended) return
    ticking = true
    try {
      const time = Date.now()
      if (time - heartbeat >= 60_000) {
        await save()
        heartbeat = time
      }
      const [members, presence, pairing, rang, load] = await Promise.all([book.read(), book.presence(), hasPairingInterest($, url),
        bellRang($, url), relayLoad($, url)])
      if (ended || !members.some(m => m.owner === owner)) return
      await reofferMoved().catch(() => {})
      decisions.retry()
      // A phone pinged: the hub answered with a list read up to a tick ago, which may drop a card asked since. Only the
      // hub offers its own decisions after it (commands.ts), so each other session offers its own, once per phone.
      if (presence > ping && decisions.pending()) {
        for (const device of await identity.devices().catch(() => [])) decisions.offerOpen(device.deviceId, true)
      }
      ping = presence
      shed = load.shed
      if (load.level !== level) {
        // The shared relay filling up: offered once a day, here, where the person can act on it.
        if (level === 'ok' && isSharedRelay(url)) {
          $.ui.toast(`The shared relay is ${load.level} today. Make it unlimited with your own free relay: /afar relay`)
        }
        level = load.level
        setRelayStatus(level)
        void phonesChanged().catch(() => {})
      }
      if (time - lastMail >= (writer.link.present() || pending || decisions.pending() ? 1000 : 5000)) {
        await readMail()
        // A new session a hub of another kind handed to sessions of this one (launch/delegate.ts).
        commands.serveStarts()
        // Moved to another account from the dashboard, and the person asked for this one to end (accounts/moves.ts).
        void serveStopAsk($, sessionId).catch(() => {})
        lastMail = time
      }
      // Phones on the direct link send straight to this computer, so their open app no longer needs the fast pace.
      // Asked whenever a phone is open, even while a busy relay pauses live rows: a phone on the direct link still gets them.
      const isCovered = ping > Date.now() - 60_000 && await transport.directCovers().catch(() => false)
      const fast = writer.link.present() && !isCovered
      const isDeciding = members.some(m => m.decisionPending)
      const { intervalMs: interval, isHeld } = await transport.pace(pollInterval(fast, isDeciding,
        members.some(m => m.summary.status === 'working' || time - m.activity < 600_000), pairing))
      isHeldRead = isHeld
      isDecidingNow = isDeciding
      // Mail a permission hook saw since the last poll is taken now, even while a busy relay asked for a slower pace.
      const isRung = rang > lastPoll
      if (time - lastPoll < interval && !isRung) return
      lastPoll = time
      const read = transport.poll(sessionId, interval, commands.receive, maintain, isRung, isDeciding)
      // A held poll waits for mail: ticks go on meanwhile, and the next read starts the moment it ends.
      if (isHeld) void read.then(isRead => { if (isRead) readOn() }, () => {})
      else await read
    } finally { ticking = false }
  }
  return {
    sessionId, url, keys: transport.keys, link: writer.link, notify,
    setTurn(id: string | undefined, from?: 'phone' | 'computer') {
      const wasTurn = turn.named() !== undefined
      turn.set(id)
      // A turn's prompt and its end are the conversation's activity: the session's time on the phones, never a restart's.
      if (!ended) {
        summary = { ...summary, activeAt: Date.now() }
        isActiveUnsent = true
      }
      if (id && from) pushes.turnStarted(from)
      // Whether the main turn runs is the relay update's to read (own-relay/upgrade.ts), whatever the status says.
      if (wasTurn !== (id !== undefined) && !ended) void save().catch(() => {})
    },
    turnRow(rowId: string) { turn.show(rowId) },
    /** No main turn runs and the session reads idle (mirror/tasks.ts settles what its transcript left in progress). */
    isTurnOver: () => turn.named() === undefined && summary.status === 'idle',
    /** A key in this terminal's prompt box: the person is at the computer. */
    typed() { pushes.typed() },
    /**
     * A turn died on a rate limit. When a plan window is full, phones see the
     * session stopped on it, and its reset is pushed once (ux.md Flow 4).
     */
    async limitStopped() {
      const since = resumed
      const stop = await fullWindow($)
      if (!stop || ended || resumed !== since) return
      await bookStop(() => rememberStop($, stop, sessionId))
      // Hidden, closed or working again while that was written: take it back out, and arm no timer.
      if (ended || resumed !== since) { await bookStop(() => forgetStop($, stop, sessionId)); return }
      update({ limitStop: stop })
      resetTimer?.cancel()
      resetTimer = $.clock.after(Math.max(0, stop.resetsAt - Date.now()) + RESET_GRACE_MS, () => {
        void resetLine($, stop).then(text => { if (text) notify('usage', text, 'Claude usage') }).catch(() => {})
      })
    },
    setStatus(status: string, decisionPending = false) {
      // Waiting no more: Claude Code's prompt was answered or dismissed on the computer, whatever its hook heard.
      if (wasPrompt && status !== 'waiting') decisions.promptClosed()
      wasPrompt = status === 'waiting'
      // 2.1.335 reads busy while a background agent runs too: with the main turn over the session is idle, and its
      // summary counts the agents that still work (setAgents).
      if (status === 'working' && turn.named() === undefined && (summary.agents ?? 0) > 0) status = 'idle'
      // The turn is over: prompts phones held for its end run now, in order.
      if (status === 'idle') commands.idle()
      // A finished turn brought fresh plan figures: a window past 80% or full is pushed once.
      if (status === 'idle' && summary.status !== 'idle') {
        void usageAlerts($).then(lines => { for (const text of lines) notify('usage', text, 'Claude usage') }).catch(() => {})
        // The freshest figures any terminal has, for the phone's home meter whoever answers its ping.
        void controls.usage().then(usage => {
          // Unchanged figures came from no fresh reply (a turn stopped early): not news to keep.
          const plan = JSON.stringify(usage?.limits ?? [])
          if (!usage?.limits.length || plan === lastPlan) return
          lastPlan = plan
          return rememberPlan($, usage.limits)
        }).catch(() => {})
      }
      // Working again (Continue, or any prompt): no longer stopped on the limit.
      if (status === 'working') resumed++
      if (status === 'working' && summary.limitStop) {
        const stop = summary.limitStop
        void bookStop(() => forgetStop($, stop, sessionId))
        const { limitStop: _stop, ...rest } = summary
        summary = rest
      }
      // The engine's own word on the status from here on, but while one of the mirror's decisions waits the session
      // stays waiting: a phone drops a waiting card the moment its session reads otherwise. A background agent's
      // request leaves the engine busy, or idle once the turn ends, with no prompt of its own up.
      if (decisions.pending() && status !== 'waiting') {
        beforeDecision = status
        status = 'waiting'
      } else beforeDecision = undefined
      if (status !== summary.status || pending !== decisionPending || isActiveUnsent) {
        pending = decisionPending
        update({ status })
      }
    },
    title: setTitle,
    /** Kept for the next summary sent, which the turn's end sends with its idle status. */
    setLastReply(text: string) { if (!ended) summary = { ...summary, lastReply: text } },
    setLastChanges(changes: Summary['changes']) {
      if (ended) return
      const { changes: _previous, ...rest } = summary
      summary = changes ? { ...rest, changes } : rest
    },
    /** The Chrome profile the browser tools use and whether it answers, or none: phones hear it at once, when it changed. */
    chrome(link: Summary['chrome']) {
      if (ended || JSON.stringify(link) === JSON.stringify(summary.chrome)) return
      const { chrome: _previous, ...rest } = summary
      summary = link ? { ...rest, chrome: link } : rest
      update({})
    },
    setMode: changeMode,
    setEffort: changeEffort,
    engineMode(value: string) {
      if (publishedMode === value) return
      publishedMode = value
      mode = value
      void shareSettings().catch(() => {})
    },
    modelChanged,
    /** How many agents still work: on the summary, so a phone's session list says so while the turn is over. */
    setAgents(count: number) {
      if (ended || count === (summary.agents ?? 0)) return
      const { agents: _previous, ...rest } = summary
      summary = count ? { ...rest, agents: count } : rest
      update({})
    },
    setBackground,
    /** Claude Code compacts the main conversation (mirror/compacting.ts): on the summary until it is done, as phones show it. */
    setCompacting(isCompacting: boolean) {
      if (ended || isCompacting === (summary.compacting === true)) return
      const { compacting: _previous, ...rest } = summary
      summary = isCompacting ? { ...rest, compacting: true } : rest
      update({})
    },
    after: (ms: number, run: () => void) => $.clock.after(ms, run),
    async start() {
      try {
        await retirePeerFrames($)
        if (ended) return
        await save(true)
      } catch (error) {
        await transport.close()
        throw error
      }
      // Hidden or ended while it started: take back the entry this start wrote.
      if (ended) { await book.remove(owner).catch(() => {}); return }
      writer.link.now({ v: 1, type: 'session.update', session: summary })
      timer = $.clock.every(1000, () => { void tick().catch(() => {}) })
      mailTimer = $.clock.every(MAIL_WATCH_MS, () => { void watchMail().catch(() => {}) })
      void tick().catch(() => {})
    },
    /** A decision waits on a person: moving to another relay now would hand it back to the computer's dialog. */
    isWaiting: () => decisions.pending(),
    permission: decisions.request,
    /** One of the mod's own questions on the computer (mirror/asks.ts), offered to the phones too, to answer or only to show. */
    question: decisions.question,
    /** One the Claude app shows on a card of its own beside a running call (mirror/app-asks.ts). */
    async appQuestion(...asked: Parameters<typeof decisions.appQuestion>) {
      const said = await decisions.appQuestion(...asked)
      if (said === AWAY) isAway = true
      return said
    },
    /** The answer to such a question while the person is away, as they said on a phone. */
    appRefusal: (asked: AppAsk) => (isAway && asked.isOnlyThere ? AWAY : undefined),
    /** Ends the running turn, as a phone's Stop does (commands.ts). */
    async stopTurn() {
      const turnId = turn.named()
      if (turnId) await stopTurn($, sessionId, turnId, backgroundChanged)
    },
    /** The person's next message, from wherever: questions only the computer can allow are asked again. */
    personSpoke() { isAway = false },
    /**
     * Ends the mirror. Hidden, phones drop the session at once instead of keeping it as ended.
     * Moving to another relay, the next mirror takes over its entry and phones hear nothing.
     */
    async close(isHidden = false, isMoving = false) {
      ended = true
      decisions.close()
      forgetDetails(sessionId)
      forgetTasks(sessionId)
      forgetAgents(sessionId)
      forgetBackground(sessionId)
      timer?.cancel()
      mailTimer?.cancel()
      resetTimer?.cancel()
      pushes.close()
      // Hidden or gone, it is no longer one the reset push should count.
      const stop = summary.limitStop
      if (stop) await bookStop(() => forgetStop($, stop, sessionId))
      // Whatever fails on the way out, phones still get the last word and nothing after it.
      try {
        await transport.close()
        await saved.catch(() => {})
        if (!isMoving) await book.remove(owner)
      } finally {
        await writer.close(isMoving ? undefined : { v: 1, type: 'session.update', session: { ...summary, status: isHidden ? 'hidden' : 'ended' } })
      }
    },
  }
}

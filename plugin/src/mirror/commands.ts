import type { EngineInterface } from 'claude-code'
import { takeTerminalExit } from '../manage/terminal-exit'
import type { DeviceRecord, Identity } from '../contracts/identity'
import type { Message } from '../vendor/deps.js'
import { HISTORY_FIRST, HISTORY_MOST, historyPage, historyRead, savedDeliveryImage, withFilesSent } from '../views/history'
import { newestOlderFrom, olderPage, OLDER_READ_MOST, rememberDepth, type OlderPage } from '../views/older'
import { agentApi, agentRows, findBlockDetail, findStepDetail } from '../views/step-detail'
import { agentAnswer, agentOf, answerFromRows, launchedRows } from './agents'
import { agentsUpdate, backgroundOutput, stopBackground, stopTurn } from './background'
import { imageReply, sizeOfId } from '../views/images'
import { shotReply } from '../views/shots'
import { recentApi, type ApiRow } from '../compat/session'
import { taskBoard, withTaskCards } from './tasks'
import { asksOpen, whenAsksClose } from './asks'
import { heldPrompts } from './queue'
import { isComponentCommand, ownCommandRuns } from './own-commands'
import type { Applied, PhoneControls } from './controls'
import { COMMAND_OUTPUT_MAX } from '../views/notes'
import { mailbox, isAction, type Action } from './handoff'
import { photoPaths, receivePart, withPhotos } from './media'
import { filesList } from '../files/browse'
import { SENDING_MOST, sendFile, waitWhileBusy } from '../files/download'
import { readNotes } from '../files/read-notes'
import { receiveFilePart, saveUploads, withFiles } from '../files/uploads'
import { dropSender, noteOnComputer, phoneName, rememberSender } from './notices'
import { noteResync } from './resyncs'
import { modeName } from './modes'
import { registry, type Summary } from './registry'
import { recordPing, subscribe, unsubscribe } from '../push/subscriptions'
import { vapidKey } from '../push/vapid'
import { latestPlan } from '../push/usage'
import { features } from '../compat/features'
import { answerConversations, foldersList, noConversations, openSession, projectsList, resumeSession, startHere, unreadable } from '../launch'
import { serveDelegated } from '../launch/delegate'
import { startChoices } from '../launch/environments'
import { hostKind } from '../launch/route'
import { firstPrompt } from '../launch/terminal'
import { closedHistory, closedImage, closedSummary } from '../views/closed'
import { preferredAccount } from '../accounts/board'
import { continueOn } from '../accounts/continue'
import { accountsList, listProfiles } from '../accounts/profiles'
import { accountRoots } from '../accounts/roots'
import { changeClosed, changeLive, deleteOpen, type Reply } from '../manage'
import { archivedList } from '../manage/archived'
import { keptArchived } from '../manage/kept-archived'
import { knownOffer, offerNow, updateFromPhone } from '../update/index'

type Session = {
  summary(): Summary
  /** The running turn; given the row a phone's stop names, only when that row is of this turn. */
  turn(rowId?: string): string | undefined
  ended(): boolean
  active(): void
  ping(): void
  answer(m: Extract<Action, { type: 'decision.answer' }>, deviceId?: string): void
  /** To one phone, or to every present phone without a device. */
  send(m: Message, deviceId?: string): void
  /** Sends a history page ahead of the text still held for blocks streaming now (mirror/link.ts); the host streams none. */
  hold?(work: () => Promise<void>): Promise<void>
  /** What already went of each block still streaming, which no transcript holds before it ends (mirror/link.ts). */
  streamed?(): Extract<Message, { type: 'turn.delta' }>[]
  /** The thread's revision now, and the thread messages sent since the pages under way began (mirror/link.ts). */
  rev?(): number
  sentDuringPage?(): Message[]
  controls: PhoneControls
  mode(): string | undefined
  /** The mode a phone's change put the session in, before a hook says so. */
  setMode(mode: string): void
  /** The effort level the session thinks at as last heard (mirror/effort.ts); none when unknown. */
  effort?(): string | undefined
  /** The level a phone's change set, none for the model's own default. */
  setEffort?(level: string | undefined): void
  /** The model changed: the level heard is forgotten, every phone told, until a step says the new one. */
  modelChanged?(): void
  /** The relay's day for a phone that opens Afar, while it is busy or full (bridge/load.ts). */
  relayLoad?(): Promise<Message | undefined>
  /** Removes the phone when it is back after 30 days without use; true when it was. */
  expireIfIdle(deviceId: string, pairing: string): Promise<boolean>
  /** Removes a paired phone as the computer's own Revoke does (devices/revoke.ts). */
  revokePhone?(deviceId: string): Promise<void>
  /** Takes the session off the phones as `/afar hide` does; `by` names the phone that asked. */
  hide?(by: string): Promise<void>
  /** Offers the decisions still waiting to one phone again, as it opens Afar or a thread (mirror/approvals.ts). */
  offerDecisions?(deviceId: string, once?: boolean): void
  /** A device showed the thread with its activity up to `at`: the session reads as seen on every device. */
  seen?(at: number): void
  /** The session was renamed from a device: every device shows the new name at once. */
  retitle?(title: string): void
  /** A phone stopped a background command: every phone's list and the summary's count hear it. */
  backgroundChanged?(): void
}
type CommandRun = Extract<Action, { type: 'command.run' }>

/**
 * A phone's ask to open or resume a session, answered: `hasPrompt` when the
 * session runs the prompt sent with it, or (`isPassedOn`) got it as a message.
 */
/** The paired phones as a phone lists them: the name each was paired under, when, and when it last opened Afar. */
export function phonesList(devices: readonly (DeviceRecord & { lastPing?: number })[]): Extract<Message, { type: 'devices.list' }> {
  return {
    v: 1, type: 'devices.list',
    devices: devices.map(d => ({ deviceId: d.deviceId, label: d.label, addedAt: d.addedAt, ...(d.lastPing && { lastSeen: d.lastPing }),
      ...(d.byLink && { byLink: true as const }) })),
  }
}

/** How long the transcript read that found an image answers the images asked after it (transcriptImage). */
const IMAGES_KEEP_MS = 10_000

/**
 * The session list a device is sent, saying this computer renames, deletes and
 * archives sessions (manage/), and with a newer Afar to update to when there is one (update/).
 */
function sessionList(sessions: Summary[]): Message {
  const update = offerNow()
  return { v: 1, type: 'session.list', sessions, canManage: true, canArchive: true, ...(update && { update }) }
}

/** What a device was last sent, to skip sending the same list again. */
function listKey(sessions: Summary[]): string {
  return JSON.stringify(sessions) + JSON.stringify(offerNow() ?? null)
}

/** How long a prompt sent into the running turn may wait for Claude Code's refusal before the phone hears it has it. */
const STEP_RECEIPT_MS = 300

function openAnswer(requestId: string, opened: { sessionId: string; hasPrompt?: true } | { reason: string }, isPassedOn = false): Message {
  return 'sessionId' in opened
    ? { v: 1, type: 'session.opened', requestId, sessionId: opened.sessionId, ...((opened.hasPrompt || isPassedOn) && { hasPrompt: true }) }
    : { v: 1, type: 'session.refused', requestId, reason: opened.reason }
}

export function sessionCommands($: EngineInterface, identity: Identity, owner: string, state: Session) {
  const { sessionId } = state.summary()
  const book = registry($)
  const local = mailbox($, identity)
  /** The phone's settings whose built-ins the engine holds, answered on the phones in the order asked. */
  let changes: Promise<void> = Promise.resolve()
  /** Prompts phones sent to wait while Claude works (mirror/queue.ts), where Claude Code takes none into a running turn. */
  const held = heldPrompts()
  /**
   * Prompts Claude Code has for the running turn and reads at its next step, by prompt id: `isNow` once Send now ended
   * the turn for one, which then starts the next turn, or goes again as a turn of its own if the engine let it go.
   */
  const entering = new Map<string, { turnId: string; isNow: boolean; stopping?: Promise<void> }>()
  /** Prompts waiting for this mod's questions to close before they go to Claude Code, by prompt id: each takes its own back. */
  const afterAsks = new Map<string, () => void>()
  /** Each file a device opens leaves a line here, grouped by the minute. */
  const reads = readNotes(text => void noteOnComputer($, text), (ms, run) => { $.clock.after(ms, run) })
  /** Files being sent to each device now. */
  const sending = new Map<string, number>()
  /** The session list each phone was last sent at once for its ping (answerPing), so the full answer sends only a change. */
  const answered = new Map<string, string>()
  /** A download's next part waits while the relay is busy or this computer's share full, as live rows do. */
  const mayGo = () => waitWhileBusy(async () => !!(await state.relayLoad?.().catch(() => undefined)), ms => $.clock.sleep(ms))

  function failed(deviceId: string, m: Action, reason: 'refused' | 'session-gone' | 'photo-missing' | 'file-missing' | 'file-not-saved' | 'uploads-full' | 'file-name') {
    const promptId = m.type === 'prompt.send' || m.type === 'command.run' ? m.promptId : undefined
    if (promptId) state.send({ v: 1, type: 'prompt.failed', sessionId: m.sessionId, promptId, reason }, deviceId)
    // A change waits for no prompt: its device hears it could not be made, rather than waiting it out.
    if (m.type === 'session.change') {
      state.send({ v: 1, type: 'session.changed', sessionId: m.sessionId, action: m.action, result: 'refused', requestId: m.requestId,
        reason: reason === 'session-gone' ? 'missing' : 'failed' }, deviceId)
    }
  }

  /** The wait before a prompt sent into the running turn reads as Claude Code's (STEP_RECEIPT_MS); none on a host with no clock. */
  function stepPause(): Promise<void> | undefined {
    try { return $.clock.sleep(STEP_RECEIPT_MS) } catch { return undefined }
  }

  /**
   * What a phone asked to read (a history page, an image, a step's or an agent's detail), one after another in the
   * order asked, apart from the mail: on a long transcript the engine's read takes seconds, and the mail behind it, a
   * ping or a stop among it, must not wait for it.
   */
  let reading: Promise<void> = Promise.resolve()
  function readApart(work: () => Promise<void>) {
    reading = reading.then(work).catch(() => {})
  }
  /**
   * The transcript's newest messages as an image's read found them, kept IMAGES_KEEP_MS: the images of a page are asked
   * for together, and each read of hundreds of messages with their pictures is a long one for the engine.
   */
  let images: { read: Promise<ApiRow[]> } | undefined
  async function transcriptImage(mediaId: string) {
    const kept = images && imageReply(sessionId, mediaId, await images.read)
    // One added since that read is looked for in a new one.
    if (kept && !(kept[0]?.type === 'media.refused' && kept[0].reason === 'unknown')) return kept
    const read = { read: recentApi($, HISTORY_MOST).catch(() => []) }
    images = read
    $.clock.after(IMAGES_KEEP_MS, () => { if (images === read) images = undefined })
    const rows = await read.read
    const reply = imageReply(sessionId, mediaId, rows)
    if (!rows.length || reply[0]?.type !== 'media.refused' || reply[0].reason !== 'unknown') return reply
    // A reference from an older page may lie beyond the newest history window; a sent photo may be saved apart.
    if (rows.length >= HISTORY_MOST && sizeOfId(mediaId) !== undefined) {
      read.read = recentApi($, OLDER_READ_MOST).catch(() => [])
      const older = imageReply(sessionId, mediaId, await read.read)
      if (older[0]?.type !== 'media.refused') return older
    }
    return await savedDeliveryImage($, sessionId, mediaId).catch(() => undefined) ?? reply
  }

  /** Answers to the asking device, or to every device present. */
  const replyTo = (deviceId: string): Reply => (m, toAll) => { if (!state.ended()) state.send(m, toAll ? undefined : deviceId) }

  async function settings(deviceId: string) {
    const [rows, usage] = await Promise.all([state.controls.rows(state.mode(), state.effort?.()), state.controls.usage()])
    if (!state.ended()) state.send({ v: 1, type: 'config.state', sessionId, rows, ...(usage && { usage }), ...(state.hide && { canHide: true }) }, deviceId)
  }

  /** The computer's transcript says which phone moved the permission mode, under the built-in's own lines. */
  async function noteMode(deviceId: string, mode: string) {
    const phone = (await identity.devices().catch(() => [])).find(d => d.deviceId === deviceId)
    await noteOnComputer($, `mode switched to ${modeName(mode)} from ${phoneName(phone?.label)}`)
  }

  function commandOutput(rowId: string, text: string | undefined, isComponent = false) {
    if (!state.ended() && text?.trim()) {
      const output = { v: 1 as const, sessionId, rowId: rowId + ':out', text: text.slice(0, COMMAND_OUTPUT_MAX) }
      state.send(isComponent ? { ...output, type: 'turn.note', kind: 'output' } : { ...output, type: 'turn.delta' })
    }
  }

  /** A local command shows its line, then its answer. One that started a turn streams as a prompt. */
  function printed(m: CommandRun, text: string | undefined, isShown = false, commandRowId?: string) {
    if (state.ended()) return
    let rowId: string | undefined
    // `isShown`: its own row on the computer said it ran, though it printed nothing; the phone's row goes as it settles.
    if (text?.trim() || isShown) {
      rowId = commandRowId ?? 'cmd:' + (m.promptId ?? crypto.randomUUID())
      const args = m.args?.trim()
      state.send({ v: 1, type: 'turn.start', sessionId, turnId: rowId,
        text: '/' + m.name + (args ? ' ' + args : ''), from: 'phone' })
      commandOutput(rowId, text, commandRowId !== undefined)
    }
    state.send({ v: 1, type: 'session.update', session: state.summary() })
    return rowId
  }

  /** A phone's setting once its built-in ran: the answer, a refusal included, shows as on the terminal, then the rows. */
  async function applied(deviceId: string, done: Applied) {
    if (done.command !== undefined) printed({ v: 1, type: 'command.run', sessionId, name: done.command, args: done.args }, done.text)
    if (done.mode) {
      state.setMode(done.mode)
      await noteMode(deviceId, done.mode)
    }
    if (done.effort !== undefined) state.setEffort?.(done.effort || undefined)
    await settings(deviceId)
  }

  async function act(deviceId: string, m: Action) {
    if (state.ended() || m.sessionId !== sessionId) { failed(deviceId, m, 'session-gone'); return }
    state.active()
    switch (m.type) {
      case 'prompt.send': {
        // Photos arrived as parts before the prompt; one not here whole refuses the prompt.
        const photos = m.mediaIds?.length ? await photoPaths($, m.mediaIds).catch(() => undefined) : []
        if (!photos) { failed(deviceId, m, 'photo-missing'); return }
        // Anything Claude Code could read as a slash command (`/x.y`, `/a/b`) is refused: commands go through command.run.
        if ((!m.text.trim() && !photos.length && !m.files?.length) || /^\s*\/\S/.test(m.text)) {
          failed(deviceId, m, 'refused')
          return
        }
        // Files arrived as parts before the prompt too; saved now in this session's project folder.
        const files = m.files?.length ? await saveUploads($, m.files).catch(() => 'file-not-saved' as const) : []
        if (typeof files === 'string') { failed(deviceId, m, files); return }
        const withPhotoLines = photos.length ? withPhotos(m.text, photos) : m.text
        const text = files.length ? withFiles(withPhotoLines, files) : withPhotoLines
        // The prompt's row on the computer is followed by "afar: sent from iPhone".
        const phone = (await identity.devices().catch(() => [])).find(d => d.deviceId === deviceId)
        const sender = rememberSender(text, phoneName(phone?.label))
        // Do not hold up a later stop or decision while a queued submit waits.
        // A build before 2.1.335 has no `wait`: the prompt then waits for the turn to end, still a queue.
        const engine = await features($)
        // The person's own words, read as such, where the phone's turn can still be told apart.
        // Claude Code taking it is the phone's receipt (`prompt.queued`); a refusal is said as one.
        // `isNow`: into the running turn at its next step, as Enter at the terminal; else a turn of its own.
        const submit = (isNow: boolean, isAgain = false) => {
          const stepTurn = isNow && engine.promptWait ? state.turn() : undefined
          if (stepTurn !== undefined) entering.set(m.promptId, { turnId: stepTurn, isNow: false })
          // Not taken: refused, or let go as Send now ended its turn, when it goes once more as a turn of its own.
          const lost = () => {
            const entry = entering.get(m.promptId)
            entering.delete(m.promptId)
            if (entry?.isNow && !isAgain) {
              void Promise.resolve(entry.stopping).then(() => submit(false, true))
              return
            }
            dropSender(sender)
            failed(deviceId, m, 'refused')
          }
          const answered = $.prompt.submit({ text, ...(isNow && engine.promptWait && { wait: false }),
            ...(engine.promptAsUser && { asUser: true as const }) }).then(answer => {
            // A kept prompt's entry is taken by the stream, at prompt.submit or, where this plugin
            // does not hear its own prompt, at its turn's start; a refused one's goes now.
            if (answer.text === undefined) { lost(); return }
            entering.delete(m.promptId)
            state.send({ v: 1, type: 'prompt.queued', sessionId, promptId: m.promptId, position: 0 }, deviceId)
          }).catch(lost)
          // Into the running turn, the call resolves only as Claude reads it, after the step under way, while a refusal
          // comes at once. Not refused by then, Claude Code has it: the phone hears so (`step`), and its row when Claude reads it.
          const pause = stepTurn !== undefined ? stepPause() : undefined
          if (pause) {
            void Promise.race([answered.then(() => false), pause.then(() => true)]).then(isWaiting => {
              if (isWaiting) state.send({ v: 1, type: 'prompt.queued', sessionId, promptId: m.promptId, position: 0, reason: 'step' }, deviceId)
            })
          }
        }
        // One of this mod's questions holds the computer's prompt box, where a prompt would be lost: the
        // phone shows it waits, and it goes the moment the last question closes, never dropped.
        const deliver = (isNow: boolean) => {
          if (!asksOpen()) { submit(isNow); return }
          state.send({ v: 1, type: 'prompt.queued', sessionId, promptId: m.promptId, position: 0, reason: 'dialog' }, deviceId)
          const stop = whenAsksClose(() => {
            stop()
            afterAsks.delete(m.promptId)
            submit(isNow)
          })
          afterAsks.set(m.promptId, () => {
            stop()
            dropSender(sender)
          })
        }
        // Sent while Claude works, it goes to Claude Code at once, which reads it at the turn's next step, as a message
        // typed on the computer meanwhile does. Only a build that takes nothing into a running turn holds it here,
        // editable on the phone, until the turn ends or Send now.
        const heldTurn = m.isQueued && !engine.promptWait ? state.turn() : undefined
        if (heldTurn !== undefined) {
          const position = held.hold({ promptId: m.promptId, turnId: heldTurn, submit: deliver, drop: () => dropSender(sender) })
          state.send({ v: 1, type: 'prompt.queued', sessionId, promptId: m.promptId, position, reason: 'held' }, deviceId)
          return
        }
        deliver(true)
        return
      }
      case 'prompt.now': {
        // Send now, as Claude Code's own: the running turn ends, so the message goes at once rather than after the step
        // under way. One Claude Code has starts the next turn; one held here goes as a turn of its own.
        const kept = held.take(m.promptId)
        const entry = entering.get(m.promptId)
        if ((!kept && !entry) || entry?.isNow) return
        if (entry) entry.isNow = true
        const turnId = state.turn()
        if (turnId && (entry ?? kept)?.turnId === turnId) {
          const stopping = stopTurn($, sessionId, turnId, () => state.backgroundChanged?.())
            .catch(() => { if (entry) entry.isNow = false })
          if (entry) entry.stopping = stopping
          await stopping
        }
        kept?.submit(false)
        return
      }
      case 'prompt.cancel': {
        // Taken back on the phone: gone where this computer still holds it, and the phone hears so (`cancelled`).
        // Else Claude Code has it, and it goes into the turn as one typed at the terminal does: the phone hears that
        // instead, so it never shows a removal that did not happen.
        const taken = held.take(m.promptId)
        const kept = taken ? () => taken.drop() : afterAsks.get(m.promptId)
        afterAsks.delete(m.promptId)
        kept?.()
        state.send({ v: 1, type: 'prompt.queued', sessionId, promptId: m.promptId, position: 0, ...(kept && { reason: 'cancelled' }) }, deviceId)
        return
      }
      case 'turn.stop': {
        // Late (relayed, or through another process's mailbox) after the turn it was
        // meant for ended, it leaves alone the next one, such as a queued prompt's.
        const turnId = state.turn(m.turnId)
        if (!turnId) return
        await stopTurn($, sessionId, turnId, () => state.backgroundChanged?.())
        return
      }
      case 'session.seen':
        state.seen?.(m.seenAt)
        return
      case 'session.change': {
        // Not awaited: a rename in Desktop may wait on the person at the computer, and /rename on the turn's end.
        const side = { isDesktop: await hostKind($) === 'desktop', retitle: (title: string) => state.retitle?.(title) }
        void changeLive($, m, side, replyTo(deviceId)).catch(() => {})
        return
      }
      case 'history.get': {
        // A card still open here goes to the phone opening the thread, in case it missed the request.
        state.offerDecisions?.(deviceId)
        // A phone scrolling up past the rows it holds asks for the page above the oldest of them.
        if (m.before !== undefined) {
          const before = m.before
          const older = async () => {
            const [page] = await Promise.all([olderPage(sessionId, last => historyRead($, sessionId, last), before), taskBoard($, sessionId).catch(() => [])])
            if (page) sendOlder(deviceId, sessionId, before, { ...page, rows: await withFilesSent($, page.rows) }, state.summary())
          }
          readApart(() => (state.hold ? state.hold(older) : older()))
          return
        }
        // "Load earlier" asks for a longer page; the phone swaps it in whole. A phone back
        // after time away asks too, mid-turn: the block streaming now follows the page.
        const last = Math.min(HISTORY_MOST, Math.max(HISTORY_FIRST, m.last ?? HISTORY_FIRST))
        // A phone found its thread out of step with the computer's revision: counted for /afar doctor.
        if (m.reason === 'resync') void noteResync($).catch(() => {})
        const page = async () => {
          // The revision before the read: the page holds at least this, and what was sent since follows it.
          const rev = state.rev?.()
          const [{ rows, hasMore }] = await Promise.all([historyPage($, sessionId, last), taskBoard($, sessionId).catch(() => [])])
          if (state.ended()) return
          // The row an older page may be asked from, once the phone holds these rows.
          const olderFrom = hasMore ? newestOlderFrom(rows) : undefined
          rememberDepth(sessionId, olderFrom, last)
          state.send({ v: 1, type: 'history.start', sessionId, ...(hasMore && { hasMore }), ...(rev !== undefined && { rev }),
            ...(olderFrom && { olderFrom }) }, deviceId)
          // Each turn that wrote the task list carries its card after its rows; a change made meanwhile was sent live.
          for (const message of withTaskCards(sessionId, rows)) state.send(message, deviceId)
          // The start of a block still streaming went out before the page cleared the thread; its rest follows the page.
          const paged = new Set(rows.flatMap(row => (row.type === 'turn.delta' ? [row.rowId] : [])))
          for (const sent of state.streamed?.() ?? []) if (!paged.has(sent.rowId)) state.send(sent, deviceId)
          // The session's agents, and the rows of those still working in the background, which the transcript
          // shows as answered: a row the page does not hold is left out, so none lands at the thread's end.
          const shown = new Set(rows.flatMap(row => (row.type === 'step.update' ? [row.stepId] : [])))
          for (const row of launchedRows(sessionId)) if (shown.has(row.stepId)) state.send(row, deviceId)
          state.send(agentsUpdate(sessionId), deviceId)
          // What went to every phone while the page was read, which it may not hold: given again, as each row is kept by its id.
          for (const sent of state.sentDuringPage?.() ?? []) state.send(sent, deviceId)
          const now = state.rev?.()
          state.send({ v: 1, type: 'session.update', session: { ...state.summary(), ...(now !== undefined && { rev: now }) } }, deviceId)
        }
        readApart(() => (state.hold ? state.hold(page) : page()))
        return
      }
      case 'decision.answer':
        state.answer(m, deviceId)
        return
      case 'commands.get': {
        const commands = await state.controls.commands().catch(() => [])
        if (!state.ended()) state.send({ v: 1, type: 'commands.list', sessionId, commands }, deviceId)
        return
      }
      case 'command.run': {
        // The engine queues it until idle. Component commands can finish before their transcript hooks run.
        const commandRowId = 'cmd:' + (m.promptId ?? crypto.randomUUID())
        const own = ownCommandRuns(sessionId, m.name, m.args, isComponentCommand(m.name.toLowerCase()) ? commandRowId : undefined)
        const fail = () => {
          own.done()
          failed(deviceId, m, 'refused')
        }
        void state.controls.run(m.name, m.args).then(answer => {
          if (!answer) return fail()
          const printedText = answer.text?.trim() ? answer.text : undefined
          const rowId = printed(m, printedText ?? own.command.outputs.join('\n\n'), answer.isComponent || own.command.isSeen,
            answer.isComponent ? commandRowId : undefined)
          if (!answer.isComponent || own.command.outputWritten || !rowId) return own.done()
          own.afterResult(text => {
            if (!printedText) commandOutput(rowId, text, true)
          })
        }).catch(fail)
        return
      }
      case 'config.get':
        await settings(deviceId)
        return
      case 'config.set': {
        // Hide from phones (ux.md, session sheet): as `/afar hide`, after this loop, since it ends the session's mirror.
        if (m.key === 'hidden') {
          const phone = (await identity.devices().catch(() => [])).find(d => d.deviceId === deviceId)
          if (m.value === true && state.hide) void state.hide(phoneName(phone?.label)).catch(() => {})
          return
        }
        const change = await state.controls.set(m.key, m.value, state.mode()).catch(() => false as const)
        // A new model may think at another level, which no read says: none shows until its next step does.
        if (m.key === 'model' && change === true) state.modelChanged?.()
        // The current rows at once, so a refused change goes back on the phone.
        await settings(deviceId)
        // A built-in waits in the engine's queue until the session is idle: it runs apart from this
        // loop, so a stop or a decision's answer sent meanwhile is not held until the turn ends.
        if (typeof change === 'object') {
          const running = change.run().catch(() => undefined)
          const answered = (done: Applied | undefined) => done && applied(deviceId, done)
          if (change.isApart) void running.then(answered).catch(() => {})
          else changes = changes.then(() => running).then(answered).catch(() => {})
        }
        return
      }
      case 'step.get':
        readApart(async () => {
          // An empty reply tells the phone there is nothing more to show. A subagent's block opens the same way.
          const block = m.agentId ? await findBlockDetail($, sessionId, m.agentId, m.stepId).catch(() => undefined) : undefined
          const detail = block ?? await findStepDetail($, sessionId, m.stepId, m.agentId).catch(() => undefined)
          if (!state.ended()) state.send({ v: 1, type: 'step.detail', sessionId, stepId: m.stepId, ...detail }, deviceId)
        })
        return
      case 'agent.get': {
        // One this process watches, as it holds it; any other from its own transcript, read when asked.
        const agent = agentOf(sessionId, m.agentId)
        readApart(async () => {
          const answer = agent ? agentAnswer(agent, m.since, m.isFull)
            : await Promise.all([agentRows($, m.agentId), agentApi($, m.agentId).catch(() => undefined)])
              .then(([rows, api]) => (rows.length ? answerFromRows(m.agentId, rows, m.isFull, api) : undefined), () => undefined)
          if (!state.ended()) {
            state.send({ v: 1, type: 'agent.detail', sessionId, ...(answer ?? { agentId: m.agentId, rev: 0, status: 'unknown', steps: [] }) },
              deviceId)
          }
        })
        return
      }
      case 'background.get':
        readApart(async () => {
          const output = await backgroundOutput($, sessionId, m.taskId)
          if (!state.ended()) state.send({ v: 1, type: 'background.output', sessionId, taskId: m.taskId, ...output }, deviceId)
        })
        return
      case 'background.stop':
        // Apart: TaskStop may wait on the engine; a turn's stop or a decision's answer meanwhile is not held up.
        void stopBackground($, sessionId, m.taskId).then(answer => {
          if (state.ended()) return
          state.send({ v: 1, type: 'background.stopped', sessionId, taskId: m.taskId, ...answer }, deviceId)
          if (answer.result === 'stopped') state.backgroundChanged?.()
        }).catch(() => {})
        return
      case 'media.get':
        readApart(async () => {
          // A screenshot the browser saved for this session, else an image of the transcript,
          // looked up as far back as history reads, so any image a page showed can still be opened.
          const replies = await shotReply($, sessionId, m.mediaId).catch(() => undefined) ?? await transcriptImage(m.mediaId)
          if (!state.ended()) for (const reply of replies) state.send(reply, deviceId)
        })
        return
      case 'files.get':
        // Not awaited: a search through a large folder must not hold up a stop or a decision's answer.
        void filesList($, m).then(list => { if (!state.ended()) state.send(list, deviceId) }).catch(() => {})
        return
      case 'file.get': {
        const now = sending.get(deviceId) ?? 0
        if (now >= SENDING_MOST) {
          state.send({ v: 1, type: 'file.refused', sessionId, fileId: m.fileId, reason: 'busy' }, deviceId)
          return
        }
        sending.set(deviceId, now + 1)
        void sendFile($, m, reply => { if (!state.ended()) state.send(reply, deviceId) }, mayGo).then(async sent => {
          if (!sent) return
          const phone = (await identity.devices().catch(() => [])).find(d => d.deviceId === deviceId)
          reads.read(deviceId, phoneName(phone?.label), m.path)
        }).catch(() => {}).finally(() => sending.set(deviceId, (sending.get(deviceId) ?? 1) - 1))
        return
      }
    }
  }
  async function readMail(decisionsOnly = false, reader = local) {
    for (let count = 0; count < 32; count++) {
      const claimed = await reader.claim(sessionId, owner, decisionsOnly)
      if (!claimed) break
      const { entry, trusted, ours } = claimed
      if (!trusted) continue
      if (entry.exitToken) {
        if (ours && entry.until > Date.now() && !state.ended()) {
          await takeTerminalExit($, sessionId, owner, entry.exitToken, () => !state.ended() && state.summary().status === 'idle')
        }
        continue
      }
      if (!ours || state.ended() || entry.until <= Date.now()) failed(entry.deviceId, entry.message, 'session-gone')
      else await act(entry.deviceId, entry.message).catch(() => failed(entry.deviceId, entry.message, 'refused'))
    }
  }

  /** A closed conversation's history page, or an image on it, as its live session would send them. */
  async function readClosed(deviceId: string, m: Extract<Action, { type: 'history.get' | 'media.get' }>) {
    if (m.type === 'media.get') {
      const replies = await closedImage($, m.sessionId, m.mediaId, HISTORY_MOST)
      if (!state.ended()) for (const reply of replies ?? []) state.send(reply, deviceId)
      return
    }
    if (m.before !== undefined) {
      const page = await olderPage(m.sessionId, last => closedHistory($, m.sessionId, last), m.before)
      const summary = page && await closedSummary($, m.sessionId)
      if (page && summary) sendOlder(deviceId, m.sessionId, m.before, page, summary)
      return
    }
    const last = Math.min(HISTORY_MOST, Math.max(HISTORY_FIRST, m.last ?? HISTORY_FIRST))
    const page = await closedHistory($, m.sessionId, last)
    const summary = page && await closedSummary($, m.sessionId)
    if (!page || !summary || state.ended()) return
    const olderFrom = page.hasMore ? newestOlderFrom(page.rows) : undefined
    rememberDepth(m.sessionId, olderFrom, last)
    state.send({ v: 1, type: 'history.start', sessionId: m.sessionId, ...(page.hasMore && { hasMore: true }), ...(olderFrom && { olderFrom }) }, deviceId)
    for (const row of page.rows) state.send(row, deviceId)
    // Ended as a live session's page is, so a phone stops holding the rows it showed before.
    state.send({ v: 1, type: 'session.update', session: summary }, deviceId)
  }

  /**
   * An older page, to go above the row `before` on the asking phone: its rows (each turn that wrote the task list
   * with its card), then the session's summary, which ends it as it ends any page.
   */
  function sendOlder(deviceId: string, id: string, before: string, page: OlderPage, summary: Summary) {
    if (state.ended()) return
    state.send({ v: 1, type: 'history.start', sessionId: id, before, ...(page.hasMore && { hasMore: true }),
      ...(page.olderFrom && { olderFrom: page.olderFrom }) }, deviceId)
    for (const message of withTaskCards(id, page.rows)) state.send(message, deviceId)
    state.send({ v: 1, type: 'session.update', session: summary }, deviceId)
  }

  async function profilesList() {
    const [roots, environments] = await Promise.all([accountRoots($), startChoices($).catch(() => [])])
    // A new session from the phone may start under any of them (launch/index.ts), in any environment listed.
    const profiles = roots ? await listProfiles($, roots) : []
    return { ...accountsList(profiles, await preferredAccount($, profiles)), canStart: true, environments }
  }
  /** A start the hub handed on (launch/delegate.ts) is being taken by this process. */
  let isServing = false

  /** Phones whose last ping's extras are still being read: a ping meanwhile adds no second read to a busy engine. */
  const extrasFor = new Set<string>()
  /** What a ping's answer adds after the list: the push key, the plan meter, the accounts and the relay's load. */
  async function pingExtras(deviceId: string) {
    const [key, usage, latest] = await Promise.all([vapidKey($), state.controls.usage(), latestPlan($).catch(() => undefined)])
    if (state.ended()) return
    state.send({ v: 1, type: 'push.key', publicKey: key.publicKey }, deviceId)
    // The plan windows for the home screen's meter: the newest any terminal kept at a turn's
    // end, else this one's own. Free to read; none off a subscription.
    const limits = latest?.length ? latest : usage?.limits
    if (limits?.length) state.send({ v: 1, type: 'plan.usage', limits }, deviceId)
    // With more than one profile, the phone groups sessions by account and offers to continue on another.
    const accounts = await profilesList().catch(() => undefined)
    // Or with more than one environment, so the new-session screen offers the choice.
    if (accounts && (accounts.accounts.length > 1 || accounts.environments.length > 1) && !state.ended()) state.send(accounts, deviceId)
    // A busy or full relay, for the phone's banner: it may have opened after the change was sent.
    const load = await state.relayLoad?.().catch(() => undefined)
    if (load && !state.ended()) state.send(load, deviceId)
  }

  async function receive(deviceId: string, m: Message, pairing: string) {
    if (state.ended()) return false as const
    // Checked before its ping counts as use: a phone lost for weeks must not look fresh again.
    try { if (await state.expireIfIdle(deviceId, pairing)) return } catch { return false as const }
    if (m.type === 'ping') {
      try {
        // One step, not two: on a busy session every engine call waits for its main thread, and the phone's
        // pull to refresh waits for this list.
        // A newer Afar for the list's offer, as the daily look left it (update/index.ts): a store read, no request here.
        const [, , sessions] = await Promise.all([book.ping(), recordPing($, deviceId, pairing), book.list(), knownOffer($).catch(() => undefined)])
        state.ping()
        const list = listKey(sessions)
        if (answered.get(deviceId) !== list) state.send(sessionList(sessions), deviceId)
        answered.delete(deviceId)
        // After the list, which drops a card whose session does not read waiting: this session's open ones, once each.
        state.offerDecisions?.(deviceId, true)
        // The rest of the answer reads the engine and the profiles' settings: apart from the mail, so the next ping
        // is read, and answered, while a busy session's main thread still owes these reads.
        if (!extrasFor.has(deviceId)) {
          extrasFor.add(deviceId)
          void pingExtras(deviceId).catch(() => {}).finally(() => extrasFor.delete(deviceId))
        }
      } catch { return false as const }
    } else if (m.type === 'push.subscribe') {
      try { await subscribe($, deviceId, pairing, m) } catch { return false as const }
    } else if (m.type === 'push.unsubscribe') {
      try { await unsubscribe($, deviceId, pairing) } catch { return false as const }
    } else if (m.type === 'projects.get') {
      // Not awaited: reading the computer's folders must not hold up the rest of the mail, a ping or a decision's answer.
      void projectsList($).catch(() => ({ v: 1 as const, type: 'projects.list' as const, projects: [] }))
        .then(list => { if (!state.ended()) state.send(list, deviceId) })
    } else if (m.type === 'folders.get') {
      state.send(await foldersList($, m).catch(() => unreadable(m)), deviceId)
    } else if (m.type === 'session.new') {
      // Answered once, whatever happened: a retry could open a second window. A copy of an ask
      // still being opened gets no answer here: the first copy's goes. Not awaited: starting
      // Claude Code takes seconds, which must not hold up the rest of the mail or the phone's
      // pings, nor stall the direct link until the phone gives it up as stuck.
      void openSession($, m).catch(() => ({ reason: 'failed' as const }))
        .then(opened => { if (opened && !state.ended()) state.send(openAnswer(m.requestId, opened), deviceId) })
    } else if (m.type === 'conversations.get') {
      // Not awaited: reading many transcripts must not hold up the rest of the mail, a decision's answer among it.
      // Without the ones Afar archived in Claude Desktop, which keeps their transcripts (manage/archived.ts).
      const send = (list: Extract<Message, { type: 'conversations.list' }>, gone: Record<string, string> = {}) => {
        if (!state.ended()) state.send({ ...list, conversations: list.conversations.filter(c => !(c.sessionId in gone)) }, deviceId)
      }
      void keptArchived($).then(gone => answerConversations($, m, list => send(list, gone))).catch(() => send(noConversations(m)))
    } else if (m.type === 'session.resume') {
      // Answered once, whatever happened: a retry could open a second window. Not awaited: a session woken in
      // Desktop or handed to another session takes up to a minute, which must not hold up the rest of the mail.
      void resumeSession($, m).catch(() => ({ reason: 'failed' as const })).then(opened => {
        if (state.ended()) return
        // Open already: the prompt that was to start it goes to it as a message, as one sent in its thread would.
        const prompt = 'isOpen' in opened ? firstPrompt(m.prompt) : undefined
        state.send(openAnswer(m.requestId, opened, !!prompt), deviceId)
        if (prompt) {
          void receive(deviceId, { v: 1, type: 'prompt.send', sessionId: m.sessionId, promptId: m.requestId, text: prompt.trim() }, pairing)
            .catch(() => {})
        }
      })
    } else if (m.type === 'archived.get') {
      // Not awaited: Desktop's list of sessions is asked twice, which must not hold up the rest of the mail.
      const reply = replyTo(deviceId)
      void archivedList($, m.requestId, restored => reply(restored, true)).catch(() => ({ v: 1 as const, type: 'archived.list' as const, requestId: m.requestId,
        sessions: [], reason: 'failed' })).then(list => { if (!state.ended()) state.send(list, deviceId) })
    } else if (m.type === 'accounts.get') {
      state.send(await profilesList().catch(() => ({ v: 1 as const, type: 'accounts.list' as const, accounts: [] })), deviceId)
    } else if (m.type === 'session.handoff') {
      // Answered once, whatever happened: a retry could copy or open twice.
      state.send(await continueOn($, m).catch(() => ({ v: 1 as const, type: 'session.refused' as const, requestId: m.requestId,
        reason: 'failed' })), deviceId)
    } else if (m.type === 'afar.update') {
      // Confirmed on the phone, answered to it alone: `updating`, then how it went. Not awaited: Claude Code's CLI
      // takes a while, which must not hold up the rest of the mail.
      const asker = (await identity.devices().catch(() => [])).find(d => d.deviceId === deviceId)
      void updateFromPhone($, m.requestId, phoneName(asker?.label), answer => { if (!state.ended()) state.send(answer, deviceId) })
        .catch(() => {})
    } else if (m.type === 'devices.get') {
      if (state.revokePhone) state.send(phonesList(await identity.devices()), deviceId)
    } else if (m.type === 'device.revoke') {
      // Any phone paired here may remove another (a lost phone, architecture.md), but only one this computer paired:
      // the computer looks it up in its own list and removes it as its Revoke does, telling the person here.
      const devices = await identity.devices()
      const removed = devices.find(d => d.deviceId === m.deviceId)
      if (!state.revokePhone) return
      // An offline phone's final request belongs only to the pairing that sealed it.
      if (m.deviceId === deviceId && removed?.ticketId !== pairing) return
      if (removed) {
        await state.revokePhone(removed.deviceId)
        const asker = devices.find(d => d.deviceId === deviceId)
        await noteOnComputer($, `${removed.label} removed on ${phoneName(asker?.label)}`)
      }
      if (removed?.deviceId !== deviceId) state.send(phonesList(await identity.devices()), deviceId)
    } else if (m.type === 'media.chunk') {
      // Whichever process holds the inbox keeps the part; a part that cannot be kept is
      // dropped, and the prompt naming its photo is refused as not arrived.
      await receivePart($, m).catch(() => {})
    } else if (m.type === 'file.chunk') {
      // A file's part, kept as a photo's is; the prompt naming the file saves it in its session's folder.
      await receiveFilePart($, m).catch(() => {})
    } else if (isAction(m)) {
      const members = await book.read().catch(() => undefined)
      if (!members) return false as const
      const receiver = members.find(row => row.summary.sessionId === m.sessionId)
      // A conversation no session has open is read from its transcript, without holding up the rest of the mail.
      if (!receiver && (m.type === 'history.get' || m.type === 'media.get')) void readClosed(deviceId, m).catch(() => {})
      // One no live session has open, an ended one kept in the list too, is changed here, from its files.
      else if (m.type === 'session.change' && (!receiver || receiver.summary.status === 'ended')) {
        void changeClosed($, m, replyTo(deviceId)).catch(() => replyTo(deviceId)({ v: 1, type: 'session.changed', sessionId: m.sessionId,
          action: m.action, result: 'refused', requestId: m.requestId, reason: 'failed' }))
      }
      else if (!receiver || m.sessionId.startsWith('session_')) failed(deviceId, m, 'session-gone')
      // An idle registry row starts the request. Only the owner can confirm a live terminal exit or archive itself in Desktop.
      else if (m.type === 'session.change' && (m.action === 'delete' || m.action === 'archive') && receiver.summary.status === 'idle') {
        const open = { surface: receiver.summary.surface, ...(receiver.owner === owner ? { ownStatus: () => state.summary().status } :
          { exitOwner: { id: receiver.owner, notify: (token: string) => local.append(receiver.owner, deviceId, pairing, m, token) } }) }
        void deleteOpen($, m, open, replyTo(deviceId))
          .catch(() => failed(deviceId, m, 'refused'))
      }
      else if (receiver.owner === owner && m.type !== 'decision.answer') await act(deviceId, m)
      else {
        const appended = await local.append(receiver.owner, deviceId, pairing, m).catch(() => false)
        if (!appended) failed(deviceId, m, 'refused')
      }
    }
  }

  /**
   * A ping's answer at once, with no engine call: the session list as this
   * process last read it (each tick does), before the ping is claimed and
   * handled. The phone's pull to refresh ends on it.
   */
  function answerPing(deviceId: string) {
    const sessions = book.known()
    if (!sessions || state.ended()) return
    answered.set(deviceId, listKey(sessions))
    state.send(sessionList(sessions), deviceId)
  }

  return {
    receive, readMail, answerPing,
    /** Whether mail another session handed this one waits (MAIL_WATCH_MS): one store read, nothing claimed. */
    hasMail: () => local.waiting(sessionId, owner),
    /** The turn ended: what phones held for it goes now, in order, each a turn of its own. */
    idle() {
      for (const prompt of held.drain()) prompt.submit(false)
    },
    async expire() {
      await local.expire(async e => { if (!e.exitToken) failed(e.deviceId, e.message, 'session-gone') })
    },
    /**
     * Takes a new session another kind of hub handed on for this kind (launch/delegate.ts), not awaited by the
     * tick: a start takes seconds.
     */
    serveStarts() {
      if (isServing || state.ended()) return
      isServing = true
      void (async () => {
        const route = await hostKind($)
        await serveDelegated($, route, owner, m => (m.type === 'session.new' ? startHere($, m, route) : resumeSession($, m)))
      })().catch(() => {}).finally(() => { isServing = false })
    },
  }
}

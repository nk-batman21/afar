import type { EngineInterface, On } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import type { Identity } from '../src/contracts/identity'
import { answerApp } from '../src/mirror/app-asks'
import { DIALOG_WAIT_MS, engineWaits, PERMISSION_WAIT_MS, STOP_HERE, WAIT_MS, waitText, type Shown } from '../src/mirror/engine-waits'
import { openCall } from '../src/mirror/open-call'
import { PHONE_DECLINED } from '../src/mirror/approvals'
import { installMirror } from '../src/mirror/index'
import { registry } from '../src/mirror/registry'
import { installStream, type StreamContext } from '../src/mirror/stream'
import { APP_TOOL, appAsk, ASKS_AFTER_MS, AWAY, SILENT_AFTER_MS } from '../src/views/app-asks'
import { fakeComputer } from './accounts-fakes'
import { localStore } from './mirror-store'
import { deferred, mirrored, settle } from './mirrored-session'

// A session must never sit on a question only the computer shows. On
// 2026-12-12 Claude asked Claude Desktop for File Explorer (computer use) and
// the phone read "Working" for the four and a half minutes until somebody was
// back at the computer.

const FILES = { tool: 'mcp__computer-use__request_access', apps: ['File Explorer'], reason: 'Bring the window back' }

/** A clock the test moves by hand. */
function handClock() {
  let now = 0
  const timers = new Set<{ at: number; run: () => void }>()
  return {
    after(ms: number, run: () => void) {
      const timer = { at: now + ms, run }
      timers.add(timer)
      return { cancel() { timers.delete(timer) } }
    },
    async pass(ms: number) {
      const end = now + ms
      for (;;) {
        await settle()
        const due = [...timers].filter(t => t.at <= end).sort((a, b) => a.at - b.at)[0]
        if (!due) break
        timers.delete(due)
        now = due.at
        due.run()
      }
      now = end
      await settle()
    },
    armed: () => timers.size,
  }
}

/** A call to one of the app's tools beside a mirrored session, as the tool.call hook runs it; the test settles its result. */
function calling(f: ReturnType<typeof mirrored>, e: { tool: string } & Record<string, unknown>) {
  const clock = handClock()
  const tool = deferred<unknown>()
  const { signal } = new AbortController()
  const answer = answerApp(clock.after, appAsk(e.tool, e)!, () => tool.promise, () => ({ refusal: f.session.appRefusal,
    isWaiting: f.session.isWaiting, ask: (asked, ended) => f.session.appQuestion(f.dialog, asked, ended, signal) }), signal)
  return { clock, tool, answer }
}

test("a computer-use question reaches the phones: Needs you, what is asked and why, and no Yes the app alone can give", async () => {
  const f = mirrored()
  const call = calling(f, FILES)
  await call.clock.pass(ASKS_AFTER_MS)
  expect(await f.row()).toEqual([['waiting', true]])
  const [card] = f.cards
  expect([card?.kind, card?.tool, card?.choices.map(choice => choice.choiceId)]).toEqual(['tool', 'File Explorer', ['deny', 'skip']])
  expect(card?.text).toContain('Claude asks to control File Explorer\nReason: Bring the window back')
  expect(card?.text).toContain('only there can it be allowed')
  // Allowed at the computer: the app's own result goes back untouched, and every phone's card goes.
  call.tool.resolve({ result: 'granted' })
  expect(await call.answer).toEqual({ result: 'granted' })
  expect(await f.row()).toEqual([['working', false]])
  expect(f.sent).toEqual([{ type: 'decision.request' }, { type: 'decision.resolved', answeredBy: 'computer' }])
})

test("a phone's No ends the call the app still holds, and Claude reads what the person said", async () => {
  for (const [text, said] of [['use the terminal', 'said: use the terminal'], [undefined, 'go on another way']] as const) {
    const f = mirrored()
    const call = calling(f, FILES)
    await call.clock.pass(ASKS_AFTER_MS)
    f.phoneAnswers('iphone', '', 'deny', text)
    const answer = await call.answer as { deny?: string }
    expect(answer.deny).toContain(said)
    expect(await f.row()).toEqual([['working', false]])
  }
})

test("a person away says so once: later questions only the computer can allow hold nothing up, until their next message", async () => {
  const f = mirrored()
  const first = calling(f, FILES)
  await first.clock.pass(ASKS_AFTER_MS)
  f.phoneAnswers('iphone', '', 'skip')
  expect(await first.answer).toEqual({ deny: AWAY })
  // Refused with no card and no notification, once it is clear the app does ask.
  const again = calling(f, { ...FILES, apps: ['Notepad'] })
  await again.clock.pass(ASKS_AFTER_MS)
  expect(await again.answer).toEqual({ deny: AWAY })
  // What the app allowed before still goes through, and an offered session is still the person's to answer.
  const allowed = calling(f, FILES)
  await allowed.clock.pass(ASKS_AFTER_MS - 1)
  allowed.tool.resolve({ result: 'granted before' })
  expect(await allowed.answer).toEqual({ result: 'granted before' })
  expect(f.session.appRefusal(appAsk('mcp__ccd_session__start_session', { initiation: 'offer', title: 'x' })!)).toBe(undefined)
  expect(f.cards).toHaveLength(1)
  f.session.personSpoke()
  const asked = calling(f, FILES)
  await asked.clock.pass(ASKS_AFTER_MS)
  expect(f.cards).toHaveLength(2)
  asked.tool.resolve({ result: 'granted' })
  expect(await asked.answer).toEqual({ result: 'granted' })
})

test("only the person's own message ends that: not a finished task's notice, nor another plugin's prompt", async () => {
  const hooks = new Map<string, unknown>()
  let spoke = 0
  const context = { sessionId: 'spoke', personSpoke() { spoke++ }, setStatus() {}, setTurn() {},
    link: { now() {}, paced() {}, endBlock() {}, endTurn() {}, present: () => true } } as unknown as StreamContext
  installStream(((name: string, hook: unknown) => hooks.set(name, hook)) as unknown as On, () => context)
  const submit = hooks.get('prompt.submit') as (host: object, e: object, next: () => Promise<object>) => Promise<object>
  for (const [origin, count] of [[{ kind: 'task-notification' }, 0], [{ kind: 'plugin', name: 'other' }, 0],
    [{ kind: 'plugin', name: 'afar' }, 1], [{ kind: 'composer' }, 2],
    // What the person types in Claude Desktop.
    [{ kind: 'sdk' }, 3]] as const) {
    await submit({}, { text: 'go on', origin }, async () => ({ text: 'go on' }))
    expect(spoke).toBe(count)
  }
})

test("a phone can not allow it: a choice the card never offered is no answer", async () => {
  const f = mirrored()
  const call = calling(f, FILES)
  await call.clock.pass(ASKS_AFTER_MS)
  f.phoneAnswers('iphone', '', 'once')
  expect(await f.row()).toEqual([['waiting', true]])
  call.tool.resolve({ result: 'denied there' })
  expect(await call.answer).toEqual({ result: 'denied there' })
})

test('a question the app answers by itself (an app already allowed), and a tool that never asks, show phones nothing', async () => {
  const f = mirrored()
  const call = calling(f, FILES)
  await call.clock.pass(ASKS_AFTER_MS - 1)
  call.tool.resolve({ result: 'granted before' })
  expect(await call.answer).toEqual({ result: 'granted before' })
  await call.clock.pass(SILENT_AFTER_MS)
  expect([f.sent, call.clock.armed()]).toEqual([[], 0])
  for (const tool of ['Bash', 'mcp__ccd_turn__update_plan', 'mcp__docs__request_access', 'mcp__afar__browser_open']) {
    expect(appAsk(tool, {})).toBe(undefined)
  }
  expect(APP_TOOL.exec('mcp__ccd_session_mgmt__delete_session')?.slice(1)).toEqual(['ccd_session_mgmt', 'delete_session'])
})

test("a call of the app's that stays silent is shown as likely waiting there, one question at a time", async () => {
  const f = mirrored()
  const first = calling(f, FILES)
  const queued = calling(f, { tool: 'mcp__computer-use__left_click', coordinate: [1, 2] })
  await first.clock.pass(ASKS_AFTER_MS)
  // Queued behind the question on the phones already, so it adds none of its own.
  await queued.clock.pass(SILENT_AFTER_MS)
  expect(f.cards).toHaveLength(1)
  first.tool.resolve({ result: 'granted' })
  await first.answer
  await queued.clock.pass(SILENT_AFTER_MS)
  expect(f.cards.map(card => card.tool)).toEqual(['File Explorer', 'left click'])
  expect(f.cards[1]?.text).toContain('may be asking something')
  queued.tool.reject(new Error('interrupted'))
  expect(await queued.answer.then(() => 'answered', () => 'failed')).toBe('failed')
  expect(await f.row()).toEqual([['working', false]])
})

test("an offered session is answered from the phone with the app's own second button", async () => {
  const f = mirrored()
  const call = calling(f, { tool: 'mcp__ccd_session__start_session', initiation: 'offer', title: 'Review the cart' })
  await call.clock.pass(ASKS_AFTER_MS)
  expect([f.cards[0]?.text.split('\n')[0], f.cards[0]?.choices.map(choice => choice.label)]).toEqual([
    'Start "Review the cart" in a new session, or do it here?', ['Do it here', 'No, and tell Claude what to do differently']])
  f.phoneAnswers('pixel', '', 'here')
  expect((await call.answer as { deny?: string }).deny).toContain('do it here')
  // One it starts at once asks nothing.
  expect(appAsk('mcp__ccd_session__start_session', { initiation: 'user_asked', title: 'x' })?.afterMs).toBe(SILENT_AFTER_MS)
})

test("what Claude Code waits on with no card of its own gets one; a card already up, or an answer in time, gets none", async () => {
  const clock = handClock()
  const shown: Shown[] = []
  const over: string[] = []
  let isCovered = false
  const waits = engineWaits(clock.after, () => isCovered, (what, ended) => { shown.push(what); void ended.then(() => over.push(what.text)) })
  waits.heard({ status: 'waiting', waitingFor: 'permission prompt' })
  isCovered = true
  await clock.pass(WAIT_MS * 3)
  waits.heard({ status: 'busy' })
  isCovered = false
  waits.heard({ status: 'waiting', waitingFor: 'sandbox request' })
  await clock.pass(WAIT_MS - 1)
  waits.heard({ status: 'busy' })
  await clock.pass(DIALOG_WAIT_MS)
  expect(shown).toEqual([])
  // A tool server's form: its own words, until it is answered at the computer.
  waits.elicited({ server: 'planner', message: 'Which project?', url: 'https://planner.example/pick' })
  waits.heard({ status: 'waiting', waitingFor: 'input needed' })
  await clock.pass(WAIT_MS)
  expect([shown, over]).toEqual([[{ text: 'planner asks: Which project?\nhttps://planner.example/pick', isQuiet: false }], []])
  waits.heard({ status: 'idle' })
  await settle()
  expect(over).toHaveLength(1)
  // A dialog the person opened there waits longer, and notifies nobody.
  waits.heard({ status: 'waiting', waitingFor: 'dialog open' })
  await clock.pass(WAIT_MS)
  expect(shown).toHaveLength(1)
  await clock.pass(DIALOG_WAIT_MS)
  expect(shown.at(-1)).toEqual({ text: waitText('dialog open', undefined), isQuiet: true })
  waits.close()
  expect([clock.armed(), waitText('something new', undefined)]).toEqual([0, 'Claude Code waits for you.'])
})

test("a running mirror puts Claude Code's uncovered wait on the phones, and takes it down when the session goes on", async () => {
  const { $ } = fakeComputer({ version: '2.1.335' })
  const clock = handClock()
  Object.assign($.session, { info: async () => ({ state: { status: 'busy' } }), surface: async () => 'terminal', messages: async () => [] })
  Object.assign($, { store: localStore(), ui: { status() {} }, command: { run: async () => ({}) },
    clock: { every: () => ({ cancel() {} }), after: clock.after } })
  const identity = { devices: async () => [{ deviceId: 'phone', ticketId: 'pair', label: 'Phone' }] } as unknown as Identity
  const hooks = new Map<string, (host: EngineInterface, event: object, next: unknown) => Promise<unknown>>()
  installMirror(((name: string, match: unknown, hook?: unknown) => {
    if (name === 'classic.SessionStart' || name === 'session.*' || name === 'classic.Elicitation') hooks.set(name, (hook ?? match) as never)
  }) as unknown as On, { identity, relayUrl: 'http://127.0.0.1:8787' })
  const told = (state: object) => hooks.get('session.*')!($, state, Object.assign(async (e: object) => e, { event: 'session.state' }))
  await hooks.get('classic.SessionStart')!($, { session_id: await $.session.id(), source: 'startup' }, async () => ({}))
  await hooks.get('classic.Elicitation')!($, { mcp_server_name: 'planner', message: 'Which project?' }, async () => ({}))
  await told({ status: 'waiting', waitingFor: 'input needed' })
  const deciding = async () => { await settle(); return (await registry($).read())[0]?.decisionPending }
  expect(await deciding()).toBe(false)
  await clock.pass(WAIT_MS)
  expect(await deciding()).toBe(true)
  await told({ status: 'busy' })
  expect(await deciding()).toBe(false)
})

test('auto mode judging a call shows no card; a permission still open past that says which call and offers only to stop the turn', async () => {
  const clock = handClock()
  const shown: Shown[] = []
  const waits = engineWaits(clock.after, () => false, what => { shown.push(what) })
  // The slowest verdicts seen took 20 s: Claude Code calls that a permission prompt too, and nobody can answer it.
  waits.heard({ status: 'waiting', waitingFor: 'permission prompt' })
  await clock.pass(20_000)
  waits.heard({ status: 'busy' })
  await clock.pass(PERMISSION_WAIT_MS)
  expect(shown).toEqual([])
  waits.heard({ status: 'waiting', waitingFor: 'permission prompt' })
  await clock.pass(PERMISSION_WAIT_MS)
  expect(shown).toEqual([{ text: waitText('permission prompt', undefined), isQuiet: false, isCall: true }])
  waits.close()

  const use = (id: string, command: string, more: object = {}) => ({ tool_use_id: id, tool: 'Bash', input: { command }, ...more })
  const reads = (messages: object[]) => ({ session: { version: async () => ({ version: '2.1.335' }), messages: async () => messages } }) as unknown as EngineInterface
  const answered = { role: 'assistant', text: '', toolUses: [use('a', 'npm test', { result: {}, text: 'ok' }), use('b', 'npm publish')] }
  expect(await openCall(reads([{ role: 'user', text: 'Ship it', toolUses: [] }, answered]))).toBe('Run npm publish')
  expect(await openCall(reads([]))).toBe(undefined)
})

test("a phone's Cancel on a waiting call stops the turn, and nothing it sends can allow the call", async () => {
  const f = mirrored()
  const asked = { header: 'Claude Code', question: STOP_HERE, options: [], multiSelect: false }
  const answer = f.session.question(f.dialog, asked, deferred().promise, new AbortController().signal, 'show', false, true)
  await settle()
  expect(f.cards[0]?.choices.map(choice => choice.choiceId)).toEqual(['decline'])
  f.phoneAnswers('iphone', 'Yes')
  await settle()
  expect(await f.row()).toEqual([['waiting', true]])
  f.phoneAnswers('iphone', '', 'decline')
  expect(await answer).toBe(PHONE_DECLINED)
  // With no turn running there is nothing to stop.
  await f.session.stopTurn()
})

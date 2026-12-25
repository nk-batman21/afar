import type { EngineInterface } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { serveStopAsk } from '../src/accounts/moves'
import { transcriptFacts } from '../src/accounts/transcripts'
import type { Identity } from '../src/contracts/identity'
import { forgetIndexes } from '../src/launch/transcript-index'
import { namedByProcess } from '../src/launch/running'
import { changeClosed, changeLive, cleanTitle, deleteOpen, isValidChange } from '../src/manage'
import { endTerminal, takeTerminalExit, terminalEnded } from '../src/manage/terminal-exit'
import { archivedIn, archivedList, noteArchived } from '../src/manage/archived'
import { keptArchived } from '../src/manage/kept-archived'
import { matchDesktopEntry } from '../src/manage/desktop-tools'
import { titleRow } from '../src/manage/transcript-files'
import { sessionCommands } from '../src/mirror/commands'
import { phoneControls } from '../src/mirror/controls'
import { registry } from '../src/mirror/registry'
import type { Message } from '../src/vendor/deps.js'
import { DEFAULT, fakeComputer, HOME, NOW } from './accounts-fakes'

// Rename and delete from a device (manage/): a live session changes
// itself, by Claude Code's /rename or Claude Desktop's tool; a closed one is
// changed from its files as Claude Code would, only inside the projects
// folder, and a Claude Desktop one through Desktop, whose confirmation waits
// on the person at the computer.

const S = '11111111-1111-4111-8111-111111111111'
const SHOP = HOME + '/code/shop'
const PROJECT = DEFAULT + '/projects/-home-me-code-shop'
const FILE = PROJECT + '/' + S + '.jsonl'
const SIDECAR = PROJECT + '/' + S
const DESKTOP_ID = 'local_22222222-2222-4222-8222-222222222222'
const OLD = NOW - 60 * 60_000

const asked = (entrypoint = 'cli') => JSON.stringify({ type: 'user', cwd: SHOP, entrypoint, sessionId: S,
  message: { role: 'user', content: 'Fix the cart' } }) + '\n'

type Change = Extract<Message, { type: 'session.change' }>
const change = (action: string, title?: string): Change =>
  ({ v: 1, type: 'session.change', sessionId: S, requestId: 'r1', action, ...(title !== undefined && { title }) })

/** What the asking device heard (`to: 'asker'`) and what every device heard. */
function replies() {
  const sent: { to: 'asker' | 'all'; m: Message }[] = []
  return { sent, reply: (m: Message, toAll?: boolean) => { sent.push({ to: toAll ? 'all' : 'asker', m }) } }
}

/** A computer with one closed conversation and its own folder; `sh -c` appends as the OS would. */
function computer(options: { entrypoint?: string; usedAt?: number; desktop?: boolean; version?: string } = {}) {
  const pc = fakeComputer({
    version: options.version ?? '2.1.335', files: { [HOME + '/.claude.json']: '{}', [FILE]: asked(options.entrypoint),
      [SIDECAR + '/subagents/agent-a.jsonl']: '{}\n', [SIDECAR + '/tool-results/r.txt']: 'out' },
    times: { [FILE]: options.usedAt ?? OLD },
    ...(options.desktop && { env: { CLAUDE_CODE_ENTRYPOINT: 'claude-desktop' } }),
  })
  const run = pc.$.process.run.bind(pc.$.process)
  Object.assign(pc.$.process, { run: async (argv: string[], init?: object) => {
    if (argv[0] === 'sh' && argv[2]?.includes('>> "$2"')) {
      pc.put(argv[5]!, (pc.text(argv[5]!) ?? '') + argv[4]!)
      return { exitCode: 0, stdout: '', stderr: '' }
    }
    return run(argv, init)
  } })
  return pc
}

/** Desktop's tools on this computer, answering as `answer` says; the calls made. */
function withDesktop($: EngineInterface, answer: (tool: string, args: Record<string, unknown>) => { text: string; isError?: boolean } | 'throw') {
  const calls: { tool: string; args: Record<string, unknown> }[] = []
  Object.assign($, { mcp: { call: async (_server: string, tool: string, args: Record<string, unknown>) => {
    calls.push({ tool, args })
    const said = answer(tool, args)
    if (said === 'throw') throw Error('no such server')
    return { content: [{ type: 'text', text: said.text }], ...(said.isError && { isError: true }) }
  } } })
  return calls
}

test('a name is one plain line, not empty and not too long', () => {
  expect(cleanTitle('  Fix\nthe   cart ')).toBe('Fix the cart')
  expect(cleanTitle('   ')).toBe(undefined)
  expect(cleanTitle('x'.repeat(201))).toBe(undefined)
  expect(isValidChange(change('rename', 'ok'))).toBe(true)
  expect(isValidChange(change('rename'))).toBe(false)
  expect(isValidChange(change('archive'))).toBe(true)
  // A restore names Desktop's id, from the Archived list, never Claude Code's.
  expect(isValidChange(change('unarchive'))).toBe(false)
  expect(isValidChange({ ...change('unarchive'), sessionId: DESKTOP_ID })).toBe(true)
  // Pins are the device's own: the computer takes none.
  expect(isValidChange(change('pin'))).toBe(false)
})

test('the row a rename appends names the conversation, the newest one winning, as Claude Code reads it', () => {
  const text = asked() + titleRow(S, 'Cart rounding') + '\n' + titleRow(S, 'Cart rounding v2') + '\n'
  expect(transcriptFacts(text).title).toBe('Cart rounding v2')
  expect(JSON.parse(titleRow(S, 'A'))).toEqual({ type: 'custom-title', customTitle: 'A', sessionId: S })
})

test('a closed terminal conversation is renamed by the row /rename appends, and every device hears the name', async () => {
  const pc = computer()
  const { sent, reply } = replies()
  await changeClosed(pc.$, change('rename', ' Cart rounding '), reply)
  expect(pc.text(FILE)!.endsWith(titleRow(S, 'Cart rounding') + '\n')).toBe(true)
  expect(transcriptFacts(pc.text(FILE)!).title).toBe('Cart rounding')
  expect(sent).toContainEqual({ to: 'asker', m: { v: 1, type: 'session.changed', sessionId: S, action: 'rename', result: 'done',
    requestId: 'r1', title: 'Cart rounding' } })
  expect(sent).toContainEqual({ to: 'all', m: { v: 1, type: 'session.changed', sessionId: S, action: 'rename', result: 'done',
    title: 'Cart rounding' } })
})

test('a closed terminal conversation is deleted with its own folder, its transcript last', async () => {
  const pc = computer()
  const { sent, reply } = replies()
  await changeClosed(pc.$, change('delete'), reply)
  expect(pc.files.has(FILE)).toBe(false)
  expect([...pc.files.keys()].some(p => p.startsWith(SIDECAR))).toBe(false)
  expect(pc.folders.has(SIDECAR)).toBe(false)
  expect(pc.folders.has(PROJECT)).toBe(true)
  const removed = pc.touched.filter(t => t.op === 'remove').map(t => t.path)
  expect(removed.at(-1)).toBe(FILE)
  expect(sent).toContainEqual({ to: 'all', m: { v: 1, type: 'session.changed', sessionId: S, action: 'delete', result: 'done' } })
})

test('the Windows process check runs the system PowerShell executable', async () => {
  const pc = computer()
  let program: string | undefined
  Object.assign(pc.$.env, { get: async () => 'D:\\Windows' })
  Object.assign(pc.$.process, { run: async ([path]: string[]) => {
    program = path
    return { exitCode: 0, stdout: '1' }
  } })
  expect(await namedByProcess(pc.$, S, true)).toBe(true)
  expect(program).toBe('D:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
})

test('a closed-session delete preserves its transcript when the process check fails', async () => {
  const pc = computer()
  const run = pc.$.process.run.bind(pc.$.process)
  Object.assign(pc.$.process, { run: async (argv: string[], init?: object) =>
    argv[0] === 'ps' ? { exitCode: 1, stdout: '', stderr: 'unavailable' } : run(argv, init) })
  const { sent, reply } = replies()
  await changeClosed(pc.$, change('delete'), reply)
  expect(sent[0]?.m).toMatchObject({ result: 'refused' })
  expect(pc.text(FILE)).toBe(asked())
})

test('a conversation written lately with no Afar session on it is not deleted: Claude Code may still run it', async () => {
  const pc = computer({ usedAt: Date.now() - 60_000 })
  const { sent, reply } = replies()
  await changeClosed(pc.$, change('delete'), reply)
  expect(pc.files.has(FILE)).toBe(true)
  expect(sent).toEqual([{ to: 'asker', m: { v: 1, type: 'session.changed', sessionId: S, action: 'delete', result: 'refused',
    requestId: 'r1', reason: 'running' } }])
})

test('a quiet conversation a Claude Code without Afar still runs is not deleted: the person ends it there first', async () => {
  const pc = computer()
  const run = pc.$.process.run.bind(pc.$.process)
  Object.assign(pc.$.process, { run: async (argv: string[], init?: object) =>
    (argv[0] === 'ps' ? { exitCode: 0, stdout: 'claude --session-id ' + S + ' --permission-mode plan\n', stderr: '' } : run(argv, init)) })
  const { sent, reply } = replies()
  await changeClosed(pc.$, change('delete'), reply)
  expect(pc.files.has(FILE)).toBe(true)
  expect(sent).toEqual([{ to: 'asker', m: { v: 1, type: 'session.changed', sessionId: S, action: 'delete', result: 'refused',
    requestId: 'r1', reason: 'end-first' } }])
})

test('nothing is deleted where the session folder holds a link or the transcript leads out of the projects folder', async () => {
  const linked = computer()
  const list = linked.$.fs.list.bind(linked.$.fs)
  Object.assign(linked.$.fs, { list: async (path: string) => path === SIDECAR + '/subagents'
    ? [{ name: 'out', kind: 'other', size: 0, mtimeMs: 0, isLink: true }] : list(path) })
  const first = replies()
  await changeClosed(linked.$, change('delete'), first.reply)
  expect(linked.touched.some(t => t.op === 'remove')).toBe(false)
  expect((first.sent[0]!.m as { reason?: string }).reason).toBe('unsafe')

  const outside = computer()
  const stat = outside.$.fs.stat.bind(outside.$.fs)
  Object.assign(outside.$.fs, { stat: async (path: string, how?: { resolve?: boolean }) => path === FILE && how?.resolve
    ? { ...(await stat(path)), realPath: '/etc/elsewhere.jsonl' } : stat(path, how as { resolve: boolean } | undefined) })
  const second = replies()
  await changeClosed(outside.$, change('delete'), second.reply)
  expect(outside.files.has(FILE)).toBe(true)
  expect((second.sent[0]!.m as { reason?: string }).reason).toBe('unsafe')

  const missing = replies()
  await changeClosed(computer().$, { ...change('delete'), sessionId: '../../etc/passwd' }, missing.reply)
  expect((missing.sent[0]!.m as { reason?: string }).reason).toBe('missing')
})

test('a live session is never deleted from a device', async () => {
  const pc = computer()
  const { sent, reply } = replies()
  await changeLive(pc.$, change('delete'), { isDesktop: false, retitle: () => {} }, reply)
  expect(sent).toEqual([{ to: 'asker', m: { v: 1, type: 'session.changed', sessionId: S, action: 'delete', result: 'refused',
    requestId: 'r1', reason: 'running' } }])
  expect(pc.files.has(FILE)).toBe(true)
})

test('a live terminal session renames itself with Claude Code\'s /rename and shows the name at once', async () => {
  const pc = computer()
  const ran: unknown[] = []
  Object.assign(pc.$, { command: { run: async (call: unknown) => { ran.push(call); return {} } } })
  const titles: string[] = []
  const { sent, reply } = replies()
  await changeLive(pc.$, change('rename', 'Cart rounding'), { isDesktop: false, retitle: t => titles.push(t) }, reply)
  expect(ran).toEqual([{ command: 'rename', args: 'Cart rounding' }])
  expect(titles).toEqual(['Cart rounding'])
  expect(sent.map(s => s.to)).toEqual(['asker', 'all'])
})

test('a live Desktop session renames itself with Desktop\'s tool, and with its tools off is refused, never renamed by /rename', async () => {
  const pc = computer({ desktop: true })
  const calls = withDesktop(pc.$, () => ({ text: 'ok' }))
  const ran: unknown[] = []
  Object.assign(pc.$, { command: { run: async (call: unknown) => { ran.push(call); return {} } } })
  const { reply } = replies()
  await changeLive(pc.$, change('rename', 'Cart rounding'), { isDesktop: true, retitle: () => {} }, reply)
  await pc.$.clock.sleep(0)
  expect(calls).toContainEqual({ tool: 'set_session_title', args: { session_id: 'self', title: 'Cart rounding' } })
  expect(calls.map(c => c.tool)).toEqual(['set_session_title'])

  const off = computer({ desktop: true })
  withDesktop(off.$, () => 'throw')
  Object.assign(off.$, { command: { run: async (call: unknown) => { ran.push(call); return {} } } })
  const second = replies()
  await changeLive(off.$, change('rename', 'Cart rounding'), { isDesktop: true, retitle: () => {} }, second.reply)
  expect(ran).toEqual([])
  expect(second.sent.at(-1)!.m).toEqual({ v: 1, type: 'session.changed', sessionId: S, action: 'rename', result: 'refused',
    requestId: 'r1', reason: 'no-desktop' })
})

/** Desktop's list: one entry per `[id, title, lastActivityAt]`, all in the shop folder. */
// Pretty-printed over many lines, as Claude Desktop answers list_sessions (2026-12).
const listing = (...entries: [string, string, number?][]) => ({ text: JSON.stringify(entries.map(([sessionId, title, at]) =>
  ({ sessionId, title, cwd: SHOP, live: false, ...(at !== undefined && { lastActivityAt: new Date(at).toISOString() }) })), null, 2) })
const OTHER_ID = 'local_33333333-3333-4333-8333-333333333333'

test('a closed Desktop session is found in Desktop\'s list by folder and title and deleted there, the device told it waits on the computer', async () => {
  forgetIndexes()
  const pc = computer({ entrypoint: 'claude-desktop', desktop: true })
  const calls = withDesktop(pc.$, (tool, args) => {
    if (tool === 'list_sessions') return listing([OTHER_ID, 'Other work'], [DESKTOP_ID, 'Fix the cart'])
    if (tool === 'delete_session' && (args.session_ids as string[])[0] === DESKTOP_ID) pc.files.delete(FILE)
    return { text: 'deleted' }
  })
  const { sent, reply } = replies()
  await changeClosed(pc.$, change('delete'), reply)
  expect(calls.map(c => c.tool)).toEqual(['list_sessions', 'delete_session'])
  expect(sent.map(s => (s.m as { result?: string }).result)).toEqual(['waiting', 'done', 'done'])
  // Desktop removed the transcript itself; Afar removed nothing.
  expect(pc.touched.some(t => t.op === 'remove')).toBe(false)
})

test('a closed Desktop session Desktop lists no one match for is refused, its files untouched, for a delete and a rename alike', async () => {
  forgetIndexes()
  const pc = computer({ entrypoint: 'claude-desktop', desktop: true })
  const before = pc.text(FILE)
  const calls = withDesktop(pc.$, tool => (tool === 'list_sessions' ? listing([OTHER_ID, 'Other work']) : { text: 'ok' }))
  for (const asked of [change('delete'), change('rename', 'Cart rounding')]) {
    const { sent, reply } = replies()
    await changeClosed(pc.$, asked, reply)
    expect(sent).toEqual([{ to: 'asker', m: { v: 1, type: 'session.changed', sessionId: S, action: asked.action, result: 'refused',
      requestId: 'r1', reason: 'desktop-unmatched' } }])
  }
  expect(calls.map(c => c.tool)).toEqual(['list_sessions', 'list_sessions'])
  expect(pc.text(FILE)).toBe(before)
  expect(pc.files.has(SIDECAR + '/subagents/agent-a.jsonl')).toBe(true)
  expect(pc.touched.some(t => t.op === 'remove' || t.op === 'write')).toBe(false)
  expect(pc.runs.some(argv => argv[0] === 'sh' && (argv[2] ?? '').includes('>>'))).toBe(false)
})

test('a transcript any of whose rows says Claude Desktop is a Desktop session, the index unread, and with no Desktop here nothing is touched', async () => {
  forgetIndexes()
  const pc = computer()
  // Started in a terminal, resumed in Desktop: only a later row names Desktop.
  pc.put(FILE, asked() + asked('claude-desktop'), OLD)
  for (const asked of [change('delete'), change('rename', 'Cart rounding')]) {
    const { sent, reply } = replies()
    await changeClosed(pc.$, asked, reply)
    expect((sent[0]!.m as { reason?: string }).reason).toBe('no-desktop')
  }
  expect(pc.files.has(FILE)).toBe(true)
  expect(pc.touched.some(t => t.op === 'remove')).toBe(false)
  expect(pc.text(FILE)!.includes('custom-title')).toBe(false)
})

test('two Desktop entries in one folder under one title are told apart by their last activity, else refused', async () => {
  forgetIndexes()
  // The transcript's last row: OLD (its file time, as its rows carry no time here).
  const near = computer({ entrypoint: 'claude-desktop', desktop: true })
  const calls = withDesktop(near.$, tool => (tool === 'list_sessions'
    ? listing([OTHER_ID, 'Fix the cart', OLD - 3 * 60 * 60_000], [DESKTOP_ID, 'Fix the cart', OLD + 20_000]) : { text: 'renamed' }))
  await changeClosed(near.$, change('rename', 'Cart rounding'), replies().reply)
  expect(calls.at(-1)).toEqual({ tool: 'set_session_title', args: { session_id: DESKTOP_ID, title: 'Cart rounding' } })

  const tied = computer({ entrypoint: 'claude-desktop', desktop: true })
  const tiedCalls = withDesktop(tied.$, tool => (tool === 'list_sessions'
    ? listing([OTHER_ID, 'Fix the cart', OLD + 10_000], [DESKTOP_ID, 'Fix the cart', OLD - 10_000]) : { text: 'deleted' }))
  const { sent, reply } = replies()
  await changeClosed(tied.$, change('delete'), reply)
  expect(tiedCalls.map(c => c.tool)).toEqual(['list_sessions'])
  expect((sent[0]!.m as { reason?: string }).reason).toBe('desktop-unmatched')
  expect(tied.files.has(FILE)).toBe(true)
})

test('a closed Desktop session Desktop cannot or will not delete is archived instead, and said so', async () => {
  forgetIndexes()
  const pc = computer({ entrypoint: 'claude-desktop', desktop: true })
  await pc.$.store.set('manage.desktop.' + S, DESKTOP_ID)
  const calls = withDesktop(pc.$, tool => (tool === 'delete_session' ? 'throw' : { text: 'archived' }))
  const { sent, reply } = replies()
  await changeClosed(pc.$, change('delete'), reply)
  expect(calls.map(c => c.tool)).toEqual(['delete_session', 'archive_session'])
  expect(sent.map(s => (s.m as { result?: string }).result)).toEqual(['waiting', 'archived', 'archived'])
  expect(pc.files.has(FILE)).toBe(true)
  // Refused too (no one at the computer to approve Desktop's card, the ask having come from a phone): archived.
  forgetIndexes()
  const away = computer({ entrypoint: 'claude-desktop', desktop: true })
  await away.$.store.set('manage.desktop.' + S, DESKTOP_ID)
  const asked = withDesktop(away.$, tool => (tool === 'delete_session' ? { text: 'The person declined', isError: true } : { text: 'archived' }))
  const second = replies()
  await changeClosed(away.$, change('delete'), second.reply)
  expect(asked).toEqual([
    { tool: 'delete_session', args: { session_ids: [DESKTOP_ID], reason: expect.any(String) } },
    { tool: 'archive_session', args: { session_id: DESKTOP_ID, reason: expect.any(String) } },
  ])
  const changed = { v: 1, type: 'session.changed', sessionId: S, action: 'delete' }
  expect(second.sent).toEqual([
    { to: 'asker', m: { ...changed, requestId: 'r1', result: 'waiting' } },
    { to: 'asker', m: { ...changed, requestId: 'r1', result: 'archived' } },
    { to: 'all', m: { ...changed, result: 'archived' } },
  ])
})

test('a delete still waiting in Desktop gets no archive card, and refusing both cards leaves the transcript in place', async () => {
  for (const pending of [true, false]) {
    forgetIndexes()
    const pc = computer({ entrypoint: 'claude-desktop', desktop: true })
    await pc.$.store.set('manage.desktop.' + S, DESKTOP_ID)
    const calls: string[] = []
    Object.assign(pc.$, { mcp: { call: async (_server: string, tool: string) => {
      calls.push(tool)
      if (pending && tool === 'delete_session') return new Promise(() => {})
      return { content: [{ type: 'text', text: 'Declined' }], isError: true }
    } } })
    const { sent, reply } = replies()
    await changeClosed(pc.$, change('delete'), reply, NOW)
    expect(calls).toEqual(pending ? ['delete_session'] : ['delete_session', 'archive_session'])
    expect(sent).toEqual([
      { to: 'asker', m: { v: 1, type: 'session.changed', sessionId: S, action: 'delete', requestId: 'r1', result: 'waiting' } },
      { to: 'asker', m: { v: 1, type: 'session.changed', sessionId: S, action: 'delete', requestId: 'r1', result: 'refused',
        reason: pending ? 'no-answer' : 'desktop-refused' } },
    ])
    expect(pc.text(FILE)).toBe(asked('claude-desktop'))
  }
})

test('Desktop\'s entry for a session is the one alike in folder and title; its entries do not name Claude Code\'s id', () => {
  const hint = { cwd: SHOP, title: 'Fix the cart', lastAt: OLD, isWindows: false }
  const list = listing([OTHER_ID, 'Other'], [DESKTOP_ID, 'Fix the cart']).text
  expect(matchDesktopEntry(list, hint)).toBe(DESKTOP_ID)
  expect(matchDesktopEntry(list, { ...hint, title: 'Nope' })).toBe(undefined)
  expect(matchDesktopEntry(list, { ...hint, cwd: HOME + '/code/site' })).toBe(undefined)
  expect(matchDesktopEntry(JSON.stringify([{ sessionId: DESKTOP_ID, transcript: S }]), hint)).toBe(undefined)
  expect(matchDesktopEntry(listing([DESKTOP_ID, 'Fix the cart']).text.replace(SHOP, SHOP.toUpperCase()), { ...hint, isWindows: true }))
    .toBe(DESKTOP_ID)
})

test('a Desktop rename still waiting on the person when the wait ends is left to them, never done by /rename around it', async () => {
  const pc = computer({ desktop: true })
  Object.assign(pc.$, { mcp: { call: () => new Promise(() => {}) } })
  // The call's time limit runs out at once; the "waiting" notice's own short sleep too.
  Object.assign(pc.$.clock, { sleep: async () => {} })
  const ran: unknown[] = []
  Object.assign(pc.$, { command: { run: async (call: unknown) => { ran.push(call); return {} } } })
  const { sent, reply } = replies()
  await changeLive(pc.$, change('rename', 'Cart rounding'), { isDesktop: true, retitle: () => {} }, reply)
  expect(ran).toEqual([])
  expect(sent.at(-1)!.m).toEqual({ v: 1, type: 'session.changed', sessionId: S, action: 'rename', result: 'refused',
    requestId: 'r1', reason: 'no-answer' })
})

// Open and idle (Claude Desktop keeps an idle session's process for good): deleted by the hub, deleteOpen.

/** Afar's list holding the session, open and idle in `surface`. */
const openRow = (surface: string) => ({ owner: 'o-other', seen: Date.now(), activity: 0, decisionPending: false,
  summary: { sessionId: S, title: 'Fix the cart', status: 'idle', surface } })

test('the hub rechecks its own live Desktop status before archiving an apparently idle session', async () => {
  for (const nextStatus of ['working', 'waiting', 'idle']) {
    forgetIndexes()
    const pc = computer({ entrypoint: 'claude-desktop', desktop: true })
    const calls = withDesktop(pc.$, () => ({ text: 'archived' }))
    let status = 'idle'
    const summary = () => ({ sessionId: S, title: 'Fix the cart', status, surface: 'desktop' })
    await registry(pc.$).write('hub', summary(), Date.now(), true)
    const read = pc.$.fs.read.bind(pc.$.fs)
    Object.assign(pc.$.fs, { read: (path: string, how?: object) => {
      if (path === FILE) status = nextStatus
      return read(path, how as never)
    } })
    const identity = { devices: async () => [{ deviceId: 'phone', ticketId: 'pair' }] } as unknown as Identity
    let finish!: (m: Message) => void
    const answer = new Promise<Message>(resolve => { finish = resolve })
    const hub = sessionCommands(pc.$, identity, 'hub', {
      summary, turn: () => undefined, ended: () => false, active() {}, ping() {}, answer() {},
      send(m, deviceId) { if (m.type === 'session.changed' && m.result !== 'waiting' && deviceId === 'phone') finish(m) },
      controls: phoneControls(pc.$), mode: () => undefined, setMode() {}, expireIfIdle: async () => false,
    })
    await hub.receive('phone', change('delete'), 'pair')
    expect(await answer).toEqual({ v: 1, type: 'session.changed', sessionId: S, action: 'delete', requestId: 'r1',
      ...(nextStatus === 'idle' ? { result: 'archived' } : { result: 'refused', reason: 'running' }) })
    expect(calls.map(c => c.tool)).toEqual(nextStatus === 'idle' ? ['archive_session'] : [])
    expect(pc.text(FILE)).toBe(asked('claude-desktop'))
  }
})

test('a stale idle row for another Desktop session cannot authorize delete or archive', async () => {
  for (const action of ['delete', 'archive']) {
    forgetIndexes()
    const pc = computer({ entrypoint: 'claude-desktop', desktop: true })
    const calls = withDesktop(pc.$, () => ({ text: 'changed' }))
    await pc.$.store.set('manage.desktop.' + S, DESKTOP_ID)
    await pc.$.store.set('mirror.sessions', [openRow('desktop')])
    const identity = { devices: async () => [{ deviceId: 'phone', ticketId: 'pair' }] } as unknown as Identity
    let finish!: (m: Message) => void
    const answer = new Promise<Message>(resolve => { finish = resolve })
    const hub = sessionCommands(pc.$, identity, 'hub', {
      summary: () => ({ sessionId: 'hub-session', title: 'Hub', status: 'idle' }), turn: () => undefined, ended: () => false,
      active() {}, ping() {}, answer() {}, controls: phoneControls(pc.$), mode: () => undefined, setMode() {},
      expireIfIdle: async () => false,
      send(m, deviceId) { if (m.type === 'session.changed' && m.result !== 'waiting' && deviceId === 'phone') finish(m) },
    })
    await hub.receive('phone', change(action), 'pair')
    expect(await answer).toEqual({ v: 1, type: 'session.changed', sessionId: S, action, requestId: 'r1',
      result: 'refused', reason: 'end-first' })
    expect(calls).toEqual([])
    expect(pc.text(FILE)).toBe(asked('claude-desktop'))
  }
})

test('a missing heartbeat cannot authorize a Desktop delete or archive through the closed-session path', async () => {
  for (const action of ['delete', 'archive']) {
    const pc = computer({ entrypoint: 'claude-desktop', desktop: true })
    await pc.$.store.set('mirror.sessions', [{ ...openRow('desktop'), endedAt: Date.now() }])
    await pc.$.store.set('manage.desktop.' + S, DESKTOP_ID)
    const calls = withDesktop(pc.$, () => ({ text: 'changed' }))
    const { sent, reply } = replies()
    await changeClosed(pc.$, change(action), reply)
    expect(calls).toEqual([])
    expect(sent.map(s => (s.m as { reason?: string }).reason)).toEqual(['end-first'])
  }
})

test('a turn starting during the archive note or Desktop reconnect prevents dispatch', async () => {
  for (const stage of ['note', 'reconnect']) {
    const pc = computer({ entrypoint: 'claude-desktop', desktop: true })
    let status = 'idle'
    const calls: string[] = []
    const set = pc.$.store.set.bind(pc.$.store)
    Object.assign(pc.$.store, { set: async (...args: Parameters<typeof set>) => {
      if (stage === 'note' && args[0] === 'manage.archived') status = 'working'
      return set(...args)
    } })
    Object.assign(pc.$, { mcp: {
      call: async (name: string) => { calls.push(name); throw Error('disconnected') },
      connect: async () => { status = 'working'; return { server: 'connected', isConnected: true } },
    } })
    Object.assign(pc.$.clock, { sleep: () => new Promise(() => {}) })
    const { sent, reply } = replies()
    await deleteOpen(pc.$, change('archive'), { surface: 'desktop', ownStatus: () => status }, reply)
    expect(calls).toEqual(stage === 'note' ? [] : ['ccd_session_mgmt'])
    expect(sent.map(s => (s.m as { reason?: string }).reason)).toEqual(['running'])
    expect(await keptArchived(pc.$)).toEqual({})
  }
})

test('the hub\'s own idle Desktop session archives itself, as Desktop never deletes the session calling it', async () => {
  forgetIndexes()
  const pc = computer({ entrypoint: 'claude-desktop', desktop: true, usedAt: Date.now() - 60_000 })
  const calls = withDesktop(pc.$, () => ({ text: 'archived' }))
  const { sent, reply } = replies()
  await deleteOpen(pc.$, change('delete'), { surface: 'desktop', ownStatus: () => 'idle' }, reply)
  expect(calls).toEqual([{ tool: 'archive_session', args: { session_id: 'self', reason: expect.any(String) } }])
  // Desktop may ask the person first: the device hears it waits there until the answer.
  expect(sent.map(s => (s.m as { result?: string }).result).filter(r => r !== 'waiting')).toEqual(['archived', 'archived'])
  expect(pc.files.has(FILE)).toBe(true)

  const off = computer({ entrypoint: 'claude-desktop', desktop: true })
  withDesktop(off.$, () => 'throw')
  const second = replies()
  await deleteOpen(off.$, change('delete'), { surface: 'desktop', ownStatus: () => 'idle' }, second.reply)
  expect((second.sent.at(-1)!.m as { reason?: string }).reason).toBe('no-desktop')
  expect(off.files.has(FILE)).toBe(true)
})

test('a terminal delete needs its owner to acknowledge this request before its transcript can go', async () => {
  for (const scenario of ['stalled', 'missing-ack', 'ended', 'accepted', 'working', 'replaced']) {
    forgetIndexes()
    const pc = computer()
    await pc.$.store.set('mirror.sessions', [openRow('cli')])
    let queued!: () => void
    const inMailbox = new Promise<void>(resolve => { queued = resolve })
    const write = pc.$.store.set.bind(pc.$.store)
    Object.assign(pc.$.store, { set: async (...args: Parameters<typeof write>) => {
      const done = await write(...args)
      if (args[0] === 'mirror.mail.' + S) queued()
      return done
    } })
    // The mailbox conditionally removes its last message by store version.
    const remove = pc.$.store.delete.bind(pc.$.store)
    Object.assign(pc.$.store, { delete: async (key: string, condition?: { ifVersion: number }) => {
      if (condition && condition.ifVersion !== pc.store.get(key)?.version) return { isDeleted: false }
      await remove(key)
      return { isDeleted: true }
    } })
    const identity = { devices: async () => [{ deviceId: 'phone', ticketId: 'pair' }] } as unknown as Identity
    let finish!: (m: Extract<Message, { type: 'session.changed' }>) => void
    const answer = new Promise<Extract<Message, { type: 'session.changed' }>>(resolve => { finish = resolve })
    let exits = 0, commandWork: Promise<void> | undefined
    Object.assign(pc.$, { command: { run: () => commandWork = (async () => {
      exits++
      if (scenario === 'ended') await terminalEnded(pc.$, S)
      if (scenario === 'ended' || scenario === 'accepted') await registry(pc.$).remove('o-other')
    })() } })
    const instance = (sessionId: string, owner: string) => sessionCommands(pc.$, identity, owner, {
      summary: () => ({ sessionId, title: '', status: scenario === 'working' ? 'working' : 'idle', surface: 'cli' }),
      turn: () => undefined, ended: () => false, active() {}, ping() {}, answer() {},
      send(m, deviceId) { if (m.type === 'session.changed' && m.result !== 'waiting' && deviceId === 'phone') finish(m) },
      controls: phoneControls(pc.$), mode: () => undefined, setMode() {}, expireIfIdle: async () => false,
    })
    const hub = instance('hub-session', 'hub')
    const owner = instance(S, 'o-other')
    let first = true
    Object.assign(pc.$.clock, { sleep: async () => {
      if (!first) return
      first = false
      await inMailbox
      if (scenario === 'missing-ack') await registry(pc.$).remove('o-other')
      if (scenario === 'replaced') await pc.$.store.set('mirror.sessions', [{ ...openRow('cli'), owner: 'replacement' }])
      if (scenario !== 'stalled') await owner.readMail()
      await commandWork
      await registry(pc.$).list()
      if (scenario === 'ended') await new Promise(() => {}) // The normal registry read wakes the hub before the deadline.
    } })
    await hub.receive('phone', change('delete'), 'pair')
    const result = await answer
    expect(result.result).toBe(scenario === 'ended' ? 'done' : scenario === 'accepted' ? 'unknown' : 'refused')
    expect(pc.files.has(FILE)).toBe(scenario !== 'ended')
    // Resume the stalled owner after the phone heard refusal, including its normal old account-move tick.
    await owner.readMail()
    await serveStopAsk(pc.$, S)
    expect(exits).toBe(scenario === 'ended' || scenario === 'accepted' ? 1 : 0)
    expect((await pc.$.store.get('accounts.stopAsks')) ?? []).toEqual([])
    await terminalEnded(pc.$, S)
  }
})

test('the floor store cancels a stalled claim before exit and preserves another request', async () => {
  for (const point of ['before-ack', 'after-ack']) {
    const pc = computer({ version: '2.1.287' })
    const store = pc.$.store
    const get = store.get.bind(store), set = store.set.bind(store)
    let paused!: () => void, resume!: () => void
    const checkpoint = new Promise<void>(resolve => { paused = resolve })
    const resumed = new Promise<void>(resolve => { resume = resolve })
    let exits = 0, serve: Promise<void> | undefined
    Object.assign(pc.$, { command: { run: async () => { exits++ } } })
    // This build has plain store reads and writes only. Pause the owner on either side of persisting its claim.
    const owner = { ...pc.$, store: { ...store, get: (key: string) => get(key), set: async (key: string, value: unknown) => {
      if (point === 'after-ack') await set(key, value)
      paused()
      await resumed
      if (point === 'before-ack') await set(key, value)
    } } } as EngineInterface
    Object.assign(pc.$.clock, { sleep: () => checkpoint })
    await set('manage.exit.unrelated', { owner: 'another-owner', sessionId: 'other', until: Date.now() + 15_000 })
    const outcome = await endTerminal(pc.$, S, { id: 'owner', notify: async token => {
      await takeTerminalExit(owner, S, 'wrong-owner', token, () => true)
      await takeTerminalExit(owner, S, 'owner', 'unrelated', () => true)
      serve = takeTerminalExit(owner, S, 'owner', token, () => true)
      return true
    } })
    expect(outcome).toBe(point === 'before-ack' ? 'refused' : 'unknown')
    resume()
    await serve
    expect(exits).toBe(0)
    expect((await store.keys()).filter(k => k.startsWith('manage.exit.'))).toEqual(['manage.exit.unrelated'])
  }
})

test('a terminal on the floor engine dispatches one exact grant and acknowledges its real session end', async () => {
  const pc = computer({ version: '2.1.287' }), sessionId = 'floor-session'
  const get = pc.$.store.get.bind(pc.$.store), set = pc.$.store.set.bind(pc.$.store)
  Object.assign(pc.$.store, {
    get: async (...args: [string]) => { expect(args.length).toBe(1); return get(...args) },
    set: async (...args: [string, unknown]) => { expect(args.length).toBe(2); return set(...args) },
  })
  const exits: string[] = []
  Object.assign(pc.$, { command: { run: async ({ command }: { command: string }) => { exits.push(command) } } })
  Object.assign(pc.$.clock, { sleep: () => new Promise(() => {}) })
  // A session.end while its claim is being saved invalidates the owner, even if the store still holds the grant.
  const key = 'manage.exit.interrupted'
  await set(key, { owner: 'owner', sessionId, until: Date.now() + 15_000 })
  const closing = { ...pc.$, store: { ...pc.$.store, set: async (k: string, value: unknown) => {
    await set(k, value)
    await terminalEnded(pc.$, sessionId)
  } } } as EngineInterface
  await takeTerminalExit(closing, sessionId, 'owner', 'interrupted', () => true)
  expect(exits).toEqual([])
  await pc.$.store.delete(key)
  const outcome = await endTerminal(pc.$, sessionId, { id: 'owner', notify: async token => {
    await takeTerminalExit(pc.$, sessionId, 'owner', token, () => true)
    await pc.$.store.set('manage.exit.another', { owner: 'owner', sessionId, until: Date.now() + 15_000 })
    await takeTerminalExit(pc.$, sessionId, 'owner', 'another', () => true)
    await terminalEnded(pc.$, sessionId)
    await registry(pc.$).list()
    return true
  } })
  expect(exits).toEqual(['exit'])
  expect(outcome).toBe('ended')
  expect((await pc.$.store.keys()).filter(k => k.startsWith('manage.exit.'))).toEqual(['manage.exit.another'])
})

test('an idle terminal session that does not end, the hub\'s own, or one in an editor is left open with a plain way out', async () => {
  const stays = computer({ usedAt: Date.now() - 60_000 })
  await stays.$.store.set('mirror.sessions', [openRow('cli')])
  const first = replies()
  await deleteOpen(stays.$, change('delete'), { surface: 'cli' }, first.reply)
  expect(first.sent).toEqual([{ to: 'asker', m: { v: 1, type: 'session.changed', sessionId: S, action: 'delete', result: 'refused',
    requestId: 'r1', reason: 'end-first' } }])
  expect(stays.files.has(FILE)).toBe(true)

  for (const open of [{ surface: 'cli', ownStatus: () => 'idle' }, { surface: 'vscode' }]) {
    const pc = computer({ usedAt: Date.now() - 60_000 })
    const { sent, reply } = replies()
    await deleteOpen(pc.$, change('delete'), open, reply)
    expect((sent[0]!.m as { reason?: string }).reason).toBe('end-first')
    expect(pc.files.has(FILE)).toBe(true)
    expect(await pc.$.store.get('accounts.stopAsks')).toBe(undefined)
  }
})

// Archive and restore (Claude Desktop's own; a terminal session has none), and the Archived list.

test('a closed Desktop session is archived by Desktop\'s id, Desktop\'s list then without it, every device told', async () => {
  forgetIndexes()
  const pc = computer({ entrypoint: 'claude-desktop', desktop: true })
  let isArchived = false
  const calls = withDesktop(pc.$, (tool, args) => {
    if (tool === 'list_sessions') return isArchived && !args.include_archived ? listing([OTHER_ID, 'Other work'])
      : listing([OTHER_ID, 'Other work'], [DESKTOP_ID, 'Fix the cart'])
    if (tool === 'archive_session') isArchived = true
    return { text: 'archived' }
  })
  const { sent, reply } = replies()
  await changeClosed(pc.$, change('archive'), reply)
  expect(calls.filter(c => c.tool === 'archive_session')).toEqual([{ tool: 'archive_session',
    args: { session_id: DESKTOP_ID, reason: expect.stringContaining('archive') } }])
  // Desktop may ask the person first: the device hears it waits there until the answer.
  expect(sent.map(s => s.m).filter(m => (m as { result?: string }).result !== 'waiting')).toEqual([
    { v: 1, type: 'session.changed', sessionId: S, action: 'archive', result: 'done', requestId: 'r1' },
    { v: 1, type: 'session.changed', sessionId: S, action: 'archive', result: 'done' }])
  // Nothing of its files is touched, and Desktop's id is kept to find it again.
  expect(pc.files.has(FILE)).toBe(true)
  expect(await pc.$.store.get('manage.desktop.' + S)).toBe(DESKTOP_ID)
})

test('an archive Desktop answers in words but does not make (still listed) is refused, never said done', async () => {
  forgetIndexes()
  const pc = computer({ entrypoint: 'claude-desktop', desktop: true })
  await pc.$.store.set('manage.desktop.' + S, DESKTOP_ID)
  withDesktop(pc.$, tool => (tool === 'list_sessions' ? listing([DESKTOP_ID, 'Fix the cart']) : { text: 'This session is pinned.' }))
  const { sent, reply } = replies()
  await changeClosed(pc.$, change('archive'), reply)
  expect(sent.map(s => s.m).filter(m => (m as { result?: string }).result !== 'waiting')).toEqual([{ v: 1, type: 'session.changed', sessionId: S, action: 'archive', result: 'refused',
    requestId: 'r1', reason: 'desktop-refused' }])
})

test('a terminal session has no archive: refused plainly, closed or open, and Desktop is never asked', async () => {
  forgetIndexes()
  const pc = computer()
  const calls = withDesktop(pc.$, () => ({ text: 'archived' }))
  const closed = replies()
  await changeClosed(pc.$, change('archive'), closed.reply)
  expect((closed.sent[0]!.m as { reason?: string }).reason).toBe('no-archive')
  const open = replies()
  await deleteOpen(pc.$, change('archive'), { surface: 'cli' }, open.reply)
  expect((open.sent[0]!.m as { reason?: string }).reason).toBe('no-archive')
  const live = replies()
  await changeLive(pc.$, change('archive'), { isDesktop: false, retitle: () => {} }, live.reply)
  expect((live.sent[0]!.m as { reason?: string }).reason).toBe('no-archive')
  expect(calls).toEqual([])
  expect(pc.files.has(FILE)).toBe(true)
})

test('the hub archives its own idle Desktop session and reports completion', async () => {
  forgetIndexes()
  const own = computer({ entrypoint: 'claude-desktop', desktop: true, usedAt: Date.now() - 60_000 })
  const ownCalls = withDesktop(own.$, () => ({ text: 'archived' }))
  const second = replies()
  await deleteOpen(own.$, change('archive'), { surface: 'desktop', ownStatus: () => 'idle' }, second.reply)
  expect(ownCalls).toEqual([{ tool: 'archive_session', args: { session_id: 'self', reason: expect.stringContaining('archive') } }])
  expect(second.sent.map(s => (s.m as { result?: string }).result).filter(r => r !== 'waiting')).toEqual(['done', 'done'])
})

test('a running session is not archived; its own Afar says to stop it first', async () => {
  const pc = computer({ desktop: true })
  const calls = withDesktop(pc.$, () => ({ text: 'archived' }))
  const { sent, reply } = replies()
  await changeLive(pc.$, change('archive'), { isDesktop: true, retitle: () => {} }, reply)
  expect((sent[0]!.m as { reason?: string }).reason).toBe('running')
  expect(calls).toEqual([])
})

test('an archived Desktop session is restored by Desktop\'s id, back in Desktop\'s list; outside Desktop it is refused', async () => {
  const pc = computer({ desktop: true })
  let isBack = false
  const calls = withDesktop(pc.$, tool => {
    if (tool === 'unarchive_session') isBack = true
    return tool === 'list_sessions' ? listing(...(isBack ? [[DESKTOP_ID, 'Fix the cart'] as [string, string]] : [])) : { text: 'restored' }
  })
  const restore = { ...change('unarchive'), sessionId: DESKTOP_ID }
  const { sent, reply } = replies()
  await changeClosed(pc.$, restore, reply)
  expect(calls[0]).toEqual({ tool: 'unarchive_session', args: { session_id: DESKTOP_ID } })
  expect(sent.map(s => s.m).filter(m => (m as { result?: string }).result !== 'waiting')).toEqual([
    { v: 1, type: 'session.changed', sessionId: DESKTOP_ID, action: 'unarchive', result: 'done', requestId: 'r1' },
    { v: 1, type: 'session.changed', sessionId: DESKTOP_ID, action: 'unarchive', result: 'done' }])

  // Declined on Desktop's card.
  const declined = computer({ desktop: true })
  withDesktop(declined.$, () => ({ text: 'The person declined', isError: true }))
  const no = replies()
  await changeClosed(declined.$, restore, no.reply)
  expect((no.sent.at(-1)!.m as { reason?: string }).reason).toBe('desktop-refused')

  // A terminal hub cannot call Desktop's tools.
  const terminal = computer()
  const terminalCalls = withDesktop(terminal.$, () => ({ text: 'restored' }))
  const away = replies()
  await changeClosed(terminal.$, restore, away.reply)
  expect((away.sent[0]!.m as { reason?: string }).reason).toBe('no-desktop')
  expect(terminalCalls).toEqual([])
})

test('the Archived list is what Desktop lists with archived sessions and not without, newest first, by Desktop\'s id', async () => {
  const pc = computer({ desktop: true })
  const calls = withDesktop(pc.$, (_tool, args) => (args.include_archived
    ? listing([OTHER_ID, 'Other work', NOW], [DESKTOP_ID, '  Fix   the cart ', OLD]) : listing([OTHER_ID, 'Other work', NOW])))
  expect(await archivedList(pc.$, 'a1', () => {})).toEqual({ v: 1, type: 'archived.list', requestId: 'a1',
    sessions: [{ sessionId: DESKTOP_ID, title: 'Fix the cart', path: SHOP, activeAt: OLD }] })
  expect(calls.map(c => c.args)).toEqual([{ include_archived: true, limit: 500 }, { limit: 500 }])
  // Entries that are not Desktop's sessions are left out.
  expect(archivedIn(JSON.stringify([{ sessionId: 'x', title: 'Odd' }, { title: 'No id' }]), '[]')).toEqual([])

  const terminal = computer()
  const none = withDesktop(terminal.$, () => ({ text: '[]' }))
  expect(await archivedList(terminal.$, 'a2', () => {})).toEqual({ v: 1, type: 'archived.list', requestId: 'a2', sessions: [], reason: 'no-desktop' })
  expect(none).toEqual([])
  const broken = computer({ desktop: true })
  withDesktop(broken.$, () => 'throw')
  expect((await archivedList(broken.$, 'a3', () => {})).reason).toBe('no-desktop')
})

test('a session Afar archived stays out of the list of conversations until restored, in Afar or in Desktop itself', async () => {
  forgetIndexes()
  const pc = computer({ entrypoint: 'claude-desktop', desktop: true })
  await pc.$.store.set('manage.desktop.' + S, DESKTOP_ID)
  let isArchived = false
  withDesktop(pc.$, (tool, args) => {
    if (tool === 'archive_session') isArchived = true
    if (tool === 'unarchive_session') isArchived = false
    if (tool !== 'list_sessions') return { text: 'ok' }
    return isArchived && !args.include_archived ? listing([OTHER_ID, 'Other work']) : listing([OTHER_ID, 'Other work'], [DESKTOP_ID, 'Fix the cart'])
  })
  await changeClosed(pc.$, change('archive'), replies().reply)
  expect(await keptArchived(pc.$)).toEqual({ [S]: DESKTOP_ID })
  const restored = replies()
  await changeClosed(pc.$, { ...change('unarchive'), sessionId: DESKTOP_ID }, restored.reply)
  for (const { m } of restored.sent.filter(({ m }) => m.type === 'session.changed' && m.result === 'done')) {
    expect(m).toMatchObject({ sessionId: DESKTOP_ID, restoredIds: [S] })
  }
  expect(await keptArchived(pc.$)).toEqual({})

  // Archived through Afar, then restored in Desktop: the next Archived list finds it back in Desktop's list.
  await changeClosed(pc.$, change('archive'), replies().reply)
  isArchived = false
  expect((await archivedList(pc.$, 'a1', () => {})).sessions).toEqual([])
  expect(await keptArchived(pc.$)).toEqual({})
})

test('two overlapping archive completions keep both transcripts hidden', async () => {
  const pc = computer()
  await Promise.all([noteArchived(pc.$, { sessionId: 'a', desktopId: 'desktop-a' }),
    noteArchived(pc.$, { sessionId: 'b', desktopId: 'desktop-b' })])
  expect(await keptArchived(pc.$)).toEqual({ a: 'desktop-a', b: 'desktop-b' })
})

test('an Archived refresh broadcasts Desktop restores to every phone and replies to the asking phone alone', async () => {
  const pc = computer({ desktop: true })
  await pc.$.store.set('manage.archived', { [S]: DESKTOP_ID, second: DESKTOP_ID, kept: OTHER_ID })
  withDesktop(pc.$, (_tool, args) => args.include_archived
    ? listing([DESKTOP_ID, 'Restored'], [OTHER_ID, 'Kept']) : listing([DESKTOP_ID, 'Restored']))
  const sent: { m: Message; deviceId?: string }[] = []
  let listed!: () => void
  const answer = new Promise<void>(resolve => { listed = resolve })
  const hub = sessionCommands(pc.$, {} as Identity, 'hub', {
    summary: () => ({ sessionId: 'hub', title: 'Hub', status: 'idle' }), turn: () => undefined,
    ended: () => false, active() {}, ping() {}, answer() {}, controls: phoneControls(pc.$),
    mode: () => undefined, setMode() {}, expireIfIdle: async () => false,
    send(m, deviceId) {
      sent.push({ m, deviceId })
      if (m.type === 'archived.list') listed()
    },
  })
  await hub.receive('phone', { v: 1, type: 'archived.get', requestId: 'list' }, 'pair')
  await answer
  expect(sent.filter(s => s.deviceId === undefined).map(s => s.m)).toEqual([
    { v: 1, type: 'session.changed', action: 'unarchive', result: 'done', sessionId: DESKTOP_ID, restoredIds: [S, 'second'] },
  ])
  expect(sent.filter(s => s.deviceId === 'phone').map(s => s.m.type)).toEqual(['archived.list'])
  expect(await keptArchived(pc.$)).toEqual({ kept: OTHER_ID })
})

test('a restore outside the active list window or with an unreadable verification has an unknown outcome', async () => {
  const full = listing(...Array.from({ length: 500 }, (_, n): [string, string] =>
    ['local_00000000-0000-4000-8000-' + String(n).padStart(12, '0'), 'Other']))
  for (const verification of [full, 'throw' as const, { text: 'invalid response' }]) {
    const pc = computer({ desktop: true })
    await noteArchived(pc.$, { sessionId: S, desktopId: DESKTOP_ID })
    withDesktop(pc.$, tool => tool === 'unarchive_session' ? { text: 'ok' } : verification)
    const { sent, reply } = replies()
    await changeClosed(pc.$, { ...change('unarchive'), sessionId: DESKTOP_ID }, reply)
    expect(sent.filter(({ m }) => m.type === 'session.changed' && m.result !== 'waiting')).toEqual([
      { to: 'asker', m: { v: 1, type: 'session.changed', sessionId: DESKTOP_ID, action: 'unarchive', result: 'unknown', requestId: 'r1' } },
    ])
    expect(await keptArchived(pc.$)).toEqual({ [S]: DESKTOP_ID })
  }
})

test('the hub\'s own session is noted archived before it archives itself, and the note goes if Desktop does not archive it', async () => {
  forgetIndexes()
  const pc = computer({ entrypoint: 'claude-desktop', desktop: true, usedAt: Date.now() - 60_000 })
  await pc.$.store.set('manage.desktop.' + S, DESKTOP_ID)
  withDesktop(pc.$, () => ({ text: 'archived' }))
  await deleteOpen(pc.$, change('archive'), { surface: 'desktop', ownStatus: () => 'idle' }, replies().reply)
  expect(await keptArchived(pc.$)).toEqual({ [S]: DESKTOP_ID })

  const off = computer({ entrypoint: 'claude-desktop', desktop: true, usedAt: Date.now() - 60_000 })
  withDesktop(off.$, () => ({ text: 'The person declined', isError: true }))
  const { sent, reply } = replies()
  await deleteOpen(off.$, change('archive'), { surface: 'desktop', ownStatus: () => 'idle' }, reply)
  expect((sent.at(-1)!.m as { reason?: string }).reason).toBe('desktop-refused')
  expect(await keptArchived(off.$)).toEqual({})
})

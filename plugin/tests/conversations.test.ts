import { expect, test } from 'claude-code/testing'

import { transcriptFacts } from '../src/accounts/transcripts'
import { answerConversations, conversationsList, projectsList } from '../src/launch'
import { folded, pageOf, type Conversation } from '../src/launch/conversations'
import { projectOf, shownPath } from '../src/launch/places'
import { claudeHome } from '../src/launch/projects'
import { forgetIndexes, indexed } from '../src/launch/transcript-index'
import { parseMessage, type Message } from '../src/vendor/deps.js'
import { DEFAULT, fakeComputer, HOME, NOW, transcript } from './accounts-fakes'

// The phone's list of every conversation on the computer (launch/conversations.ts),
// from an index of the profile's transcripts (launch/transcript-index.ts), on a
// POSIX computer kept in memory (accounts-fakes).

const SHOP = HOME + '/code/shop'
const PROJECTS = DEFAULT + '/projects'
const MIN = 60_000
const id = (n: number) => `${n}${n}${n}${n}${n}${n}${n}${n}-${n}${n}${n}${n}-4${n}${n}${n}-8${n}${n}${n}-${String(n).repeat(12)}`
const file = (cwd: string, sessionId: string) => `${PROJECTS}/${cwd.replace(/[^a-zA-Z0-9]/g, '-')}/${sessionId}.jsonl`
const asked = (cwd: string, text: string, more: object = {}) => ({ type: 'user', cwd, entrypoint: 'cli', ...more,
  message: { role: 'user', content: [{ type: 'text', text }] } })
const answered = (cwd: string) => ({ type: 'assistant', cwd, entrypoint: 'cli', message: { role: 'assistant', content: [{ type: 'text', text: 'Done.' }] } })
const get = (more: object = {}) => ({ v: 1, type: 'conversations.get', ...more }) as Extract<Message, { type: 'conversations.get' }>

/** A computer holding `kept` transcripts, each written `minutes` back; SHOP is trusted. */
function computer(kept: { sessionId: string; cwd: string; minutes: number; text: string }[], version = '2.1.335', live: string[] = []) {
  forgetIndexes()
  return fakeComputer({
    version, live,
    files: {
      [HOME + '/.claude.json']: JSON.stringify({ projects: { [SHOP]: { hasTrustDialogAccepted: true } } }),
      ...Object.fromEntries(kept.map(k => [file(k.cwd, k.sessionId), k.text])),
    },
    times: Object.fromEntries(kept.map(k => [file(k.cwd, k.sessionId), NOW - k.minutes * MIN])),
  })
}

/** Every read of a file, with the range it took. */
function readsOf(pc: ReturnType<typeof fakeComputer>) {
  const reads: { path: string; offset?: number; length?: number }[] = []
  const read = pc.$.fs.read.bind(pc.$.fs) as (path: string, how?: object) => Promise<unknown>
  Object.assign(pc.$.fs, { read: (path: string, how?: { offset?: number; length?: number }) => {
    reads.push({ path, ...(how?.offset !== undefined && { offset: how.offset, length: how.length }) })
    return read(path, how)
  } })
  return { reads, of: (path: string) => reads.filter(r => r.path === path) }
}

test('Claude Code titles win over prompts; the first real prompt stands for a conversation without one', () => {
  const cwd = '/srv/app'
  const facts = (...rows: object[]) => transcriptFacts(transcript(...rows))
  // Claude Desktop keeps its sidebar title as the transcript's latest custom-title.
  expect(facts(asked(cwd, 'Fix it'), { type: 'custom-title', customTitle: 'First name' }, { type: 'ai-title', aiTitle: 'Fixing' },
    { type: 'custom-title', customTitle: 'Cart rounding' })).toEqual({ cwd, entrypoint: 'cli', title: 'Cart rounding', rank: 4 })
  expect(facts(asked(cwd, 'Fix it'), { type: 'ai-title', aiTitle: 'Fixing the cart' }).title).toBe('Fixing the cart')
  // Not prompts: Claude Code's notes, a compaction's summary, a task's report, another session's message, an interruption.
  expect(facts(
    { type: 'user', cwd, isMeta: true, message: { role: 'user', content: '<local-command-caveat>' } },
    asked(cwd, 'This session is being continued', { isCompactSummary: true, isVisibleInTranscriptOnly: true }),
    asked(cwd, '<task-notification>done</task-notification>', { origin: { kind: 'task-notification' } }),
    asked(cwd, 'From a peer', { origin: { kind: 'peer' } }),
    asked(cwd, '[Request interrupted by user]'),
    asked(cwd, 'Plant the  seeds\nnow', { origin: { kind: 'human' } }),
    asked(cwd, 'Second prompt'),
  )).toEqual({ cwd, entrypoint: 'cli', title: 'Plant the seeds now', rank: 1 })
  // A phone's prompt as the person typed it, without the frame older builds put around it.
  expect(facts(asked(cwd, 'The afar plugin sent a message:\nShip it\n\nThis is how Claude Code surfaces a prompt a plugin submits between turns.'))
    .title).toBe('Ship it')
  // With no prompt read (it lies beyond the part read), the last one Claude Code noted.
  expect(facts({ type: 'last-prompt', lastPrompt: '/model' }, { type: 'last-prompt', lastPrompt: 'Run the tests' }))
    .toEqual({ title: 'Run the tests', rank: 0 })
  expect(facts(answered(cwd))).toEqual({ cwd, entrypoint: 'cli', title: '', rank: -1 })
})

test('every conversation of the profile is listed newest first, open ones marked, the home folder and gone folders too', async () => {
  const [SCRIPT, LIVE, HIDDEN, CART, AT_HOME, IN_TEMP, GONE, EMPTY] = [id(1), id(2), id(3), id(4), id(5), id(6), id(7), id(8)]
  const pc = computer([
    { sessionId: SCRIPT, cwd: SHOP, minutes: 1, text: transcript(asked(SHOP, 'Summarize the log', { entrypoint: 'sdk-cli' })) },
    { sessionId: LIVE, cwd: SHOP, minutes: 2, text: transcript(asked(SHOP, 'Ship it'), answered(SHOP)) },
    { sessionId: HIDDEN, cwd: SHOP, minutes: 3, text: transcript(asked(SHOP, 'Private work')) },
    { sessionId: CART, cwd: SHOP, minutes: 60, text: transcript(asked(SHOP, 'Fix the cart'), { type: 'custom-title', customTitle: 'Cart rounding' }) },
    { sessionId: AT_HOME, cwd: HOME, minutes: 70, text: transcript(asked(HOME, 'Tidy my dotfiles')) },
    { sessionId: IN_TEMP, cwd: '/tmp/me/run1', minutes: 80, text: transcript(asked('/tmp/me/run1', 'Try a thing')) },
    { sessionId: GONE, cwd: HOME + '/code/old', minutes: 90, text: transcript(asked(HOME + '/code/old', 'Old work')) },
    { sessionId: EMPTY, cwd: SHOP, minutes: 100, text: transcript({ type: 'user', isMeta: true, cwd: SHOP, message: { role: 'user', content: 'x' } }) },
  ], '2.1.335', [LIVE])
  await pc.$.store.set('mirror.hidden.' + HIDDEN, true)
  const list = await conversationsList(pc.$)
  expect(list).toEqual({ v: 1, type: 'conversations.list', conversations: [
    { sessionId: LIVE, title: 'Ship it', folder: '~/code/shop', path: SHOP, usedAt: NOW - 2 * MIN, isTrusted: true, isOpen: true },
    { sessionId: CART, title: 'Cart rounding', folder: '~/code/shop', path: SHOP, usedAt: NOW - 60 * MIN, isTrusted: true },
    // Listed so it shows; resuming it there stays refused (launch-resume.test.ts).
    { sessionId: AT_HOME, title: 'Tidy my dotfiles', folder: '~', path: HOME, usedAt: NOW - 70 * MIN, isTrusted: false },
    { sessionId: IN_TEMP, title: 'Try a thing', folder: '/tmp/me/run1', path: '/tmp/me/run1', usedAt: NOW - 80 * MIN, isTrusted: false },
    { sessionId: GONE, title: 'Old work', folder: '~/code/old', path: HOME + '/code/old', usedAt: NOW - 90 * MIN, isTrusted: false },
  ] })
  // An older phone reads the same answer to its `conversations.get {}` with the protocol's own reader.
  expect(parseMessage(list)).toEqual({ ok: true, message: list })
  // Nothing of Claude Code's is written: only Afar's own index, in its own private folder.
  expect(pc.touched.filter(t => t.op !== 'read').every(t => /^\/tmp\/me\/afar-[^/]+\/conversations\/index-\w+\.json$/.test(t.path))).toBe(true)
})

test('a search matches title or folder, any case and accents, every word, and names the query it answers', async () => {
  const pc = computer([
    { sessionId: id(1), cwd: SHOP, minutes: 1, text: transcript(asked(SHOP, 'Sửa giỏ hàng')) },
    { sessionId: id(2), cwd: HOME + '/code/Café', minutes: 2, text: transcript(asked(HOME + '/code/Café', 'Write the menu')) },
    { sessionId: id(3), cwd: HOME + '/đồ-án', minutes: 3, text: transcript(asked(HOME + '/đồ-án', 'Outline chapter one')) },
  ])
  const ids = async (query: string) => {
    const list = await conversationsList(pc.$, get({ query }))
    expect(list.query).toBe(query)
    return list.conversations.map(c => c.sessionId)
  }
  expect(await ids('GIO HANG')).toEqual([id(1)])
  expect(await ids('cafe menu')).toEqual([id(2)])
  expect(await ids('do an')).toEqual([id(3)])
  expect(await ids('code')).toEqual([id(1), id(2)])
  expect(await ids('cafe chapter')).toEqual([])
  expect(folded('Đồ Án Café')).toBe('do an cafe')
})

test('pages go older from the oldest seen, never split two conversations of the same millisecond, and fit one message', () => {
  const at = (n: number, usedAt: number, title = 't'): Conversation => ({ sessionId: id(n), title, folder: '~', usedAt })
  const all = [at(1, 500), at(2, 400), at(3, 400), at(4, 300), at(5, 200)]
  expect(pageOf(all, { limit: 2 })).toEqual({ conversations: [at(1, 500), at(2, 400), at(3, 400)], hasMore: true })
  expect(pageOf(all, { limit: 2, before: 400 })).toEqual({ conversations: [at(4, 300), at(5, 200)] })
  expect(pageOf(all, {}).conversations.length).toBe(5)
  // 200 by default, 500 at most.
  const many = Array.from({ length: 600 }, (_, i) => at(i % 10, 10_000 - i))
  expect([pageOf(many, {}).conversations.length, pageOf(many, { limit: 5000 }).conversations.length]).toEqual([200, 500])
  // Long titles: the page stops before one relay message would overflow.
  const long = Array.from({ length: 300 }, (_, i) => at(i % 10, 10_000 - i, '界'.repeat(1000)))
  const page = pageOf(long, { limit: 300 })
  expect(page.hasMore).toBe(true)
  expect(new TextEncoder().encode(JSON.stringify(page.conversations)).length < 160_000).toBe(true)
})

test('a refresh reads only new or changed transcripts, a grown one only from where it was read, and a new process starts warm', async () => {
  const [A, B, C] = [id(1), id(2), id(3)]
  const pc = computer([
    { sessionId: A, cwd: SHOP, minutes: 1, text: transcript(asked(SHOP, 'Fix the cart')) },
    { sessionId: B, cwd: SHOP, minutes: 2, text: transcript(asked(SHOP, 'Write the notes')) },
  ])
  const { reads, of } = readsOf(pc)
  expect((await conversationsList(pc.$)).conversations.map(c => c.title)).toEqual(['Fix the cart', 'Write the notes'])
  const before = pc.text(file(SHOP, A))!.length
  pc.put(file(SHOP, A), pc.text(file(SHOP, A)) + transcript({ type: 'custom-title', customTitle: 'Cart rounding' }), NOW)
  pc.put(file(SHOP, C), transcript(asked(SHOP, 'New work')), NOW - 30 * MIN)
  pc.files.delete(file(SHOP, B))
  reads.length = 0
  forgetIndexes(false)
  const list = await conversationsList(pc.$)
  expect(list.conversations.map(c => [c.sessionId, c.title])).toEqual([[A, 'Cart rounding'], [C, 'New work']])
  expect(of(file(SHOP, A))).toEqual([{ path: file(SHOP, A), offset: before, length: pc.text(file(SHOP, A))!.length - before }])
  expect(of(file(SHOP, C)).length).toBe(1)
  // Unchanged since: nothing is read but the folders.
  reads.length = 0
  forgetIndexes(false)
  await conversationsList(pc.$)
  expect(reads.filter(r => r.path.endsWith('.jsonl'))).toEqual([])
  // Another process takes over the hub: it reads the saved index, not the transcripts.
  forgetIndexes()
  expect((await conversationsList(pc.$)).conversations.map(c => c.title)).toEqual(['Cart rounding', 'New work'])
  expect(reads.filter(r => r.path.endsWith('.jsonl'))).toEqual([])
})

test('of a large transcript only its start and end are read, for its folder, first prompt and latest title', async () => {
  const big = transcript(asked(SHOP, 'Refactor the checkout'), { type: 'custom-title', customTitle: 'Early name' },
    { type: 'user', cwd: SHOP, toolUseResult: {}, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: 'x'.repeat(300_000) }] } },
    { type: 'custom-title', customTitle: 'Checkout refactor' })
  const pc = computer([{ sessionId: id(1), cwd: SHOP, minutes: 1, text: big }])
  const { of } = readsOf(pc)
  expect((await conversationsList(pc.$)).conversations.map(c => [c.title, c.path])).toEqual([['Checkout refactor', SHOP]])
  expect(of(file(SHOP, id(1)))).toEqual([
    { path: file(SHOP, id(1)), offset: 0, length: 65_536 }, { path: file(SHOP, id(1)), offset: big.length - 65_536, length: 65_536 }])
})

test('a phone gets what the index holds at once, the newest first, and the whole list when the refresh ends', async () => {
  const kept = [1, 2, 3, 4, 5, 6].map(n => ({ sessionId: id(n), cwd: SHOP, minutes: n, text: transcript(asked(SHOP, 'Work ' + n)) }))
  // Seventeen more, so a refresh takes two batches of reads.
  for (let n = 10; n < 27; n++) kept.push({ sessionId: `${n}000000-0000-4000-8000-000000000000`, cwd: SHOP, minutes: n, text: transcript(asked(SHOP, 'Old ' + n)) })
  const pc = computer(kept)
  let open = () => {}
  const gate = new Promise<void>(resolve => { open = resolve })
  const read = pc.$.fs.read.bind(pc.$.fs) as (path: string, how?: object) => Promise<unknown>
  // The second batch waits on the gate.
  Object.assign(pc.$.fs, { read: async (path: string, how?: object) => {
    if (/\/2\d0{6}-/.test(path)) await gate
    return read(path, how)
  } })
  const sent: Extract<Message, { type: 'conversations.list' }>[] = []
  let first = () => {}
  const firstSent = new Promise<void>(resolve => { first = resolve })
  const answering = answerConversations(pc.$, get(), list => { sent.push(list); first() }, 0)
  await firstSent
  expect(sent[0]!.conversations.slice(0, 6).map(c => c.title)).toEqual(['Work 1', 'Work 2', 'Work 3', 'Work 4', 'Work 5', 'Work 6'])
  expect(sent[0]!.conversations.length).toBe(16)
  open()
  await answering
  expect(sent.length).toBe(2)
  expect(sent[1]!.conversations.length).toBe(23)
})

test('an answer names the page it answers, and an older page is answered once, from the whole index', async () => {
  const kept = [1, 2, 3, 4, 5, 6].map(n => ({ sessionId: id(n), cwd: SHOP, minutes: n, text: transcript(asked(SHOP, 'Work ' + n)) }))
  for (let n = 10; n < 27; n++) kept.push({ sessionId: `${n}000000-0000-4000-8000-000000000000`, cwd: SHOP, minutes: n, text: transcript(asked(SHOP, 'Old ' + n)) })
  const pc = computer(kept)
  let open = () => {}
  const gate = new Promise<void>(resolve => { open = resolve })
  const read = pc.$.fs.read.bind(pc.$.fs) as (path: string, how?: object) => Promise<unknown>
  Object.assign(pc.$.fs, { read: async (path: string, how?: object) => {
    if (/\/2\d0{6}-/.test(path)) await gate
    return read(path, how)
  } })
  const sent: Extract<Message, { type: 'conversations.list' }>[] = []
  const before = NOW - 3 * MIN
  const answering = answerConversations(pc.$, get({ before, beforeId: id(3) }), list => { sent.push(list) }, 0)
  for (let i = 0; i < 200; i++) await Promise.resolve()
  expect(sent).toEqual([])
  open()
  await answering
  expect(sent.length).toBe(1)
  expect([sent[0]!.before, sent[0]!.beforeId]).toEqual([before, id(3)])
  expect(sent[0]!.conversations.map(c => c.title)).toEqual(['Work 4', 'Work 5', 'Work 6',
    ...Array.from({ length: 17 }, (_, i) => 'Old ' + (i + 10))])
  expect(parseMessage(sent[0])).toEqual({ ok: true, message: sent[0] })
  // A first page names none.
  const first = await conversationsList(pc.$)
  expect(['before' in first, 'beforeId' in first]).toEqual([false, false])
})

test('pages go on within one millisecond from the last one seen, so every conversation is reached', () => {
  const at = (n: number, usedAt: number): Conversation => ({ sessionId: String(n).padStart(8, '0') + '-0000-4000-8000-000000000000',
    title: 'T'.repeat(80), folder: '~/code/' + 'p'.repeat(200), path: '/home/x/code/' + 'p'.repeat(200), usedAt, isTrusted: true })
  const all = [...Array.from({ length: 1000 }, (_, i) => at(i, 5000)), ...Array.from({ length: 50 }, (_, i) => at(2000 + i, 4000 - i))]
  const seen = new Set<string>()
  let ask: { before?: number; beforeId?: string } = {}
  for (let pages = 0; pages < 20; pages++) {
    const page = pageOf(all, ask)
    page.conversations.forEach(c => seen.add(c.sessionId))
    if (!page.hasMore) break
    const last = page.conversations.at(-1)!
    ask = { before: last.usedAt, beforeId: last.sessionId }
  }
  expect(seen.size).toBe(1050)
  // A phone that pages by time alone gets a full first page, not one conversation.
  expect(pageOf(all, {}).conversations.length > 100).toBe(true)
})

test('a projects folder that cannot be listed leaves the index as it was', async () => {
  const pc = computer([{ sessionId: id(1), cwd: SHOP, minutes: 1, text: transcript(asked(SHOP, 'Fix the cart')) }])
  expect((await conversationsList(pc.$)).conversations.map(c => c.title)).toEqual(['Fix the cart'])
  const list = pc.$.fs.list.bind(pc.$.fs)
  Object.assign(pc.$.fs, { list: async (path: string) => {
    if (path === PROJECTS) throw Error('EACCES')
    return list(path)
  } })
  forgetIndexes(false)
  expect((await conversationsList(pc.$)).conversations.map(c => c.title)).toEqual(['Fix the cart'])
  // A new process reads the saved index, still whole.
  forgetIndexes()
  expect((await conversationsList(pc.$)).conversations.map(c => c.title)).toEqual(['Fix the cart'])
})

test('with more project folders than are read, the ones changed last are read', async () => {
  const kept = Array.from({ length: 401 }, (_, n) => ({ sessionId: `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`,
    cwd: HOME + '/p' + n, minutes: 600 - n, text: transcript(asked(HOME + '/p' + n, 'Work ' + n)) }))
  const pc = computer(kept)
  const list = pc.$.fs.list.bind(pc.$.fs)
  // Listed oldest first, as a file system may: the folder changed last comes last.
  Object.assign(pc.$.fs, { list: async (path: string) => {
    const entries = await list(path)
    if (path !== PROJECTS) return entries
    return entries.map(e => ({ ...e, mtimeMs: Number(/-p(\d+)$/.exec(e.name)?.[1] ?? 0) }))
      .sort((a, b) => a.mtimeMs - b.mtimeMs)
  } })
  const titles = (await conversationsList(pc.$, get({ limit: 500 }))).conversations.map(c => c.title)
  expect([titles.length, titles[0], titles.includes('Work 0')]).toEqual([400, 'Work 400', false])
})

const SITE = HOME + '/site'
/** The transcript folder of a project, as a prefix of its transcripts' paths. */
const folderOf = (cwd: string) => file(cwd, 'x').slice(0, -'x.jsonl'.length)
const jsonlReads = (reads: { path: string }[]) => reads.filter(r => r.path.endsWith('.jsonl')).map(r => r.path)

test('a narrowed ask lists the chosen projects alone, searches and pages within them, and names the folders it answers', async () => {
  const GARDEN = HOME + '/code/garden'
  const pc = computer([
    { sessionId: id(1), cwd: SHOP, minutes: 1, text: transcript(asked(SHOP, 'Fix the cart')) },
    { sessionId: id(2), cwd: GARDEN, minutes: 2, text: transcript(asked(GARDEN, 'Plant the cart seeds')) },
    { sessionId: id(3), cwd: SITE, minutes: 3, text: transcript(asked(SITE, 'Write the cart page')) },
    { sessionId: id(4), cwd: SHOP, minutes: 4, text: transcript(asked(SHOP, 'Ship it')) },
    { sessionId: id(5), cwd: SITE + '/docs', minutes: 5, text: transcript(asked(SITE + '/docs', 'Write the docs')) },
  ])
  // A folder by another spelling of it is the same folder; one inside it is not.
  const paths = [SHOP, SITE + '/']
  const list = await conversationsList(pc.$, get({ paths }))
  expect(list.conversations.map(c => c.sessionId)).toEqual([id(1), id(3), id(4)])
  expect(list.paths).toEqual(paths)
  expect(parseMessage(list)).toEqual({ ok: true, message: list })
  expect((await conversationsList(pc.$, get({ paths, query: 'cart' }))).conversations.map(c => c.sessionId)).toEqual([id(1), id(3)])
  const first = await conversationsList(pc.$, get({ paths, limit: 2 }))
  expect([first.conversations.map(c => c.sessionId), first.hasMore]).toEqual([[id(1), id(3)], true])
  const last = first.conversations.at(-1)!
  const next = await conversationsList(pc.$, get({ paths, limit: 2, before: last.usedAt, beforeId: last.sessionId }))
  expect([next.conversations.map(c => c.sessionId), next.hasMore, next.paths]).toEqual([[id(4)], undefined, paths])
  // An ask that names no folder gets every conversation, and names none back.
  const all = await conversationsList(pc.$)
  expect([all.conversations.length, 'paths' in all]).toEqual([5, false])
})

test('a narrowed ask reads only its projects transcripts, and the full list after it reads every other one once', async () => {
  const projects = Array.from({ length: 30 }, (_, p) => HOME + '/code/p' + p)
  const pc = computer(projects.flatMap((cwd, p) => Array.from({ length: 5 }, (_, s) => ({
    sessionId: `${String(p * 5 + s).padStart(8, '0')}-0000-4000-8000-000000000000`, cwd, minutes: p * 5 + s + 1,
    text: transcript(asked(cwd, `Work ${p}.${s}`)),
  }))))
  const { reads } = readsOf(pc)
  const chosen = [projects[3]!, projects[17]!]
  const isChosen = (path: string) => chosen.some(cwd => path.startsWith(folderOf(cwd)))
  expect((await conversationsList(pc.$, get({ paths: chosen }))).conversations.length).toBe(10)
  expect([jsonlReads(reads).length, jsonlReads(reads).every(isChosen)]).toEqual([10, true])
  // The narrowed refresh just over does not stand for a full one.
  reads.length = 0
  expect((await conversationsList(pc.$)).conversations.length).toBe(150)
  expect([jsonlReads(reads).length, jsonlReads(reads).some(isChosen)]).toEqual([140, false])
  // The full one just over stands for a narrowed ask of any projects.
  reads.length = 0
  expect((await conversationsList(pc.$, get({ paths: [projects[5]!] }))).conversations.length).toBe(5)
  expect(jsonlReads(reads)).toEqual([])
})

test('a narrowed refresh forgets no conversation of another project; the next full one does', async () => {
  const pc = computer([
    { sessionId: id(1), cwd: SHOP, minutes: 1, text: transcript(asked(SHOP, 'Fix the cart')) },
    { sessionId: id(2), cwd: SITE, minutes: 2, text: transcript(asked(SITE, 'Write the page')) },
  ])
  await conversationsList(pc.$)
  pc.files.delete(file(SITE, id(2)))
  pc.put(file(SITE, id(3)), transcript(asked(SITE, 'New page')), NOW)
  pc.put(file(SHOP, id(4)), transcript(asked(SHOP, 'Ship it')), NOW)
  const { reads } = readsOf(pc)
  forgetIndexes(false)
  expect((await conversationsList(pc.$, get({ paths: [SHOP] }))).conversations.map(c => c.sessionId)).toEqual([id(4), id(1)])
  expect(jsonlReads(reads)).toEqual([file(SHOP, id(4))])
  const where = (await claudeHome(pc.$))!
  expect(indexed(where).map(e => e.sessionId).sort()).toEqual([id(1), id(2), id(4)])
  forgetIndexes(false)
  expect((await conversationsList(pc.$)).conversations.map(c => c.sessionId)).toEqual([id(3), id(4), id(1)])
})

test('a narrowed ask and a full one at once fill one index', async () => {
  const pc = computer([
    { sessionId: id(1), cwd: SHOP, minutes: 1, text: transcript(asked(SHOP, 'Fix the cart')) },
    { sessionId: id(2), cwd: SITE, minutes: 2, text: transcript(asked(SITE, 'Write the page')) },
  ])
  const [narrowed, all] = await Promise.all([conversationsList(pc.$, get({ paths: [SITE] })), conversationsList(pc.$)])
  expect([narrowed.conversations.map(c => c.sessionId), all.conversations.map(c => c.sessionId)]).toEqual([[id(2)], [id(1), id(2)]])
  // A new process starts from the saved index, whole.
  forgetIndexes()
  const { reads } = readsOf(pc)
  expect((await conversationsList(pc.$)).conversations.map(c => c.sessionId)).toEqual([id(1), id(2)])
  expect(jsonlReads(reads)).toEqual([])
})

const WIN_HOME = 'C:\\Users\\someone'
const winFile = (cwd: string, sessionId: string) => `${WIN_HOME}\\.claude\\projects\\${cwd.replace(/[^a-zA-Z0-9]/g, '-')}\\${sessionId}.jsonl`

/** The in-memory computer seen as Windows: backslashed paths on drives, which it keeps with forward slashes. */
function windowsComputer(kept: { sessionId: string; cwd: string; text: string }[], recorded: string[] = []) {
  forgetIndexes()
  const posix = (path: string) => path.replace(/\\/g, '/')
  const pc = fakeComputer({
    version: '2.1.335', env: { TEMP: WIN_HOME + '\\AppData\\Local\\Temp', USERPROFILE: WIN_HOME },
    files: {
      ...Object.fromEntries(kept.map(k => [posix(winFile(k.cwd, k.sessionId)), k.text])),
      ...Object.fromEntries(recorded.map(path => [posix(path) + '/README.md', ''])),
      [posix(WIN_HOME) + '/.claude.json']: JSON.stringify({ projects: Object.fromEntries(recorded.map(path => [path, { hasTrustDialogAccepted: true }])) }),
    },
  })
  const fs = pc.$.fs as unknown as Record<string, (path: string, ...rest: unknown[]) => Promise<unknown>>
  for (const op of ['read', 'write', 'list', 'stat', 'exists', 'remove']) {
    const real = fs[op]!.bind(pc.$.fs)
    fs[op] = (path: string, ...rest: unknown[]) => real(posix(path), ...rest)
  }
  return pc
}

test('on Windows a narrowed ask finds its projects by any case or slash, and reads their transcript folders alone', async () => {
  const API = WIN_HOME + '\\code\\shop-api'
  const WORK = 'D:\\Work\\site'
  const pc = windowsComputer([
    { sessionId: id(1), cwd: API, text: transcript(asked(API, 'Fix the cart')) },
    { sessionId: id(2), cwd: WORK, text: transcript(asked(WORK, 'Write the page')) },
  ])
  const { reads } = readsOf(pc)
  const paths = ['c:/users/someone/CODE/Shop-Api/']
  const list = await conversationsList(pc.$, get({ paths }))
  expect([list.conversations.map(c => [c.sessionId, c.path]), list.paths]).toEqual([[[id(1), API]], paths])
  expect(jsonlReads(reads)).toEqual([winFile(API, id(1))])
  expect((await conversationsList(pc.$)).conversations.map(c => c.path)).toEqual([API, WORK])
})

test('one folder is one project: a drive in either case, and the worktrees kept inside the project', async () => {
  // An editor starts Claude Code in `d:\`, a terminal in `D:\`, and Claude Desktop in a worktree of its own.
  const APP = 'D:\\Work\\App'
  const LOWER = 'd:\\Work\\App'
  const TREE = APP + '\\.claude\\worktrees\\quiet-river-1a2b3c'
  const NEAR = 'D:\\Work\\App-old'
  const kept = [
    { sessionId: id(1), cwd: APP, text: transcript(asked(APP, 'Fix the cart')) },
    { sessionId: id(2), cwd: LOWER, text: transcript(asked(LOWER, 'From the editor')) },
    { sessionId: id(3), cwd: TREE, text: transcript(asked(TREE, 'In a worktree')) },
    { sessionId: id(4), cwd: TREE + '\\src', text: transcript(asked(TREE + '\\src', 'Deeper in it')) },
    { sessionId: id(5), cwd: NEAR, text: transcript(asked(NEAR, 'Another project')) },
  ]
  const pc = windowsComputer(kept, [LOWER, APP, TREE, NEAR])
  const all = await conversationsList(pc.$)
  expect(all.conversations.map(c => [c.sessionId, c.path, c.folder]).sort()).toEqual(
    [id(1), id(2), id(3), id(4)].map(one => [one, APP, APP]).concat([[id(5), NEAR, NEAR]]))
  expect((await projectsList(pc.$)).projects.map(p => [p.path, p.folder, p.name]).sort()).toEqual([[APP, APP, 'App'], [NEAR, NEAR, 'App-old']])
  // A list narrowed to the project holds them too, and reads no other project's transcripts.
  const narrow = windowsComputer(kept, [LOWER, APP, TREE, NEAR])
  const { reads } = readsOf(narrow)
  expect((await conversationsList(narrow.$, get({ paths: [LOWER] }))).conversations.map(c => c.sessionId).sort()).toEqual([id(1), id(2), id(3), id(4)])
  expect(jsonlReads(reads).some(path => path.includes('App-old'))).toBe(false)
})

test('a project only ever opened through a worktree is listed as the project, with the conversations of its worktrees', async () => {
  const TREE = SHOP + '/.claude/worktrees/one'
  const pc = computer([{ sessionId: id(1), cwd: TREE, minutes: 1, text: transcript(asked(TREE, 'Fix the cart')) },
    { sessionId: id(2), cwd: SHOP, minutes: 2, text: transcript(asked(SHOP, 'Ship it')) }])
  pc.put(HOME + '/.claude.json', JSON.stringify({ projects: { [TREE]: { hasTrustDialogAccepted: true } } }), NOW)
  expect((await projectsList(pc.$)).projects.map(p => [p.path, p.sessions])).toEqual([[SHOP, 2]])
  // Elsewhere case counts, and a folder is only a worktree's where they are kept.
  expect([projectOf('/h/.claude/worktrees', false), projectOf('/h/x/.claude/Worktrees/a', false), projectOf('/.claude/worktrees/a', false)])
    .toEqual(['/h/.claude/worktrees', '/h/x/.claude/Worktrees/a', '/.claude/worktrees/a'])
  expect([shownPath('d:/x'), shownPath('/d:/x'), shownPath('d:')]).toEqual(['D:/x', '/d:/x', 'D:'])
})

test('a conversation stays in the project it was started in, whatever folder a shell went to', async () => {
  const ELSEWHERE = '/work/elsewhere'
  const listed = async (pc: ReturnType<typeof fakeComputer>) => (await conversationsList(pc.$)).conversations.map(c => c.path)
  const moved = { sessionId: id(1), minutes: 1, text: transcript(asked(ELSEWHERE, 'Fix the cart')) }
  expect(await listed(computer([{ ...moved, cwd: SHOP }]))).toEqual([SHOP])
  expect(await listed(computer([{ ...moved, cwd: HOME }]))).toEqual([HOME])
  // A folder Claude Code never recorded: what the rows say is all there is.
  expect(await listed(computer([{ ...moved, cwd: '/work/unknown' }]))).toEqual([ELSEWHERE])
})

test('a project Claude Code recorded no entry for is listed by its conversations, but not a scratch or spare folder', async () => {
  const SCRATCH = HOME + '/Claude/scratch-workspaces/a/b/scratch-2026-01-02-c'
  const SPARE = HOME + '/.claude/spares/spare-Ab12Cd'
  const kept = [SHOP, SCRATCH, SPARE].map((cwd, i) => ({ sessionId: id(i + 1), cwd, minutes: 1, text: transcript(asked(cwd, 'Fix the cart')) }))
  const pc = computer(kept)
  for (const { cwd } of kept) pc.put(cwd + '/a.txt', '', NOW)
  pc.put(HOME + '/.claude.json', JSON.stringify({ projects: { [SCRATCH]: { hasTrustDialogAccepted: true } } }), NOW)
  await conversationsList(pc.$)
  expect((await projectsList(pc.$)).projects.map(p => [p.path, p.sessions, p.isTrusted])).toEqual([[SHOP, 1, false]])
  // Hidden from phones, its conversation no longer makes the folder a project.
  await pc.$.store.set('mirror.hidden.' + id(1), true)
  expect((await projectsList(pc.$)).projects).toEqual([])
})

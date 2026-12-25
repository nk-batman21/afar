import { expect, test } from 'claude-code/testing'
import { conversationsList } from '../src/launch/conversations'
import { forgetIndexes } from '../src/launch/transcript-index'
import { DEFAULT, fakeComputer, HOME, transcript } from './accounts-fakes'

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const DATA = HOME + '/DesktopData'
const ACCOUNT = DATA + '/claude-code-sessions/' + id(1)
const ORG = ACCOUNT + '/' + id(2)
const LOCAL = 'local_' + id(3)
const FILE = ORG + '/' + LOCAL + '.json'
const OLD = id(4)
const NEW = id(5)
const record = { sessionId: LOCAL, cliSessionId: NEW, priorCliSessionIds: [OLD] }

function computer(live: string[] = []) {
  forgetIndexes()
  const pc = fakeComputer({ version: '2.1.335', live, env: {
    CLAUDE_CODE_ENTRYPOINT: 'claude-desktop', CLAUDE_CODE_ACCOUNT_UUID: id(1),
    CLAUDE_CODE_EXECPATH: DATA + '/claude-code/2.1.335/bin/claude',
  } })
  pc.put(FILE, JSON.stringify(record))
  pc.put(DATA + '/config.json', '{}')
  const put = (session: string, text: string, entrypoint = 'claude-desktop') =>
    pc.put(DEFAULT + '/projects/-shop/' + session + '.jsonl',
      transcript({ type: 'user', cwd: '/shop', entrypoint, message: { role: 'user', content: text } }), 1000)
  put(OLD, 'Before')
  put(NEW, 'After')
  const ids = async (query = '') => (await conversationsList(pc.$, { v: 1, type: 'conversations.get', query }))
    .conversations.map(c => c.sessionId)
  return { ...pc, ids, add: put }
}

test('one Desktop row before search and paging, only for an explicit prior id', async () => {
  const pc = computer()
  pc.add(id(6), 'After')
  expect(await pc.ids()).toEqual([NEW, id(6)])
  expect(await pc.ids('Before')).toEqual([])
  expect(pc.touched.filter(t => t.path.startsWith(DATA))).toEqual([{ op: 'read', path: FILE }])
})

test('a hidden replacement never appears, and a live or non-Desktop prior stays listed', async () => {
  const pc = computer()
  await pc.$.store.set('mirror.hidden.' + NEW, true)
  expect(await pc.ids()).toEqual([OLD])
  expect(await computer([OLD]).ids()).toEqual([OLD, NEW])
  const cli = computer()
  cli.add(OLD, 'Before', 'cli')
  expect(await cli.ids()).toEqual([OLD, NEW])
})

test('conflicting or malformed Desktop records do not suppress either row', async () => {
  const pc = computer()
  const sessionId = 'local_' + id(7)
  pc.put(ORG + '/' + sessionId + '.json', JSON.stringify({ sessionId, cliSessionId: OLD, priorCliSessionIds: [NEW] }))
  expect(await pc.ids()).toEqual([OLD, NEW])
  const bad = computer()
  bad.put(FILE, JSON.stringify({ ...record, priorCliSessionIds: [OLD, 42] }))
  expect(await bad.ids()).toEqual([OLD, NEW])
})

test('another organization, a large file or a terminal host leaves Desktop metadata unread', async () => {
  for (const reason of ['org', 'size', 'cli']) {
    const pc = computer()
    if (reason === 'org') pc.put(ACCOUNT + '/' + id(7) + '/entry', '')
    if (reason === 'size') pc.put(FILE, ' '.repeat(256 * 1024 + 1))
    if (reason === 'cli') pc.env.CLAUDE_CODE_ENTRYPOINT = 'cli'
    expect(await pc.ids()).toEqual([OLD, NEW])
    expect(pc.touched.filter(t => t.path.startsWith(DATA))).toEqual([])
  }
})

test('a conversation archived in Desktop leaves the list with its older ids, and comes back restored; one open now stays', async () => {
  const pc = computer()
  pc.put(FILE, JSON.stringify({ ...record, isArchived: true }))
  expect(await pc.ids()).toEqual([])
  forgetIndexes()
  pc.put(FILE, JSON.stringify({ ...record, isArchived: false }))
  expect(await pc.ids()).toEqual([NEW])
  const open = computer([NEW])
  open.put(FILE, JSON.stringify({ ...record, isArchived: true }))
  expect(await open.ids()).toEqual([NEW])
})

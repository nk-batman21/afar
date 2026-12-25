import type { EngineInterface, On } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import { installMirror, isHidden, SPARE_CHECK_MS } from '../src/mirror/index'
import { localStore } from './mirror-store'
import { fakeComputer } from './accounts-fakes'
import type { Identity } from '../src/contracts/identity'
import { mailbox, MAIL_WATCH_MS } from '../src/mirror/handoff'
import { registry } from '../src/mirror/registry'
import { hideHelperSession, hiddenIds, welcomeSession } from '../src/mirror/hidden'

test('hide a helper from history without hiding an inherited user session', async () => {
  const { $ } = fakeComputer({ version: '2.1.335', env: { AFAR_HIDDEN_SESSION_ID: 'helper' } })
  Object.assign($, { store: localStore() })
  Object.assign($.session, { id: async () => 'helper' })
  expect(await hideHelperSession($)).toBe(true)
  expect(await isHidden($)).toBe(true)
  expect(await welcomeSession($, 'helper')).toBe(undefined)
  Object.assign($.session, { id: async () => 'user' })
  expect(await hideHelperSession($)).toBe(false)
  expect(await isHidden($)).toBe(false)
  expect(await welcomeSession($, 'helper')).toBe(undefined)
  expect(await welcomeSession($, 'user')).toBe('user')
  expect([...(await hiddenIds($))]).toEqual(['helper'])
})

declare const setTimeout: (run: () => void, ms: number) => unknown

type Run = (h: EngineInterface, e: { command: string; args: string }, next: (e: object) => Promise<object>) => Promise<{ text?: string }>

test('a helper stays off the live list until explicitly shown', async () => {
  const { $ } = fakeComputer({ version: '2.1.335' })
  const id = await $.session.id()
  const { fire } = mirrorFixture($)
  const get = $.env.get.bind($.env)
  Object.assign($.env, { get: async (name: string) => name === 'AFAR_HIDDEN_SESSION_ID' ? id : get(name) })
  await fire('classic.SessionStart', { session_id: id, source: 'startup' })
  expect(await isHidden($)).toBe(true)
  expect(await registry($).list()).toEqual([])
  await fire('session.end', { sessionId: id })
  await fire('classic.SessionStart', { session_id: id, source: 'resume' })
  expect(await registry($).list()).toEqual([])
  await fire('afar', { command: 'afar', args: 'show' })
  await fire('session.end', { sessionId: id })
  await fire('classic.SessionStart', { session_id: id, source: 'resume' })
  expect((await registry($).list())[0]?.sessionId).toBe(id)
})

function mirrorFixture($: EngineInterface) {
  const timers = new Map<number, () => void>()
  Object.assign($.session, { info: async () => ({ state: { status: 'waiting', waitingFor: 'permission prompt' } }),
    surface: async () => 'terminal', messages: async () => [] })
  Object.assign($, { store: localStore(), ui: { status() {} }, command: { run: async () => ({}) },
    clock: { every(ms: number, run: () => void) { timers.set(ms, run); return { cancel() {} } }, after: () => ({ cancel() {} }) } })
  const identity = { devices: async () => [{ deviceId: 'phone', ticketId: 'pair', label: 'Phone' }] } as unknown as Identity
  const hooks = new Map<string, (host: EngineInterface, event: object, next: () => Promise<object>) => Promise<unknown>>()
  installMirror(((name: string, match: object, hook?: Run) => {
    if (name === 'classic.SessionStart' || name === 'session.end') hooks.set(name, match as never)
    if (name === 'command.run' && 'command' in match && match.command === 'afar') hooks.set('afar', hook as never)
  }) as unknown as On, { identity, relayUrl: 'http://127.0.0.1:8787' })
  const fire = (name: string, e: object) => hooks.get(name)!($, e, async () => ({}))
  return { fire, timers, identity }
}

test('a session parked in a spare folder is listed once it is taken to a project, under the folder it was started in', async () => {
  const { $ } = fakeComputer({ version: '2.1.335' })
  const id = await $.session.id()
  const { fire, timers } = mirrorFixture($)
  const SPARE = '/home/me/.claude/spares/spare-Ab12Cd'
  let cwd = SPARE, root = SPARE
  Object.assign($.session, { info: async () => ({ state: { status: 'idle' } }), cwd: async () => cwd, root: async () => root })
  await fire('classic.SessionStart', { session_id: id, source: 'startup' })
  const book = registry($)
  // It holds the link for the computer, so it is a member, but phones have no session to see.
  expect([(await book.read()).length, await book.list()]).toEqual([1, []])
  const look = timers.get(SPARE_CHECK_MS)!
  look()
  for (let i = 0; i < 300; i++) await Promise.resolve()
  expect(await book.list()).toEqual([])
  cwd = '/work/shop/web'
  root = '/work/shop'
  look()
  for (let i = 0; i < 200 && !(await book.list()).length; i++) await new Promise<void>(done => { setTimeout(done, 1) })
  expect((await book.list()).map(s => [s.sessionId, s.folder])).toEqual([[id, '/work/shop']])
})

test('a phone rename survives hiding and showing the same session after its earlier title', async () => {
  const { $ } = fakeComputer({ version: '2.1.335' })
  const id = await $.session.id()
  const { fire, timers, identity } = mirrorFixture($)
  await fire('classic.SessionStart', { session_id: id, session_title: 'Earlier rename', source: 'startup' })
  const book = registry($)
  const [before] = await book.read()
  expect(before?.summary.title).toBe('Earlier rename')
  await mailbox($, identity).append(before!.owner, 'phone', 'pair', {
    type: 'session.change', v: 1, sessionId: id, action: 'rename', requestId: 'r', title: 'Latest rename',
  })
  timers.get(MAIL_WATCH_MS)!()
  for (let i = 0; i < 300; i++) await Promise.resolve()
  expect((await book.list())[0]?.title).toBe('Latest rename')
  await fire('afar', { command: 'afar', args: 'hide' })
  expect(await book.list()).toEqual([])
  await fire('afar', { command: 'afar', args: 'show' })
  expect((await registry($).list())[0]).toMatchObject({ sessionId: id, title: 'Latest rename' })
})

test('/afar hide marks this session alone, /afar show clears it, and anything else is the pane\'s', async () => {
  const store = localStore()
  const statuses: (string | undefined)[] = []
  let run: Run | undefined
  const on = ((name: string, match: { command?: string }, handler?: Run) => {
    if (name === 'command.run' && match.command === 'afar') run = handler
  }) as unknown as On
  installMirror(on, { identity: { devices: async () => [{ deviceId: 'd', label: 'iPhone', addedAt: 1 }] } as never })
  const session = (id: string) => ({ store, session: { id: async () => id }, ui: { status: (t?: string) => { statuses.push(t) } } }) as unknown as EngineInterface
  const here = session('s1'), other = session('s2')
  const passed: string[] = []
  const next = async (e: object) => { passed.push((e as { args: string }).args); return {} }
  expect(await isHidden(here)).toBe(false)
  expect((await run!(here, { command: 'afar', args: ' Hide ' }, next)).text).toContain('no longer shows')
  expect([await isHidden(here), await isHidden(other)]).toEqual([true, false])
  // Showing again tries to start the mirror; without an engine to start on, it simply does not.
  expect((await run!(here, { command: 'afar', args: 'show' }, next)).text).toContain('again')
  expect(await isHidden(here)).toBe(false)
  await run!(here, { command: 'afar', args: '' }, next)
  expect([passed, statuses]).toEqual([[''], ['afar · hidden here', 'afar · iPhone not connected']])
})

test('after /clear or /resume the status line says whether the session now in front is hidden', async () => {
  const store = localStore()
  const statuses: (string | undefined)[] = []
  let started: ((h: EngineInterface, e: object, next: (e: object) => Promise<object>) => Promise<object>) | undefined
  const on = ((name: string, ...rest: unknown[]) => { if (name === 'classic.SessionStart') started = rest.at(-1) as typeof started }) as unknown as On
  installMirror(on, { identity: { devices: async () => [{ deviceId: 'd', label: 'iPhone', addedAt: 1 }] } as never })
  let id = 's1'
  // An engine whose session the mirror cannot start (hosted), so only the status line is at stake.
  const host = {
    store, ui: { status: (t?: string) => { statuses.push(t) } },
    session: { id: async () => id, version: async () => ({ version: '2.1.335' }), info: async () => ({ isHosted: true }),
      cwd: async () => '/w', surface: async () => 'terminal' },
    env: { get: async () => undefined }, fs: { read: async () => '{}' },
  } as unknown as EngineInterface
  const next = async () => ({})
  await store.set('mirror.hidden.s2', true)
  await started!(host, { session_id: 's1', source: 'startup' }, next)
  id = 's2'
  await started!(host, { session_id: 's2', source: 'resume' }, next)
  id = 's3'
  await started!(host, { session_id: 's3', source: 'clear' }, next)
  expect(statuses).toEqual(['afar · hidden here', 'afar · iPhone not connected'])
})

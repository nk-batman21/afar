import type { EngineInterface } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { CORE_RELEASE } from '../src/browser/core-release'
import { mirroredQuestion, type PhoneMay } from '../src/mirror/asks'
import { HERE_KEY } from '../src/own-relay/home'
import { netAgent, netUnit } from '../src/own-relay/net-service'
import {
  COPIES_KEY, COPY_SHA256_KEY, placeCopy, relayAgent, relaySettings, relayUnit, windowsRelaySettings, type RelayPlan,
} from '../src/own-relay/service'
import {
  CALM_MS, DECLINED_KEY, DOWN_MS, HANDED_NOW, LEASE_KEY, LEASE_MS, lastUpdate, newPathQuestion, NOT_HERE, NOW_KEY, onRelayRestart,
  QUIET_CAP_MS, QUIET_LOOK_MS, quietness, READY_KEY, releaseUpdate, takeUpdate, TRIED_KEY, TYPE_UPDATE_HERE, UP_TO_DATE, UPDATE_YES,
  UPDATED_KEY, recheckRelayHere, RECHECK_MS, updateRelayHere, updateRelayHereOnce, updateRelayNow, updateWaits, UPDATING_NOW, WARN_MS,
} from '../src/own-relay/upgrade'
import { sha256Hex } from './browser-fakes'
import { localStore } from './mirror-store'

// The relay on this computer brought up to the programs this Afar runs, at a
// session's start: a copy that differs is replaced and its service started
// again, by one session at a time; a program an environment variable names
// runs only from the path the setup accepted, and a new one is asked about on
// the computer alone.

const ORIGIN = 'https://app.example'
const FOLDER = '/home/me/.claude/afar-relay'
const CORE = FOLDER + '/afar-core'
const NET = FOLDER + '/afar-net'
const RELAY_UNIT_FILE = '/home/me/.config/systemd/user/afar-relay.service'
const NET_UNIT_FILE = '/home/me/.config/systemd/user/afar-net.service'
const PINNED = '/home/me/.claude/plugins/data/afar/bin/afar-core'
const BUILD = '/opt/afar/afar-core'
/** Set up on a port and origin of its own, which an update keeps: never the defaults or the current config. */
const linux: RelayPlan = { os: 'linux', folder: FOLDER, separator: '/', home: '/home/me', helper: '', port: 8790, origin: ORIGIN }

type Ran = { exitCode: number; stdout: string; stderr: string }
const ok: Ran = { exitCode: 0, stdout: '', stderr: '' }

type Options = {
  env?: Record<string, string>
  files?: Record<string, string>
  answers?: string[]
  /** Copies that fail before one goes through, as a program Windows still holds. */
  lockedCopies?: number
  /** What `GET /v1/info` on the loopback port answers; absent, the relay answers as version 0.2.0. */
  info?: () => object | undefined
  /** What the relay's public address answers, at the computer's time; absent, as the loopback port. */
  publicInfo?: (now: number) => object | undefined
  /** Called at each of the update's timers, which move the computer's time on by their length. */
  onPause?: (pauses: number) => void
}

const PUBLIC = 'https://box.tail1.ts.net'
const START = Date.parse('2026-12-09T10:00:00Z')

/** A Linux computer whose relay here was set up on port 8790, with the copy `old core` in its folder. */
function computer(options: Options = {}) {
  const files = new Map(Object.entries({
    [CORE]: 'old core',
    [RELAY_UNIT_FILE]: relayUnit({ ...linux, helper: '' }),
    ...options.files,
  }))
  const ran: { argv: string[]; env?: Record<string, string> }[] = []
  const copies: [string, string][] = []
  const asked: { question: string; phone: PhoneMay | undefined }[] = []
  const logged: string[] = []
  const answers = [...(options.answers ?? [])]
  let locked = options.lockedCopies ?? 0
  const time = { now: START, pauses: 0 }
  const state = new Map<string, { value: unknown; version: number }>()
  const info = () => options.info ? options.info() : { afar: 1, version: '0.2.0', origins: [ORIGIN] }
  const $ = {
    store: localStore(),
    state: {
      get: async (ref: { key: string }) => state.get(ref.key) ?? { value: undefined, version: 0 },
      set: async (ref: { key: string }, value: unknown, opts?: { ifVersion?: number }) => {
        const version = state.get(ref.key)?.version ?? 0
        if (opts?.ifVersion !== undefined && opts.ifVersion !== version) return { isSet: false, version }
        state.set(ref.key, { value, version: version + 1 })
        return { isSet: true, version: version + 1 }
      },
    },
    env: { get: async (name: string) => ({ HOME: '/home/me', ...options.env })[name] },
    clock: {
      sleep: async () => {},
      now: async () => time.now,
      after: (ms: number, fn: () => void) => {
        time.now += ms
        options.onPause?.(++time.pauses)
        void Promise.resolve().then(fn)
        return { cancel() {} }
      },
    },
    fs: {
      read: async (path: string, opts?: { as?: string; offset?: number; length?: number }) => {
        const text = files.get(path)
        if (text === undefined) throw new Error('ENOENT ' + path)
        if (opts?.as !== 'bytes') return text
        const offset = opts.offset ?? 0
        return { base64: btoa(text.slice(offset, opts.length === undefined ? undefined : offset + opts.length)) }
      },
      write: async (path: string, text: string) => { files.set(path, text) },
      exists: async (path: string) => files.has(path),
      stat: async (path: string) => {
        const text = files.get(path)
        if (text === undefined) throw new Error('ENOENT ' + path)
        return { kind: 'file', size: text.length, mtimeMs: 0 }
      },
      copy: async (from: string, to: string) => {
        if (locked-- > 0) throw new Error('EBUSY ' + to)
        copies.push([from, to])
        files.set(to, files.get(from) ?? '')
      },
    },
    process: {
      run: async (argv: readonly string[], init?: { env?: Record<string, string> }) => {
        ran.push({ argv: [...argv], ...(init?.env && { env: init.env }) })
        if (argv[0] === 'mv') { files.set(argv[3]!, files.get(argv[2]!)!); files.delete(argv[2]!) }
        return argv[0] === 'uname' ? { ...ok, stdout: 'Linux\n' } : ok
      },
    },
    ui: {
      ask: async (question: string, dialog: { options: readonly string[] }) => {
        asked.push({ question, phone: mirroredQuestion({ questions: [{ question, options: dialog.options.map(label => ({ label })) }] })?.phone })
        const answer = answers.shift()
        if (answer === undefined) throw new Error('dismissed')
        return answer
      },
      log: (text: string) => { logged.push(text) },
    },
    http: {
      fetch: async (url: string) => {
        const answer = url === 'http://127.0.0.1:8790/v1/info' ? info()
          : url === PUBLIC + '/v1/info' ? (options.publicInfo ? options.publicInfo(time.now) : info())
          : { status: 404 }
        if (!answer) throw new Error('ECONNREFUSED')
        return { ok: !('status' in answer), status: 'status' in answer ? answer.status : 200, text: JSON.stringify(answer), headers: {} }
      },
    },
  } as unknown as EngineInterface
  return { $, files, ran, copies, asked, logged, time, answer: (...next: string[]) => answers.push(...next) }
}

type Computer = ReturnType<typeof computer>

/** The relay here was set up, and its copy made from `from` (COPIES_KEY) with the bytes it holds (COPY_SHA256_KEY), as a setup leaves it. */
async function setUp(c: Computer, from = PINNED) {
  await c.$.store.set(HERE_KEY, { base: PUBLIC, port: 8790 })
  await c.$.store.set(COPIES_KEY, { core: from })
  await c.$.store.set(COPY_SHA256_KEY, { core: await sha256Of(c.files.get(CORE)!) })
}

const sha256Of = (text: string) => sha256Hex(btoa(text))

/** Afar runs `binary` now, with `bytes` in it. */
const runs = (c: Computer, binary: string, bytes: string) => {
  c.files.set(binary, bytes)
  return { helper: async () => ({ binary }) }
}

const restarts = (c: Computer) => c.ran.filter(r => r.argv[0] === 'sh' && r.argv[2]?.includes('systemctl --user restart')).map(r => r.argv.at(-1))

test('a pinned helper that differs from the copy replaces it and starts the relay again, on the port and origin it was set up with', async () => {
  const c = computer()
  await setUp(c)
  const line = await updateRelayHere(c.$, { canAsk: false, ...runs(c, PINNED, 'new core') })
  expect(line).toBe('Updated the relay on this computer to afar-core 0.2.0.')
  expect(c.logged).toEqual([line])
  expect(c.copies).toEqual([[PINNED, CORE + '.new']])
  expect(c.files.get(CORE)).toBe('new core')
  // Stopped before the copy (Windows locks a running program's file), started after it.
  const stop = c.ran.findIndex(r => r.argv.join(' ') === 'systemctl --user stop afar-relay.service')
  expect(stop).toBeGreaterThan(-1)
  expect(restarts(c)).toEqual(['afar-relay.service'])
  expect(c.files.get(RELAY_UNIT_FILE)).toBe(relayUnit({ ...linux, helper: PINNED }))
  expect(c.files.get(RELAY_UNIT_FILE)).toContain('"--port" "8790"')
  expect(c.files.get(RELAY_UNIT_FILE)).toContain(`"--allow-origin" "${ORIGIN}"`)
  expect(await lastUpdate(c.$)).toMatchObject({ text: line, level: 'ok' })
  // The same bytes again: nothing is stopped, copied or said.
  c.ran.length = 0
  expect(await updateRelayHere(c.$, { canAsk: false, ...runs(c, PINNED, 'new core') })).toBeUndefined()
  expect(c.ran.filter(r => r.argv[0] !== 'uname')).toEqual([])
  expect(c.copies).toHaveLength(1)
})

test('nothing is touched unless Afar set the relay up here and its service files are where Afar wrote them', async () => {
  const none = computer()
  expect(await updateRelayHere(none.$, { canAsk: true, ...runs(none, PINNED, 'new core') })).toBeUndefined()
  // A relay in Docker, or one set up by hand: no unit of Afar's.
  const other = computer()
  other.files.delete(RELAY_UNIT_FILE)
  await setUp(other)
  expect(await updateRelayHere(other.$, { canAsk: true, ...runs(other, PINNED, 'new core') })).toBeUndefined()
  for (const c of [none, other]) expect(c.copies.length + c.asked.length + c.logged.length).toBe(0)
  // A helper Afar cannot have here changes nothing either.
  const missing = computer()
  await setUp(missing)
  expect(await updateRelayHere(missing.$, { canAsk: true, helper: async () => ({ problem: 'no helper' }) })).toBeUndefined()
  expect(missing.copies).toEqual([])
})

test('the settings come from the service each OS runs, and nothing that is not a plain origin and port is read', async () => {
  const c = computer()
  expect(await relaySettings(c.$, linux)).toEqual({ port: 8790, origin: ORIGIN })
  const mac = { ...linux, os: 'mac' as const }
  c.files.set('/home/me/Library/LaunchAgents/dev.afar.relay.plist', relayAgent(mac))
  expect(await relaySettings(c.$, mac)).toEqual({ port: 8790, origin: ORIGIN })
  const windows: RelayPlan = { ...linux, os: 'windows', folder: 'C:\\Users\\me\\.claude\\afar-relay', separator: '\\', home: 'C:\\Users\\me' }
  c.files.set('C:\\Users\\me\\.claude\\afar-relay\\afar-core.exe', 'old core')
  c.files.set('C:\\Users\\me\\.claude\\afar-relay\\relay.json', windowsRelaySettings(windows))
  expect(await relaySettings(c.$, windows)).toEqual({ port: 8790, origin: ORIGIN })
  c.files.set('C:\\Users\\me\\.claude\\afar-relay\\relay.json', JSON.stringify({ port: 8790, origin: '*' }))
  expect(await relaySettings(c.$, windows)).toBeUndefined()
})

test('one session updates at a time: the lease is refused while another holds it, and taken over once it ran out', async () => {
  const c = computer()
  const now = Date.now()
  expect(await takeUpdate(c.$, 'first', now)).toBe(true)
  expect(await takeUpdate(c.$, 'second', now + 1000)).toBe(false)
  // Only its holder lets it go.
  await releaseUpdate(c.$, 'second')
  expect(await takeUpdate(c.$, 'second', now + 2000)).toBe(false)
  // A holder that died is taken over after LEASE_MS.
  expect(await takeUpdate(c.$, 'second', now + LEASE_MS + 1)).toBe(true)
  await releaseUpdate(c.$, 'second')
  expect(await takeUpdate(c.$, 'first', now + LEASE_MS + 2)).toBe(true)

  // While another session holds it, a session starting now leaves the update to it.
  await setUp(c)
  expect(await updateRelayHere(c.$, { canAsk: true, ...runs(c, PINNED, 'new core') })).toBeUndefined()
  expect(c.copies).toEqual([])
  await releaseUpdate(c.$, 'first')
  expect(await updateRelayHere(c.$, { canAsk: true, ...runs(c, PINNED, 'new core') })).toBe('Updated the relay on this computer to afar-core 0.2.0.')
  // And lets it go when done.
  expect(await takeUpdate(c.$, 'third')).toBe(true)
})

test('AFAR_CORE_BIN rebuilt at the path the setup accepted updates quietly; its new SHA-256 is kept for information only', async () => {
  const c = computer({ env: { AFAR_CORE_BIN: BUILD } })
  await setUp(c, BUILD)
  expect(await updateRelayHere(c.$, { canAsk: true, ...runs(c, BUILD, 'rebuilt core') })).toBe('Updated the relay on this computer to afar-core 0.2.0.')
  expect(c.asked).toEqual([])
  expect(c.files.get(CORE)).toBe('rebuilt core')
  expect(await c.$.store.get(COPY_SHA256_KEY)).toEqual({ core: await sha256Of('rebuilt core') })
})

test('a new AFAR_CORE_BIN path is asked about on the computer once; a no keeps the copy, a yes runs it and is remembered', async () => {
  const c = computer({ env: { AFAR_CORE_BIN: BUILD } })
  // Set up with the pinned release: the path an environment variable names now is new.
  await setUp(c)
  c.answer('No')
  expect(await updateRelayHere(c.$, { canAsk: true, ...runs(c, BUILD, 'dev core') })).toBeUndefined()
  expect(c.asked).toEqual([{ question: newPathQuestion([{ which: 'core', from: BUILD, to: CORE, isNamed: true }]), phone: 'show' }])
  expect(c.asked[0]!.question).toContain(`${BUILD} (AFAR_CORE_BIN), which Afar does not check`)
  expect(c.files.get(CORE)).toBe('old core')
  expect(await c.$.store.get(DECLINED_KEY)).toEqual({ core: BUILD })
  expect(await lastUpdate(c.$)).toMatchObject({ level: 'note', text: expect.stringContaining(`AFAR_CORE_BIN now names ${BUILD}`) })
  // Not asked again about the path it said no to.
  expect(await updateRelayHere(c.$, { canAsk: true, ...runs(c, BUILD, 'dev core') })).toBeUndefined()
  expect(c.asked).toHaveLength(1)

  // Where nobody can answer (the keep-on host), the copy stays and nothing is asked.
  const host = computer({ env: { AFAR_CORE_BIN: BUILD } })
  await setUp(host)
  expect(await updateRelayHere(host.$, { canAsk: false, ...runs(host, BUILD, 'dev core') })).toBeUndefined()
  expect(host.asked.length + host.copies.length).toBe(0)

  // Another path is new again: a yes runs it, and from then on it is the accepted one.
  const other = '/opt/other/afar-core'
  const yes = computer({ env: { AFAR_CORE_BIN: other } })
  await setUp(yes)
  await yes.$.store.set(DECLINED_KEY, { core: BUILD })
  yes.answer(UPDATE_YES)
  expect(await updateRelayHere(yes.$, { canAsk: true, ...runs(yes, other, 'other core') })).toBe('Updated the relay on this computer to afar-core 0.2.0.')
  expect(yes.asked.map(a => a.phone)).toEqual(['show'])
  expect(await yes.$.store.get(COPIES_KEY)).toEqual({ core: other })
  expect(await yes.$.store.get(COPY_SHA256_KEY)).toEqual({ core: await sha256Of('other core') })
  // A rebuild at the accepted path asks nothing.
  expect(await updateRelayHere(yes.$, { canAsk: true, ...runs(yes, other, 'other core 2') })).toBe('Updated the relay on this computer to afar-core 0.2.0.')
  expect(yes.asked).toHaveLength(1)
})

test('a copy the stopped program still holds is tried again; one never replaced starts again as it was', async () => {
  const held = computer({ lockedCopies: 2 })
  await setUp(held)
  expect(await updateRelayHere(held.$, { canAsk: false, ...runs(held, PINNED, 'new core') })).toBe('Updated the relay on this computer to afar-core 0.2.0.')
  expect(held.files.get(CORE)).toBe('new core')

  const stuck = computer({ lockedCopies: 99 })
  await setUp(stuck)
  const line = await updateRelayHere(stuck.$, { canAsk: false, ...runs(stuck, PINNED, 'new core') })
  expect(line).toBe("Afar couldn't update the relay on this computer, so it runs its earlier afar-core. " +
    'Afar tries again once it updates next; to update it now, set it up again from /afar relay.')
  expect(stuck.files.get(CORE)).toBe('old core')
  // Started again from its own copy, which it notes as nothing new.
  expect(restarts(stuck)).toEqual(['afar-relay.service'])
  expect(stuck.files.get(RELAY_UNIT_FILE)).toBe(relayUnit({ ...linux, helper: CORE }))
  expect(await stuck.$.store.get(COPIES_KEY)).toEqual({ core: PINNED })
  expect(await lastUpdate(stuck.$)).toMatchObject({ level: 'fix' })

  // The same program is not run again: the next session leaves the relay as it is.
  stuck.ran.length = 0
  expect(await updateRelayHere(stuck.$, { canAsk: false, ...runs(stuck, PINNED, 'new core') })).toBeUndefined()
  expect(restarts(stuck)).toEqual([])
  expect(stuck.ran.some(r => r.argv.join(' ').includes('stop'))).toBe(false)
  // A rebuild of it is a new one, tried once more.
  expect(await updateRelayHere(stuck.$, { canAsk: false, ...runs(stuck, PINNED, 'newer core') })).toContain("couldn't update")
  expect(restarts(stuck)).toEqual(['afar-relay.service'])
})

test('setting it up again on a Mac renews a copy with the same bytes, which macOS may refuse to run; elsewhere it stays', async () => {
  for (const os of ['mac', 'linux'] as const) {
    const c = computer({ files: { [PINNED]: 'old core' } })
    expect(await placeCopy(c.$, { ...linux, os }, 'core', PINNED, CORE)).toBe(true)
    expect(c.copies).toEqual(os === 'mac' ? [[PINNED, CORE + '.new']] : [])
    expect([c.files.get(CORE), c.files.has(CORE + '.new')]).toEqual(['old core', false])
  }
})

test("the built-in node's copy is brought up beside the relay's, on the relay's port", async () => {
  const c = computer({ files: { [NET]: 'old net', [NET_UNIT_FILE]: netUnit(linux) } })
  await setUp(c)
  const line = await updateRelayHere(c.$, {
    canAsk: false, ...runs(c, PINNED, 'old core'),
    net: async () => {
      c.files.set('/data/bin/afar-net', 'new net')
      return { binary: '/data/bin/afar-net' }
    },
  })
  expect(line).toBe(`Updated the relay on this computer to afar-net ${CORE_RELEASE.version}.`)
  expect(c.copies).toEqual([['/data/bin/afar-net', NET + '.new']])
  expect(c.files.get(NET_UNIT_FILE)).toBe(netUnit(linux))
  expect(restarts(c)).toEqual(['afar-net.service'])
  expect(await c.$.store.get(COPIES_KEY)).toEqual({ core: PINNED, net: '/data/bin/afar-net' })
  // A Tailscale app publishes it instead: afar-net is never fetched.
  const app = computer()
  await setUp(app)
  let fetched = false
  await updateRelayHere(app.$, { canAsk: false, ...runs(app, PINNED, 'old core'), net: async () => { fetched = true; return { problem: '' } } })
  expect(fetched).toBe(false)
  expect(netAgent(linux)).toContain('127.0.0.1:8790')
})

test("doctor's line names the last update while the relay here is set up", async () => {
  const c = computer()
  await c.$.store.set(UPDATED_KEY, { at: Date.parse('2026-12-09T10:00:00Z'), text: 'Updated the relay on this computer to afar-core 0.2.0.', level: 'ok' })
  expect(await lastUpdate(c.$)).toBeUndefined()
  await setUp(c)
  expect(await lastUpdate(c.$)).toEqual({ at: Date.parse('2026-12-09T10:00:00Z'), text: 'Updated the relay on this computer to afar-core 0.2.0.', level: 'ok' })
})

/** The registry's row for a session of another process, as it stands now; `isTurn` absent, as an older Afar wrote it. */
const session = (status: string, decisionPending = false, isTurn?: boolean, agents?: number) =>
  [{ owner: 'other', summary: { sessionId: 's1', title: '', status, ...(agents && { agents }) }, seen: Date.now(), activity: Date.now(), decisionPending,
    ...(isTurn !== undefined && { isTurn }) }]

/** The sessions as `rows` from the look after `pauses` timers on; the phones open now told of each restart, in `told`. */
function sessions(rows: Record<number, ReturnType<typeof session>>) {
  const told: number[] = []
  const c: Computer = computer({ onPause: pauses => { if (rows[pauses]) void c.$.store.set('mirror.sessions', rows[pauses]) } })
  onRelayRestart(() => { told.push(c.time.pauses); return true })
  return { c, told }
}

const UPDATED = 'Updated the relay on this computer to afar-core 0.2.0.'

test('quiet means no main turn runs and nothing waits on the person: background agents and commands do not count', () => {
  expect(quietness(session('idle'))).toBe('quiet')
  // 2.1.335 says working while only background agents run; the main turn is over.
  expect(quietness(session('working', false, false, 3))).toBe('quiet')
  expect(quietness(session('working', false, true))).toBe('turning')
  // A row an older Afar wrote: its status stands in for the turn.
  expect(quietness(session('working'))).toBe('turning')
  expect(quietness(session('idle', true))).toBe('deciding')
  expect(quietness(session('waiting', false, false))).toBe('deciding')
  expect(quietness(undefined)).toBe('deciding')
})

test('an update goes while a session only runs background agents, the phones open told first', async () => {
  const { c, told } = sessions({})
  await setUp(c)
  await c.$.store.set('mirror.sessions', session('working', false, false, 2))
  expect(await updateRelayHere(c.$, { canAsk: true, ...runs(c, PINNED, 'new core') })).toBe(UPDATED)
  // Two quiet looks, then the phones hear it and get WARN_MS before the stop.
  expect(told).toEqual([1])
  expect(c.time.now - START).toBe(QUIET_LOOK_MS + WARN_MS)
  expect(restarts(c)).toEqual(['afar-relay.service'])
  onRelayRestart(undefined)
})

test('an update waits while a main turn streams to the phones, and goes once it ends', async () => {
  const { c } = sessions({ 10: session('working', false, false, 1) })
  await setUp(c)
  await c.$.store.set('mirror.sessions', session('working', false, true, 1))
  const going = updateRelayHere(c.$, { canAsk: true, ...runs(c, PINNED, 'new core') })
  expect(await going).toBe(UPDATED)
  // Ten looks with the turn running, two quiet ones after it, then the phones' moment.
  expect(c.time.now - START).toBe(11 * QUIET_LOOK_MS + WARN_MS)
  expect(c.asked).toEqual([])
  onRelayRestart(undefined)
})

test('while it waits, doctor can tell a newer relay is ready; the wait over, it cannot', async () => {
  let isReady = false
  const c: Computer = computer({ onPause: pauses => {
    if (pauses === 2) void updateWaits(c.$).then(waits => { isReady = waits })
    if (pauses === 4) void c.$.store.set('mirror.sessions', session('idle'))
  } })
  await setUp(c)
  await c.$.store.set('mirror.sessions', session('working', false, true))
  expect(await updateRelayHere(c.$, { canAsk: true, ...runs(c, PINNED, 'new core') })).toBe(UPDATED)
  expect(isReady).toBe(true)
  expect(await c.$.store.get(READY_KEY)).toBeUndefined()
  expect(await updateWaits(c.$)).toBe(false)
})

test('a pending decision or question holds the update, past the cap too', async () => {
  const cap = QUIET_CAP_MS / QUIET_LOOK_MS
  const { c, told } = sessions({ [cap + 20]: session('waiting', false, false), [cap + 40]: session('idle') })
  await setUp(c)
  await c.$.store.set('mirror.sessions', session('idle', true))
  expect(await updateRelayHere(c.$, { canAsk: true, ...runs(c, PINNED, 'new core') })).toBe(UPDATED)
  // Past the cap, the first look with nothing waiting on the person goes: no second quiet look.
  expect(told).toEqual([cap + 40])
  expect(c.time.now - START).toBe((cap + 40) * QUIET_LOOK_MS + WARN_MS)
  onRelayRestart(undefined)
})

test('a pairing code or link open on any relay holds the update like a question, past the cap too: a restart voids its ticket', async () => {
  const cap = QUIET_CAP_MS / QUIET_LOOK_MS
  const told: number[] = []
  const c: Computer = computer({ onPause: pauses => {
    // The code was used or ran out: what pairing leaves behind is an ended entry, or none.
    if (pauses === cap + 5) void c.$.store.set('relay.pairing.https://relay.example', [{ ticket: 'qr', until: Date.now() - 1 }])
  } })
  onRelayRestart(() => { told.push(c.time.pauses); return true })
  await setUp(c)
  await c.$.store.set('mirror.sessions', session('idle'))
  await c.$.store.set('relay.pairing.https://relay.example', [{ ticket: 'qr', until: Date.now() + 3_600_000 }])
  expect(await updateRelayHere(c.$, { canAsk: true, ...runs(c, PINNED, 'new core') })).toBe(UPDATED)
  expect(told).toEqual([cap + 5])
  expect(c.time.now - START).toBe((cap + 5) * QUIET_LOOK_MS + WARN_MS)
  onRelayRestart(undefined)
})

test('a main turn that never ends holds the update for 30 minutes, then it goes with a line on the phones', async () => {
  const { c, told } = sessions({})
  await setUp(c)
  await c.$.store.set('mirror.sessions', session('working', false, true))
  expect(await updateRelayHere(c.$, { canAsk: true, ...runs(c, PINNED, 'new core') })).toBe(UPDATED)
  expect(told).toEqual([QUIET_CAP_MS / QUIET_LOOK_MS])
  expect(c.time.now - START).toBe(QUIET_CAP_MS + WARN_MS)
  expect(restarts(c)).toEqual(['afar-relay.service'])
  // No phone open: nothing to wait for before the stop.
  onRelayRestart(() => false)
  const quiet = computer()
  await setUp(quiet)
  expect(await updateRelayHere(quiet.$, { canAsk: true, ...runs(quiet, PINNED, 'new core') })).toBe(UPDATED)
  expect(quiet.time.now - START).toBe(QUIET_LOOK_MS)
  onRelayRestart(undefined)
})

test('/afar relay update goes at once, with a turn running and a decision pending, under the lease, phones told first', async () => {
  const { c, told } = sessions({})
  await setUp(c)
  await c.$.store.set('mirror.sessions', session('waiting', true, true))
  const said = await updateRelayNow(c.$, { kind: 'composer' }, runs(c, PINNED, 'new core'))
  expect(said.text).toBe(UPDATING_NOW)
  // The lease is this session's while it runs: no other session starts one.
  expect(await takeUpdate(c.$, 'another')).toBe(false)
  expect(await said.done).toBe(UPDATED)
  expect(told).toEqual([0])
  expect(c.time.now - START).toBe(WARN_MS)
  expect(restarts(c)).toEqual(['afar-relay.service'])
  expect(await takeUpdate(c.$, 'another')).toBe(true)
  onRelayRestart(undefined)
})

test('/afar relay update runs only as typed at the computer, and says when there is nothing to do', async () => {
  const c = computer()
  await setUp(c)
  // A phone (by Remote Control or Afar's own command.run, a plugin's origin), Claude or a plugin: never.
  for (const origin of [{ kind: 'bridge' }, { kind: 'plugin' }, { kind: 'unclassified' }, undefined]) {
    expect(await updateRelayNow(c.$, origin, runs(c, PINNED, 'new core'))).toEqual({ text: TYPE_UPDATE_HERE })
  }
  expect(c.copies.length + c.ran.length).toBe(0)
  const none = computer()
  expect(await updateRelayNow(none.$, { kind: 'composer' }, runs(none, PINNED, 'new core'))).toEqual({ text: NOT_HERE })
  expect(await updateRelayNow(c.$, { kind: 'composer' }, runs(c, PINNED, 'old core'))).toEqual({ text: UP_TO_DATE })
})

test('/afar relay update tries again a program that failed before', async () => {
  const c = computer({ lockedCopies: 99 })
  await setUp(c)
  expect(await updateRelayHere(c.$, { canAsk: false, ...runs(c, PINNED, 'new core') })).toContain("couldn't update")
  expect(await updateRelayHere(c.$, { canAsk: false, ...runs(c, PINNED, 'new core') })).toBeUndefined()
  const said = await updateRelayNow(c.$, { kind: 'composer' }, runs(c, PINNED, 'new core'))
  expect(said.text).toBe(UPDATING_NOW)
  expect(await said.done).toContain("couldn't update")
})

test('/afar relay update while a session waits for quiet makes that session go at its next look', async () => {
  // Another process holds the lease: it is asked to go now.
  const other = computer()
  await setUp(other)
  await other.$.store.set(LEASE_KEY, { owner: 'another', until: Date.now() + LEASE_MS })
  expect(await updateRelayNow(other.$, { kind: 'composer' }, runs(other, PINNED, 'new core'))).toEqual({ text: HANDED_NOW })
  expect(await other.$.store.get(NOW_KEY)).toEqual({ owner: 'another' })
  expect(other.copies).toEqual([])

  // This process waits behind a running turn; the command typed here meanwhile makes it go.
  let asked: Promise<unknown> | undefined
  const c: Computer = computer({ onPause: pauses => {
    if (pauses === 3) asked = updateRelayNow(c.$, { kind: 'composer' }, runs(c, PINNED, 'new core'))
  } })
  await setUp(c)
  await c.$.store.set('mirror.sessions', session('working', false, true))
  expect(await updateRelayHere(c.$, { canAsk: true, ...runs(c, PINNED, 'new core') })).toBe(UPDATED)
  expect(await asked).toEqual({ text: HANDED_NOW })
  // At the look after the ask reached the store, with the turn still running: long before the cap.
  expect(c.time.pauses).toBeLessThanOrEqual(5)
  expect(restarts(c)).toEqual(['afar-relay.service'])
  expect(await c.$.store.get(NOW_KEY)).toBeUndefined()
})

test('a phone with Afar open does not hold the update: it is told first and reconnects', async () => {
  const c: Computer = computer()
  await setUp(c)
  await c.$.store.set('mirror.sessions', session('idle'))
  await c.$.store.set('mirror.ping', Date.now())
  expect(await updateRelayHere(c.$, { canAsk: true, ...runs(c, PINNED, 'new core') })).toBe('Updated the relay on this computer to afar-core 0.2.0.')
  // Two quiet looks, the phone open all along.
  expect(c.time.pauses).toBeLessThanOrEqual(3)
  expect(restarts(c)).toEqual(['afar-relay.service'])
})

test('a wait that loses its lease leaves the update, noted nowhere, to a later session', async () => {
  const c: Computer = computer({
    onPause: pauses => { if (pauses === 3) void c.$.store.set(LEASE_KEY, { owner: 'another', until: Date.now() + LEASE_MS }) },
  })
  await setUp(c)
  await c.$.store.set('mirror.sessions', session('working'))
  expect(await updateRelayHere(c.$, { canAsk: false, ...runs(c, PINNED, 'new core') })).toBeUndefined()
  expect(c.copies.length + c.logged.length).toBe(0)
  expect(await c.$.store.get(TRIED_KEY)).toBeUndefined()
  // The other holder's lease is kept; once it is gone and the sessions are quiet, the next one updates.
  expect(await c.$.store.get(LEASE_KEY)).toMatchObject({ owner: 'another' })
  await c.$.store.delete(LEASE_KEY)
  await c.$.store.set('mirror.sessions', session('idle'))
  expect(await updateRelayHere(c.$, { canAsk: false, ...runs(c, PINNED, 'new core') })).toBe('Updated the relay on this computer to afar-core 0.2.0.')
})

test('a hot reload of Afar starts no update: the process looked once already', async () => {
  const c = computer()
  expect(await updateRelayHereOnce(c.$, false)).toBe(true)
  expect(await updateRelayHereOnce(c.$, false)).toBe(false)
})

test('a hot reload onto an Afar that pins another release looks again, as does one after a build that kept no version', async () => {
  const c = computer()
  const checked = { plugin: 'afar', key: 'relayChecked' } as const
  expect(await updateRelayHereOnce(c.$, false)).toBe(true)
  const { value } = await c.$.state.get(checked) as { value: string }
  expect(value.split(';')[0]).toBe(CORE_RELEASE.version)
  for (const earlier of [value.replace(CORE_RELEASE.version, '0.0.1'), '[object Object];;']) {
    await c.$.state.set(checked, earlier)
    expect(await updateRelayHereOnce(c.$, false)).toBe(true)
    expect(await updateRelayHereOnce(c.$, false)).toBe(false)
  }
})

test('a hot reload after a rebuild at AFAR_CORE_BIN looks again, once, as does one after an older Afar looked', async () => {
  const c = computer({ env: { AFAR_CORE_BIN: BUILD }, files: { [BUILD]: 'core one' } })
  expect(await updateRelayHereOnce(c.$, false)).toBe(true)
  expect(await updateRelayHereOnce(c.$, false)).toBe(false)
  c.files.set(BUILD, 'core number two')
  expect(await updateRelayHereOnce(c.$, false)).toBe(true)
  expect(await updateRelayHereOnce(c.$, false)).toBe(false)

  const older = computer()
  await older.$.state.set({ plugin: 'afar', key: 'relayChecked' } as const, true)
  expect(await updateRelayHereOnce(older.$, false)).toBe(true)
})

test('a running session looks again every few minutes, so a program rebuilt while it runs reaches the relay with no restart', async () => {
  const c = computer({ env: { AFAR_CORE_BIN: BUILD }, files: { [BUILD]: 'core one' } })
  const timers: { ms: number; fn: () => void }[] = []
  const $ = { ...c.$, clock: { ...c.$.clock, every: (ms: number, fn: () => void) => { timers.push({ ms, fn }); return { cancel() {} } } } }
  expect(await updateRelayHereOnce($, false)).toBe(true)
  recheckRelayHere($)
  expect(timers.map(timer => timer.ms)).toEqual([RECHECK_MS])
  // Nothing new: the look finds the programs it saw and starts nothing.
  expect(await updateRelayHereOnce($, false)).toBe(false)
  // A rebuild in place: the next look sees it, once.
  c.files.set(BUILD, 'core number two')
  timers[0]!.fn()
  for (let i = 0; i < 20; i++) await Promise.resolve()
  expect(await updateRelayHereOnce($, false)).toBe(false)
  expect(await $.state.get({ plugin: 'afar', key: 'relayChecked' } as const)).toMatchObject({ value: expect.stringContaining(String('core number two'.length)) })
})

test('after the restart the relay is checked here and at its public address, and said back quietly within a minute', async () => {
  const quick = computer({ publicInfo: now => (now - START >= 30_000 ? { afar: 1 } : undefined) })
  await setUp(quick)
  expect(await updateRelayHere(quick.$, { canAsk: false, ...runs(quick, PINNED, 'new core') })).toBe('Updated the relay on this computer to afar-core 0.2.0.')
  expect(quick.logged).toHaveLength(1)

  // Longer: phones are reconnecting, then a second line once they can.
  const slow = computer({ publicInfo: now => (now - START >= CALM_MS + 30_000 ? { afar: 1 } : undefined) })
  await setUp(slow)
  const line = await updateRelayHere(slow.$, { canAsk: false, ...runs(slow, PINNED, 'new core') })
  expect(slow.logged).toEqual([
    'Afar updated the relay on this computer and started it again; phones are reconnecting.',
    'Updated the relay on this computer to afar-core 0.2.0; phones reach it again.',
  ])
  expect(line).toBe(slow.logged[1])
  expect(await lastUpdate(slow.$)).toMatchObject({ text: line, level: 'ok' })
})

test('a relay still unreachable after a few minutes is said as something to fix, with what is wrong', async () => {
  const unpublished = computer({ publicInfo: () => undefined })
  await setUp(unpublished)
  await unpublished.$.store.set(HERE_KEY, { base: PUBLIC, port: 8790, builtIn: true })
  const line = await updateRelayHere(unpublished.$, { canAsk: false, ...runs(unpublished, PINNED, 'new core') })
  expect(line).toBe(`The relay on this computer runs afar-core 0.2.0, but phones have not reached it at ${PUBLIC} for 4 minutes: ` +
    "Afar's built-in Tailscale node does not publish it. Set it up again from /afar relay.")
  expect(unpublished.logged).toHaveLength(2)
  expect(unpublished.time.now - START).toBeGreaterThanOrEqual(DOWN_MS)
  expect(await lastUpdate(unpublished.$)).toMatchObject({ text: line, level: 'fix' })

  const silent = computer({ info: () => undefined })
  await setUp(silent)
  expect(await updateRelayHere(silent.$, { canAsk: false, ...runs(silent, PINNED, 'new core') }))
    .toBe('Afar updated the relay on this computer, but it has not answered at http://127.0.0.1:8790 for 4 minutes. ' +
      'Its service starts it again every 10 seconds; if it stays down, set it up again from /afar relay.')
})

test('an update keeps the relay data: the rooms in its data folder are never touched, and it starts on the same data, port and origins', async () => {
  const rooms = { [FOLDER + '/data/rooms.sqlite']: 'paired rooms', [FOLDER + '/data/tickets.json']: '{"t":1}' }
  const c = computer({ files: rooms })
  await setUp(c)
  expect(await updateRelayHere(c.$, { canAsk: false, ...runs(c, PINNED, 'new core') })).toBe(UPDATED)
  // Only the program was copied over; every file under data holds what it held.
  expect(c.copies).toEqual([[PINNED, CORE + '.new']])
  for (const [path, text] of Object.entries(rooms)) expect(c.files.get(path)).toBe(text)
  const unit = c.files.get(RELAY_UNIT_FILE)!
  expect(unit).toContain(`"--data" "${FOLDER}/data"`)
  expect(unit).toContain('"--port" "8790"')
  expect(unit).toContain(`"--allow-origin" "${ORIGIN}"`)
  // Nothing removed a file of the relay's.
  expect(c.ran.filter(r => /\brm\b|Remove-Item|rmdir/.test(r.argv.join(' ')))).toEqual([])
})

test('right after the person updated Afar, the relay here follows at once, a turn running or not', async () => {
  const { c, told } = sessions({})
  await setUp(c)
  await c.$.store.set('mirror.sessions', session('working', false, true, 1))
  expect(await updateRelayHere(c.$, { canAsk: true, ...runs(c, PINNED, 'new core') }, true)).toBe(UPDATED)
  // No looks for quiet: only the phones' moment before the stop.
  expect(c.time.now - START).toBe(WARN_MS)
  expect(told).toEqual([0])
  expect(restarts(c)).toEqual(['afar-relay.service'])
  onRelayRestart(undefined)
})

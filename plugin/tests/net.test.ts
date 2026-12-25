import type { EngineInterface, HttpInit } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import { loadConfig, PUBLIC } from '../src/config'
import { createIdentity } from '../src/identity/index'
import { CHOICES, relayFlow, relayHere } from '../src/own-relay/flow'
import { BUILT_IN, builtInQuestion, HERE_KEY, HERE_YES, namedNetQuestion } from '../src/own-relay/home'
import {
  ADMIN_MACHINES, expiryLine, netStep, parseNetStatus, POLL_MS, publicBase, tailscalePage, waitForNet,
} from '../src/own-relay/net'
import { BUILT_IN_STEPS } from '../src/own-relay/steps'
import {
  installNetService, NET_LABEL, NET_TASK, NET_UNIT, netAgent, netCommand, netUnit, removeNetService, WINDOWS_NET_RUN, WINDOWS_NET_STOP,
} from '../src/own-relay/net-service'
import { netStatusText, OFF_QUESTION, remindAboutNet, serveNetTool, stepForClaude, TURN_OFF, TURN_OFF_SIGN_OUT } from '../src/own-relay/net-tool'
import { OFF_TEXT } from '../src/own-relay/off'
import { installRelayTools, RELAY_TOOL_NAMES, registerRelayTools } from '../src/own-relay/tools'
import { HOME_RELAY_PORT, type RelayPlan } from '../src/own-relay/service'
import { mirroredQuestion, type PhoneMay } from '../src/mirror/asks'
import { createTicket, exportPublicKey, generateKeyPair } from '../src/vendor/deps.js'
import { localStore } from './mirror-store'

// The relay on this computer published by afar-net, the Tailscale node built
// into Afar: its service, its states, the setup with no Tailscale app, and
// the net_status and net_setup tools. The download is in net-download.test.ts.

const FOLDER = '/home/me/.claude/afar-relay'
const NET = FOLDER + '/afar-net'
const STATE = FOLDER + '/net'
const BASE = 'https://afar.tail1234.ts.net'
const LOGIN = 'https://login.tailscale.com/a/abc123'
const FUNNEL = 'https://login.tailscale.com/f/funnel?node=nAbc'
const ROOM = '0123456789abcdef0123456789abcdef'
/** AFAR_NET_BIN's node and AFAR_CORE_BIN's helper as paired() names them, as the questions name both. */
const NAMED_NET = namedNetQuestion('/opt/afar/afar-net', '/opt/afar/afar-core')
const linux: RelayPlan = { os: 'linux', folder: FOLDER, separator: '/', home: '/home/me', helper: '/opt/afar/afar-core', port: HOME_RELAY_PORT,
  origin: PUBLIC.appOrigin }
const windows: RelayPlan = { ...linux, os: 'windows', folder: 'C:\\Users\\me\\.claude\\afar-relay', separator: '\\', home: 'C:\\Users\\me' }
const mac: RelayPlan = { ...linux, os: 'mac', folder: '/Users/me & co/.claude/afar-relay', home: '/Users/me & co' }

type Ran = { exitCode: number | null; stdout: string; stderr: string }
type Run = { argv: string[]; env?: Record<string, string> }
const ok = (stdout = ''): Ran => ({ exitCode: 0, stdout, stderr: '' })

/**
 * A Linux computer with no Tailscale app: its commands, files, store and
 * network are fakes; `afar-net status` answers `statuses` one after another,
 * the last one again once they run out.
 */
function machine(options: { env?: Record<string, string>; statuses?: object[]; answers?: string[]; files?: string[];
  answer?: (argv: readonly string[]) => Ran | undefined; verdict?: { decision: string; reason?: string } } = {}) {
  const runs: Run[] = []
  const writes = new Map<string, string>()
  const copies: [string, string][] = []
  const files = new Set(options.files ?? [])
  const requests: { url: string; method: string; body?: unknown }[] = []
  const asked: string[] = []
  /** What a paired phone could do with each question as it was asked (mirror/asks.ts). */
  const phones: (PhoneMay | undefined)[] = []
  const answers = [...(options.answers ?? [])]
  const statuses = [...(options.statuses ?? [])]
  const logs: string[] = []
  const registered: unknown[] = []
  const $ = {
    store: localStore(),
    state: { get: async () => ({ value: undefined, version: 0 }), set: async () => ({ isSet: true, version: 1 }) },
    env: { get: async (name: string) => ({ HOME: '/home/me', ...options.env } as Record<string, string>)[name] },
    clock: { sleep: async () => {}, after: () => ({ cancel() {} }) },
    fs: {
      write: async (path: string, text: string) => { writes.set(path, text); files.add(path) },
      stat: async () => { throw new Error('missing') },
      copy: async (from: string, to: string) => { copies.push([from, to]); files.add(to) },
      exists: async (path: string) => files.has(path),
    },
    process: { run: async (argv: readonly string[], init?: { env?: Record<string, string> }) => {
      runs.push({ argv: [...argv], ...(init?.env && { env: init.env }) })
      const answered = options.answer?.(argv)
      if (answered) return answered
      if (argv[0] === 'uname') return ok('Linux\n')
      if (argv[0] === 'docker' || /tailscale/i.test(argv[0]!)) return { exitCode: 127, stdout: '', stderr: 'not found' }
      if (argv[0] === NET && argv[1] === 'status') {
        const next = statuses.length > 1 ? statuses.shift() : statuses[0]
        return ok(next ? JSON.stringify(next) + '\n' : '')
      }
      return ok()
    } },
    tool: {
      register: async (spec: unknown) => { registered.push(spec) },
      check: async () => options.verdict ?? { decision: 'ask' },
    },
    ui: {
      ask: async (question: string) => {
        asked.push(question)
        phones.push(mirroredQuestion({ questions: [{ question, options: [] }] })?.phone)
        const answer = answers.shift()
        if (answer === undefined) throw new Error('dismissed')
        return answer
      },
      log: (text: string) => { logs.push(text) },
    },
    http: { async fetch(input: string, init: HttpInit = {}) {
      const url = new URL(input)
      requests.push({ url: url.origin + url.pathname, method: init.method ?? 'GET', ...(init.body !== undefined && { body: JSON.parse(String(init.body)) }) })
      const reply = (value: unknown, status = 200) => ({ ok: status < 300, status, text: JSON.stringify(value), headers: {} })
      if (url.pathname === '/v1/info') return reply({ afar: 1, version: '0.1.0', origins: [PUBLIC.appOrigin] })
      if (url.pathname === '/v1/rooms') return reply({ room: JSON.parse(String(init.body)).room ?? 'e'.repeat(32) }, 201)
      if (url.pathname.endsWith('/devices') && init.method === 'POST') return reply({ ok: true }, 201)
      if (url.pathname.endsWith('/send')) {
        const frames = JSON.parse(String(init.body)) as { seq: number }[]
        return reply(frames.map((f, i) => ({ t: 'stored', from: 'computer', seq: f.seq, rseq: i + 1 })))
      }
      return reply({ error: 'not-found' }, 404)
    } },
  } as unknown as EngineInterface
  return { $, runs, writes, copies, files, requests, asked, phones, logs, registered, statuses }
}

/** The same computer with one phone paired on the shared relay, and afar-core and afar-net by full path. */
async function paired(options: Parameters<typeof machine>[0] = {}) {
  const m = machine({ ...options, env: { AFAR_CORE_BIN: '/opt/afar/afar-core', AFAR_NET_BIN: '/opt/afar/afar-net', ...options.env } })
  await m.$.store.set('relay.room.' + PUBLIC.relayUrl, { room: ROOM, token: 'AAAA' })
  const identity = createIdentity(m.$)
  const keys = await generateKeyPair()
  const ticket = await createTicket({ room: ROOM, relay: PUBLIC.relayUrl, machinePublicKey: (await identity.machineKeys()).publicKey })
  await identity.addDevice({ deviceId: 'iphone', label: 'iphone · Safari', publicKey: await exportPublicKey(keys.publicKey),
    addedAt: Date.now(), ticketId: ticket.ticketId, ticketSecret: ticket.secret })
  return { ...m, identity }
}

const FAR = new Date(Date.now() + 170 * 24 * 60 * 60_000).toISOString()
const SIGN_IN_STATES = [
  { state: 'starting', running: true },
  { state: 'needs-login', url: LOGIN, running: true },
  { state: 'needs-funnel', url: FUNNEL, text: 'Funnel is not enabled on your tailnet.\nTo enable, visit:', running: true },
  { state: 'ready', url: BASE, keyExpiry: FAR, running: true },
]

test('afar-net status lines are read as its states, and anything else is not', () => {
  expect(parseNetStatus('{"state":"starting"}\n{"state":"needs-login","url":"' + LOGIN + '","running":true}\n'))
    .toEqual({ state: 'needs-login', url: LOGIN, running: true })
  expect(parseNetStatus('{"state":"ready","url":"' + BASE + '","keyExpiry":"2027-06-06T00:00:00Z","extra":1}'))
    .toEqual({ state: 'ready', url: BASE, keyExpiry: '2027-06-06T00:00:00Z' })
  for (const junk of ['', 'not json', '{"state":"dancing"}', '{"url":"x"}', '[1]']) expect(parseNetStatus(junk)).toBeUndefined()
})

test('only Tailscale\'s own https pages become links, and only a ts.net origin becomes the relay', () => {
  expect(tailscalePage(LOGIN)).toBe(LOGIN)
  expect(tailscalePage('https://tailscale.com/kb/1223/funnel')).toBe('https://tailscale.com/kb/1223/funnel')
  for (const bad of ['http://login.tailscale.com/a/x', 'https://login.tailscale.com.evil.example/a', 'https://user@login.tailscale.com/a',
    'https://example.com', 'javascript:alert(1)', undefined]) expect(tailscalePage(bad)).toBeUndefined()
  expect(publicBase({ state: 'ready', url: BASE })).toBe(BASE)
  expect(publicBase({ state: 'ready', url: BASE + '/' })).toBe(BASE)
  for (const url of ['http://afar.tail1234.ts.net', 'https://afar.example.com', BASE + '/x', BASE + '?x=1']) {
    expect(publicBase({ state: 'ready', url })).toBeUndefined()
  }
  expect(publicBase({ state: 'needs-login', url: BASE })).toBeUndefined()
})

test('each state reads as one line with at most one page to open', () => {
  expect(netStep({ state: 'needs-login', url: LOGIN })).toEqual({ link: LOGIN, isSignIn: true, text: expect.stringContaining('Sign in to Tailscale') })
  expect(netStep({ state: 'needs-approval', url: ADMIN_MACHINES })).toMatchObject({ link: ADMIN_MACHINES })
  const funnel = netStep({ state: 'needs-funnel', url: FUNNEL, text: 'Funnel is not enabled.\nTo enable, visit:' })
  expect(funnel.link).toBe(FUNNEL)
  expect(funnel.text).toContain('Tailscale says: Funnel is not enabled. To enable, visit:')
  expect(netStep({ state: 'needs-login', url: 'https://evil.example/a' }).link).toBeUndefined()
  expect(netStep({ state: 'error', error: 'Funnel did not start' }).text).toContain('Funnel did not start')
  expect(netStep(undefined)).toEqual({ text: "Starting Afar's built-in Tailscale node…" })
})

test('a key that expires within a month is said with the day and the toggle that stops it', () => {
  const now = Date.parse('2026-12-08T00:00:00Z')
  expect(expiryLine('2026-12-20T10:00:00Z', now)).toBe('Tailscale asks this computer to sign in again on 2026-12-20. To stop that, ' +
    `choose Disable key expiry for the "afar" machine at ${ADMIN_MACHINES}.`)
  expect(expiryLine('2027-06-06T00:00:00Z', now)).toBeUndefined()
  expect(expiryLine(undefined, now)).toBeUndefined()
})

test('the node runs from the relay folder, publishes the relay port, and keeps its keys in net/', () => {
  expect(netCommand(linux)).toEqual([NET, 'up', '--relay', '127.0.0.1:8788', '--state', STATE, '--hostname', 'afar'])
  const odd = { ...linux, folder: '/home/me/odd "dir" $HOME %h' }
  expect(netUnit(odd)).toContain('ExecStart="/home/me/odd \\"dir\\" $$HOME %%h/afar-net" "up" "--relay" "127.0.0.1:8788" "--state" ' +
    '"/home/me/odd \\"dir\\" $$HOME %%h/net" "--hostname" "afar"\n')
  expect(netUnit(linux)).toContain('Restart=always\n')
  // Its state lines carry the one-time sign-in page: none of its output goes to the user journal.
  expect(netUnit(linux)).toContain('\nStandardOutput=null\nStandardError=null\n')
  const plist = netAgent(mac)
  expect(plist).toContain(`<key>Label</key><string>${NET_LABEL}</string>`)
  expect(plist).toContain('<string>/Users/me &amp; co/.claude/afar-relay/afar-net</string><string>up</string>')
  expect(plist).toContain('<key>KeepAlive</key><true/>')
})

test('the Windows run script checks its folder first, reads only the port beside it, and runs the node hidden', () => {
  expect(WINDOWS_NET_RUN).not.toContain('C:\\Users')
  expect(WINDOWS_NET_RUN.indexOf('GetAccessRules')).toBeGreaterThan(0)
  expect(WINDOWS_NET_RUN.indexOf('GetAccessRules')).toBeLessThan(WINDOWS_NET_RUN.indexOf("'.json'"))
  expect(WINDOWS_NET_RUN).toContain('$port = [int]$settings.port')
  // A logon task leaves its program below normal: the node carrying the phones' link runs above normal.
  expect(WINDOWS_NET_RUN.indexOf('[System.Diagnostics.ProcessPriorityClass]::AboveNormal')).toBeGreaterThan(WINDOWS_NET_RUN.indexOf('::Start($info)'))
  // Its own name says which identity it runs: afar-net.ps1 the first, with today's files and machine name.
  expect(WINDOWS_NET_RUN).toContain("$hostname = if ($suffix) { $suffix.Substring(1) } else { 'afar' }")
  expect(WINDOWS_NET_RUN).toContain(`' --state "' + $state + '" --hostname ' + $hostname`)
  expect(WINDOWS_NET_RUN.indexOf("-cnotmatch '^(-[a-z0-9]")).toBeLessThan(WINDOWS_NET_RUN.indexOf('$settings ='))
  expect(WINDOWS_NET_RUN).toContain('CreateNoWindow = $true')
  expect(WINDOWS_NET_STOP).toContain("-like '* up --relay *'")
})

/** What the first identity's stop reads: its pid file, run script and machine name. */
const FIRST_STOP = { AFAR_NET_PID: 'net.pid', AFAR_NET_SCRIPT: 'afar-net.ps1', AFAR_NET_HOSTNAME: 'afar' }

test('stopping a node also ends one an earlier setup left running from this folder under this name, whatever its pid file says', () => {
  // Its loop first, by its own script's path, so it starts nothing again; then the node, by its copy here and its name.
  const loop = WINDOWS_NET_STOP.indexOf('Join-Path $env:AFAR_LAUNCH_DIR $env:AFAR_NET_SCRIPT')
  const node = WINDOWS_NET_STOP.indexOf("Join-Path $env:AFAR_LAUNCH_DIR 'afar-net.exe'")
  expect(loop).toBeGreaterThan(WINDOWS_NET_STOP.indexOf('Stop-ScheduledTask'))
  expect(node).toBeGreaterThan(loop)
  expect(WINDOWS_NET_STOP).toContain('$_.ExecutablePath -ieq $program')
  expect(WINDOWS_NET_STOP).toContain("' --hostname ' + [regex]::Escape($env:AFAR_NET_HOSTNAME) + '\\s*$'")
  // Nothing outside the identity's own files: no stop by a program's name alone.
  expect(WINDOWS_NET_STOP).not.toMatch(/Stop-Process -Name|Get-Process afar/)
})

test('another identity\'s stop names its own script and machine name, so the first one keeps running', async () => {
  const win = machine({ env: { SystemRoot: 'C:\\Windows' } })
  await removeNetService(win.$, windows, 'work')
  expect(win.runs[0]!.env).toMatchObject({ AFAR_NET_PID: 'net-work.pid', AFAR_NET_SCRIPT: 'afar-net-work.ps1', AFAR_NET_HOSTNAME: 'work' })
})

test('each OS starts the node with the relay\'s machinery, and removal stops it', async () => {
  const win = machine({ env: { SystemRoot: 'C:\\Windows' } })
  expect(await installNetService(win.$, windows, 'C:\\data\\bin\\afar-net.exe')).toBe('started')
  expect(win.runs[0]!.env).toEqual({ AFAR_LAUNCH_TASK: NET_TASK, AFAR_LAUNCH_DIR: windows.folder, ...FIRST_STOP })
  expect(win.copies).toEqual([['C:\\data\\bin\\afar-net.exe', 'C:\\Users\\me\\.claude\\afar-relay\\afar-net.exe']])
  expect(JSON.parse(win.writes.get('C:\\Users\\me\\.claude\\afar-relay\\net.json')!)).toEqual({ port: 8788 })
  expect(win.writes.get('C:\\Users\\me\\.claude\\afar-relay\\afar-net.ps1')).toBe(WINDOWS_NET_RUN)
  expect(win.runs.at(-1)!.env).toEqual({ AFAR_LAUNCH_TASK: NET_TASK, AFAR_LAUNCH_SCRIPT: 'C:\\Users\\me\\.claude\\afar-relay\\afar-net.ps1' })
  win.runs.length = 0
  expect(await removeNetService(win.$, windows)).toBe(true)
  expect(win.runs[0]!.env).toEqual({ AFAR_LAUNCH_TASK: NET_TASK, AFAR_LAUNCH_DIR: windows.folder, ...FIRST_STOP, AFAR_NET_REMOVE: '1' })

  const apple = machine()
  expect(await installNetService(apple.$, mac, '/data/bin/afar-net')).toBe('started')
  expect(apple.writes.get('/Users/me & co/Library/LaunchAgents/dev.afar.net.plist')).toBe(netAgent(mac))
  expect(apple.runs.some(run => run.argv[0] === 'chmod' && run.argv[2] === '/Users/me & co/.claude/afar-relay/afar-net.new')).toBe(true)

  const penguin = machine()
  expect(await installNetService(penguin.$, linux, '/data/bin/afar-net')).toBe('started')
  expect(penguin.writes.get('/home/me/.config/systemd/user/afar-net.service')).toBe(netUnit(linux))
  expect(penguin.runs.find(run => run.argv[2]?.includes('systemctl --user enable'))!.argv.at(-1)).toBe(NET_UNIT)
  const broken = machine({ answer: argv => argv[0] === 'sh' && argv[2]!.includes('enable') ? { exitCode: 1, stdout: '', stderr: '' } : undefined })
  expect(await installNetService(broken.$, linux, '/data/bin/afar-net')).toBe('failed')
})

test('waiting shows each step that needs the person once, with its page, and ends at the public address', async () => {
  const m = machine({ statuses: [SIGN_IN_STATES[1]!, SIGN_IN_STATES[1]!, SIGN_IN_STATES[2]!, SIGN_IN_STATES[3]!] })
  const shown: [string, string | undefined][] = []
  const lines: string[] = []
  const done = await waitForNet(m.$, linux, { progress: (text, link) => shown.push([text, link]), log: text => lines.push(text) })
  expect(done).toEqual({ base: BASE })
  expect(shown.map(([, link]) => link)).toEqual([LOGIN, FUNNEL])
  expect(lines).toEqual([expect.stringContaining('\n' + LOGIN), expect.stringContaining('\n' + FUNNEL)])
  expect(m.runs.every(run => run.argv.join(' ') === `${NET} status --state ${STATE}`)).toBe(true)
})

test("the node is read every second, and each state marks its step on the checklist: steps of the person's say they wait on them", async () => {
  expect(POLL_MS).toBe(1000)
  const m = machine({ statuses: SIGN_IN_STATES })
  const stages: [number, string | undefined][] = []
  const done = await waitForNet(m.$, linux, { stage: (names, at, wait) => { expect(names).toEqual(BUILT_IN_STEPS); stages.push([at, wait]) } })
  expect(done).toMatchObject({ base: BASE })
  expect(stages).toEqual([[0, 'network'], [1, 'yours'], [2, 'yours']])
})

test('a node that never reports, or a sign-in that never comes, ends the wait with what to do', async () => {
  const silent = machine({ statuses: [{ state: 'stopped', running: false }] })
  expect(await waitForNet(silent.$, linux, {})).toMatchObject({ isError: true, text: expect.stringContaining('did not start') })
  const waiting = machine({ statuses: [{ state: 'needs-login', url: LOGIN, running: true }] })
  expect(await waitForNet(waiting.$, linux, {}, 30_000)).toMatchObject({ isError: true, text: expect.stringContaining('within 15 minutes') })
})

test('a wait the person left for another way ends at once, the node running on as after a timeout', async () => {
  const m = machine({ statuses: [{ state: 'needs-login', url: LOGIN, running: true }] })
  const stop = new AbortController()
  const shown: string[] = []
  // The sign-in page shows, then the person picks the quick start in the pane (own-relay/first.ts).
  const done = await waitForNet(m.$, linux, { progress: text => { shown.push(text); stop.abort() }, signal: stop.signal })
  expect(done).toEqual({ text: 'Nothing changed.', isError: true })
  expect(m.runs).toHaveLength(1)
  expect(shown).toHaveLength(1)
  expect(m.runs.some(run => run.argv.includes('logout') || run.argv[2]?.includes('disable'))).toBe(false)
})

test('with no Tailscale app, a yes runs the relay and the built-in node, shows its pages, then makes the room and moves the phones', async () => {
  const c = await paired({ answers: [HERE_YES], statuses: SIGN_IN_STATES })
  const shown: (string | undefined)[] = []
  const said = await relayHere(c.$, { identity: c.identity, progress: (_text, link) => shown.push(link), log: text => c.logs.push(text) })
  expect(c.asked).toEqual([NAMED_NET])
  // A node AFAR_NET_BIN names, which no pin checks, is the computer's yes alone: the phones only show it.
  expect(c.phones).toEqual(['show'])
  expect(said).toMatchObject({ isMoved: true, text: expect.stringContaining(`Afar now uses ${BASE}.`) })
  expect(c.copies).toEqual([['/opt/afar/afar-core', FOLDER + '/afar-core.new'], ['/opt/afar/afar-net', NET + '.new']])
  expect(c.writes.get('/home/me/.config/systemd/user/afar-net.service')).toBe(netUnit(linux))
  expect(shown.filter(Boolean)).toEqual([LOGIN, FUNNEL])
  expect(c.logs.some(line => line.includes(LOGIN))).toBe(true)
  // The room is made through loopback once the public address is known, under the id the phone knows.
  expect(c.requests.filter(r => r.url.endsWith('/v1/rooms')))
    .toEqual([{ url: 'http://127.0.0.1:8788/v1/rooms', method: 'POST', body: { computerTokenHash: expect.any(String), room: ROOM } }])
  expect(c.requests.some(r => r.url === `${BASE}/v1/rooms/${ROOM}/devices` && r.method === 'POST')).toBe(true)
  expect((await loadConfig(c.$)).relayUrl).toBe(BASE)
  expect(await c.$.store.get(HERE_KEY)).toEqual({ base: BASE, port: 8788, builtIn: true })
})

test('Go ahead in the pane under the named programs is the yes: no dialog, the checklist runs to its end, and the address is checked once', async () => {
  const c = await paired({ statuses: SIGN_IN_STATES })
  const stages: [number, string | undefined][] = []
  const said = await relayHere(c.$, { identity: c.identity, log: text => c.logs.push(text),
    stage: (_names, at, wait) => stages.push([at, wait]) }, undefined, { isPressed: true, isConfirmed: true })
  expect(c.asked).toEqual([])
  expect(said).toMatchObject({ isMoved: true })
  expect(stages).toEqual([[0, 'network'], [0, 'network'], [1, 'yours'], [2, 'yours'], [3, 'network'], [4, 'network'], [-1, undefined]])
  // The public address answered once while the setup waited; the move does not ask it again.
  expect(c.requests.filter(r => r.url === `${BASE}/v1/info`)).toHaveLength(1)
  // The node was started before the relay answered on its loopback port: the two overlap.
  const node = c.runs.findIndex(run => run.argv[0] === NET && run.argv[1] === 'status')
  const local = c.requests.findIndex(r => r.url.startsWith('http://127.0.0.1'))
  expect(node).toBeGreaterThan(-1)
  expect(local).toBeGreaterThan(-1)
})

test('pressed in the pane without Go ahead, a named program is still asked about by its path', async () => {
  const c = await paired({ statuses: SIGN_IN_STATES })
  expect(await relayHere(c.$, { identity: c.identity, log: () => {} }, undefined, { isPressed: true })).toEqual({ text: 'Nothing changed.' })
  expect(c.asked).toEqual([NAMED_NET])
})

test('a no, or a node that cannot be had, changes nothing', async () => {
  const no = await paired({ answers: ['No'], statuses: SIGN_IN_STATES })
  expect(await relayHere(no.$, { identity: no.identity, log: () => {} })).toEqual({ text: 'Nothing changed.' })
  expect(no.copies.length + no.writes.size).toBe(0)
  // A bare name or a network path is never run: without a pinned release there is no built-in node, and the app's install line is said instead.
  for (const named of ['afar-net', '//host/share/afar-net.exe', '\\\\host\\share\\afar-net.exe']) {
    const relative = await paired({ env: { AFAR_NET_BIN: named }, answers: [HERE_YES] })
    expect(await relayHere(relative.$, { identity: relative.identity, log: () => {} })).toMatchObject({ isError: true, text: expect.stringContaining('Install Tailscale') })
    expect(relative.asked).toEqual([])
  }
})

test('with the Tailscale app running, the person can still pick the built-in node in the same question', async () => {
  const status = JSON.stringify({ BackendState: 'Running', Self: { DNSName: 'box.tail1.ts.net.' } })
  const c = await paired({ answers: [CHOICES.home, BUILT_IN, HERE_YES], statuses: SIGN_IN_STATES,
    answer: argv => argv[0] === 'tailscale' && argv[1] === 'status' ? ok(status) : undefined })
  const said = await relayFlow(c.$, { identity: c.identity, log: () => {} })
  expect(c.asked).toHaveLength(3)
  expect(c.asked[1]).toContain('publish it at https://box.tail1.ts.net with Tailscale Funnel')
  // Picking the built-in node with a node AFAR_NET_BIN names still asks, by its path.
  expect(c.asked[2]).toBe(NAMED_NET)
  // Where the relay runs is a phone's to answer too; a go-ahead that runs AFAR_CORE_BIN's or AFAR_NET_BIN's program is not.
  expect(c.phones).toEqual(['answer', 'show', 'show'])
  expect(said).toMatchObject({ isMoved: true, text: expect.stringContaining(`Afar now uses ${BASE}.`) })
  expect(c.runs.some(run => run.argv[1] === 'funnel')).toBe(false)
  expect(await c.$.store.get(HERE_KEY)).toEqual({ base: BASE, port: 8788, builtIn: true })
})

test("the relay here is a phone's to answer only while what it runs is pinned: AFAR_CORE_BIN's program is named, for the computer alone", async () => {
  const here = { docker: false, tailnet: { cli: 'tailscale', address: 'https://box.tail1.ts.net' } }
  const core = 'with the program at /opt/afar/afar-core, which AFAR_CORE_BIN names and Afar does not check, start it again'
  const named = await paired({ answers: ['No'] })
  expect(await relayHere(named.$, { identity: named.identity, log: () => {} }, here)).toEqual({ text: 'Nothing changed.' })
  expect(named.asked[0]).toContain(core)
  expect(named.phones).toEqual(['show'])
  // afar-core from this release, checked against its pin: the phones may answer, and no path is said.
  const pinned = await paired({ answers: ['No'], env: { AFAR_CORE_BIN: '' } })
  await relayHere(pinned.$, { identity: pinned.identity, log: () => {} }, here)
  expect(pinned.asked[0]).toBe('Afar will run its relay on this computer, start it again at each login, publish it at ' +
    'https://box.tail1.ts.net with Tailscale Funnel, and move your phones there. Go ahead?')
  expect(pinned.phones).toEqual(['answer'])
  // The built-in node's question names every program it would run unchecked, AFAR_NET_BIN's alone too.
  expect(builtInQuestion('/opt/afar/afar-core')).toContain(core)
  expect(builtInQuestion()).not.toContain('AFAR_CORE_BIN')
  expect(NAMED_NET).toContain(core)
  const netOnly = await paired({ answers: ['No'], env: { AFAR_CORE_BIN: '' } })
  await relayHere(netOnly.$, { identity: netOnly.identity, log: () => {} })
  expect(netOnly.asked).toEqual([namedNetQuestion('/opt/afar/afar-net')])
  expect(netOnly.asked[0]).not.toContain('AFAR_CORE_BIN')
  expect(netOnly.phones).toEqual(['show'])
})

test('Claude gets net_status and net_setup with the relay tools, served at tool.call after the deny rules', async () => {
  const m = machine()
  expect(await registerRelayTools(m.$)).toBe(true)
  expect(m.registered.map(spec => (spec as { name: string }).name).slice(-2)).toEqual(['net_status', 'net_setup'])
  expect(JSON.stringify(m.registered)).toContain('Make Afar work with no server at all')
  let hook: ((...args: unknown[]) => Promise<unknown>) | undefined
  installRelayTools(((event: string, filter: { tool: string[] }, fn: typeof hook) => {
    expect(event).toBe('tool.call')
    expect(filter.tool).toEqual([...RELAY_TOOL_NAMES])
    hook = fn
  }) as never)
  const denied = machine({ verdict: { decision: 'deny', reason: 'Not here.' } })
  expect(await hook!(denied.$, { tool: 'mcp__afar__net_setup' })).toEqual({ deny: 'Not here.' })
  expect(denied.asked).toEqual([])
})

test('net_setup asks first, then answers once the pane shows the sign-in page, which never reaches Claude', async () => {
  const c = await paired({ answers: [HERE_YES], statuses: SIGN_IN_STATES.slice(0, 2) })
  const reply = await serveNetTool(c.$, { tool: 'mcp__afar__net_setup' }) as { result: string }
  expect(c.asked).toEqual([NAMED_NET])
  expect(reply.result).not.toContain(LOGIN)
  expect(reply.result).not.toContain('login.tailscale.com')
  expect(reply.result).toContain('The sign-in page is in the Afar pane on this computer, as a link and a QR code.')
  expect(reply.result).toContain('do not sign in for them')
  // The page itself is the person's: the pane's link and QR code, and a line of the computer's own.
  expect(c.logs.some(line => line.includes(LOGIN))).toBe(true)
})

test('net_setup answered no changes nothing, whatever an earlier setup still shows', async () => {
  const no = await paired({ answers: ['No'] })
  expect(await serveNetTool(no.$, { tool: 'mcp__afar__net_setup' })).toEqual({ result: 'Nothing changed.' })
  expect(no.copies.length + no.writes.size).toBe(0)
})

test('net_status says what is set up and where the phones go, and changes nothing', async () => {
  const none = machine()
  const text = await netStatusText(none.$)
  expect(text).toContain("Afar's built-in Tailscale node is not set up on this computer. net_setup sets it up")
  expect(text).toContain(`The phones use ${PUBLIC.relayUrl}.`)
  const ready = machine({ files: [NET], statuses: [{ state: 'ready', url: BASE, running: true, keyExpiry: new Date(Date.now() + 5 * 86_400_000).toISOString() }] })
  await ready.$.store.set(HERE_KEY, { base: BASE, port: 8788, builtIn: true })
  const said = await netStatusText(ready.$)
  expect(said).toContain(`publishes the relay here at ${BASE}.`)
  expect(said).toContain('Disable key expiry')
  expect(ready.runs.every(run => run.argv[1] === 'status' || run.argv[0] === 'uname')).toBe(true)
})

test('net_setup off waits until the phones use another relay, asks with No first, then turns the whole relay here off', async () => {
  const inUse = machine({ files: [NET] })
  await inUse.$.store.set(HERE_KEY, { base: BASE, port: 8788, builtIn: true })
  await inUse.$.store.set('relay.url', BASE)
  expect(await serveNetTool(inUse.$, { tool: 'mcp__afar__net_setup', way: 'off' })).toMatchObject({ deny: expect.stringContaining('Move them first') })
  expect(inUse.asked).toEqual([])

  const kept = machine({ files: [NET], answers: [TURN_OFF], statuses: [{ state: 'stopped', running: false }] })
  await kept.$.store.set(HERE_KEY, { base: BASE, port: 8788, builtIn: true })
  const said = await serveNetTool(kept.$, { tool: 'mcp__afar__net_setup', way: 'off' })
  expect(kept.asked).toEqual([OFF_QUESTION])
  // It may sign the node out too, so only the computer answers it.
  expect(kept.phones).toEqual(['show'])
  expect(said).toEqual({ result: expect.stringContaining(OFF_TEXT) })
  expect((said as { result: string }).result).toContain('still signed in to Tailscale')
  // Both login items go: the node's and the relay's.
  const removed = kept.runs.filter(run => run.argv[2]?.includes('systemctl --user disable --now')).map(run => run.argv[4])
  expect(removed).toEqual(['afar-net.service', 'afar-relay.service'])
  expect(kept.runs.some(run => run.argv[1] === 'logout')).toBe(false)
  expect(await kept.$.store.get(HERE_KEY)).toBeUndefined()

  const out = machine({ files: [NET], answers: [TURN_OFF_SIGN_OUT], statuses: [{ state: 'stopped', running: false }] })
  await out.$.store.set(HERE_KEY, { base: BASE, port: 8788, builtIn: true })
  expect(await serveNetTool(out.$, { tool: 'mcp__afar__net_setup', way: 'off' }))
    .toEqual({ result: `${OFF_TEXT} Afar's built-in Tailscale node is signed out; its keys are gone from this computer.` })
  expect(out.runs.at(-1)!.argv).toEqual([NET, 'logout', '--state', STATE])

  const no = machine({ files: [NET], answers: ['No'] })
  await no.$.store.set(HERE_KEY, { base: BASE, port: 8788, builtIn: true })
  expect(await serveNetTool(no.$, { tool: 'mcp__afar__net_setup', way: 'off' })).toEqual({ deny: 'The person did not turn it off, so nothing changed.' })
  expect(no.runs.filter(run => run.argv[0] === 'sh')).toEqual([])
  expect(await no.$.store.get(HERE_KEY)).toEqual({ base: BASE, port: 8788, builtIn: true })
})

test('a relay the built-in node publishes that needs a sign-in again says so at a session start, once a day', async () => {
  const day = Date.parse('2026-12-09T08:00:00Z')
  const expired = machine({ files: [NET], statuses: [{ state: 'needs-login', url: LOGIN, running: true }] })
  await expired.$.store.set(HERE_KEY, { base: BASE, port: 8788, builtIn: true })
  await remindAboutNet(expired.$, day)
  await remindAboutNet(expired.$, day + 3600_000)
  expect(expired.logs).toEqual([`Afar's relay on this computer: ${netStep({ state: 'needs-login', url: LOGIN }).text}\n${LOGIN}`])
  await remindAboutNet(expired.$, day + 86_400_000)
  expect(expired.logs).toHaveLength(2)

  const soon = machine({ files: [NET], statuses: [{ state: 'ready', url: BASE, running: true, keyExpiry: '2026-12-20T00:00:00Z' }] })
  await soon.$.store.set(HERE_KEY, { base: BASE, port: 8788, builtIn: true })
  await remindAboutNet(soon.$, day)
  expect(soon.logs).toEqual([`Afar's relay on this computer: ${expiryLine('2026-12-20T00:00:00Z', day)}`])

  const fine = machine({ files: [NET], statuses: [{ state: 'ready', url: BASE, running: true, keyExpiry: FAR }] })
  await fine.$.store.set(HERE_KEY, { base: BASE, port: 8788, builtIn: true })
  const app = machine({ statuses: [{ state: 'needs-login', url: LOGIN }] })
  await app.$.store.set(HERE_KEY, { base: BASE, port: 8788 })
  await remindAboutNet(fine.$, day)
  await remindAboutNet(app.$, day)
  expect([...fine.logs, ...app.logs]).toEqual([])
  expect(app.runs).toEqual([])
})

test('Claude reads the Funnel and admin pages by address but never the one-time sign-in page', async () => {
  expect(stepForClaude(netStep({ state: 'needs-login', url: LOGIN }))).not.toContain(LOGIN)
  expect(stepForClaude(netStep({ state: 'needs-login', url: LOGIN }))).toContain('The sign-in page is in the Afar pane on this computer')
  expect(stepForClaude(netStep({ state: 'needs-funnel', url: FUNNEL }))).toContain('Page: ' + FUNNEL)
  expect(stepForClaude(netStep({ state: 'needs-approval' }))).toContain('Page: ' + ADMIN_MACHINES)
  const login = machine({ files: [NET], statuses: [{ state: 'needs-login', url: LOGIN, running: true }] })
  expect(await netStatusText(login.$)).not.toContain(LOGIN)
})

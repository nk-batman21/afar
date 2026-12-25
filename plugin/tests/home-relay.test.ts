import type { EngineInterface, HttpInit } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import { loadConfig, PUBLIC } from '../src/config'
import type { Identity } from '../src/contracts/identity'
import { createIdentity } from '../src/identity/index'
import { CHOICES, choicesFor, relayFlow, relayHere, WHERE_QUESTION } from '../src/own-relay/flow'
import { FUNNEL_DOCS, HERE_KEY, HERE_YES, INSTALL, INSTALL_PAGE, installStep, SIGN_IN, signInStep } from '../src/own-relay/home'
import { lookHere, lookTailscale } from '../src/own-relay/here'
import {
  HOME_RELAY_PORT, installRelayService, isPlainRelayPlan, RELAY_LABEL, RELAY_TASK, RELAY_UNIT, relayAgent, relayCommand,
  relayUnit, removeRelayService, reviveRelay, WINDOWS_RELAY_RUN, WINDOWS_RELAY_STOP, windowsRelaySettings, type RelayPlan,
} from '../src/own-relay/service'
import { createTicket, exportPublicKey, generateKeyPair, type Envelope } from '../src/vendor/deps.js'
import { currentRelay, relayStatusText, routeText } from '../src/route'
import { relayValue } from '../src/ui/setup-rows'
import { localStore } from './mirror-store'

const ODD = '/home/me/odd "dir" $HOME %h `x` \\'
const linux: RelayPlan = { os: 'linux', folder: ODD + '/.claude/afar-relay', separator: '/', home: '/home/me', helper: '/opt/afar/afar-core',
  port: HOME_RELAY_PORT, origin: PUBLIC.appOrigin }
const mac: RelayPlan = { ...linux, os: 'mac', folder: '/Users/me & co/.claude/afar-relay', home: '/Users/me & co' }
const windows: RelayPlan = { ...linux, os: 'windows', folder: 'C:\\Users\\me\\.claude\\afar-relay', separator: '\\', home: 'C:\\Users\\me',
  helper: 'C:\\Users\\me\\.claude\\plugins\\data\\afar\\bin\\afar-core.exe' }

type Run = { argv: readonly string[]; env?: Record<string, string> }
type Ran = { exitCode: number | null; stdout: string; stderr: string }

/** A computer with fakes for its commands, files, store and network; `answer` decides what a command returns. */
function machine(options: { env?: Record<string, string>; answer?: (argv: readonly string[]) => Ran | undefined; files?: Record<string, string> } = {}) {
  const runs: Run[] = []
  const writes = new Map<string, string>()
  const copies: [string, string][] = []
  const requests: { url: string; method: string; body?: unknown }[] = []
  const tools: unknown[] = []
  const asked: string[] = []
  const answers: string[] = []
  let serve = async (_url: URL, _init: HttpInit): Promise<{ ok: boolean; status: number; text: string } | undefined> => undefined
  const $ = {
    store: localStore(),
    env: { get: async (name: string) => options.env?.[name] },
    clock: { sleep: async () => {}, after: () => ({ cancel() {} }) },
    fs: {
      write: async (path: string, text: string) => { writes.set(path, text) },
      read: async (path: string) => {
        const text = options.files?.[path]
        if (text === undefined) throw new Error('missing')
        return text
      },
      stat: async () => { throw new Error('missing') },
      copy: async (from: string, to: string) => { copies.push([from, to]) },
    },
    process: { run: async (argv: readonly string[], init?: { env?: Record<string, string> }) => {
      runs.push({ argv: [...argv], ...(init?.env && { env: init.env }) })
      return options.answer?.(argv) ?? { exitCode: 0, stdout: '', stderr: '' }
    } },
    tool: { register: async (spec: unknown) => { tools.push(spec) } },
    ui: { ask: async (question: string) => {
      asked.push(question)
      const answer = answers.shift()
      if (answer === undefined) throw new Error('dismissed')
      return answer
    } },
    http: { async fetch(input: string, init: HttpInit = {}) {
      const url = new URL(input)
      requests.push({ url: url.origin + url.pathname, method: init.method ?? 'GET', ...(init.body !== undefined && { body: JSON.parse(String(init.body)) }) })
      const served = await serve(url, init)
      if (served) return { ...served, headers: {} }
      const reply = (value: unknown, status = 200) => ({ ok: status < 300, status, text: JSON.stringify(value), headers: {} })
      if (url.pathname === '/v1/info') return reply({ afar: 1, version: '0.1.0', origins: [PUBLIC.appOrigin] })
      if (url.pathname === '/v1/rooms') return reply({ room: JSON.parse(String(init.body)).room ?? 'e'.repeat(32) }, 201)
      if (url.pathname.endsWith('/devices') && init.method === 'POST') return reply({ ok: true }, 201)
      if (init.method === 'DELETE') return reply({ error: 'not-found' }, 404)
      if (url.pathname.endsWith('/send')) {
        const frames = JSON.parse(String(init.body)) as Envelope[]
        return reply(frames.map((f, i) => ({ t: 'stored', from: 'computer', seq: f.seq, rseq: i + 1 })))
      }
      return reply({ error: 'not-found' }, 404)
    } },
  } as unknown as EngineInterface
  return { $, runs, writes, copies, requests, tools, asked, answer: (...next: string[]) => answers.push(...next),
    serve: (fn: typeof serve) => { serve = fn } }
}

/** What relayHere is given from /afar relay, the pane or relay_setup_here: who the phones are, and where its lines go. */
const quiet = (identity: Identity, steps: string[] = []) => ({ identity, log: () => {}, progress: (text: string) => { steps.push(text) } })

/** The script a command runs: `sh -c <script> sh ...args` (compat/host.ts, shell), or PowerShell's last argument. */
const script = (run: Run) => (run.argv[0] === 'sh' ? run.argv[2] : run.argv.at(-1)) ?? ''

test('the relay runs from its own folder with the rooms in data, and every value is one plain line', () => {
  expect(relayCommand(linux)).toEqual([ODD + '/.claude/afar-relay/afar-core', 'relay', 'serve', '--port', '8788', '--data',
    ODD + '/.claude/afar-relay/data', '--allow-origin', PUBLIC.appOrigin])
  expect(isPlainRelayPlan(linux)).toBe(true)
  expect(isPlainRelayPlan({ ...linux, folder: '/home/me\n/x' })).toBe(false)
  for (const origin of ['https://app.example/', '*', 'https://app.example/path', 'javascript:alert(1)']) {
    expect(isPlainRelayPlan({ ...linux, origin })).toBe(false)
  }
})

test('systemd runs each word of the relay literally and restarts it whenever it exits', () => {
  const unit = relayUnit(linux)
  expect(unit).toContain('ExecStart="/home/me/odd \\"dir\\" $$HOME %%h `x` \\\\/.claude/afar-relay/afar-core" "relay" "serve" "--port" "8788" ' +
    '"--data" "/home/me/odd \\"dir\\" $$HOME %%h `x` \\\\/.claude/afar-relay/data" "--allow-origin" "' + PUBLIC.appOrigin + '"\n')
  expect(unit).toContain('Restart=always\n')
  expect(unit).toContain('WantedBy=default.target\n')
})

test('the macOS LaunchAgent starts the relay at login and keeps it alive, values escaped as XML', () => {
  const plist = relayAgent(mac)
  expect(plist).toContain(`<key>Label</key><string>${RELAY_LABEL}</string>`)
  expect(plist).toContain('<array><string>/Users/me &amp; co/.claude/afar-relay/afar-core</string><string>relay</string><string>serve</string>')
  expect(plist).toContain(`<string>--allow-origin</string><string>${PUBLIC.appOrigin}</string></array>`)
  expect(plist).toContain('<key>RunAtLoad</key><true/>')
  expect(plist).toContain('<key>KeepAlive</key><true/>')
  // Background is throttled on a busy Mac, and the phones' link goes through the relay.
  expect(plist).toContain('<key>ProcessType</key><string>Standard</string>')
})

test('the Windows run script is the same for everyone: it checks its folder, then reads the port and origin beside it', () => {
  expect(WINDOWS_RELAY_RUN).not.toContain('C:\\Users')
  expect(WINDOWS_RELAY_RUN.indexOf('GetAccessRules')).toBeGreaterThan(0)
  expect(WINDOWS_RELAY_RUN.indexOf('GetAccessRules')).toBeLessThan(WINDOWS_RELAY_RUN.indexOf('relay.json'))
  expect(WINDOWS_RELAY_RUN).toContain("' --data data --allow-origin '")
  expect(WINDOWS_RELAY_RUN).toContain('CreateNoWindow = $true')
  expect(WINDOWS_RELAY_RUN).toContain('-cnotmatch')
  expect(JSON.parse(windowsRelaySettings(windows))).toEqual({ port: 8788, origin: PUBLIC.appOrigin })
  expect(WINDOWS_RELAY_STOP).toContain("-like '*relay serve*'")
})

test('on Windows the relay runs above normal priority, set right after it starts, not below normal as a logon task leaves it', () => {
  const start = WINDOWS_RELAY_RUN.indexOf('[System.Diagnostics.Process]::Start($info)')
  const raise = WINDOWS_RELAY_RUN.indexOf('$process.PriorityClass = [System.Diagnostics.ProcessPriorityClass]::AboveNormal')
  expect(start).toBeGreaterThan(0)
  expect(raise).toBeGreaterThan(start)
  expect(raise).toBeLessThan(WINDOWS_RELAY_RUN.indexOf('WaitForExit'))
  // Windows refusing it leaves the relay running as before.
  expect(WINDOWS_RELAY_RUN).toContain('try { $process.PriorityClass')
})

test('stopping the relay also ends one an earlier setup left running from this folder, whatever relay.pid says', () => {
  // A relay left running holds the port with the old setup's secret: a new one could never start, and the room is refused.
  const loop = WINDOWS_RELAY_STOP.indexOf("Join-Path $env:AFAR_LAUNCH_DIR 'afar-relay.ps1'")
  const relay = WINDOWS_RELAY_STOP.indexOf("Join-Path $env:AFAR_LAUNCH_DIR 'afar-core.exe'")
  expect(loop).toBeGreaterThan(WINDOWS_RELAY_STOP.indexOf('Stop-ScheduledTask'))
  expect(relay).toBeGreaterThan(loop)
  expect(relay).toBeLessThan(WINDOWS_RELAY_STOP.indexOf("'relay.pid'"))
  expect(WINDOWS_RELAY_STOP).toContain('$_.ExecutablePath -ieq $program')
  expect(WINDOWS_RELAY_STOP).not.toMatch(/Stop-Process -Name|Get-Process afar/)
})

test('Windows makes the folder private, copies the helper in, and registers a logon task outside the app', async () => {
  const m = machine({ env: { SystemRoot: 'C:\\Windows' } })
  expect(await installRelayService(m.$, windows)).toBe('started')
  expect(m.runs[0]!.env).toEqual({ AFAR_LAUNCH_DIR: windows.folder })
  expect(script(m.runs[0]!)).toContain('SetAccessRuleProtection($true, $false)')
  expect(m.runs[1]!.env).toEqual({ AFAR_LAUNCH_TASK: RELAY_TASK, AFAR_LAUNCH_DIR: windows.folder })
  expect(m.copies).toEqual([[windows.helper, 'C:\\Users\\me\\.claude\\afar-relay\\afar-core.exe']])
  expect([...m.writes.keys()]).toEqual(['C:\\Users\\me\\.claude\\afar-relay\\relay.json', 'C:\\Users\\me\\.claude\\afar-relay\\afar-relay.ps1'])
  const register = m.runs.at(-1)!
  expect(register.env).toEqual({ AFAR_LAUNCH_TASK: RELAY_TASK, AFAR_LAUNCH_SCRIPT: 'C:\\Users\\me\\.claude\\afar-relay\\afar-relay.ps1' })
  expect(script(register)).toContain('-AtLogOn -User $user')
  expect(register.argv[0]).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
  m.runs.length = 0
  expect(await removeRelayService(m.$, windows)).toBe(true)
  expect(m.runs[0]!.env).toEqual({ AFAR_LAUNCH_TASK: RELAY_TASK, AFAR_LAUNCH_DIR: windows.folder, AFAR_RELAY_REMOVE: '1' })
})

test('macOS writes the LaunchAgent and loads it again so a new copy starts', async () => {
  const m = machine()
  expect(await installRelayService(m.$, mac)).toBe('started')
  expect(m.writes.get('/Users/me & co/Library/LaunchAgents/dev.afar.relay.plist')).toBe(relayAgent(mac))
  expect(m.runs.find(run => script(run).includes('launchctl bootstrap'))!.argv.slice(-2)).toEqual([RELAY_LABEL,
    '/Users/me & co/Library/LaunchAgents/dev.afar.relay.plist'])
  // macOS refuses the load while it still takes the old one down, so it is tried again.
  expect(script(m.runs.find(run => script(run).includes('launchctl bootstrap'))!)).toMatch(/bootout .*until launchctl bootstrap .*sleep/)
  expect(m.runs.some(run => run.argv[0] === 'chmod' && run.argv[2] === '/Users/me & co/.claude/afar-relay/afar-core.new')).toBe(true)
  // A new file takes the running program's name, never its place: macOS kills a program whose file was written over.
  expect(m.copies).toEqual([[mac.helper, '/Users/me & co/.claude/afar-relay/afar-core.new']])
  expect(m.runs.map(run => run.argv)).toContainEqual(['mv', '-f', '/Users/me & co/.claude/afar-relay/afar-core.new', '/Users/me & co/.claude/afar-relay/afar-core'])
})

test('macOS loads a relay an earlier update left stopped, and leaves one it still has', async () => {
  const m = machine()
  await reviveRelay(m.$, mac)
  expect(script(m.runs[0]!)).toMatch(/^launchctl print .* \|\| launchctl bootstrap /)
  expect(m.runs[0]!.argv.slice(-2)).toEqual([RELAY_LABEL, '/Users/me & co/Library/LaunchAgents/dev.afar.relay.plist'])
  m.runs.length = 0
  await reviveRelay(m.$, linux)
  expect(m.runs).toEqual([])
})

test('Linux enables a user unit and lingering so the relay starts at boot, and removal turns off only what it turned on', async () => {
  const m = machine()
  expect(await installRelayService(m.$, linux)).toBe('at-boot')
  expect(m.writes.get('/home/me/.config/systemd/user/afar-relay.service')).toBe(relayUnit(linux))
  expect(m.runs.find(run => script(run).includes('systemctl --user enable'))!.argv.at(-1)).toBe(RELAY_UNIT)
  expect(await m.$.store.get('relay.linger')).toBe(true)
  m.runs.length = 0
  expect(await removeRelayService(m.$, linux)).toBe(true)
  expect(m.runs.some(run => script(run).includes('disable-linger'))).toBe(true)
  expect(await m.$.store.get('relay.linger')).toBeUndefined()

  const bare = machine({ answer: argv => argv.includes('show-environment') ? { exitCode: 1, stdout: '', stderr: '' } : undefined })
  expect(await installRelayService(bare.$, linux)).toBe('no-service-manager')
  expect(bare.writes.size).toBe(0)
})

const status = JSON.stringify({ BackendState: 'Running', Self: { DNSName: 'Box.tail1.ts.net.' } })
const room = '0123456789abcdef0123456789abcdef'
const address = 'https://box.tail1.ts.net'

/** A Linux computer paired on the shared relay, with Tailscale answering `tailscale` as given. */
async function linuxComputer(tailscale: (argv: readonly string[]) => Ran | undefined) {
  const m = machine({
    env: { HOME: '/home/me', AFAR_CORE_BIN: '/opt/afar/afar-core' },
    // What the relay writes in its data folder at its first start.
    files: { '/home/me/.claude/afar-relay/data/local-secret': 'relay-secret\n' },
    answer: argv => argv[0] === 'uname' ? { exitCode: 0, stdout: 'Linux\n', stderr: '' }
      : argv[0] === 'docker' ? { exitCode: 127, stdout: '', stderr: '' }
      : argv[0] === 'tailscale' ? tailscale(argv) : undefined,
  })
  await m.$.store.set('relay.room.' + PUBLIC.relayUrl, { room, token: 'AAAA' })
  const identity = createIdentity(m.$)
  const keys = await generateKeyPair()
  const ticket = await createTicket({ room, relay: PUBLIC.relayUrl, machinePublicKey: (await identity.machineKeys()).publicKey })
  await identity.addDevice({ deviceId: 'iphone', label: 'iphone · Safari', publicKey: await exportPublicKey(keys.publicKey),
    addedAt: Date.now(), ticketId: ticket.ticketId, ticketSecret: ticket.secret })
  return { ...m, identity }
}

const running = (argv: readonly string[]): Ran | undefined => argv[1] === 'status' ? { exitCode: 0, stdout: status, stderr: '' } : undefined

test('a relay here set up again takes back the room it kept when turned off, which the relay would refuse to make twice', async () => {
  const c = await linuxComputer(running)
  c.answer(HERE_YES)
  await c.$.store.set('relay.roomOff.' + address, { room, token: 'KEPT' })
  c.serve(async () => undefined)
  const said = await relayHere(c.$, quiet(c.identity, []))
  expect(said).toMatchObject({ isMoved: true })
  expect(c.requests.filter(r => r.url.endsWith('/v1/rooms'))).toEqual([])
  expect([await c.$.store.get('relay.room.' + address), await c.$.store.get('relay.roomOff.' + address)])
    .toEqual([{ room, token: 'KEPT' }, undefined])
})

test('with Tailscale signed in, a yes sets the relay up here, makes the room through loopback, publishes it and moves the phones', async () => {
  const c = await linuxComputer(running)
  c.answer(HERE_YES)
  const sent: (Record<string, string> | undefined)[] = []
  c.serve(async (url, init) => {
    if (url.pathname === '/v1/rooms') sent.push(init.headers)
    return undefined
  })
  const steps: string[] = []
  const said = await relayHere(c.$, quiet(c.identity, steps))
  expect(said).toMatchObject({ isMoved: true, text: expect.stringContaining(`Afar now uses ${address}.`) })
  expect(steps).toEqual(['Starting the relay on this computer…', 'Publishing it with Tailscale Funnel…',
    `Waiting for ${address} to answer…`, 'Moving your phones to the relay on this computer…'])
  expect(c.asked[0]).toContain(address)
  expect(c.copies).toEqual([['/opt/afar/afar-core', '/home/me/.claude/afar-relay/afar-core.new']])
  expect(c.writes.get('/home/me/.config/systemd/user/afar-relay.service')).toContain('"--port" "8788"')
  // The room is made on this computer's own port under the id the phone knows, never through Funnel.
  const made = c.requests.filter(r => r.url.endsWith('/v1/rooms'))
  expect(made).toEqual([{ url: 'http://127.0.0.1:8788/v1/rooms', method: 'POST', body: { computerTokenHash: expect.any(String), room } }])
  // With the secret the relay keeps in its data folder, which only a program on this computer can read.
  expect(sent).toEqual([{ 'X-Afar-Local-Secret': 'relay-secret', 'Content-Type': 'application/json' }])
  expect(c.runs.find(run => run.argv[1] === 'funnel')!.argv).toEqual(['tailscale', 'funnel', '--bg', '8788'])
  expect(c.requests.some(r => r.url === `${address}/v1/rooms/${room}/devices` && r.method === 'POST')).toBe(true)
  expect(c.requests.filter(r => r.url.endsWith('/send')).every(r => r.url.startsWith(PUBLIC.relayUrl))).toBe(true)
  expect((await loadConfig(c.$)).relayUrl).toBe(address)
  expect(await c.$.store.get(HERE_KEY)).toEqual({ base: address, port: 8788 })
  // /afar status, relay_status and the pane's Relay row name it as the relay on this computer.
  const now = await currentRelay(c.$)
  expect(now.kind).toBe('home')
  expect(routeText({ ...now, phones: [] })).toContain(`Relay: ${address} (your own relay on this computer, published with Tailscale Funnel)`)
  expect(routeText({ ...now, phones: [] })).toContain('Load: no daily limit.')
  expect(relayStatusText({ ...now, phoneCount: 1 })).toContain('To change it: relay_setup.')
  expect(relayValue({ kind: now.kind, host: 'box.tail1.ts.net', level: 'ok' })).toBe('On this computer (Tailscale Funnel) · box.tail1.ts.net')
})

const FUNNEL_OFF: Ran = { exitCode: 1, stdout: 'Funnel is not enabled on your tailnet.\nTo enable, visit:\n\n  https://login.tailscale.com/f/funnel?node=abc\n', stderr: '' }

test('a no changes nothing; Funnel off for the tailnet shows its page once and goes on by itself once it is on', async () => {
  const no = await linuxComputer(running)
  no.answer('No')
  expect(await relayHere(no.$, quiet(no.identity))).toEqual({ text: 'Nothing changed.' })
  expect(no.writes.size + no.copies.length).toBe(0)

  let tries = 0
  const later = await linuxComputer(argv => running(argv) ?? (argv[1] === 'funnel' && ++tries < 3 ? FUNNEL_OFF : undefined))
  later.answer(HERE_YES)
  const shown: [string, string | undefined][] = []
  const lines: string[] = []
  const said = await relayHere(later.$, { identity: later.identity, log: text => lines.push(text), progress: (text, link) => shown.push([text, link]) })
  expect(said).toMatchObject({ isMoved: true, text: expect.stringContaining(`Afar now uses ${address}.`) })
  expect(tries).toBe(3)
  const page = "Turn on Funnel for your tailnet: one click on Tailscale's page. Afar goes on by itself."
  expect(shown.filter(([, link]) => link)).toEqual([[page, 'https://login.tailscale.com/f/funnel?node=abc']])
  expect(lines.filter(line => line.startsWith(page))).toHaveLength(1)

  const off = await linuxComputer(argv => running(argv) ?? (argv[1] === 'funnel' ? FUNNEL_OFF : undefined))
  off.answer(HERE_YES)
  expect(await relayHere(off.$, quiet(off.identity))).toEqual({ isError: true,
    text: "Tailscale Funnel did not start within 15 minutes, so Afar stopped waiting. Turn on Funnel for your tailnet: one click on Tailscale's page." })
  expect(await off.$.store.get('relay.url')).toBeUndefined()
  expect(await off.$.store.get(HERE_KEY)).toBeUndefined()

  const denied = await linuxComputer(argv => running(argv) ?? (argv[1] === 'funnel' ? { exitCode: 1, stdout: '', stderr: 'Access denied: serve config denied' } : undefined))
  denied.answer(HERE_YES)
  expect((await relayHere(denied.$, quiet(denied.identity))).text).toContain('sudo tailscale set --operator=$USER')
})

/** Only `tailscale status --json` and its answers, for the look at the Tailscale app; 'throw' is a command that could not start. */
function tailscaleSays(answer: (argv: readonly string[]) => Ran | 'throw') {
  const runs: string[][] = []
  const $ = {
    env: { get: async (name: string) => (name === 'ProgramFiles' ? 'C:\\Program Files' : undefined) },
    process: { run: async (argv: readonly string[]) => {
      runs.push([...argv])
      const ran = answer(argv)
      if (ran === 'throw') throw new Error('spawn ENOENT')
      return ran
    } },
  } as unknown as EngineInterface
  return { $, runs }
}

test('Tailscale counts as here only on its own answer, whatever a missing command exits with', async () => {
  const notTailscale: (Ran | 'throw')[] = [
    'throw',
    { exitCode: 127, stdout: '', stderr: 'sh: tailscale: not found' },
    { exitCode: 9009, stdout: '', stderr: '' },
    // Claude Desktop on Windows: a missing command ends with 1 and cmd.exe's line, or with nothing.
    { exitCode: 1, stdout: '', stderr: '' },
    { exitCode: 1, stdout: '', stderr: "'tailscale' is not recognized as an internal or external command,\r\noperable program or batch file.\r\n" },
    { exitCode: null, stdout: '', stderr: '' },
    { exitCode: 0, stdout: 'tailscale 1.0 (some other program)', stderr: '' },
    { exitCode: 0, stdout: '{"Version":"1.80.0"}', stderr: '' },
  ]
  for (const ran of notTailscale) {
    const m = tailscaleSays(() => ran)
    expect(await lookTailscale(m.$)).toEqual({})
    // Every place its installers put it was looked at.
    expect(m.runs.map(argv => argv[0])).toContain('C:\\Program Files\\Tailscale\\tailscale.exe')
  }
  const said = (ran: Ran) => lookTailscale(tailscaleSays(() => ran).$)
  // Signed out: its JSON, or its own plain line.
  expect(await said({ exitCode: 0, stdout: JSON.stringify({ BackendState: 'NeedsLogin', Self: {} }), stderr: '' })).toEqual({ signedOut: { cli: 'tailscale' } })
  expect(await said({ exitCode: 1, stdout: 'Logged out.\n', stderr: '' })).toEqual({ signedOut: { cli: 'tailscale' } })
  // Stopped, or its service not running.
  expect(await said({ exitCode: 0, stdout: JSON.stringify({ BackendState: 'Stopped', Self: { DNSName: 'box.tail1.ts.net.' } }), stderr: '' }))
    .toEqual({ signedOut: { cli: 'tailscale' } })
  expect(await said({ exitCode: 1, stdout: 'Tailscale is stopped.\n', stderr: '' })).toEqual({ signedOut: { cli: 'tailscale' } })
  expect(await said({ exitCode: 1, stdout: '', stderr: "failed to connect to local tailscaled; it doesn't appear to be running\n" }))
    .toEqual({ signedOut: { cli: 'tailscale' } })
  // Running: its public address.
  expect(await said({ exitCode: 0, stdout: status, stderr: '' })).toEqual({ tailnet: { cli: 'tailscale', address } })
  // Not on PATH, but where its Windows installer puts it.
  const installed = tailscaleSays(argv => (argv[0] === 'tailscale' ? { exitCode: 1, stdout: '', stderr: '' } : { exitCode: 0, stdout: status, stderr: '' }))
  expect(await lookTailscale(installed.$)).toEqual({ tailnet: { cli: 'C:\\Program Files\\Tailscale\\tailscale.exe', address } })
})

test('without Tailscale each OS gets its one install step with its page, and Afar waits; nothing else runs', async () => {
  const missing = (argv: readonly string[]): Ran | undefined => argv[1] === 'status' ? { exitCode: 1, stdout: '', stderr: '' } : undefined
  const os = [
    { env: { TEMP: 'C:\\Users\\me\\AppData\\Local\\Temp', USERPROFILE: 'C:\\Users\\me', ProgramFiles: 'C:\\Program Files' }, uname: '', key: 'windows' },
    { env: { HOME: '/Users/me' }, uname: 'Darwin', key: 'mac' },
    { env: { HOME: '/home/me' }, uname: 'Linux', key: 'linux' },
  ] as const
  for (const { env, uname, key } of os) {
    const m = machine({ env, answer: argv => argv[0] === 'uname' ? { exitCode: 0, stdout: uname, stderr: '' } : (missing(argv) ?? { exitCode: 127, stdout: '', stderr: '' }) })
    const shown: [string, string | undefined][] = []
    const said = await relayHere(m.$, { identity: createIdentity(m.$), log: () => {}, progress: (text, link) => shown.push([text, link]) })
    expect(shown).toEqual([[installStep(key).text, INSTALL_PAGE[key]]])
    expect(said).toEqual({ isError: true, text: expect.stringContaining(INSTALL[key]) })
    expect(said.text).toContain('within 15 minutes')
    expect(said.text).toContain(FUNNEL_DOCS)
    expect(said.text).toContain(SIGN_IN[key])
    expect(m.asked).toEqual([])
    expect(m.runs.every(run => run.argv.includes('status') || run.argv.includes('version') || run.argv[0] === 'uname')).toBe(true)
    if (key === 'windows') expect(m.runs.some(run => run.argv[0] === 'C:\\Program Files\\Tailscale\\tailscale.exe')).toBe(true)
  }
  expect(INSTALL).toEqual({ windows: 'winget install --id Tailscale.Tailscale -e', mac: 'brew install tailscale && sudo brew services start tailscale',
    linux: 'curl -fsSL https://tailscale.com/install.sh -o tailscale-install.sh && sh tailscale-install.sh' })
  expect(installStep('windows').text).toBe('Install Tailscale (winget install --id Tailscale.Tailscale -e), then open Tailscale from its ' +
    'taskbar icon or the Start menu, and sign in or connect. Afar goes on by itself once Tailscale is connected.')
})

test('Tailscale installed or signed in while Afar waits: it goes on by itself, with no second pick', async () => {
  // Not there, then installed but signed out, then signed in.
  const states: Ran[] = [{ exitCode: 1, stdout: '', stderr: '' }, { exitCode: 1, stdout: 'Logged out.\n', stderr: '' }, { exitCode: 0, stdout: status, stderr: '' }]
  let looks = 0
  const c = await linuxComputer(argv => (argv[1] === 'status' ? states[Math.min(Math.floor(looks++ / 2), 2)] : undefined))
  c.answer(HERE_YES)
  const shown: [string, string | undefined][] = []
  const said = await relayHere(c.$, { identity: c.identity, log: () => {}, progress: (text, link) => shown.push([text, link]) })
  expect(said).toMatchObject({ isMoved: true, text: expect.stringContaining(`Afar now uses ${address}.`) })
  expect(shown.slice(0, 2)).toEqual([[installStep('linux').text, INSTALL_PAGE.linux], [signInStep('linux').text, FUNNEL_DOCS]])
  expect(c.asked).toHaveLength(1)

  const out = await linuxComputer(argv => argv[1] === 'status' ? { exitCode: 0, stdout: JSON.stringify({ BackendState: 'NeedsLogin', Self: {} }), stderr: '' } : undefined)
  expect(await lookHere(out.$)).toEqual({ docker: false, signedOut: { cli: 'tailscale' } })
  const stopped = await relayHere(out.$, quiet(out.identity))
  expect(stopped).toMatchObject({ isError: true, text: expect.stringContaining('Run sudo tailscale up --operator=$USER and sign in in the browser it opens.') })
  expect(out.asked).toEqual([])
})

test('pressed in the pane, the press is the yes; a program AFAR_CORE_BIN names is still asked about by its path', async () => {
  const named = await linuxComputer(running)
  named.answer('No')
  expect(await relayHere(named.$, quiet(named.identity), undefined, { isPressed: true })).toEqual({ text: 'Nothing changed.' })
  expect(named.asked[0]).toContain('AFAR_CORE_BIN names')
  // No program named: no question, the setup starts at once (here it stops at the helper this release does not pin yet).
  const pinned = machine({ env: { HOME: '/home/me' }, answer: argv => argv[0] === 'uname' ? { exitCode: 0, stdout: 'Linux\n', stderr: '' } : running(argv) })
  const steps: string[] = []
  const said = await relayHere(pinned.$, quiet(createIdentity(pinned.$), steps), undefined, { isPressed: true })
  expect(pinned.asked).toEqual([])
  expect(steps[0]).toBe('Starting the relay on this computer…')
  expect(said).toMatchObject({ isError: true, text: expect.stringContaining('afar-core') })
})

test('the relay on this computer comes first in /afar relay, and the env variable keeps everything as it is', async () => {
  expect(choicesFor({ docker: false }, true)).toEqual([CHOICES.home, CHOICES.cloudflare, CHOICES.server, CHOICES.keep])
  expect(choicesFor({ docker: true, tailnet: { cli: 'tailscale', address } }, false))
    .toEqual([CHOICES.home, CHOICES.hereTailnet, CHOICES.cloudflare, CHOICES.back])
  const c = await linuxComputer(running)
  c.answer(CHOICES.home, HERE_YES)
  const lines: string[] = []
  const said = await relayFlow(c.$, { identity: c.identity, log: text => lines.push(text) })
  expect(c.asked[0]).toBe(WHERE_QUESTION)
  expect(said.isMoved).toBe(true)
  expect(lines).toEqual([said.text])
  const env = machine({ env: { AFAR_RELAY_URL: address } })
  expect(await relayHere(env.$, quiet(createIdentity(env.$)))).toMatchObject({ isError: true, text: expect.stringContaining('AFAR_RELAY_URL is set') })
  expect(env.runs).toEqual([])
})

import type { EngineInterface } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { desktopInChain, launchOf } from '../src/accounts/desktop/app'
import { asideName, desktopPathsOf, foldersBeside, labelOfFolder, mayBeDesktopFolder, slugOf } from '../src/accounts/desktop/folders'
import { DESKTOP_KEY, desktopAccounts, expectNew, expectSwitch, forgetDesktopAccount } from '../src/accounts/desktop/registry'
import { posixParams, startDesktopSwitch, windowsLauncher, type SwitchParams } from '../src/accounts/desktop/switch'

// Claude Desktop's accounts (docs/accounts.md, "Claude Desktop"): where
// Desktop's data folder is on each system, the folders set aside beside it, the
// account each Desktop session learns, and what the switch hands its helper.

const WIN_EXEC = 'C:\\Users\\me\\AppData\\Local\\Claude-Data\\claude_abc123\\claude-code\\2.1.345\\a9\\claude.exe'
const MAC_EXEC = '/Users/me/Library/Application Support/Claude/claude-code/2.1.345/claude'
const MAC_FIXED_EXEC = '/Users/me/Library/Application Support/Claude/claude-code-fixed/a/claude.app/Contents/MacOS/claude'
const LINUX_EXEC = '/home/me/.config/Claude/claude-code/2.1.345/claude'

test("Desktop's data folder is the one that holds its Claude Code, on each system", () => {
  expect(desktopPathsOf(WIN_EXEC, true)).toEqual({
    data: 'C:\\Users\\me\\AppData\\Local\\Claude-Data\\claude_abc123', parent: 'C:\\Users\\me\\AppData\\Local\\Claude-Data',
    name: 'claude_abc123', separator: '\\', isWindows: true, isOwnParent: true,
  })
  expect(desktopPathsOf(MAC_EXEC, false)).toEqual({
    data: '/Users/me/Library/Application Support/Claude', parent: '/Users/me/Library/Application Support', name: 'Claude', separator: '/',
    isWindows: false, isOwnParent: false,
  })
  expect(desktopPathsOf(LINUX_EXEC, false)?.data).toBe('/home/me/.config/Claude')
  // On macOS Desktop may run a second copy, in a folder of another name.
  expect(desktopPathsOf(MAC_FIXED_EXEC, false)).toEqual(desktopPathsOf(MAC_EXEC, false))
  // A Claude Code that is not Desktop's, or a path too short to have a parent, names no data folder.
  expect(desktopPathsOf('C:\\Users\\me\\.local\\bin\\claude.exe', true)).toBeUndefined()
  expect(desktopPathsOf('/claude-code/claude', false)).toBeUndefined()
  expect(desktopPathsOf(undefined, false)).toBeUndefined()
})

test('set-aside folders are named after the account, and only those named after Desktop count in a shared parent', () => {
  const win = desktopPathsOf(WIN_EXEC, true)!
  const mac = desktopPathsOf(MAC_EXEC, false)!
  expect(asideName(win, slugOf('Work account'))).toBe('saved-work-account')
  expect(asideName(mac, slugOf('Công việc'))).toBe('Claude.saved-cong-viec')
  expect(slugOf('  !!! ')).toBe('account')
  expect(labelOfFolder(win, 'saved-dung-ha-gmail')).toBe('dung-ha-gmail')
  expect(labelOfFolder(mac, 'Claude.saved-work')).toBe('work')
  expect(mayBeDesktopFolder(win, 'saved-anything')).toBe(true)
  expect(mayBeDesktopFolder(win, 'claude_abc123')).toBe(false)
  expect(mayBeDesktopFolder(mac, 'Slack')).toBe(false)
  expect(mayBeDesktopFolder(mac, 'Claude.saved-work')).toBe(true)
})

test("Desktop's main process is the furthest Desktop program up the chain, never the Claude Code in its data folder", () => {
  const win = desktopPathsOf(WIN_EXEC, true)!
  const app = 'C:\\Program Files\\WindowsApps\\Claude_19.9903.1.0_x64__pzs8sxrjxfjjc\\app\\Claude.exe'
  expect(desktopInChain([
    { pid: 5, path: 'C:\\Program Files\\Git\\bin\\bash.exe' }, { pid: 4, path: WIN_EXEC }, { pid: 3, path: app }, { pid: 2, path: app },
    { pid: 1, path: 'C:\\Windows\\explorer.exe' },
  ], win)).toEqual({ pid: 2, path: app })
  const mac = desktopPathsOf(MAC_EXEC, false)!
  expect(desktopInChain([{ pid: 9, path: MAC_EXEC }, { pid: 8, path: '/Applications/Claude.app/Contents/MacOS/Claude' }], mac)?.pid).toBe(8)
  expect(desktopInChain([{ pid: 9, path: '/usr/bin/zsh' }, { pid: 8, path: '/usr/bin/tmux' }], mac)).toBeUndefined()
})

test('Desktop opens again from its Start menu entry, its app bundle, or its program', () => {
  const store = 'C:\\Program Files\\WindowsApps\\Claude_19.9903.1.0_x64__pzs8sxrjxfjjc\\app\\Claude.exe'
  expect(launchOf(store, true, '<Applications><Application Id="Claude" Executable="app\\Claude.exe"/></Applications>')).toEqual({
    launch: ['C:\\Windows\\explorer.exe', 'shell:AppsFolder\\Claude_pzs8sxrjxfjjc!Claude'],
  })
  // Without its manifest a Store install cannot be named, so there is no switch rather than a guess.
  expect(launchOf(store, true, undefined)).toBeUndefined()
  expect(launchOf('C:\\Users\\me\\AppData\\Local\\AnthropicClaude\\claude.exe', true)).toEqual({
    launch: ['C:\\Users\\me\\AppData\\Local\\AnthropicClaude\\claude.exe'],
  })
  expect(launchOf('/Applications/Claude.app/Contents/MacOS/Claude', false)).toEqual({
    launch: ['open', '/Applications/Claude.app'], bundle: '/Applications/Claude.app',
  })
  expect(launchOf('/usr/lib/claude-desktop/claude-desktop', false)).toEqual({ launch: ['/usr/lib/claude-desktop/claude-desktop'] })
})

type Fake = { $: EngineInterface; store: Map<string, unknown>; runs: { argv: readonly string[]; env?: Record<string, string> }[]; writes: Map<string, string> }

/** A Desktop session on Windows: its data folder and the folders beside it, a store, and a process walk up to Desktop. */
function desktopSession(options: { account?: string; email?: string; beside?: string[]; store?: Record<string, unknown>; entry?: string } = {}): Fake {
  const root = 'C:\\Users\\me\\AppData\\Local\\Claude-Data'
  const folders = new Set([root + '\\claude_abc123', ...(options.beside ?? []).map(f => root + '\\' + f)])
  const store = new Map<string, unknown>(Object.entries(options.store ?? {}))
  const runs: Fake['runs'] = []
  const writes = new Map<string, string>()
  const env: Record<string, string> = {
    CLAUDE_CODE_ENTRYPOINT: options.entry ?? 'claude-desktop', CLAUDE_CODE_EXECPATH: WIN_EXEC, TEMP: 'C:\\Users\\me\\AppData\\Local\\Temp',
    SystemRoot: 'C:\\Windows', ...(options.account && { CLAUDE_CODE_ACCOUNT_UUID: options.account }),
    ...(options.email && { CLAUDE_CODE_USER_EMAIL: options.email }),
  }
  const app = 'C:\\Program Files\\WindowsApps\\Claude_19.9903.1.0_x64__pzs8sxrjxfjjc\\app\\Claude.exe'
  const $ = {
    env: { get: async (name: string) => env[name] },
    plugin: { root: 'C:\\Users\\me\\.claude\\plugins\\cache\\afar\\afar\\0.1.5' },
    session: {
      id: async () => '0f0e0d0c-0000-4000-8000-000000000001', cwd: async () => 'D:\\Work\\shop',
      identity: async () => ({ kind: 'claude.ai', ...(options.account && { accountId: options.account }) }),
    },
    store: { get: async (key: string) => store.get(key), set: async (key: string, value: unknown) => { store.set(key, structuredClone(value)) } },
    fs: {
      list: async (path: string) => (path === root ? [...folders].map(f => ({ name: f.slice(root.length + 1), kind: 'dir', isLink: false })) : []),
      // Desktop data holds config.json and Local State; a folder of the person's own does not.
      exists: async (path: string) => folders.has(path) || [...folders].some(f => /[\\](claude_abc123|saved-[^\\]*)$/.test(f) &&
        (path === f + '\\config.json' || path === f + '\\Local State')),
      read: async (path: string) => {
        if (path.endsWith('AppxManifest.xml')) return '<Application Id="Claude" />'
        throw Error('ENOENT')
      },
      write: async (path: string, text: string) => { writes.set(path, text) },
      stat: async () => { throw Error('ENOENT') },
    },
    process: {
      run: async (argv: readonly string[], init?: { env?: Record<string, string> }) => {
        runs.push({ argv, ...(init?.env && { env: init.env }) })
        if (argv.some(a => a.includes('ParentProcessId'))) {
          return { exitCode: 0, stdout: JSON.stringify([{ pid: 40, path: WIN_EXEC }, { pid: 30, path: app }, { pid: 20, path: app },
            { pid: 10, path: 'C:\\Windows\\explorer.exe' }]), stderr: '' }
        }
        if (argv[0]!.endsWith('where.exe')) return { exitCode: 1, stdout: '', stderr: '' }
        return { exitCode: 0, stdout: '', stderr: '' }
      },
      hookEnv: async () => ({ CLAUDE_PLUGIN_DATA: 'C:\\Users\\me\\.claude\\plugins\\data\\afar-afar' }),
    },
  } as unknown as EngineInterface
  return { $, store, runs, writes }
}

const WIN = desktopPathsOf(WIN_EXEC, true)!

test("folders set aside beside Desktop's are listed, and the account this session runs on is learnt under its email", async () => {
  const { $, store } = desktopSession({ account: 'acct-home', email: 'home@example.com', beside: ['saved-work', 'saved-other-1', 'notes'] })
  const list = await desktopAccounts($, WIN)
  expect(list.accounts.map(a => [a.label, a.folder, a.email ?? null])).toEqual([
    ['other-1', 'saved-other-1', null], ['work', 'saved-work', null], ['home', 'saved-home', 'home@example.com'],
  ])
  expect(list.accounts.find(a => a.id === list.currentId)?.label).toBe('home')
  // A folder the person removed from the list stays out of it, and stays on disk.
  const removed = await forgetDesktopAccount($, list.accounts.find(a => a.label === 'other-1')!.id)
  expect(removed?.folder).toBe('saved-other-1')
  expect((await desktopAccounts($, WIN)).accounts.map(a => a.label)).toEqual(['work', 'home'])
  expect((store.get(DESKTOP_KEY) as { ignored: string[] }).ignored).toEqual(['saved-other-1'])
})

test('the account a switch went to is learnt by the next session, not by the one that asked', async () => {
  const before = desktopSession({ account: 'acct-home', email: 'home@example.com', beside: ['saved-work'] })
  const list = await desktopAccounts(before.$, WIN)
  const work = list.accounts.find(a => a.label === 'work')!
  await expectSwitch(before.$, work.id, list.currentId!, 'saved-home', 1_000)
  // The asking session still runs on Home: it learns nothing from the switch it asked for.
  const same = await desktopAccounts(before.$, WIN, 2_000, 500)
  expect(same.unexpected).toBeUndefined()
  expect(same.accounts.find(a => a.id === work.id)?.accountId).toBeUndefined()
  // The first session after it, on a new sign-in, is Work.
  const after = desktopSession({ account: 'acct-work', email: 'work@example.com', store: Object.fromEntries(before.store) })
  const learnt = await desktopAccounts(after.$, WIN, 3_000, 2_000)
  expect(learnt.currentId).toBe(work.id)
  expect(learnt.accounts.find(a => a.id === work.id)).toEqual({ id: work.id, label: 'work', folder: 'saved-work', accountId: 'acct-work',
    email: 'work@example.com' })
  expect((after.store.get(DESKTOP_KEY) as { expected?: unknown }).expected).toBeUndefined()
})

test('Desktop opening on another account than the switch asked for is said, and an add names the next new sign-in', async () => {
  const start = desktopSession({ account: 'acct-home', email: 'home@example.com', beside: ['saved-work'] })
  const list = await desktopAccounts(start.$, WIN)
  const work = list.accounts.find(a => a.label === 'work')!
  await desktopAccounts(desktopSession({ account: 'acct-work', store: Object.fromEntries(start.store) }).$, WIN)
  // Work is known now; a switch back to it that lands on Home instead is said.
  const known = desktopSession({ account: 'acct-work', store: Object.fromEntries(start.store) })
  await expectSwitch(known.$, work.id, list.currentId!, 'saved-home', 1_000)
  const landed = desktopSession({ account: 'acct-home', email: 'home@example.com', store: Object.fromEntries(known.store) })
  const wrong = await desktopAccounts(landed.$, WIN, 2_000, 1_500)
  expect(wrong.unexpected).toBe('home@example.com')
  // Said until the next switch, whichever session reads the list.
  expect((await desktopAccounts(desktopSession({ account: 'acct-home', store: Object.fromEntries(landed.store) }).$, WIN)).unexpected)
    .toBe('home@example.com')
  // Add account: the next new sign-in gets the label, and the folder it will be set aside in.
  const adding = desktopSession({ account: 'acct-home', store: Object.fromEntries(landed.store) })
  await expectNew(adding.$, 'Personal', 'saved-personal', list.currentId!, 'saved-home', 3_000)
  const added = await desktopAccounts(desktopSession({ account: 'acct-new', email: 'me@example.org', store: Object.fromEntries(adding.store) }).$,
    WIN, 4_000, 3_500)
  expect(added.accounts.find(a => a.id === added.currentId)).toMatchObject({ label: 'Personal', folder: 'saved-personal', email: 'me@example.org' })
})

test('a switch writes its plan for the helper and opens it in a window; a session outside Desktop is refused', async () => {
  const fake = desktopSession({ account: 'acct-home', email: 'home@example.com', beside: ['saved-work'] })
  const list = await desktopAccounts(fake.$, WIN)
  const work = list.accounts.find(a => a.label === 'work')!
  const said = await startDesktopSwitch(fake.$, { kind: 'switch', accountId: work.id })
  expect(said.isError).toBe(false)
  expect(said.text).toContain('right-click the Claude icon by the clock')
  const [file, text] = [...fake.writes].find(([path]) => path.endsWith('.json'))!
  expect(file.startsWith('C:\\Users\\me\\.claude\\plugins\\data\\afar-afar\\desktop-switch-')).toBe(true)
  const params = JSON.parse(text) as SwitchParams
  expect(params).toMatchObject({
    label: 'work', data: WIN.data, park: WIN.parent + '\\saved-home', target: WIN.parent + '\\saved-work', undoPark: WIN.parent + '\\saved-work',
    desktopPid: 20, sameExe: true, launch: ['C:\\Windows\\explorer.exe', 'shell:AppsFolder\\Claude_pzs8sxrjxfjjc!Claude'],
    resume: { sessionId: '0f0e0d0c-0000-4000-8000-000000000001', cwd: 'D:\\Work\\shop', title: '' },
  })
  // Desktop's own Claude Code reopens the conversation from where its folder is set aside.
  expect(params.claudes).toEqual([{ path: WIN.parent + '\\saved-home\\claude-code\\2.1.345\\a9\\claude.exe' }])
  // Explorer opens a one-use launcher, so the helper outlives Claude Desktop, which it waits to quit.
  const [launcher, batch] = [...fake.writes].find(([path]) => path.endsWith('.cmd'))!
  expect(batch).toContain('"C:\\Users\\me\\.claude\\plugins\\cache\\afar\\afar\\0.1.5\\helpers\\desktop-switch.ps1" -Params "' + file + '"')
  expect(fake.runs.some(r => r.argv[0] === 'C:\\Windows\\explorer.exe' && r.argv[1] === launcher)).toBe(true)
  expect((fake.store.get(DESKTOP_KEY) as { expected?: { id: string } }).expected?.id).toBe(work.id)

  const terminal = desktopSession({ account: 'acct-home', beside: ['saved-work'], entry: 'cli' })
  expect(await startDesktopSwitch(terminal.$, { kind: 'switch', accountId: work.id })).toEqual({
    text: 'Only a Claude Desktop session can switch Claude Desktop.', isError: true })
})

test('an add sets the current account aside with nothing to put in its place, and a taken label is refused', async () => {
  const fake = desktopSession({ account: 'acct-home', email: 'home@example.com', beside: ['saved-work'] })
  await desktopAccounts(fake.$, WIN)
  expect(await startDesktopSwitch(fake.$, { kind: 'add', label: 'Work' })).toEqual({ text: 'An account already has that label.', isError: true })
  const said = await startDesktopSwitch(fake.$, { kind: 'add', label: 'Personal' })
  expect(said.text).toContain('signed out, for you to sign in to Personal')
  const params = JSON.parse([...fake.writes].find(([path]) => path.endsWith('.json'))![1]) as SwitchParams
  expect(params.target).toBeUndefined()
  expect(params.resume).toBeUndefined()
  expect(params.undoPark).toBe(WIN.parent + '\\saved-personal')
})

test('the POSIX helper gets every value as one quoted word, lists as numbered names', () => {
  const text = posixParams({
    label: "Bob's work", data: '/Users/me/Library/Application Support/Claude', park: '/x/a b', desktopPid: 7, desktopExe: '/A/Claude',
    sameExe: true, launch: ['open', '/Applications/Claude.app'], claudes: [{ path: '/usr/bin/claude', configDir: '/h/.p/w' }],
    quitHint: 'Quit $(now)', waitSeconds: 900,
  })
  expect(text).toContain("label='Bob'\\''s work'")
  expect(text).toContain("quit_hint='Quit $(now)'")
  expect(text).toContain("launch_n='2'\nlaunch_1='open'\nlaunch_2='/Applications/Claude.app'")
  expect(text).toContain("claude_1_path='/usr/bin/claude'\nclaude_1_config='/h/.p/w'")
  expect(text).toContain("target=''")
})

test('the Windows launcher runs the helper once, quotes each path, and doubles a % that cmd would read', () => {
  const text = windowsLauncher('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', 'C:\\a b\\desktop-switch.ps1',
    'C:\\data 100%\\desktop-switch-x.json')
  expect(text.split('\r\n')).toEqual(['@echo off', 'title Afar: switching Claude Desktop',
    '"C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "C:\\a b\\desktop-switch.ps1" ' +
      '-Params "C:\\data 100%%\\desktop-switch-x.json"',
    '(goto) 2>nul & del "%~f0"', ''])
})

test('accounts kept together in a folder of their own beside Desktop are listed, switched to, and joined by the one set aside', async () => {
  const support = '/Users/me/Library/Application Support'
  const kept = 'Claude Desktop Profiles'
  const folders: Record<string, string[]> = {
    [support]: ['Claude', kept, 'Slack'], [support + '/' + kept]: ['saved-work', 'saved-empty', 'backup-work'], [support + '/Slack']: ['saved-x'],
  }
  const data = [support + '/Claude', support + '/' + kept + '/saved-work', support + '/' + kept + '/backup-work', support + '/Slack/saved-x']
  const store = new Map<string, unknown>()
  const writes = new Map<string, string>()
  const env: Record<string, string> = { CLAUDE_CODE_ENTRYPOINT: 'claude-desktop', CLAUDE_CODE_EXECPATH: MAC_FIXED_EXEC, HOME: '/Users/me',
    CLAUDE_CODE_ACCOUNT_UUID: 'acct-home', CLAUDE_CODE_USER_EMAIL: 'home@example.com' }
  const $ = {
    env: { get: async (name: string) => env[name] },
    plugin: { root: '/Users/me/.claude/plugins/cache/afar/afar/0.1.5' },
    session: { id: async () => '0f0e0d0c-0000-4000-8000-000000000001', cwd: async () => '/Users/me/shop', identity: async () => ({ accountId: 'acct-home' }) },
    store: { get: async (key: string) => store.get(key), set: async (key: string, value: unknown) => { store.set(key, structuredClone(value)) } },
    fs: {
      list: async (path: string) => (folders[path] ?? []).map(name => ({ name, kind: 'dir', isLink: false })),
      exists: async (path: string) => data.some(f => path === f || path === f + '/config.json' || path === f + '/Local State'),
      read: async () => { throw Error('ENOENT') }, stat: async () => { throw Error('ENOENT') },
      write: async (path: string, text: string) => { writes.set(path, text) },
    },
    process: {
      run: async (argv: readonly string[]) => ({ exitCode: 0, stderr: '', stdout: argv[0] === 'uname' ? 'Darwin\n'
        : argv.some(a => a.includes('PPID')) ? `9\t${MAC_FIXED_EXEC}\n8\t/Applications/Claude.app/Contents/MacOS/Claude\n` : '' }),
      hookEnv: async () => ({ CLAUDE_PLUGIN_DATA: '/Users/me/.claude/plugins/data/afar-afar' }),
    },
  } as unknown as EngineInterface
  const paths = desktopPathsOf(MAC_FIXED_EXEC, false)!
  expect(await foldersBeside($, paths)).toEqual([kept + '/saved-work'])
  const list = await desktopAccounts($, paths)
  expect(list.accounts.map(a => [a.label, a.folder])).toEqual([['work', kept + '/saved-work'], ['home', kept + '/saved-home']])
  const said = await startDesktopSwitch($, { kind: 'switch', accountId: list.accounts[0]!.id })
  expect(said.isError).toBe(false)
  const params = [...writes].find(([path]) => path.endsWith('.params'))![1]
  expect(params).toContain(`data='${support}/Claude'\npark='${support}/${kept}/saved-home'\ntarget='${support}/${kept}/saved-work'\n`)
  expect(params).toContain(`claude_1_path='${support}/${kept}/saved-home/claude-code-fixed/a/claude.app/Contents/MacOS/claude'`)
  expect(params).toContain("desktop_pid='8'")
})

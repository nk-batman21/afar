import type { EngineInterface } from 'claude-code'
import { pluginDataFolder } from '../../browser/folders'
import { host } from '../../compat/host'
import { claudeCommand, quote } from '../../launch/terminal'
import { listProfiles } from '../profiles'
import { accountRoots } from '../roots'
import { findDesktopApp, type DesktopApp } from './app'
import { asideName, desktopPathsOf, freeName, slugOf, type DesktopPaths } from './folders'
import {
  DESKTOP_LABEL_MOST, desktopAccounts, expectNew, expectSwitch, holdsDesktopData, type DesktopAccount,
} from './registry'

// A switch of Claude Desktop to another of the person's accounts, or to a new
// one to sign in to (docs/accounts.md, "Claude Desktop"). Desktop holds one
// sign-in at a time, in its data folder, so the switch sets that folder aside
// under the current account's name and puts the other account's in its place;
// Desktop must be closed meanwhile, which ends this session too. So the work
// runs in helpers/desktop-switch.ps1 or .sh, in a window of its own that
// outlives Desktop: it waits for the person to quit Desktop, renames the two
// folders, opens Desktop again and reopens this conversation where it can.

export type SwitchAsk = { kind: 'switch'; accountId: string } | { kind: 'add'; label: string }
export type SwitchAnswer = { text: string; isError: boolean }

/** What the helper takes: written to a one-use file it reads and removes. */
export type SwitchParams = {
  label: string
  data: string
  /** Where the current account's folder goes. */
  park: string
  /** The folder of the account Desktop moves to; absent for a new sign-in. */
  target?: string
  /** Where the folder Desktop runs on after the switch goes when the person asks to go back. */
  undoPark?: string
  desktopPid: number
  desktopExe: string
  /** Every Desktop process runs `desktopExe`: wait for all of them, and for Desktop to show again. */
  sameExe: boolean
  launch: string[]
  macApp?: string
  resume?: { sessionId: string; cwd: string; title: string }
  claudes: { path: string; configDir?: string }[]
  quitHint: string
  log?: string
  waitSeconds: number
  autoClose?: boolean
}

export const QUIT_HINTS = {
  windows: 'Quit Claude Desktop now: right-click the Claude icon by the clock and choose Quit. Closing its window is not enough.',
  mac: 'Quit Claude Desktop now: Claude > Quit Claude, or Cmd+Q.',
  linux: 'Quit Claude Desktop now from its tray icon or its menu. Closing its window is not enough.',
} as const

/** The params as the POSIX helper sources them: one quoted assignment a line, lists as numbered names. */
export function posixParams(params: SwitchParams): string {
  const line = (name: string, value: string | number | boolean | undefined) =>
    `${name}=${quote(value === undefined ? '' : value === true ? '1' : value === false ? '' : String(value))}`
  return [
    line('label', params.label), line('data', params.data), line('park', params.park), line('target', params.target),
    line('undo_park', params.undoPark), line('desktop_pid', params.desktopPid), line('desktop_exe', params.desktopExe),
    line('same_exe', params.sameExe), line('mac_app', params.macApp), line('quit_hint', params.quitHint), line('log', params.log),
    line('wait_seconds', params.waitSeconds), line('auto_close', params.autoClose ?? false),
    line('launch_n', params.launch.length), ...params.launch.map((word, i) => line(`launch_${i + 1}`, word)),
    line('resume_id', params.resume?.sessionId), line('resume_cwd', params.resume?.cwd), line('resume_title', params.resume?.title),
    line('claude_n', params.claudes.length),
    ...params.claudes.flatMap((c, i) => [line(`claude_${i + 1}_path`, c.path), line(`claude_${i + 1}_config`, c.configDir)]),
    '',
  ].join('\n')
}

/** The Claude Codes the helper may reopen the conversation with: the one on PATH, each signed-in profile, then Desktop's own. */
async function claudesFor($: EngineInterface, execPath: string, paths: DesktopPaths, park: string): Promise<SwitchParams['claudes']> {
  const onPath = await claudeCommand($).catch(() => undefined)
  const roots = await accountRoots($).catch(() => undefined)
  const profiles = roots ? await listProfiles($, roots).catch(() => []) : []
  // Desktop's own Claude Code moves with its folder: by then it is in the folder set aside.
  const own = park + execPath.slice(paths.data.length)
  const programs = onPath ? [onPath, own] : [own]
  return [
    ...programs.map(path => ({ path })),
    ...profiles.filter(p => p.email && p.configDir).flatMap(p => programs.map(path => ({ path, configDir: p.configDir! }))),
  ]
}

type Refusal = { reason: string }

/** Desktop's folder and app, checked: or why this session cannot switch Desktop. */
async function desktopHere($: EngineInterface): Promise<{ paths: DesktopPaths; app: DesktopApp; execPath: string } | Refusal> {
  const [entry, execPath, { isWindows }] = await Promise.all([
    $.env.get('CLAUDE_CODE_ENTRYPOINT').catch(() => undefined), $.env.get('CLAUDE_CODE_EXECPATH').catch(() => undefined), host($),
  ])
  if (entry !== 'claude-desktop') return { reason: 'Only a Claude Desktop session can switch Claude Desktop.' }
  const paths = desktopPathsOf(execPath, isWindows)
  if (!paths || !execPath || !(await holdsDesktopData($, paths, paths.data))) {
    return { reason: "Afar couldn't find Claude Desktop's data folder on this computer, so it left Desktop as it is." }
  }
  const app = await findDesktopApp($, paths)
  if (!app) return { reason: "Afar couldn't find Claude Desktop's own program, so it left Desktop as it is." }
  return { paths, app, execPath }
}

export async function startDesktopSwitch($: EngineInterface, ask: SwitchAsk): Promise<SwitchAnswer> {
  const refused = (text: string): SwitchAnswer => ({ text, isError: true })
  const here = await desktopHere($)
  if ('reason' in here) return refused(here.reason)
  const { paths, app, execPath } = here
  const list = await desktopAccounts($, paths)
  const current = list.accounts.find(a => a.id === list.currentId)
  if (!current) return refused("Afar can't tell which account Claude Desktop runs on, so it left Desktop as it is.")
  const at = (folder: string) => paths.parent + paths.separator + folder

  let target: DesktopAccount | undefined
  let label: string
  let newFolder: string | undefined
  if (ask.kind === 'switch') {
    target = list.accounts.find(a => a.id === ask.accountId)
    if (!target) return refused('Afar no longer lists that account.')
    if (target.id === current.id) return { text: `Claude Desktop already runs on ${target.label}.`, isError: false }
    if (!(await holdsDesktopData($, paths, at(target.folder)))) return refused(`The folder for ${target.label} is gone (${at(target.folder)}).`)
    label = target.label
  } else {
    label = ask.label.trim()
    if (!label || label.length > DESKTOP_LABEL_MOST) return refused(`Give the account a label of up to ${DESKTOP_LABEL_MOST} characters, like Personal.`)
    if (list.accounts.some(a => a.label.toLowerCase() === label.toLowerCase())) return refused('An account already has that label.')
    const taken = list.accounts.map(a => a.folder)
    newFolder = await freeName($, paths, asideName(paths, slugOf(label), taken), taken)
  }
  const parkName = await freeName($, paths, current.folder, [target?.folder, newFolder].filter((f): f is string => !!f))
  const park = at(parkName)
  const [sessionId, cwd, { isWindows, separator }, data] = await Promise.all([
    $.session.id(), $.session.cwd(), host($), pluginDataFolder($).catch(() => undefined),
  ])
  const params: SwitchParams = {
    label, data: paths.data, park,
    ...(target && { target: at(target.folder) }),
    undoPark: at(target ? target.folder : newFolder!),
    desktopPid: app.pid, desktopExe: app.exe, sameExe: true, launch: app.launch,
    ...(app.bundle && { macApp: app.bundle }),
    // A new sign-in has no session to bring: the person signs in first.
    ...(target && { resume: { sessionId, cwd, title: '' } }),
    claudes: target ? await claudesFor($, execPath, paths, park) : [],
    quitHint: isWindows ? QUIT_HINTS.windows : app.bundle ? QUIT_HINTS.mac : QUIT_HINTS.linux,
    ...(data && { log: data + separator + 'desktop-switch.log' }),
    waitSeconds: 15 * 60,
  }
  const opened = await openHelper($, params, data)
  if (!opened) return refused("Afar couldn't open the window that switches Claude Desktop, so nothing changed.")
  if (target) await expectSwitch($, target.id, current.id, parkName)
  else await expectNew($, label, newFolder!, current.id, parkName)
  const quit = isWindows ? 'right-click the Claude icon by the clock and choose Quit' : app.bundle ? 'Afar asks it to quit' : 'quit it from its tray icon or menu'
  return {
    text: target
      ? `Claude Desktop will close and open again on ${label}, then this conversation reopens there. ${app.bundle ? 'Afar closes it now.' : `Quit it now: ${quit}.`} An Afar window shows each step.`
      : `Claude Desktop will close and open again signed out, for you to sign in to ${label}. ${app.bundle ? 'Afar closes it now.' : `Quit it now: ${quit}.`} An Afar window shows each step and can take you back.`,
    isError: false,
  }
}

/**
 * A one-use batch file that runs the helper in a console window and then
 * removes itself. Explorer opens it, so the helper runs outside Claude
 * Desktop's processes: quitting Desktop, which the switch waits for, never
 * takes it down. `%` is doubled, as cmd reads it.
 */
export function windowsLauncher(powershell: string, script: string, params: string): string {
  const quoted = (path: string) => '"' + path.replace(/%/g, '%%') + '"'
  return ['@echo off', 'title Afar: switching Claude Desktop',
    `${quoted(powershell)} -NoProfile -ExecutionPolicy Bypass -File ${quoted(script)} -Params ${quoted(params)}`,
    '(goto) 2>nul & del "%~f0"', ''].join('\r\n')
}

/** How long the helper may take to start and take its params, which it removes as it reads them. */
const STARTS_WITHIN_MS = 20_000

/** Writes the params and opens the helper in a window of its own; whether it opened. */
async function openHelper($: EngineInterface, params: SwitchParams, data: string | undefined): Promise<boolean> {
  const { isWindows, separator, temp } = await host($)
  const folder = data ?? temp
  const stamp = Date.now().toString(36)
  const script = $.plugin.root + separator + 'helpers' + separator + (isWindows ? 'desktop-switch.ps1' : 'desktop-switch.sh')
  try {
    if (isWindows) {
      const file = folder + separator + `desktop-switch-${stamp}.json`
      const launcher = folder + separator + `desktop-switch-${stamp}.cmd`
      const root = (await $.env.get('SystemRoot')) || 'C:\\Windows'
      await $.fs.write(file, JSON.stringify(params))
      await $.fs.write(launcher, windowsLauncher(root + '\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', script, file))
      // Explorer's exit code says nothing: the helper taking its params says it started.
      await $.process.run([root + '\\explorer.exe', launcher], { timeoutMs: 15_000 }).catch(() => undefined)
      for (let waited = 0; waited < STARTS_WITHIN_MS; waited += 500) {
        if (!(await $.fs.exists(file).catch(() => true))) return true
        await $.clock.sleep(500)
      }
      return false
    }
    const file = folder + `/desktop-switch-${stamp}.params`
    await $.fs.write(file, posixParams(params))
    return await openPosixWindow($, script, file, folder, stamp)
  } catch {
    return false
  }
}

const run = async ($: EngineInterface, argv: string[]) =>
  (await $.process.run(argv, { timeoutMs: 15_000 }).catch(() => undefined))?.exitCode

/** macOS: Terminal opens a one-use `.command`; Linux: a terminal window, else the helper alone in the background. */
async function openPosixWindow($: EngineInterface, script: string, params: string, folder: string, stamp: string): Promise<boolean> {
  const uname = (await $.process.run(['uname', '-s'], { timeoutMs: 5000 }).catch(() => undefined))?.stdout.trim()
  if (uname === 'Darwin') {
    const command = folder + `/desktop-switch-${stamp}.command`
    await $.fs.write(command, ['#!/bin/sh', 'rm -f -- "$0"', 'exec /bin/sh ' + quote(script) + ' ' + quote(params), ''].join('\n'))
    return (await run($, ['chmod', '700', command])) === 0 && (await run($, ['open', '-a', 'Terminal', command])) === 0
  }
  const [display, wayland] = await Promise.all([$.env.get('DISPLAY'), $.env.get('WAYLAND_DISPLAY')])
  const detach = 'command -v setsid >/dev/null && s=setsid || s=; nohup $s "$@" >/dev/null 2>&1 & exit 0'
  if (display || wayland) {
    for (const terminal of ['x-terminal-emulator', 'gnome-terminal', 'konsole', 'xterm']) {
      if ((await run($, ['sh', '-c', 'command -v "$1" >/dev/null', 'sh', terminal])) !== 0) continue
      const flag = terminal === 'gnome-terminal' ? '--' : '-e'
      return (await run($, ['sh', '-c', detach, 'sh', terminal, flag, '/bin/sh', script, params])) === 0
    }
  }
  // No window to show it in: the helper runs alone, and the pane says what to do.
  return (await run($, ['sh', '-c', detach, 'sh', '/bin/sh', script, params])) === 0
}

/** Where the switch stands in this session's Desktop, for the Accounts tab: the accounts and the one in use. */
export async function desktopRows($: EngineInterface): Promise<{ accounts: DesktopAccount[]; currentId?: string; unexpected?: string } | undefined> {
  const [entry, execPath, { isWindows }] = await Promise.all([
    $.env.get('CLAUDE_CODE_ENTRYPOINT').catch(() => undefined), $.env.get('CLAUDE_CODE_EXECPATH').catch(() => undefined), host($),
  ])
  if (entry !== 'claude-desktop') return undefined
  const paths = desktopPathsOf(execPath, isWindows)
  if (!paths) return undefined
  return desktopAccounts($, paths)
}

/** Said in the Accounts tab while the last switch left Desktop on another account than it asked for. */
export async function desktopWarning($: EngineInterface): Promise<string | undefined> {
  const found = await desktopRows($).catch(() => undefined)
  return found?.unexpected
    ? `Claude Desktop opened on ${found.unexpected}, not the account the switch asked for. Sign in again in Claude Desktop, or switch once more.`
    : undefined
}

import type { EngineInterface } from 'claude-code'
import { removeFile, sameFiles } from '../compat/files'
import { AGENT_MS, exitCode, powershell, restartAgent, shell } from '../compat/host'
import { systemdQuote, WINDOWS_OWN_ONLY, WINDOWS_REGISTER, windowsStopLoop, windowsStopProgram } from '../launch/login-item'
import { placeCopy, type RelayPlan } from './service'

// Keeps afar-net, the built-in Tailscale node, running beside the relay on
// this computer (docs/no-server-embedded.md), by the same machinery that keeps
// the relay running (service.ts): a logon task on Windows, a LaunchAgent on
// macOS, a systemd user unit on Linux, per user, no administrator rights. Its
// copy and its keys live in the relay's private folder: `afar-net[.exe]` and
// `net/`. It publishes the relay's loopback port with Funnel; the mod reads
// where it stands with `afar-net status` (net.ts).

export const NET_TASK = 'Afar net'
export const NET_LABEL = 'dev.afar.net'
export const NET_UNIT = 'afar-net.service'
/**
 * The machine name the node asks Tailscale for (Tailscale adds -1, -2 when
 * the tailnet has one). Its HTTPS certificate puts it in public logs, so it
 * is never the computer's own name.
 */
export const NET_HOSTNAME = 'afar'
/** The first identity's name: its machine name, and every file and service it had before identities. */
export const FIRST_IDENTITY = NET_HOSTNAME
/**
 * An identity's name, also its machine name, so one Tailscale takes as it is:
 * lowercase letters, digits and inner hyphens, short enough for its service names.
 */
export const IDENTITY_NAME = /^[a-z0-9](?:[a-z0-9-]{0,22}[a-z0-9])?$/

/** Each file and service name of one identity; the first keeps today's. */
export type NetNames = {
  hostname: string; state: string; unit: string; label: string; task: string; settings: string; script: string; pid: string; log: string
}

export function netNames(name: string = FIRST_IDENTITY): NetNames {
  const tail = name === FIRST_IDENTITY ? '' : '-' + name
  return { hostname: name, state: 'net' + tail, unit: `afar-net${tail}.service`, label: NET_LABEL + tail.replace('-', '.'),
    task: NET_TASK + tail.replace('-', ' '), settings: `net${tail}.json`, script: `afar-net${tail}.ps1`, pid: `net${tail}.pid`, log: `net${tail}.log` }
}

export type NetInstalled = 'started' | 'failed'

const join = (plan: RelayPlan, ...names: string[]) => [plan.folder, ...names].join(plan.separator)

/** afar-net's copy in the relay's folder, the one the service runs. */
export function netBinary(plan: RelayPlan): string {
  return join(plan, plan.os === 'windows' ? 'afar-net.exe' : 'afar-net')
}

/** Where an identity's node keeps its keys and its last state. */
export function netState(plan: RelayPlan, name?: string): string {
  return join(plan, netNames(name).state)
}

/** An identity's command line on macOS and Linux, each value one argument. */
export function netCommand(plan: RelayPlan, name?: string): string[] {
  return [netBinary(plan), 'up', '--relay', `127.0.0.1:${plan.port}`, '--state', netState(plan, name), '--hostname', netNames(name).hostname]
}

/**
 * Windows run script, run hidden by the logon task, the same text for
 * everyone and every identity: it runs only from a folder nobody else can
 * change, takes the identity from its own name (`afar-net.ps1` the first,
 * `afar-net-<name>.ps1` another), reads the relay's port from its settings
 * beside it, and starts the node again 10 s after it exits.
 */
export const WINDOWS_NET_RUN = [
  "$ErrorActionPreference = 'Stop'",
  '$dir = Split-Path -Parent $MyInvocation.MyCommand.Path',
  ...WINDOWS_OWN_ONLY,
  "$suffix = [IO.Path]::GetFileNameWithoutExtension($MyInvocation.MyCommand.Path).Substring('afar-net'.Length)",
  "if ($suffix -cnotmatch '^(-[a-z0-9]([a-z0-9-]{0,22}[a-z0-9])?)?$') { exit 5 }",
  `$hostname = if ($suffix) { $suffix.Substring(1) } else { '${NET_HOSTNAME}' }`,
  "$settings = Get-Content -LiteralPath (Join-Path $dir ('net' + $suffix + '.json')) -Raw | ConvertFrom-Json",
  '$port = [int]$settings.port',
  "$state = Join-Path $dir ('net' + $suffix)",
  'while ($true) {',
  '  $info = New-Object System.Diagnostics.ProcessStartInfo',
  "  $info.FileName = Join-Path $dir 'afar-net.exe'",
  "  $info.Arguments = 'up --relay 127.0.0.1:' + $port + ' --state \"' + $state + '\" --hostname ' + $hostname",
  '  $info.WorkingDirectory = $dir',
  '  $info.UseShellExecute = $false',
  '  $info.CreateNoWindow = $true',
  '  $info.RedirectStandardOutput = $true',
  '  $info.RedirectStandardError = $true',
  '  $process = [System.Diagnostics.Process]::Start($info)',
  // A logon task starts its program below normal priority, so a busy computer starved the phones' link: above normal
  // (allowed without administrator rights) puts it ahead of ordinary work. Left as it is if Windows says no.
  '  try { $process.PriorityClass = [System.Diagnostics.ProcessPriorityClass]::AboveNormal } catch {}',
  "  Set-Content -LiteralPath (Join-Path $dir ('net' + $suffix + '.pid')) -Value $process.Id",
  '  $process.BeginOutputReadLine()',
  '  $process.BeginErrorReadLine()',
  '  $process.WaitForExit()',
  '  Start-Sleep -Seconds 10',
  '}',
  '',
].join('\n')

/**
 * Stops the task and the node it started (named by its own flags, so a reused
 * id is left alone); with AFAR_NET_REMOVE=1 the task is removed too.
 * AFAR_NET_PID names the identity's pid file, AFAR_NET_SCRIPT its run script
 * and AFAR_NET_HOSTNAME its machine name: the identity's loop and any node run
 * from this folder's copy under that name go too, whatever the pid file says,
 * as one an earlier setup left running would hold the copy and its keys.
 */
export const WINDOWS_NET_STOP = [
  '$name = $env:AFAR_LAUNCH_TASK',
  'if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) {',
  '  Stop-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue',
  "  if ($env:AFAR_NET_REMOVE -eq '1') { Unregister-ScheduledTask -TaskName $name -Confirm:$false }",
  '}',
  ...windowsStopLoop('$env:AFAR_NET_SCRIPT'),
  ...windowsStopProgram('afar-net.exe', "$_.CommandLine -match (' --hostname ' + [regex]::Escape($env:AFAR_NET_HOSTNAME) + '\\s*$')"),
  '$file = Join-Path $env:AFAR_LAUNCH_DIR $env:AFAR_NET_PID',
  'if (Test-Path -LiteralPath $file) {',
  '  $id = [int](Get-Content -LiteralPath $file -Raw)',
  "  $process = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $id) -ErrorAction SilentlyContinue",
  "  if ($process -and $process.CommandLine -like '* up --relay *') { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }",
  '  Remove-Item -LiteralPath $file -Force',
  '}',
].join('\n')

/** What WINDOWS_NET_STOP reads of an identity: its pid file, run script and machine name. */
function netStopEnv(names: NetNames): Record<string, string> {
  return { AFAR_NET_PID: names.pid, AFAR_NET_SCRIPT: names.script, AFAR_NET_HOSTNAME: names.hostname }
}

function xml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** An identity's macOS LaunchAgent: started at login and kept alive, values escaped as XML. */
export function netAgent(plan: RelayPlan, name?: string): string {
  const names = netNames(name)
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    `  <key>Label</key><string>${names.label}</string>`,
    `  <key>ProgramArguments</key><array>${netCommand(plan, name).map(arg => `<string>${xml(arg)}</string>`).join('')}</array>`,
    '  <key>RunAtLoad</key><true/>',
    '  <key>KeepAlive</key><true/>',
    '  <key>ThrottleInterval</key><integer>10</integer>',
    // Not Background, which macOS throttles for CPU and disk on a busy computer: the phones' link goes through it.
    '  <key>ProcessType</key><string>Standard</string>',
    '  <key>StandardOutPath</key><string>/dev/null</string>',
    `  <key>StandardErrorPath</key><string>${xml(join(plan, names.log))}</string>`,
    '</dict>',
    '</plist>',
    '',
  ].join('\n')
}

/**
 * The systemd user unit: each word quoted literally, restarted whenever it
 * exits. Its output goes nowhere, as on macOS and Windows: its state lines
 * carry the one-time Tailscale sign-in page, which whoever opens first owns,
 * and the user journal is readable by the adm, wheel and systemd-journal
 * groups. The mod reads the node's state with `afar-net status` instead.
 */
export function netUnit(plan: RelayPlan, name?: string): string {
  const who = name && name !== FIRST_IDENTITY ? ` (Tailscale identity ${name})` : ''
  return [
    '[Unit]',
    `Description=Afar net: publishes Afar's relay on this computer with a built-in Tailscale node${who}`,
    '',
    '[Service]',
    'Type=simple',
    'ExecStart=' + netCommand(plan, name).map(arg => systemdQuote(arg, true)).join(' '),
    'StandardOutput=null',
    'StandardError=null',
    'Restart=always',
    'RestartSec=10',
    '',
    '[Install]',
    'WantedBy=default.target',
    '',
  ].join('\n')
}

function macPlist(plan: RelayPlan, name?: string): string {
  return plan.home + '/Library/LaunchAgents/' + netNames(name).label + '.plist'
}

async function unitFile($: EngineInterface, plan: RelayPlan, name?: string): Promise<string> {
  const xdg = await $.env.get('XDG_CONFIG_HOME').catch(() => undefined)
  return (xdg || plan.home + '/.config') + '/systemd/user/' + netNames(name).unit
}

/** What starts an identity at login: its settings on Windows, its LaunchAgent or its unit. */
async function startsAt($: EngineInterface, plan: RelayPlan, name?: string): Promise<string> {
  return plan.os === 'windows' ? join(plan, netNames(name).settings) : plan.os === 'mac' ? macPlist(plan, name) : await unitFile($, plan, name)
}

/** Whether this machinery set an identity up beside the relay here: the node's copy, and what starts it at login. */
export async function netIsSetUp($: EngineInterface, plan: RelayPlan, name?: string): Promise<boolean> {
  const starts = await startsAt($, plan, name)
  const found = await Promise.all([$.fs.exists(netBinary(plan)), $.fs.exists(starts)]).catch(() => [false, false])
  return found.every(Boolean)
}

/** Stops an identity's node this machinery started, leaving it set up; quiet when there is none. */
export async function stopNet($: EngineInterface, plan: RelayPlan, name?: string): Promise<void> {
  const names = netNames(name)
  if (plan.os === 'windows') {
    await powershell($, WINDOWS_NET_STOP, { AFAR_LAUNCH_TASK: names.task, AFAR_LAUNCH_DIR: plan.folder, ...netStopEnv(names) }, 60_000)
  } else if (plan.os === 'mac') {
    await exitCode($, shell('launchctl bootout "gui/$(id -u)/$1" 2>/dev/null; exit 0', names.label))
  } else {
    await exitCode($, ['systemctl', '--user', 'stop', names.unit])
  }
}

/**
 * Sets an identity's node up to start at each login (or boot, with the
 * relay's lingering on Linux) and starts it now, in the folder the relay's
 * install made private. Run again, it replaces what it wrote and keeps the
 * keys. Every identity runs the one copy of afar-net: `others` are the
 * identities stopped while it is replaced, and started again after.
 */
export async function installNetService($: EngineInterface, plan: RelayPlan, binary: string, name?: string,
  others: readonly string[] = []): Promise<NetInstalled> {
  try {
    // A node from an earlier setup holds its copy (Windows locks it) and its keys; the others only when the copy changes.
    const stopped = await sameFiles($, binary, netBinary(plan)) ? [] : others
    for (const one of [name, ...stopped]) await stopNet($, plan, one)
    const placed = await placeCopy($, plan, 'net', binary, netBinary(plan))
    for (const other of stopped) await startNet($, plan, other)
    return placed ? await startNet($, plan, name) : 'failed'
  } catch {
    return 'failed'
  }
}

/** Writes what starts an identity at login and starts it, with the copy already in place. */
async function startNet($: EngineInterface, plan: RelayPlan, name?: string): Promise<NetInstalled> {
  const names = netNames(name)
  try {
    if (plan.os === 'windows') {
      const script = join(plan, names.script)
      await $.fs.write(join(plan, names.settings), JSON.stringify({ port: plan.port }, null, 2) + '\n')
      await $.fs.write(script, WINDOWS_NET_RUN)
      return await powershell($, WINDOWS_REGISTER, { AFAR_LAUNCH_TASK: names.task, AFAR_LAUNCH_SCRIPT: script }, 60_000) === 0 ? 'started' : 'failed'
    }
    if (plan.os === 'mac') {
      const plist = macPlist(plan, name)
      if ((await exitCode($, shell('mkdir -p "$1"', plan.home + '/Library/LaunchAgents'))) !== 0) return 'failed'
      await $.fs.write(plist, netAgent(plan, name))
      return await exitCode($, restartAgent(names.label, plist), AGENT_MS) === 0
        ? 'started' : 'failed'
    }
    const unit = await unitFile($, plan, name)
    if ((await exitCode($, shell('mkdir -p "$(dirname -- "$1")"', unit))) !== 0) return 'failed'
    await $.fs.write(unit, netUnit(plan, name))
    return await exitCode($, shell('systemctl --user daemon-reload && systemctl --user enable "$1" && systemctl --user restart "$1"', names.unit),
      30_000) === 0 ? 'started' : 'failed'
  } catch {
    return 'failed'
  }
}

/** Stops an identity's node and removes what starts it; its keys stay until a logout. True when nothing of it is left running. */
export async function removeNetService($: EngineInterface, plan: RelayPlan, name?: string): Promise<boolean> {
  const names = netNames(name)
  try {
    if (plan.os === 'windows') {
      const removed = await powershell($, WINDOWS_NET_STOP,
        { AFAR_LAUNCH_TASK: names.task, AFAR_LAUNCH_DIR: plan.folder, ...netStopEnv(names), AFAR_NET_REMOVE: '1' }, 60_000) === 0
      if (removed && name && name !== FIRST_IDENTITY) await removeFile($, join(plan, names.settings))
      return removed
    }
    if (plan.os === 'mac') {
      await exitCode($, shell('launchctl bootout "gui/$(id -u)/$1" 2>/dev/null; rm -f "$2"', names.label, macPlist(plan, name)))
      return true
    }
    await exitCode($, shell('systemctl --user disable --now "$1" >/dev/null 2>&1; rm -f "$2" && systemctl --user daemon-reload >/dev/null 2>&1; exit 0',
      names.unit, await unitFile($, plan, name)))
    return true
  } catch {
    return false
  }
}

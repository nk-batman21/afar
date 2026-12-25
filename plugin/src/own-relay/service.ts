import type { EngineInterface } from 'claude-code'
import { fileSha256, MAX_NAMED_BYTES } from '../browser/core-download'
import { copyFile, privateFolder, sameFiles } from '../compat/files'
import { AGENT_MS, exitCode, host, powershell, restartAgent, shell } from '../compat/host'
import {
  LINGER_OFF, LINGER_ON, LINGERED, systemdQuote, WINDOWS_OWN_ONLY, WINDOWS_PRIVATE, WINDOWS_REGISTER, windowsStopLoop, windowsStopProgram,
  type Os,
} from '../launch/login-item'
import { claudeHome } from '../launch/projects'
import { phoneOrigins } from './app-origin'

// Keeps `afar-core relay serve` running for the relay on this computer
// (docs/no-server.md): started now, and again at each login (Windows, macOS)
// or each boot (Linux with lingering), per user, no administrator rights, by
// the same machinery as /afar keep-on (launch/login-item.ts). The helper is
// copied into the relay's own private folder and run from there, so a newer
// download never fights the running copy, and nobody else can swap it; when
// Afar updates, a session's start refreshes the copy (upgrade.ts). On
// Windows a scheduled task starts it, outside Claude Desktop's package
// container (browser/register-host.ts), so it outlives Claude Code.
//
// Anything else that needs this relay kept running (another way to publish
// it) reuses relayPlan, installRelayService and removeRelayService as they are.

/** Where the relay answers on this computer: not the Docker relay's 8787, so both can be tried. */
export const HOME_RELAY_PORT = 8788
export const RELAY_TASK = 'Afar relay'
export const RELAY_LABEL = 'dev.afar.relay'
export const RELAY_UNIT = 'afar-relay.service'
/** Set when the relay's install turned lingering on, so its removal turns off only that. */
const RELAY_LINGERED = 'relay.linger'
/**
 * What each copy in the relay's folder was made from, as a setup accepted it:
 * a path, AFAR_CORE_BIN's or AFAR_NET_BIN's or Afar's pinned download. An
 * update runs a program an environment variable names only when it is this
 * same path (upgrade.ts); a rebuild there needs no new yes.
 */
export const COPIES_KEY = 'relay.here.copies'
/** Each copy's SHA-256 when it was made, in the same shape: information only. */
export const COPY_SHA256_KEY = 'relay.here.copySha256'
export type Copies = { core?: string; net?: string }
/** Tries of a copy over a program just stopped: Windows lets go of its file a moment after it exits. */
const PLACE_TRIES = 5

export type RelayPlan = {
  os: Os
  /** The relay's private folder: the helper's copy, its settings, and `data` with the rooms. */
  folder: string
  separator: '\\' | '/'
  home: string
  /** The helper as obtained (browser/core-download.ts), copied into `folder` before it runs. */
  helper: string
  port: number
  /** The phone app origins the relay lets in, joined by commas (app-origin.ts, phoneOrigins). */
  origin: string
}

export type RelayInstalled = 'started' | 'at-boot' | 'no-folder' | 'no-service-manager' | 'failed'

/** This computer's OS, as the login items tell them apart. */
export async function osOf($: EngineInterface): Promise<Os> {
  if ((await host($)).isWindows) return 'windows'
  const uname = await $.process.run(['uname', '-s'], { timeoutMs: 5000 }).then(r => r.stdout.trim()).catch(() => '')
  return uname === 'Darwin' ? 'mac' : 'linux'
}

/** The plan for this computer: the folder beside the keep-on host's, under Claude Code's config folder. */
export async function relayPlan($: EngineInterface, helper: string, origin: string, port = HOME_RELAY_PORT): Promise<RelayPlan | undefined> {
  const where = await claudeHome($)
  if (!where?.home) return undefined
  return {
    os: await osOf($),
    folder: where.config + where.separator + 'afar-relay',
    separator: where.separator,
    home: where.home,
    helper, port, origin: (await phoneOrigins($, origin)).join(','),
  }
}

const join = (plan: RelayPlan, ...names: string[]) => [plan.folder, ...names].join(plan.separator)

/** The helper's copy the relay runs. */
export function relayBinary(plan: RelayPlan): string {
  return join(plan, plan.os === 'windows' ? 'afar-core.exe' : 'afar-core')
}

/** The relay's command line on macOS and Linux, each value one argument. */
export function relayCommand(plan: RelayPlan): string[] {
  return [relayBinary(plan), 'relay', 'serve', '--port', String(plan.port), '--data', join(plan, 'data'), '--allow-origin', plan.origin]
}

/** Whether every value is one plain line and each origin a bare origin: anything else is refused before a file is written. */
export function isPlainRelayPlan(plan: RelayPlan): boolean {
  const plain = [plan.folder, plan.home, plan.helper].every(value => !/[\u0000-\u001f\u007f]/.test(value))
  const isOrigin = (text: string) => {
    try {
      const url = new URL(text)
      return /^https?:$/.test(url.protocol) && url.origin === text
    } catch {
      return false
    }
  }
  const origins = plan.origin.split(',').every(isOrigin)
  return plain && origins && Number.isInteger(plan.port) && plan.port > 0 && plan.port < 65536
}

/**
 * Windows run script, run hidden by the scheduled task, the same text for
 * everyone: it runs only from a folder nobody else can change, reads the port
 * and origin from relay.json beside it, and starts the relay again 10 s after
 * it exits. The origins go on the command line only as bare origins joined by commas.
 */
export const WINDOWS_RELAY_RUN = [
  "$ErrorActionPreference = 'Stop'",
  '$dir = Split-Path -Parent $MyInvocation.MyCommand.Path',
  ...WINDOWS_OWN_ONLY,
  "$settings = Get-Content -LiteralPath (Join-Path $dir 'relay.json') -Raw | ConvertFrom-Json",
  '$port = [int]$settings.port',
  "if ($settings.origin -cnotmatch '^https?://[a-z0-9.\\-]+(:[0-9]{1,5})?(,https?://[a-z0-9.\\-]+(:[0-9]{1,5})?)*$') { exit 5 }",
  'while ($true) {',
  '  $info = New-Object System.Diagnostics.ProcessStartInfo',
  "  $info.FileName = Join-Path $dir 'afar-core.exe'",
  "  $info.Arguments = 'relay serve --port ' + $port + ' --data data --allow-origin ' + $settings.origin",
  '  $info.WorkingDirectory = $dir',
  '  $info.UseShellExecute = $false',
  '  $info.CreateNoWindow = $true',
  '  $info.RedirectStandardOutput = $true',
  '  $info.RedirectStandardError = $true',
  '  $process = [System.Diagnostics.Process]::Start($info)',
  // A logon task starts its program below normal priority, so a busy computer starved the phones' link: above normal
  // (allowed without administrator rights) puts it ahead of ordinary work. Left as it is if Windows says no.
  '  try { $process.PriorityClass = [System.Diagnostics.ProcessPriorityClass]::AboveNormal } catch {}',
  "  Set-Content -LiteralPath (Join-Path $dir 'relay.pid') -Value $process.Id",
  '  $process.BeginOutputReadLine()',
  '  $process.BeginErrorReadLine()',
  '  $process.WaitForExit()',
  '  Start-Sleep -Seconds 10',
  '}',
  '',
].join('\n')

/**
 * Stops the task and the relay it started (named by its own flags, so a reused
 * id is left alone); with AFAR_RELAY_REMOVE=1 the task is removed too. The loop
 * and any relay run from this folder's copy go too, whatever relay.pid says: a
 * relay an earlier setup left running holds the port with that setup's secret,
 * and the new one could never start.
 */
export const WINDOWS_RELAY_STOP = [
  '$name = $env:AFAR_LAUNCH_TASK',
  'if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) {',
  '  Stop-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue',
  "  if ($env:AFAR_RELAY_REMOVE -eq '1') { Unregister-ScheduledTask -TaskName $name -Confirm:$false }",
  '}',
  ...windowsStopLoop("'afar-relay.ps1'"),
  ...windowsStopProgram('afar-core.exe', "$_.CommandLine -like '*relay serve*'"),
  "$file = Join-Path $env:AFAR_LAUNCH_DIR 'relay.pid'",
  'if (Test-Path -LiteralPath $file) {',
  '  $id = [int](Get-Content -LiteralPath $file -Raw)',
  "  $process = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $id) -ErrorAction SilentlyContinue",
  "  if ($process -and $process.CommandLine -like '*relay serve*') { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }",
  '  Remove-Item -LiteralPath $file -Force',
  '}',
].join('\n')

/** What the Windows run script reads beside it. */
export function windowsRelaySettings(plan: RelayPlan): string {
  return JSON.stringify({ port: plan.port, origin: plan.origin }, null, 2) + '\n'
}

function xml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** The macOS LaunchAgent: started at login and kept alive, values escaped as XML. */
export function relayAgent(plan: RelayPlan): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    `  <key>Label</key><string>${RELAY_LABEL}</string>`,
    `  <key>ProgramArguments</key><array>${relayCommand(plan).map(arg => `<string>${xml(arg)}</string>`).join('')}</array>`,
    '  <key>RunAtLoad</key><true/>',
    '  <key>KeepAlive</key><true/>',
    '  <key>ThrottleInterval</key><integer>10</integer>',
    // Not Background, which macOS throttles for CPU and disk on a busy computer: the phones' link goes through it.
    '  <key>ProcessType</key><string>Standard</string>',
    '  <key>StandardOutPath</key><string>/dev/null</string>',
    `  <key>StandardErrorPath</key><string>${xml(join(plan, 'relay.log'))}</string>`,
    '</dict>',
    '</plist>',
    '',
  ].join('\n')
}

/** The systemd user unit: each word of the command quoted literally, restarted whenever it exits. */
export function relayUnit(plan: RelayPlan): string {
  return [
    '[Unit]',
    'Description=Afar relay: your phone reaches this computer with no server',
    '',
    '[Service]',
    'Type=simple',
    'ExecStart=' + relayCommand(plan).map(arg => systemdQuote(arg, true)).join(' '),
    'Restart=always',
    'RestartSec=10',
    '',
    '[Install]',
    'WantedBy=default.target',
    '',
  ].join('\n')
}

function macPlist(plan: RelayPlan): string {
  return plan.home + '/Library/LaunchAgents/' + RELAY_LABEL + '.plist'
}

async function unitFile($: EngineInterface, plan: RelayPlan): Promise<string> {
  const xdg = await $.env.get('XDG_CONFIG_HOME').catch(() => undefined)
  return (xdg || plan.home + '/.config') + '/systemd/user/' + RELAY_UNIT
}

/** The file this machinery wrote that holds the relay's port and origin: relay.json on Windows, the LaunchAgent or the unit elsewhere. */
async function relaySettingsFile($: EngineInterface, plan: RelayPlan): Promise<string> {
  if (plan.os === 'windows') return join(plan, 'relay.json')
  return plan.os === 'mac' ? macPlist(plan) : unitFile($, plan)
}

/** One flag's value in the LaunchAgent's `<string>` list or the unit's quoted words. */
const flagValue = (text: string, flag: string, value: string) =>
  new RegExp(flag + '(?:"\\s+"|</string><string>)(' + value + ')(?=["<])').exec(text)?.[1]

/**
 * The port and origin the relay's service runs with, read from what its
 * install wrote; undefined when this machinery did not set a relay up here
 * (none, or a Docker relay), so nothing else is ever restarted.
 */
export async function relaySettings($: EngineInterface, plan: RelayPlan): Promise<{ port: number; origin: string } | undefined> {
  try {
    if (!(await $.fs.exists(relayBinary(plan)))) return undefined
    const text = await $.fs.read(await relaySettingsFile($, plan))
    const found = plan.os === 'windows'
      ? JSON.parse(text) as { port?: unknown; origin?: unknown }
      : { port: Number(flagValue(text, '--port', '\\d{1,5}')), origin: flagValue(text, '--allow-origin', 'https?://[A-Za-z0-9.:-]+') }
    const settings = { port: Number(found.port), origin: String(found.origin) }
    return isPlainRelayPlan({ ...plan, ...settings }) ? settings : undefined
  } catch {
    return undefined
  }
}

/** Stops a relay this machinery started, leaving it set up; quiet when there is none. */
async function stopRelay($: EngineInterface, plan: RelayPlan): Promise<void> {
  if (plan.os === 'windows') {
    await powershell($, WINDOWS_RELAY_STOP, { AFAR_LAUNCH_TASK: RELAY_TASK, AFAR_LAUNCH_DIR: plan.folder }, 60_000)
  } else if (plan.os === 'mac') {
    await exitCode($, shell('launchctl bootout "gui/$(id -u)/$1" 2>/dev/null; exit 0', RELAY_LABEL))
  } else {
    await exitCode($, ['systemctl', '--user', 'stop', RELAY_UNIT])
  }
}

/**
 * Puts a program's copy in the relay's folder, kept when it is the same
 * bytes (but on a Mac), and notes what it was copied from (COPIES_KEY). The service was
 * stopped first; a copy Windows still holds is tried again for a few seconds.
 */
export async function placeCopy($: EngineInterface, plan: RelayPlan, which: keyof Copies, from: string, to: string): Promise<boolean> {
  // On a Mac the same bytes can still be a file macOS refuses to run (below), so setting it up again always renews it.
  if ((plan.os === 'mac' && from !== to) || !(await sameFiles($, from, to))) {
    // Never written over in place: launchctl returns while the old program still exits, and macOS then kills every later
    // start of a file changed under a running one (its signature no longer holds). A renamed one is a new file.
    const part = plan.os === 'windows' ? to : to + '.new'
    for (let tries = 1; !(await copyFile($, from, part)); tries++) {
      if (tries >= PLACE_TRIES) return false
      await $.clock.sleep(1000)
    }
    if (part !== to && ((await exitCode($, ['chmod', '700', part])) !== 0 || (await exitCode($, ['mv', '-f', part, to])) !== 0)) return false
  }
  // The copy started again as it is (upgrade.ts, when an update failed) says nothing new about where it came from.
  if (from === to) return true
  await $.store.set(COPIES_KEY, { ...await $.store.get(COPIES_KEY) as Copies | undefined, [which]: from })
  // Its bytes too, as information: a rebuild at an accepted path is not asked about (upgrade.ts). None kept when it cannot be read.
  const sha256 = await fileSha256($, to, MAX_NAMED_BYTES)
  await $.store.set(COPY_SHA256_KEY, { ...await $.store.get(COPY_SHA256_KEY) as Copies | undefined, [which]: sha256 })
  return true
}

/**
 * Sets the relay up to start at each login (or boot) and starts it now. Run
 * again, it replaces what it wrote and keeps the rooms in `data`.
 */
export async function installRelayService($: EngineInterface, plan: RelayPlan): Promise<RelayInstalled> {
  if (!isPlainRelayPlan(plan)) return 'failed'
  try {
    const made = plan.os === 'windows'
      ? await powershell($, WINDOWS_PRIVATE, { AFAR_LAUNCH_DIR: plan.folder }) === 0
      : await privateFolder($, plan.folder, true)
    if (!made) return 'no-folder'
    if (plan.os === 'linux' && (await exitCode($, ['systemctl', '--user', 'show-environment'])) !== 0) return 'no-service-manager'
    // A relay running from an earlier setup holds its copy (Windows locks it) and would ignore a new start.
    await stopRelay($, plan)
    if (!(await placeCopy($, plan, 'core', plan.helper, relayBinary(plan)))) return 'failed'
    if (plan.os === 'windows') return await installOnWindows($, plan)
    if (plan.os === 'mac') return await installOnMac($, plan)
    return await installOnLinux($, plan)
  } catch {
    return 'failed'
  }
}

async function installOnWindows($: EngineInterface, plan: RelayPlan): Promise<RelayInstalled> {
  const script = join(plan, 'afar-relay.ps1')
  await $.fs.write(join(plan, 'relay.json'), windowsRelaySettings(plan))
  await $.fs.write(script, WINDOWS_RELAY_RUN)
  const code = await powershell($, WINDOWS_REGISTER, { AFAR_LAUNCH_TASK: RELAY_TASK, AFAR_LAUNCH_SCRIPT: script }, 60_000)
  return code === 0 ? 'started' : 'failed'
}

async function installOnMac($: EngineInterface, plan: RelayPlan): Promise<RelayInstalled> {
  const plist = macPlist(plan)
  if ((await exitCode($, shell('mkdir -p "$1"', plan.home + '/Library/LaunchAgents'))) !== 0) return 'failed'
  await $.fs.write(plist, relayAgent(plan))
  const code = await exitCode($, restartAgent(RELAY_LABEL, plist), AGENT_MS)
  return code === 0 ? 'started' : 'failed'
}

/** Loads the relay's LaunchAgent again when macOS no longer has it: updates up to 0.1.8 could leave it stopped until the next login. */
export async function reviveRelay($: EngineInterface, plan: RelayPlan): Promise<void> {
  if (plan.os !== 'mac') return
  await exitCode($, shell('launchctl print "gui/$(id -u)/$1" >/dev/null 2>&1 || launchctl bootstrap "gui/$(id -u)" "$2"', RELAY_LABEL, macPlist(plan)))
}

async function installOnLinux($: EngineInterface, plan: RelayPlan): Promise<RelayInstalled> {
  const unit = await unitFile($, plan)
  if ((await exitCode($, shell('mkdir -p "$(dirname -- "$1")"', unit))) !== 0) return 'failed'
  await $.fs.write(unit, relayUnit(plan))
  const code = await exitCode($, shell('systemctl --user daemon-reload && systemctl --user enable "$1" && systemctl --user restart "$1"', RELAY_UNIT), 30_000)
  if (code !== 0) return 'failed'
  // On already (3) is left alone: removal turns off only what this turned on.
  const linger = await exitCode($, shell(LINGER_ON))
  if (linger === 0) await $.store.set(RELAY_LINGERED, true)
  return linger === 0 || linger === 3 ? 'at-boot' : 'started'
}

/** Stops the relay and removes what starts it; its folder and rooms stay. True when nothing of it is left running. */
export async function removeRelayService($: EngineInterface, plan: RelayPlan): Promise<boolean> {
  try {
    if (plan.os === 'windows') {
      return await powershell($, WINDOWS_RELAY_STOP, { AFAR_LAUNCH_TASK: RELAY_TASK, AFAR_LAUNCH_DIR: plan.folder, AFAR_RELAY_REMOVE: '1' },
        60_000) === 0
    }
    if (plan.os === 'mac') {
      await exitCode($, shell('launchctl bootout "gui/$(id -u)/$1" 2>/dev/null; rm -f "$2"', RELAY_LABEL, macPlist(plan)))
      return true
    }
    await exitCode($, shell('systemctl --user disable --now "$1" >/dev/null 2>&1; rm -f "$2" && systemctl --user daemon-reload >/dev/null 2>&1; exit 0',
      RELAY_UNIT, await unitFile($, plan)))
    // Lingering stays while the keep-on host still needs it.
    if ((await $.store.get(RELAY_LINGERED)) === true) {
      if ((await $.store.get(LINGERED)) !== true) await exitCode($, shell(LINGER_OFF))
      await $.store.delete(RELAY_LINGERED)
    }
    return true
  } catch {
    return false
  }
}

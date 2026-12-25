import type { EngineInterface } from 'claude-code'
import { privateFolder } from '../compat/files'
import { AGENT_MS, exitCode, host, restartAgent, shell } from '../compat/host'
import { savedRelay } from '../config'
import { claudeHome } from './projects'
import { dropPattern, POSIX_CLEAN } from './terminal'

// The login item behind `/afar keep-on`: a background Claude Code started at
// each login that hosts Afar alone (mirror/host.ts), so a phone can reach this
// computer while no session is open. Per user, no administrator rights. Values
// reach the scripts as variables or a JSON file, never spliced into script
// text; the unit, plist and desktop entry quote them as their formats say.

export type Os = 'windows' | 'mac' | 'linux'

/** What the host runs with, decided at `/afar keep-on`. */
export type HostPlan = {
  os: Os
  /** The private folder the host runs in, with its run script: no project, no CLAUDE.md, no project settings. */
  folder: string
  separator: '\\' | '/'
  home: string
  /** The executable to run when no `claude` is on PATH at a start (Desktop users may have none). */
  engine?: string
  /** PATH as the person had it, put first at each start: login items get a bare PATH on macOS and Linux. */
  path?: string
  /** AFAR_HOST=1, and where this computer's Afar keeps its store and finds its relay. */
  env: Record<string, string>
}

/**
 * Print mode on a stdin nobody writes to, so no turn ever starts; no
 * transcript; none of the person's MCP servers. 2.1.287 to 2.1.335 refuse
 * stream-json output in print mode without --verbose.
 */
export const HOST_ARGS = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
  '--no-session-persistence', '--strict-mcp-config'] as const

export const TASK_NAME = 'Afar host'
export const MAC_LABEL = 'dev.afar.host'
export const UNIT_NAME = 'afar-host.service'

/**
 * POSIX run script, the same text for every person: it reads the folder, the
 * PATH and the fallback executable from AFAR_LAUNCH_* variables. `claude` is
 * looked up at each start. Its stdin is a FIFO it holds both ends of, so it
 * never reads an end of input, and nothing outlives it when it exits (a
 * `tail -f /dev/null |` pipe would keep the shell waiting, and no restart
 * would follow). With `loop` it restarts the host itself (autostart entries
 * have no supervisor).
 */
export const POSIX_RUN = [
  'dir=$AFAR_LAUNCH_DIR',
  'cd "$dir" || exit 1',
  'if [ -n "${AFAR_LAUNCH_PATH:-}" ]; then PATH=$AFAR_LAUNCH_PATH:$PATH; export PATH; fi',
  'if [ "${1:-}" = loop ]; then',
  '  echo $$ > host.pid',
  '  while :; do /bin/sh "$0"; sleep 10; done',
  'fi',
  '[ -p stdin ] || { rm -f stdin && mkfifo -m 600 stdin; } || exit 1',
  'claude=$(command -v claude 2>/dev/null) || claude=${AFAR_LAUNCH_ENGINE:-}',
  '[ -n "$claude" ] || { echo "afar host: no claude command found" >&2; exit 127; }',
  'exec "$claude" ' + HOST_ARGS.join(' ') + ' <>stdin >/dev/null',
  '',
].join('\n')

/**
 * Exits unless the folder in `$dir` is no link or junction, is this user's,
 * and lets nobody else write in it: whoever could change the run script or
 * host.json there would run code as this person at each logon. The system and
 * Administrators may, as they can take any folder anyway.
 */
export const WINDOWS_OWN_ONLY = [
  '$me = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value',
  "$trusted = @($me, 'S-1-5-18', 'S-1-5-32-544')",
  '$item = Get-Item -LiteralPath $dir -Force',
  'if ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) { exit 3 }',
  '$acl = $item.GetAccessControl()',
  'if ($trusted -notcontains $acl.GetOwner([System.Security.Principal.SecurityIdentifier]).Value) { exit 4 }',
  // 0x500D0156: writing, appending, deleting, the attributes, the permissions, the owner, and generic write or all.
  'foreach ($rule in $acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier])) {',
  "  if ($rule.AccessControlType -eq 'Allow' -and ([int]$rule.FileSystemRights -band 0x500D0156) -and " +
    '$trusted -notcontains $rule.IdentityReference.Value) { exit 4 }',
  '}',
]

/**
 * Makes the host's folder this user's alone (full control, nothing inherited
 * from a folder others may write in, as one on another drive can be), then
 * checks it is. Never through a link: the permissions would land where it points.
 */
export const WINDOWS_PRIVATE = [
  "$ErrorActionPreference = 'Stop'",
  '$dir = $env:AFAR_LAUNCH_DIR',
  '$made = [System.IO.Directory]::CreateDirectory($dir)',
  'if ($made.Attributes -band [System.IO.FileAttributes]::ReparsePoint) { exit 3 }',
  '$own = New-Object System.Security.AccessControl.DirectorySecurity',
  '$own.SetAccessRuleProtection($true, $false)',
  '$own.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule(' +
    "[System.Security.Principal.WindowsIdentity]::GetCurrent().User, 'FullControl', 'ContainerInherit, ObjectInherit', 'None', 'Allow')))",
  '$made.SetAccessControl($own)',
  ...WINDOWS_OWN_ONLY,
].join('\n')

/**
 * Windows run script, run hidden by the scheduled task. It starts nothing from
 * a folder others could have changed. Settings come from host.json beside it;
 * the host's stdin is a pipe this script holds open, its output is read and
 * dropped, and it starts again 10 s after it exits.
 */
export const WINDOWS_RUN = [
  "$ErrorActionPreference = 'Stop'",
  '$dir = Split-Path -Parent $MyInvocation.MyCommand.Path',
  ...WINDOWS_OWN_ONLY,
  "$settings = Get-Content -LiteralPath (Join-Path $dir 'host.json') -Raw | ConvertFrom-Json",
  "foreach ($pair in $settings.env.PSObject.Properties) { Set-Item -LiteralPath ('Env:' + $pair.Name) -Value $pair.Value }",
  'while ($true) {',
  "  $claude = Get-Command claude -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source",
  '  if (-not $claude) { $claude = $settings.engine }',
  '  if ($claude) {',
  '    $info = New-Object System.Diagnostics.ProcessStartInfo',
  '    $info.FileName = $claude',
  "    $info.Arguments = '" + HOST_ARGS.join(' ') + "'",
  '    $info.WorkingDirectory = $dir',
  '    $info.UseShellExecute = $false',
  '    $info.CreateNoWindow = $true',
  '    $info.RedirectStandardInput = $true',
  '    $info.RedirectStandardOutput = $true',
  '    $info.RedirectStandardError = $true',
  '    $process = [System.Diagnostics.Process]::Start($info)',
  "    Set-Content -LiteralPath (Join-Path $dir 'host.pid') -Value $process.Id",
  '    $process.BeginOutputReadLine()',
  '    $process.BeginErrorReadLine()',
  '    $process.WaitForExit()',
  '  }',
  '  Start-Sleep -Seconds 10',
  '}',
  '',
].join('\n')

/**
 * Registers the logon task for this user alone and starts it. Values arrive as AFAR_LAUNCH_* variables. The script
 * runs under `conhost --headless`, so no console window shows even for a moment, at login or at a setup's start.
 */
export const WINDOWS_REGISTER = [
  "$ErrorActionPreference = 'Stop'",
  '$name = $env:AFAR_LAUNCH_TASK',
  "$shell = $env:SystemRoot + '\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'",
  "$conhost = $env:SystemRoot + '\\System32\\conhost.exe'",
  "$action = New-ScheduledTaskAction -Execute $conhost -Argument ('--headless \"' + $shell + '\" -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File \"' + $env:AFAR_LAUNCH_SCRIPT + '\"')",
  '$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name',
  '$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user',
  '$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited',
  '$options = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable ' +
    '-MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero)',
  'Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Principal $principal -Settings $options -Force | Out-Null',
  'Start-ScheduledTask -TaskName $name',
].join('\n')

/**
 * Stops the PowerShell loop that runs a task's script, found by its own command line (`-File "<AFAR_LAUNCH_DIR>\<script>"`)
 * whatever a pid file says: stopping a task ends conhost and leaves the loop under it running, and a loop an earlier
 * setup started outlives its pid file. `script` is a PowerShell expression for the file name.
 */
export function windowsStopLoop(script: string): string[] {
  return [
    // The whole path, quoted or not, and no longer name that starts with it (afar-net.ps1 is not afar-net-work.ps1).
    `$loop = '(^|[\\s"])' + [regex]::Escape((Join-Path $env:AFAR_LAUNCH_DIR ${script})) + '($|[\\s"])'`,
    "Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" -ErrorAction SilentlyContinue |",
    '  Where-Object { $_.CommandLine -and $_.CommandLine -match $loop } |',
    '  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }',
  ]
}

/**
 * Stops a program run from AFAR_LAUNCH_DIR's own copy, `program` its file name, whose command line passes `test` (a
 * PowerShell condition on $_.CommandLine): what an earlier setup left running there, its pid file gone or written
 * over by a start that failed, holds the port and the copy. Nothing run from anywhere else is touched.
 */
export function windowsStopProgram(program: string, test: string): string[] {
  return [
    `$program = Join-Path $env:AFAR_LAUNCH_DIR '${program}'`,
    `Get-CimInstance Win32_Process -Filter "Name='${program}'" -ErrorAction SilentlyContinue |`,
    `  Where-Object { $_.ExecutablePath -and $_.ExecutablePath -ieq $program -and $_.CommandLine -and (${test}) } |`,
    '  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }',
  ]
}

/** Stops and removes the task, then the host it started if it still runs (named by its own flags, so a reused id is left alone). */
const WINDOWS_UNREGISTER = [
  '$name = $env:AFAR_LAUNCH_TASK',
  'if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) {',
  '  Stop-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue',
  '  Unregister-ScheduledTask -TaskName $name -Confirm:$false',
  '}',
  ...windowsStopLoop("'afar-host.ps1'"),
  "$file = Join-Path $env:AFAR_LAUNCH_DIR 'host.pid'",
  'if (Test-Path -LiteralPath $file) {',
  '  $id = [int](Get-Content -LiteralPath $file -Raw)',
  "  $process = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $id) -ErrorAction SilentlyContinue",
  "  if ($process -and $process.CommandLine -like '*--no-session-persistence*') { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }",
  '  Remove-Item -LiteralPath $file -Force',
  '}',
].join('\n')

/**
 * Lets this user's service manager run with nobody logged in (systemd
 * lingering), so the host starts when the computer boots and stays after the
 * last logout: on a server nobody logs in after a restart. Exits 0 when this
 * turned it on, 3 when it was on already, anything else when logind's own
 * rules refused it (no password is ever asked).
 */
export const LINGER_ON = 'command -v loginctl >/dev/null 2>&1 || exit 2; u=$(id -un); ' +
  '[ "$(loginctl show-user "$u" --property=Linger --value 2>/dev/null)" = yes ] && exit 3; ' +
  'loginctl enable-linger --no-ask-password "$u" >/dev/null 2>&1'
export const LINGER_OFF = 'loginctl disable-linger --no-ask-password "$(id -un)" >/dev/null 2>&1; exit 0'
/** Set when keep-on turned lingering on, so keep-off turns off only what it turned on. */
export const LINGERED = 'host.linger'

/** Starts the autostart host now, detached from this session and without its variables. */
const POSIX_DETACH = 'command -v setsid >/dev/null && s=setsid || s=; nohup $s /bin/sh "$1" loop >/dev/null 2>&1 & exit 0'

/**
 * Stops a host started by the autostart entry. Its loop leads its own process
 * group where setsid was found; else the loop goes first, so it starts nothing
 * more, then the `claude` it was running, which holds its FIFO and the relay.
 */
export const POSIX_STOP = '[ -f "$1" ] || exit 0; p=$(cat "$1"); case $p in ""|*[!0-9]*) exit 0;; esac; ' +
  'kill -TERM -- "-$p" 2>/dev/null || { c=$(pgrep -P "$p" 2>/dev/null); kill -TERM "$p" 2>/dev/null; ' +
  '[ -z "$c" ] || kill -TERM $c 2>/dev/null; }; rm -f "$1"'

/** The host's private folder under Claude Code's own: where it runs, and where pairing links are asked for (pairing/link.ts). */
export function hostFolder(where: { config: string; separator: string }): string {
  return where.config + where.separator + 'afar-host'
}

/**
 * The relay a host's service gave it and that relay's access key (a team relay
 * set up by docs/server.md): kept so a keep-on from a session started without
 * them, or after a keep-off, writes them again instead of dropping them.
 */
export const HOST_RELAY = 'host.relay'
type HostRelay = { url: string; key?: string }

/** In the host: remembers the relay and key its service started it with. */
export async function rememberHostRelay($: EngineInterface): Promise<void> {
  const [url, key] = await Promise.all([$.env.get('AFAR_RELAY_URL'), $.env.get('AFAR_RELAY_KEY')])
  if (url) await $.store.set(HOST_RELAY, { url, ...(key && { key }) } satisfies HostRelay)
}

/**
 * The relay and key the host starts with: this session's, else the ones the
 * host last ran with, unless `/afar relay` saved another relay since. A key
 * goes only with the relay it was given for.
 */
async function hostRelay($: EngineInterface): Promise<{ url?: string; key?: string }> {
  const [url, key, held, saved] = await Promise.all([$.env.get('AFAR_RELAY_URL'), $.env.get('AFAR_RELAY_KEY'),
    $.store.get(HOST_RELAY).catch(() => undefined), savedRelay($)])
  const kept = held as HostRelay | undefined
  const isKept = typeof kept?.url === 'string' && (!saved || saved === kept.url)
  const relay = url || (isKept ? kept!.url : undefined)
  const relayKey = key || (isKept && kept!.url === relay && typeof kept!.key === 'string' ? kept!.key : undefined)
  return { ...(relay && { url: relay }), ...(relayKey && { key: relayKey }) }
}

/** The plan for this computer, from the session running `/afar keep-on`. */
export async function hostPlan($: EngineInterface): Promise<HostPlan | undefined> {
  const where = await claudeHome($)
  if (!where?.home) return undefined
  const [uname, path, engine, relay, app] = await Promise.all([
    where.isWindows ? Promise.resolve('') : $.process.run(['uname', '-s'], { timeoutMs: 5000 }).then(r => r.stdout.trim()).catch(() => ''),
    $.env.get('PATH'), $.env.get('CLAUDE_CODE_EXECPATH'), hostRelay($), $.env.get('AFAR_APP_ORIGIN'),
  ])
  const env: Record<string, string> = { AFAR_HOST: '1' }
  if (where.configDir) env.CLAUDE_CONFIG_DIR = where.configDir
  if (relay.url) env.AFAR_RELAY_URL = relay.url
  if (app) env.AFAR_APP_ORIGIN = app
  // A team relay's access key: only in the service's own files, made readable by this user alone.
  if (relay.key) env.AFAR_RELAY_KEY = relay.key
  return {
    os: where.isWindows ? 'windows' : uname === 'Darwin' ? 'mac' : 'linux',
    folder: hostFolder(where),
    separator: where.separator,
    home: where.home,
    ...(engine && { engine }),
    ...(!where.isWindows && path && { path }),
    env,
  }
}

/** The variables the POSIX run script reads, with the host's own. */
export function runVariables(plan: HostPlan): Record<string, string> {
  return {
    ...plan.env,
    AFAR_LAUNCH_DIR: plan.folder,
    ...(plan.path && { AFAR_LAUNCH_PATH: plan.path }),
    ...(plan.engine && { AFAR_LAUNCH_ENGINE: plan.engine }),
  }
}

/** A line break or other control character, which would end a line of a unit or desktop entry and start another. */
const CONTROL = /[\u0000-\u001f\u007f]/

/** Whether every value of the plan is one plain line: anything else is refused before a file is written. */
export function isPlainPlan(plan: HostPlan): boolean {
  const values = [plan.folder, plan.home, plan.engine ?? '', plan.path ?? '', ...Object.entries(plan.env).flat()]
  return !values.some(value => CONTROL.test(value))
}

function plainLine(text: string): string {
  if (CONTROL.test(text)) throw new Error('a control character in a login item value')
  return text
}

/**
 * One value as systemd reads it inside double quotes, taken literally: no
 * specifier or escape is expanded, nor a variable on a command line
 * (Environment= expands none, so `$` stays as it is there). A line break is
 * refused, never quoted: it would start a directive of its own.
 */
export function systemdQuote(text: string, isCommand = false): string {
  const quoted = plainLine(text).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/%/g, '%%')
  return '"' + (isCommand ? quoted.replace(/\$/g, '$$$$') : quoted) + '"'
}

export function systemdUnit(plan: HostPlan, script: string): string {
  return [
    '[Unit]',
    'Description=Afar: keeps this computer reachable from your phone',
    '',
    '[Service]',
    'Type=simple',
    ...Object.entries(runVariables(plan)).map(([name, value]) => 'Environment=' + systemdQuote(name + '=' + value)),
    'ExecStart=/bin/sh ' + systemdQuote(script, true),
    'Restart=always',
    'RestartSec=10',
    // Sessions a browser opened (tmux, or with no window) are started from the host and would share its
    // control group: a restart of the host must stop only the host, never them (docs/server.md).
    'KillMode=process',
    '',
    '[Install]',
    'WantedBy=default.target',
    '',
  ].join('\n')
}

function xml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export function launchAgent(plan: HostPlan, script: string): string {
  const variables = Object.entries(runVariables(plan))
    .map(([name, value]) => `    <key>${xml(name)}</key><string>${xml(value)}</string>`)
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    `  <key>Label</key><string>${MAC_LABEL}</string>`,
    `  <key>ProgramArguments</key><array><string>/bin/sh</string><string>${xml(script)}</string></array>`,
    '  <key>EnvironmentVariables</key>',
    '  <dict>',
    ...variables,
    '  </dict>',
    '  <key>RunAtLoad</key><true/>',
    '  <key>KeepAlive</key><true/>',
    '  <key>ThrottleInterval</key><integer>10</integer>',
    '  <key>ProcessType</key><string>Background</string>',
    '  <key>StandardOutPath</key><string>/dev/null</string>',
    `  <key>StandardErrorPath</key><string>${xml(plan.folder + '/host.log')}</string>`,
    '</dict>',
    '</plist>',
    '',
  ].join('\n')
}

/** One argument of a desktop entry's Exec line, quoted as the Desktop Entry Specification says; a line break is refused. */
export function desktopQuote(text: string): string {
  return '"' + plainLine(text).replace(/[\\"`$]/g, c => '\\' + c).replace(/%/g, '%%') + '"'
}

export function autostartEntry(plan: HostPlan, script: string): string {
  const variables = Object.entries(runVariables(plan)).map(([name, value]) => desktopQuote(name + '=' + value))
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Afar host',
    'Comment=Keeps this computer reachable from your phone',
    'Exec=env ' + [...variables, '/bin/sh', desktopQuote(script), 'loop'].join(' '),
    'NoDisplay=true',
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n')
}

/** What the Windows run script reads beside it. */
export function windowsSettings(plan: HostPlan): string {
  return JSON.stringify({ env: plan.env, ...(plan.engine && { engine: plan.engine }) }, null, 2) + '\n'
}

function join(plan: HostPlan, ...names: string[]): string {
  return [plan.folder, ...names].join(plan.separator)
}

function configHome(plan: HostPlan, xdg: string | undefined): string {
  return xdg || plan.home + '/.config'
}

/** `at-boot`: started, and starts again when the computer boots, with nobody logged in (Linux lingering). */
export type Installed = 'started' | 'at-boot' | 'no-folder' | 'failed'

/** Writes the login item and starts the host now. */
export async function installLoginItem($: EngineInterface, plan: HostPlan): Promise<Installed> {
  if (!isPlainPlan(plan)) return 'failed'
  if (!(await makeFolder($, plan))) return 'no-folder'
  try {
    if (plan.os === 'windows') return await installOnWindows($, plan)
    const script = join(plan, 'run.sh')
    await $.fs.write(script, POSIX_RUN)
    if (plan.os === 'mac') return await installOnMac($, plan, script)
    return await installOnLinux($, plan, script)
  } catch {
    return 'failed'
  }
}

/** Removes the login item and stops the host; true when nothing of it is left running. */
export async function removeLoginItem($: EngineInterface, plan: HostPlan): Promise<boolean> {
  try {
    if (plan.os === 'windows') return await powershell($, WINDOWS_UNREGISTER, { AFAR_LAUNCH_TASK: TASK_NAME, AFAR_LAUNCH_DIR: plan.folder }) === 0
    if (plan.os === 'mac') {
      await exitCode($, shell('launchctl bootout "gui/$(id -u)/$1" 2>/dev/null; rm -f "$2"', MAC_LABEL, macPlist(plan)))
      return true
    }
    const config = configHome(plan, await $.env.get('XDG_CONFIG_HOME'))
    await exitCode($, shell('systemctl --user disable --now "$1" >/dev/null 2>&1; rm -f "$2" && systemctl --user daemon-reload >/dev/null 2>&1; ' +
      'rm -f "$3"; exit 0', UNIT_NAME, config + '/systemd/user/' + UNIT_NAME, config + '/autostart/afar-host.desktop'))
    await exitCode($, shell(POSIX_STOP, join(plan, 'host.pid')))
    if ((await $.store.get(LINGERED)) === true) {
      // The relay on this computer (own-relay/service.ts) still starts at boot with it: lingering
      // is handed to the relay, whose removal turns it off.
      if ((await $.store.get('relay.here')) === undefined) await exitCode($, shell(LINGER_OFF))
      else await $.store.set('relay.linger', true)
      await $.store.delete(LINGERED)
    }
    return true
  } catch {
    return false
  }
}

async function makeFolder($: EngineInterface, plan: HostPlan): Promise<boolean> {
  if (plan.os !== 'windows') return privateFolder($, plan.folder, true)
  return await powershell($, WINDOWS_PRIVATE, { AFAR_LAUNCH_DIR: plan.folder }) === 0
}

async function installOnWindows($: EngineInterface, plan: HostPlan): Promise<Installed> {
  const script = join(plan, 'afar-host.ps1')
  await $.fs.write(join(plan, 'host.json'), windowsSettings(plan))
  await $.fs.write(script, WINDOWS_RUN)
  const code = await powershell($, WINDOWS_REGISTER, { AFAR_LAUNCH_TASK: TASK_NAME, AFAR_LAUNCH_SCRIPT: script })
  return code === 0 ? 'started' : 'failed'
}

function macPlist(plan: HostPlan): string {
  return plan.home + '/Library/LaunchAgents/' + MAC_LABEL + '.plist'
}

async function installOnMac($: EngineInterface, plan: HostPlan, script: string): Promise<Installed> {
  const plist = macPlist(plan)
  if ((await exitCode($, shell('mkdir -p "$1"', plan.home + '/Library/LaunchAgents'))) !== 0) return 'failed'
  await $.fs.write(plist, launchAgent(plan, script))
  await ownOnly($, plist)
  // Loaded again from the file, so a host already running picks up the new settings.
  const code = await exitCode($, restartAgent(MAC_LABEL, plist), AGENT_MS)
  return code === 0 ? 'started' : 'failed'
}

async function installOnLinux($: EngineInterface, plan: HostPlan, script: string): Promise<Installed> {
  const config = configHome(plan, await $.env.get('XDG_CONFIG_HOME'))
  if ((await exitCode($, ['systemctl', '--user', 'show-environment'])) === 0) {
    const folder = config + '/systemd/user'
    if ((await exitCode($, shell('mkdir -p "$1"', folder))) !== 0) return 'failed'
    await $.fs.write(folder + '/' + UNIT_NAME, systemdUnit(plan, script))
    await ownOnly($, folder + '/' + UNIT_NAME)
    const code = await exitCode($, shell('systemctl --user daemon-reload && systemctl --user enable "$1" && systemctl --user restart "$1"', UNIT_NAME), 30_000)
    if (code !== 0) return 'failed'
    // On already (3) is left alone: keep-off turns off only what keep-on turned on.
    const linger = await exitCode($, shell(LINGER_ON))
    if (linger === 0) await $.store.set(LINGERED, true)
    return linger === 0 || linger === 3 ? 'at-boot' : 'started'
  }
  // No user service manager: an autostart entry for the next login, and the host started now.
  const folder = config + '/autostart'
  if ((await exitCode($, shell('mkdir -p "$1"', folder))) !== 0) return 'failed'
  await $.fs.write(folder + '/afar-host.desktop', autostartEntry(plan, script))
  await ownOnly($, folder + '/afar-host.desktop')
  await exitCode($, shell(POSIX_STOP, join(plan, 'host.pid')))
  const code = await runEnv($, shell(POSIX_CLEAN, await dropPattern($), 'sh', '-c', POSIX_DETACH, 'sh', script), runVariables(plan))
  return code === 0 ? 'started' : 'failed'
}

/** Readable by this user alone: the file may hold a relay's access key. */
async function ownOnly($: EngineInterface, file: string): Promise<void> {
  await exitCode($, ['chmod', '600', file])
}

async function runEnv($: EngineInterface, argv: string[], env: Record<string, string>): Promise<number | undefined> {
  try {
    return (await $.process.run(argv, { env, timeoutMs: 15_000 })).exitCode
  } catch {
    return undefined
  }
}

async function powershell($: EngineInterface, script: string, env: Record<string, string>): Promise<number | undefined> {
  const root = (await $.env.get('SystemRoot')) || 'C:\\Windows'
  try {
    const ran = await $.process.run([root + '\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', '-NoProfile', '-NonInteractive', '-Command', script],
      { env, timeoutMs: 60_000 })
    return ran.exitCode
  } catch {
    return undefined
  }
}

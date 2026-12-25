import type { EngineInterface } from 'claude-code'

// The computer under the engine, for the fallbacks that have to run a command
// where an older Claude Code has no API: making a lock folder, removing a
// file, decoding base64 to bytes, posting bytes.

export type Host = { temp: string; separator: '\\' | '/'; isWindows: boolean }

/** The OS temp folder and how this computer joins paths. */
export async function host($: EngineInterface): Promise<Host> {
  let found: (string | undefined)[] = []
  try {
    found = await Promise.all([$.env.get('TEMP'), $.env.get('TMP'), $.env.get('TMPDIR')])
  } catch { /* A host without environment access: the POSIX default. */ }
  const [temp, tmp, tmpdir] = found
  const base = (temp || tmp || tmpdir || '/tmp').replace(/[\\/]+$/, '')
  const isWindows = base.includes('\\') || /^[A-Za-z]:/.test(base)
  return { temp: base, separator: isWindows ? '\\' : '/', isWindows }
}

/**
 * Runs a command by its argument vector (no shell unless argv names one): its
 * exit code, or undefined when it could not start at all (a surface without
 * process access, a missing program). A bare name is found on PATH only: with
 * a cmd.exe, certutil.exe and curl.exe put in the session's folder, Windows
 * 2.1.287 and 2.1.335 still ran the system's own (2026-12-08). Windows' own
 * tools and curl are named by full path all the same (systemTool, curlPath):
 * no other build, or a PATH with a relative entry, has to agree.
 */
export async function exitCode($: EngineInterface, argv: readonly string[], timeoutMs = 15_000): Promise<number | undefined> {
  try {
    return (await $.process.run(argv, { timeoutMs })).exitCode
  } catch {
    return undefined
  }
}

/** A program in Windows' System32 by its full path, so no file of that name elsewhere runs instead. */
export async function systemTool($: EngineInterface, program: string): Promise<string> {
  let root: string | undefined
  try {
    root = await $.env.get('SystemRoot')
  } catch { /* A host without environment access: Windows' usual folder. */ }
  return (root || 'C:\\Windows') + '\\System32\\' + program
}

/** curl by its full path: Windows' own, else /usr/bin/curl when it is there, else the first on PATH. */
export async function curlPath($: EngineInterface): Promise<string> {
  if ((await host($)).isWindows) return systemTool($, 'curl.exe')
  let isThere = false
  try {
    isThere = await $.fs.exists('/usr/bin/curl')
  } catch { /* Unknown: PATH's. */ }
  return isThere ? '/usr/bin/curl' : 'curl'
}

/** A POSIX shell script with its arguments as "$1"..., so no path is ever parsed by the shell. */
export function shell(script: string, ...args: string[]): string[] {
  return ['sh', '-c', script, 'sh', ...args]
}

/**
 * Loads a LaunchAgent from its file, in place of the one running under its
 * label. macOS takes a stopped service down after `bootout` returns, and
 * refuses to load it again until then (about half a second, longer for one
 * that is slow to exit), so the load is tried again for ten seconds.
 */
export function restartAgent(label: string, plist: string): string[] {
  return shell('launchctl bootout "gui/$(id -u)/$1" 2>/dev/null; tries=0; ' +
    'until launchctl bootstrap "gui/$(id -u)" "$2" 2>/dev/null; do tries=$((tries+1)); [ "$tries" -ge 40 ] && exit 1; sleep 0.25; done', label, plist)
}
/** How long restartAgent may take in all, its tries and the launchctl calls between them. */
export const AGENT_MS = 30_000

/**
 * Runs a script in Windows PowerShell, found by its full path, with values
 * passed as variables so no path is ever parsed as code: its exit code, or
 * undefined when it could not start.
 */
export async function powershell($: EngineInterface, script: string, env: Record<string, string>,
  timeoutMs = 15_000): Promise<number | undefined> {
  try {
    const root = (await $.env.get('SystemRoot')) || 'C:\\Windows'
    const argv = [root + '\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', '-NoProfile', '-NonInteractive', '-Command', script]
    return (await $.process.run(argv, { env, timeoutMs })).exitCode
  } catch {
    return undefined
  }
}

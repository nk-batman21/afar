// Folder paths as Claude Code writes them in its settings, compared the way the
// computer's file system does: Windows ignores case and takes either slash.

export function normalPath(path: string, isWindows: boolean): string {
  let p = isWindows ? path.replace(/\//g, '\\') : path
  while (p.length > 1 && /[\\/]$/.test(p) && !isRoot(p, isWindows)) p = p.slice(0, -1)
  if (isWindows && /^[A-Za-z]:$/.test(p)) p += '\\'
  return p
}

/**
 * A path as phones see it: a Windows drive in capitals, whichever way Claude Code was started there. VS Code says
 * `d:\shop`, a terminal `D:\shop`, and phones compare what they get as written: one folder, listed as two projects.
 */
export function shownPath(path: string): string {
  return path.replace(/^[a-z]:(?=[\\/]|$)/, drive => drive.toUpperCase())
}

/**
 * The project a folder belongs to: the folder itself, or for a worktree in the place Claude Code and Claude Desktop
 * make them (`<project>/.claude/worktrees/<name>`), the project it is a copy of.
 */
export function projectOf(path: string, isWindows: boolean): string {
  const p = normalPath(path, isWindows)
  const found = (isWindows ? /^(.+?)\\\.claude\\worktrees\\[^\\]/i : /^(.+?)\/\.claude\/worktrees\/[^/]/).exec(p)
  return found ? normalPath(found[1]!, isWindows) : p
}

/** A folder Claude Code parks a session in before anyone has asked for one, under its own folder: no project of a person's. */
export function isSpareFolder(path: string): boolean {
  return /[\\/]spares[\\/]spare-[^\\/]+[\\/]?$/.test(path)
}

/** A folder Claude Desktop makes for one session started with no project. */
export function isScratchFolder(path: string): boolean {
  return /[\\/]scratch-workspaces[\\/][^\\/]+[\\/][^\\/]+[\\/]scratch-[^\\/]+$/i.test(path)
}

export function pathKey(path: string, isWindows: boolean): string {
  const p = normalPath(path, isWindows)
  return isWindows ? p.toLowerCase() : p
}

/** A drive or file system root, or a Windows share's root: never a project of its own. */
export function isRoot(path: string, isWindows: boolean): boolean {
  if (!isWindows) return path === '/'
  return /^[A-Za-z]:\\?$/.test(path) || /^\\\\[^\\]+\\[^\\]+\\?$/.test(path)
}

/**
 * A plain absolute path the phone may name: a drive's or the file system's own,
 * never relative, drive-relative (`D:x`), a network or device path, nor one
 * with an empty, `.` or `..` part. On Windows nor a part that is another
 * spelling of a name (`me.` and `me ` are `me`, `USERS~1` may be `Users`),
 * which a comparison of names would miss.
 */
export function isPlainAbsolute(path: string, isWindows: boolean): boolean {
  if (path.length > 4096 || /[\u0000-\u001f]/.test(path)) return false
  if (isWindows ? !/^[A-Za-z]:[\\/]/.test(path) : !path.startsWith('/')) return false
  const p = normalPath(path, isWindows)
  if (isRoot(p, isWindows)) return true
  return p.slice(isWindows ? 3 : 1).split(isWindows ? '\\' : '/')
    .every(name => name !== '' && name !== '.' && name !== '..' && !(isWindows && !isPlainWindowsName(name)))
}

/** A Windows name spelled one way only: no stream or wildcard, no trailing dot or space, nothing like an 8.3 short name. */
function isPlainWindowsName(name: string): boolean {
  return !/[:*?"<>|]/.test(name) && !/[. ]$/.test(name) && !/~\d+(\.[^.]*)?$/.test(name)
}

/** The folder holding `path` (normalized), or undefined at a root. */
export function parentOf(path: string, isWindows: boolean): string | undefined {
  const p = normalPath(path, isWindows)
  if (isRoot(p, isWindows)) return undefined
  const separator = isWindows ? '\\' : '/'
  const at = p.lastIndexOf(separator)
  if (at < 0) return undefined
  return normalPath(at === 0 ? separator : p.slice(0, at), isWindows)
}

/** Whether `path` lies inside `folder` (not the folder itself). */
export function isInside(path: string, folder: string, isWindows: boolean): boolean {
  const base = pathKey(folder, isWindows)
  const p = pathKey(path, isWindows)
  const separator = isWindows ? '\\' : '/'
  return p.startsWith(base.endsWith(separator) ? base : base + separator) && p !== base
}

/**
 * Trusted as Claude Code decides it: the folder or a folder above it had its
 * trust question answered yes. A yes for the home folder or a root no longer
 * lasts past its session in newer builds, so it counts for nothing here: the
 * phone asks, and the folder gets a yes of its own.
 */
export function isTrustedPath(path: string, trusted: ReadonlySet<string>, isWindows: boolean, home?: string): boolean {
  const skipped = home && pathKey(home, isWindows)
  for (let p: string | undefined = normalPath(path, isWindows); p; p = parentOf(p, isWindows)) {
    const key = pathKey(p, isWindows)
    if (key !== skipped && !isRoot(p, isWindows) && trusted.has(key)) return true
  }
  return false
}

/** The name Claude Code gives a project's transcript folder. */
export function transcriptFolderName(path: string): string {
  return path.replace(/[^a-zA-Z0-9]/g, '-')
}

/** Whether a transcript folder is the project's whose own has this name, or one of its worktrees' (projectOf). */
export function isOfProject(folder: string, project: string): boolean {
  return folder === project || folder.startsWith(project + transcriptFolderName('/.claude/worktrees/'))
}

/** A folder name a phone may ask for: one plain name, valid on Windows, macOS and Linux. */
export function isFolderName(name: string): boolean {
  if (name !== name.trim() || !name || name === '.' || name === '..' || name.length > 80) return false
  if (/[\\/:*?"<>|\u0000-\u001f]/.test(name) || /[. ]$/.test(name)) return false
  return !/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(name)
}

export type ProjectEntry = { path: string; usedAt?: number }

/**
 * The folders a new project is likeliest made in: those holding the most of
 * the listed projects, then the most recently used. Never a root.
 */
export function likelyParents(projects: readonly ProjectEntry[], isWindows: boolean, most = 4): ProjectEntry[] {
  const found = new Map<string, { path: string; count: number; usedAt: number }>()
  for (const project of projects) {
    const parent = parentOf(project.path, isWindows)
    if (!parent || isRoot(parent, isWindows)) continue
    const key = pathKey(parent, isWindows)
    const entry = found.get(key) ?? { path: parent, count: 0, usedAt: 0 }
    entry.count++
    entry.usedAt = Math.max(entry.usedAt, project.usedAt ?? 0)
    found.set(key, entry)
  }
  return [...found.values()]
    .sort((a, b) => b.count - a.count || b.usedAt - a.usedAt)
    .slice(0, most)
    .map(({ path, usedAt }) => ({ path, ...(usedAt > 0 && { usedAt }) }))
}

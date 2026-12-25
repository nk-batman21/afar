import type { EngineInterface } from 'claude-code'
import type { Project } from '../vendor/deps.js'
import { host } from '../compat/host'
import { shortenFolder } from '../mirror/registry'
import { keptArchived } from '../manage/kept-archived'
import { hiddenIds } from '../mirror/hidden'
import { desktopArchived } from './desktop-priors'
import { headlessIds } from './headless'
import { rememberedPlaces } from './remembered'
import { knownIndex, newestActivity, type Indexed } from './transcript-index'
import {
  isInside, isPlainAbsolute, isRoot, isScratchFolder, isSpareFolder, isTrustedPath, likelyParents, normalPath, pathKey, projectOf, shownPath,
  transcriptFolderName, type ProjectEntry,
} from './places'

// The folders a phone may open a new session in: the projects Claude Code has
// run in or trusted under this session's profile, read from its own settings
// file, those a listed conversation ran in, which that file may not hold (a
// session Claude Desktop started there leaves no entry), and those a phone started a session in (launch/remembered.ts), still on
// the computer, newest first, and the folders that hold them for a new project.

/** How many projects the phone lists. */
const MOST = 30
/** How many recorded folders are looked at; a settings file can hold hundreds. */
const LOOKED_AT = 200

/** The folders Claude Code recorded: trusted ones by key, and each by its transcript folder's name. */
export type Recorded = { trusted: Set<string>; byTranscripts: Map<string, string> }

type Settings = { projects?: Record<string, { hasTrustDialogAccepted?: unknown } | undefined> }

export type ClaudeHome = {
  /** Claude Code's folder: `CLAUDE_CONFIG_DIR`, else `.claude` in the home folder. */
  config: string
  /** Set when the session runs under a profile folder; a new session gets the same. */
  configDir?: string
  settingsFile: string
  home?: string
  temp: string
  separator: '\\' | '/'
  isWindows: boolean
}

export type Places = { projects: Project[]; parents: Project[] }

/** When a conversation in a project last had real activity, and how many conversations Claude Code keeps for it. */
type ProjectUse = { usedAt?: number; sessions: number }

type Found = ProjectEntry & { sessions?: number }

/** A transcript file as listed: its size and time, by which the index tells whether it changed since it was read. */
type TranscriptFile = { sessionId: string; file: string; size: number; usedAt: number }

export async function claudeHome($: EngineInterface): Promise<ClaudeHome | undefined> {
  const [{ temp, separator, isWindows }, configDir, home, profile] = await Promise.all([
    host($), $.env.get('CLAUDE_CONFIG_DIR'), $.env.get('HOME'), $.env.get('USERPROFILE'),
  ])
  // Claude Code takes the home folder from the OS: USERPROFILE on Windows.
  const user = (isWindows ? profile || home : home || profile) || undefined
  const base = configDir || user
  if (!base) return undefined
  return {
    config: configDir || base + separator + '.claude',
    ...(configDir && { configDir }),
    settingsFile: base + separator + '.claude.json',
    ...(user && { home: user }),
    temp, separator, isWindows,
  }
}

export async function projectPlaces($: EngineInterface): Promise<Places> {
  const where = await claudeHome($)
  if (!where) return { projects: [], parents: [] }
  const { isWindows } = where
  const settings = await readSettings($, where.settingsFile)
  const trusted = new Set<string>()
  // One folder can be recorded in several spellings (either slash, a drive letter's case), and a project's worktrees
  // each as a folder of its own: they are the project's, which lists their conversations (launch/conversations.ts).
  const spellings = new Map<string, string[]>()
  /** By project, each worktree by its own key with its spellings. */
  const worktrees = new Map<string, Map<string, string[]>>()
  const add = (kept: Map<string, string[]>, key: string, path: string) => kept.set(key, [...(kept.get(key) ?? []), path])
  for (const [path, entry] of Object.entries(settings.projects ?? {})) {
    if (!path) continue
    const key = pathKey(path, isWindows)
    if (entry?.hasTrustDialogAccepted === true) trusted.add(key)
    const project = projectOf(path, isWindows)
    const projectKey = pathKey(project, isWindows)
    if (projectKey === key) add(spellings, key, path)
    else {
      const own = worktrees.get(projectKey) ?? new Map<string, string[]>()
      add(own, key, path)
      worktrees.set(projectKey, own)
      if (!spellings.has(projectKey)) spellings.set(projectKey, [project])
    }
  }
  const index = await knownIndex($, where).catch(() => new Map<string, Indexed>())
  const unlisted = await unlistedIds($, where)
  const recordedAs = recordedIn(settings, where)
  for (const e of index.values()) {
    const ran = !e.title || unlisted.has(e.sessionId) ? undefined : ranIn(e, where, recordedAs)
    if (!ran || !isPlainAbsolute(ran, isWindows)) continue
    const project = projectOf(ran, isWindows)
    const key = pathKey(project, isWindows)
    if (!spellings.has(key)) spellings.set(key, [project])
  }
  const temp = normalPath(where.temp, isWindows)
  const home = where.home && pathKey(where.home, isWindows)
  // Those started from a phone are looked at whatever else Claude Code recorded since, dated by that start.
  const remembered = new Map((await rememberedPlaces($, where)).map(p => ({ ...p, path: projectOf(p.path, isWindows) }))
    .map(p => [pathKey(p.path, isWindows), p]))
  const recorded = [...spellings.entries()]
  const candidates = [
    ...recorded.filter(([key]) => !remembered.has(key)).slice(-LOOKED_AT).map(([, names]) => names),
    ...[...remembered.entries()].map(([key, p]) => spellings.get(key) ?? [p.path]),
  ].filter(([first]) => {
    const path = normalPath(first!, isWindows)
    // Throwaway folders under the OS temp folder are not projects to come back to. Nor is the
    // home folder: Claude Code asks about it at every start, and keeps no yes for it. Nor one
    // Claude Code or Claude Desktop made for a single session.
    return !isSpareFolder(path) && !isScratchFolder(path) && !isRoot(path, isWindows) && path !== temp && !isInside(path, temp, isWindows) && pathKey(path, isWindows) !== home
  })
  const found = await Promise.all(candidates.map(async (names): Promise<Found | undefined> => {
    const path = normalPath(names[0]!, isWindows)
    if (!(await isFolder($, path))) return undefined
    const use = await projectUse($, where, names, [...worktrees.get(pathKey(path, isWindows))?.values() ?? []], index, unlisted)
    const usedAt = Math.max(use.usedAt ?? 0, remembered.get(pathKey(path, isWindows))?.at ?? 0)
    return { path, ...(usedAt > 0 && { usedAt }), sessions: use.sessions }
  }))
  const listed = found.filter((e): e is Found => e !== undefined)
    .sort((a, b) => (b.usedAt ?? 0) - (a.usedAt ?? 0) || a.path.localeCompare(b.path))
    .slice(0, MOST)
  const shown = (e: Found): Project => ({
    path: shownPath(e.path), folder: shortenFolder(e.path, where.home), name: lastName(e.path, isWindows),
    ...(e.usedAt && { usedAt: e.usedAt }),
    isTrusted: isTrustedPath(e.path, trusted, isWindows, where.home),
    ...(e.sessions !== undefined && { sessions: e.sessions }),
  })
  return { projects: listed.map(shown), parents: likelyParents(listed, isWindows).map(shown) }
}

async function readSettings($: EngineInterface, file: string): Promise<Settings> {
  try {
    const parsed: unknown = JSON.parse(await $.fs.read(file))
    return parsed && typeof parsed === 'object' ? parsed as Settings : {}
  } catch {
    return {}
  }
}

/**
 * The folder as Claude Code first recorded it, when it did (a new session there
 * keeps that spelling), and whether Claude Code would start in it without asking.
 */
export async function knownFolder($: EngineInterface, where: ClaudeHome, path: string): Promise<{ path: string; isTrusted: boolean }> {
  const { isWindows } = where
  const projects = (await readSettings($, where.settingsFile)).projects ?? {}
  const names = Object.keys(projects).filter(Boolean)
  const recorded = names.find(name => pathKey(name, isWindows) === pathKey(path, isWindows))
  const trusted = new Set(names.filter(name => projects[name]?.hasTrustDialogAccepted === true).map(name => pathKey(name, isWindows)))
  return { path: normalPath(recorded ?? path, isWindows), isTrusted: isTrustedPath(path, trusted, isWindows, where.home) }
}

/**
 * The folders Claude Code recorded: those it recorded a yes for, by key (what
 * `isTrustedPath` looks folders up in), and each by the name of its transcript
 * folder, for a transcript that does not say where it ran.
 */
export async function recordedFolders($: EngineInterface, where: ClaudeHome): Promise<Recorded> {
  return recordedIn(await readSettings($, where.settingsFile), where)
}

function recordedIn({ projects = {} }: Settings, where: ClaudeHome): Recorded {
  const names = Object.keys(projects).filter(Boolean)
  return {
    trusted: new Set(names.filter(name => projects[name]?.hasTrustDialogAccepted === true).map(name => pathKey(name, where.isWindows))),
    byTranscripts: new Map([...(where.home ? [where.home] : []), ...names].map(name => [transcriptsKey(name, where), name])),
  }
}

/** How a project's transcript folder compares: Windows ignores case. */
function transcriptsKey(path: string, where: ClaudeHome): string {
  const name = transcriptFolderName(path)
  return where.isWindows ? name.toLowerCase() : name
}

/**
 * The folder a conversation belongs to, as Claude Code files it: the one its
 * transcript is kept for. The rows read can name another, where a shell `cd`
 * had taken it by then; that one stands only where Claude Code's settings do
 * not say which folder the transcript's is.
 */
export function ranIn(e: Indexed, where: ClaudeHome, recorded: Recorded): string | undefined {
  const parts = e.file.split(where.separator)
  const kept = transcriptsKey(parts[parts.length - 2] ?? '', where)
  if (e.cwd && transcriptsKey(e.cwd, where) === kept) return e.cwd
  return recorded.byTranscripts.get(kept) ?? e.cwd
}

/** The conversations a phone's list leaves out: hidden, archived in Afar or in Claude Desktop, or run by a script. */
async function unlistedIds($: EngineInterface, where: ClaudeHome): Promise<ReadonlySet<string>> {
  const none = () => new Set<string>()
  const [hidden, archived, inDesktop, headless, index] = await Promise.all([
    hiddenIds($).catch(none), keptArchived($).catch(() => ({})), desktopArchived($, where), headlessIds($).catch(none),
    knownIndex($, where).catch(() => new Map<string, Indexed>()),
  ])
  const scripts = [...index.values()].filter(e => e.entrypoint?.startsWith('sdk-') && !headless.has(e.sessionId)).map(e => e.sessionId)
  return new Set([...hidden, ...Object.keys(archived), ...inDesktop, ...scripts])
}

/**
 * The home folder as the phone names a place: never listed as a project, as
 * Claude Code keeps no yes for it, but a session opens there with no window
 * (`canOpen`, launch/headless.ts), after the person's yes on the phone each time.
 * With how many conversations a phone lists there, as a project.
 */
export async function homePlace($: EngineInterface, where: ClaudeHome): Promise<Project | undefined> {
  if (!where.home) return undefined
  const path = normalPath(where.home, where.isWindows)
  const [files, unlisted] = await Promise.all([projectTranscripts($, where, [where.home]), unlistedIds($, where)])
  const sessions = files.filter(f => !unlisted.has(f.sessionId)).length
  return { path, folder: shortenFolder(path, where.home), name: lastName(path, where.isWindows), canOpen: true, sessions }
}

export async function isFolder($: EngineInterface, path: string): Promise<boolean> {
  return (await $.fs.stat(path).catch(() => undefined))?.kind === 'dir'
}

/**
 * When a conversation in the project last had real activity, its newest
 * `.jsonl`'s prompt or answer, and how many conversations a phone lists there and in its worktrees.
 */
async function projectUse($: EngineInterface, where: ClaudeHome, names: readonly string[], worktrees: readonly string[][],
  index: ReadonlyMap<string, Indexed>, unlisted: ReadonlySet<string>): Promise<ProjectUse> {
  const files = (await Promise.all([names, ...worktrees].map(of => projectTranscripts($, where, of)))).flat()
  // The newest conversation's activity dates the project, not its file's time, which a restart moves.
  const usedAt = files.length ? await newestActivity($, index, files) : undefined
  return { ...(usedAt && { usedAt }), sessions: files.filter(f => !unlisted.has(f.sessionId)).length }
}

/** The `.jsonl` files Claude Code keeps for a project, under the first of its spellings that holds any. */
async function projectTranscripts($: EngineInterface, where: ClaudeHome, names: readonly string[]): Promise<TranscriptFile[]> {
  for (const name of names) {
    const folder = where.config + where.separator + 'projects' + where.separator + transcriptFolderName(name)
    // Whole milliseconds: file systems give fractions, and the phone takes only whole numbers.
    const files = (await $.fs.list(folder).catch(() => [])).flatMap(entry => entry.kind === 'file' && entry.name.endsWith('.jsonl')
      ? [{ sessionId: entry.name.slice(0, -'.jsonl'.length), file: folder + where.separator + entry.name, size: entry.size ?? 0, usedAt: Math.floor(entry.mtimeMs ?? 0) }] : [])
    // Every spelling names the same transcript folder on a file system that ignores case.
    if (files.length) return files
  }
  return []
}

export function lastName(path: string, isWindows: boolean): string {
  const parts = path.split(isWindows ? /[\\/]/ : '/').filter(Boolean)
  return parts[parts.length - 1] ?? path
}

import type { EngineInterface } from 'claude-code'
import type { Message } from '../vendor/deps.js'
import { hiddenIds } from '../mirror/hidden'
import { registry, shortenFolder } from '../mirror/registry'
import { asDesktopLists } from './desktop-priors'
import { headlessIds } from './headless'
import { isPlainAbsolute, isTrustedPath, normalPath, pathKey, projectOf, shownPath } from './places'
import { claudeHome, ranIn, recordedFolders, type ClaudeHome, type Recorded } from './projects'
import { RUNNING_MS } from './resume'
import { indexed, refreshIndex, type Indexed, type Refresh } from './transcript-index'

// Every conversation of this session's profile for a phone: newest first, a
// page at a time, or those matching a search; the ones open in Afar marked so
// the phone opens their live thread, and those a Claude Code without Afar may
// run now marked active. Never a `-p` run or an SDK script, which nobody sat
// at (but one Afar started with no window for a person), one hidden with
// `/afar hide`, or one with nothing asked in it. A phone may narrow the list to
// a few projects, whose transcripts alone are then read.

type ConversationsGet = Extract<Message, { type: 'conversations.get' }>
type ConversationsList = Extract<Message, { type: 'conversations.list' }>
export type Conversation = ConversationsList['conversations'][number]

/** A page's size when the phone names none, and the most it may name. */
const LIMIT = 200
const LIMIT_MOST = 500
/** The most bytes of conversations one answer holds: one relay message takes 256 KiB of ciphertext. */
const BUDGET = 150_000
const encoder = new TextEncoder()
/** How long a phone's ask waits on a refresh before it is answered with what the index holds; the whole list follows. */
export const FIRST_WAIT_MS = 1500

/** The answer once every changed transcript is read. */
export async function conversationsList($: EngineInterface, m: ConversationsGet = { v: 1, type: 'conversations.get' }): Promise<ConversationsList> {
  const where = await claudeHome($)
  if (!where) return noConversations(m)
  const refresh = refreshIndex($, where, m.paths)
  await refresh.finished
  return listed($, where, m, refresh)
}

/**
 * Answers without holding up the hub, which reads a decision's answer among
 * its other mail: once the newest changed transcripts are read, with the index
 * as it stands then or after at most `waitMs`, and again once the refresh
 * under way is over. An older page is answered once, from the whole index: a
 * part of it could leave out some older than the page before, which the next
 * page, older than this one, would never reach.
 */
export async function answerConversations($: EngineInterface, m: ConversationsGet, send: (list: ConversationsList) => void,
  waitMs = FIRST_WAIT_MS): Promise<void> {
  const where = await claudeHome($)
  if (!where) return send(noConversations(m))
  const refresh = refreshIndex($, where, m.paths)
  if (m.before !== undefined) {
    await refresh.finished
    return send(await listed($, where, m, refresh))
  }
  const started = Date.now()
  do await Promise.race([refresh.next, refresh.finished])
  while (!refresh.done && Date.now() - started < waitMs)
  const wasDone = refresh.done
  send(await listed($, where, m, refresh))
  if (wasDone) return
  await refresh.finished
  send(await listed($, where, m, refresh))
}

async function listed($: EngineInterface, where: ClaudeHome, m: ConversationsGet, refresh: Refresh): Promise<ConversationsList> {
  const [rows, closed, hidden, headless, recorded] = await Promise.all([
    registry($).list().catch(() => undefined),
    registry($).closed().catch(() => new Set<string>()),
    // A hidden one is never named to a phone: with the marks unreadable, none is.
    hiddenIds($).catch(() => undefined),
    headlessIds($).catch(() => new Set<string>()),
    recordedFolders($, where),
  ])
  if (!hidden) return noConversations(m)
  const open = new Map((rows ?? []).filter(row => row.status !== 'ended').map(row => [row.sessionId, row.title]))
  // Every session Afar knows, those it saw end or closed lately too: none of them runs outside Afar. Unreadable, none is
  // marked active.
  const known = rows && new Set([...rows.map(row => row.sessionId), ...closed])
  const now = Date.now()
  const isChosen = inProjects(m.paths, where.isWindows)
  const all = indexed(where).flatMap(e => {
    const isScript = e.entrypoint?.startsWith('sdk-') && !headless.has(e.sessionId)
    if (isScript || hidden.has(e.sessionId) || (!e.title && !e.isUnread)) return []
    const shown = shownAs(e, where, recorded, open.get(e.sessionId))
    if (!shown || !isChosen(shown)) return []
    // Written lately with no Afar session on it, as a resume would refuse it (launch/resume.ts).
    const isActive = !shown.isOpen && known !== undefined && !known.has(e.sessionId) && now - e.usedAt < RUNNING_MS
    return [isActive ? { ...shown, isActive } : shown]
  })
  return answer(m, pageOf(rows ? await asDesktopLists($, where, refresh, all) : all, m))
}

/**
 * As the phone lists it: under the project of the folder it was started in (ranIn; a worktree's project, projectOf).
 * A resume reads where it ran from the transcript itself.
 */
function shownAs(e: Indexed, where: ClaudeHome, recorded: Recorded,
  liveTitle: string | undefined): Conversation | undefined {
  const cwd = ranIn(e, where, recorded)
  if (!cwd) return undefined
  const path = isPlainAbsolute(cwd, where.isWindows) ? normalPath(cwd, where.isWindows) : undefined
  const project = path && shownPath(projectOf(path, where.isWindows))
  return {
    // When it last had real activity: its file's time moves when Claude Code restarts a session, with nothing said.
    sessionId: e.sessionId, title: e.title || liveTitle || '', folder: shortenFolder(project ?? cwd, where.home), usedAt: e.activeAt ?? e.usedAt,
    ...(path && { path: project, isTrusted: isTrustedPath(path, recorded.trusted, where.isWindows, where.home) }),
    ...(liveTitle !== undefined && { isOpen: true }),
    // Claude Desktop's: woken in Desktop by its link, with no question (launch/resume.ts).
    ...(e.entrypoint === 'claude-desktop' && { isDesktop: true }),
  }
}

/**
 * Whether a conversation ran in one of the project folders the phone narrowed
 * its list to, by any spelling of it; with none named, every one did.
 */
function inProjects(paths: readonly string[] | undefined, isWindows: boolean): (c: Conversation) => boolean {
  if (!paths) return () => true
  const keys = new Set(paths.map(path => pathKey(projectOf(path, isWindows), isWindows)))
  return c => c.path !== undefined && keys.has(pathKey(c.path, isWindows))
}

/** The answer to `m`, which it echoes, so a phone tells a late answer to an earlier ask from the one it waits for. */
function answer(m: ConversationsGet, page: { conversations: Conversation[]; hasMore?: boolean }): ConversationsList {
  return { v: 1, type: 'conversations.list', ...page, ...(m.paths !== undefined && { paths: m.paths }),
    ...(m.query !== undefined && { query: m.query }), ...(m.before !== undefined && { before: m.before }),
    ...(m.beforeId !== undefined && { beforeId: m.beforeId }) }
}

/** The answer to `m` when nothing can be listed. */
export function noConversations(m: ConversationsGet): ConversationsList {
  return answer(m, { conversations: [] })
}

/** Lower case without accents (đ as d), so "cafe" finds "Café" and "do an" finds "Đồ án". */
export function folded(text: string): string {
  let split = text
  try {
    split = text.normalize('NFD')
  } catch { /* A runtime without Unicode data: accents then count. */ }
  return split.replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
}

/**
 * One page, newest first and then by session id: those after the last one
 * seen (older than `before`, or as old and after `beforeId`), and with a
 * query those whose title or folder holds every word of it. For a phone that
 * pages by `before` alone, a page ends between two conversations used in the
 * same millisecond only where they alone fill one relay message, which no
 * page outgrows.
 */
export function pageOf(all: readonly Conversation[], m: Pick<ConversationsGet, 'query' | 'before' | 'beforeId' | 'limit'>): { conversations: Conversation[]; hasMore?: boolean } {
  const words = folded(m.query ?? '').split(/\s+/).filter(Boolean)
  const isAfter = (c: Conversation) => m.before === undefined || c.usedAt < m.before ||
    (m.beforeId !== undefined && c.usedAt === m.before && c.sessionId > m.beforeId)
  const list = all.filter(c => isAfter(c) && (!words.length || words.every(word => folded(c.title + ' ' + c.folder).includes(word))))
    .sort((a, b) => b.usedAt - a.usedAt || (a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0))
  const sameTime = (end: number) => end > 0 && end < list.length && list[end]!.usedAt === list[end - 1]!.usedAt
  let end = Math.min(list.length, Math.max(1, Math.min(LIMIT_MOST, m.limit ?? LIMIT)))
  while (sameTime(end)) end++
  let size = 0
  for (let i = 0; i < end; i++) {
    size += encoder.encode(JSON.stringify(list[i])).length + 1
    if (size <= BUDGET) continue
    // Before the conversations of the last one's millisecond, unless they start the page.
    let start = i
    while (sameTime(start)) start--
    end = start > 0 ? start : Math.max(1, i)
    break
  }
  return { conversations: list.slice(0, end), ...(end < list.length && { hasMore: true }) }
}

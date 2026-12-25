import type { EngineInterface } from 'claude-code'
import { versionedStore } from '../compat/store'
import type { ArchivedSession, Message } from '../vendor/deps.js'
import { desktopIdIn } from '../launch/desktop'
import { hostKind } from '../launch/route'
import { KEPT_KEY, asKept } from './kept-archived'
import { DESKTOP_LIST, QUICK_MS, callWaiting, entriesIn, timeOf } from './desktop-tools'

// Claude Desktop's archived sessions, for a device's Archived list
// (`archived.get`). Desktop's `list_sessions` lists them only with
// `include_archived`, and its entries carry no archived mark of their own, so
// an archived one is one listed with them and not without. Only a session
// Desktop runs can ask; elsewhere the answer says `no-desktop`.
// Desktop keeps an archived session's transcript, so the computer's list of
// conversations would show it again: the ones Afar archived are kept here (by
// Claude Code's id, with Desktop's) and left out of that list until restored,
// in Afar or (as the next Archived list shows) in Desktop itself.

type Archived = Extract<Message, { type: 'archived.list' }>

/** The most archived sessions one answer carries, newest first. */
export const ARCHIVED_MOST = 200
/** As many as Desktop is asked for in each list, so the two lists cover the same sessions. */
const LISTED_MOST = 500
const TITLE_MOST = 200

const KEPT_MOST = 500

/** Notes an archive or restore, returning the restored transcript ids grouped by Desktop id after the write succeeds. */
export async function noteArchived($: EngineInterface,
  change: { sessionId: string; desktopId?: string } | { restored: (desktopId: string, sessionId: string) => boolean }) {
  const store = versionedStore($)
  for (let tries = 0; tries < 8; tries++) {
    const held = await store.get(KEPT_KEY, { isVersioned: true }).catch(() => undefined)
    if (!held) break
    const kept = { ...asKept(held.value) }
    const restored = new Map<string, string[]>()
    if ('sessionId' in change) {
      const desktopId = change.desktopId ?? ''
      if (kept[change.sessionId] === desktopId) return restored
      kept[change.sessionId] = desktopId
    } else {
      for (const [id, desktopId] of Object.entries(kept)) if (change.restored(desktopId, id)) {
        const ids = restored.get(desktopId)
        if (ids) ids.push(id)
        else restored.set(desktopId, [id])
        delete kept[id]
      }
      if (!restored.size) return restored
    }
    const ids = Object.keys(kept)
    for (const id of ids.slice(0, Math.max(0, ids.length - KEPT_MOST))) delete kept[id]
    const saved = await store.set(KEPT_KEY, kept, { ifVersion: held.version }).catch(() => undefined)
    if (!saved) break
    if (saved.isSet) return restored
  }
  return new Map<string, string[]>()
}

/** The archived Desktop sessions, or why they could not be read. */
export async function archivedList($: EngineInterface, requestId: string, broadcast: (m: Message) => void): Promise<Archived> {
  const answer = (sessions: ArchivedSession[], reason?: string): Archived =>
    ({ v: 1, type: 'archived.list', requestId, sessions, ...(reason && { reason }) })
  if (await hostKind($) !== 'desktop') return answer([], 'no-desktop')
  const all = await callWaiting($, DESKTOP_LIST, { include_archived: true, limit: LISTED_MOST }, QUICK_MS)
  if (all.outcome !== 'done') return answer([], all.outcome === 'failed' ? 'no-desktop' : 'failed')
  const active = await callWaiting($, DESKTOP_LIST, { limit: LISTED_MOST }, QUICK_MS)
  if (active.outcome !== 'done') return answer([], 'failed')
  // Restored in Desktop itself (back in its list): back in the list of conversations too.
  const shown = new Set(entriesIn(active.text).map(e => e.sessionId))
  const restored = await noteArchived($, { restored: id => !!id && shown.has(id) })
  for (const [sessionId, restoredIds] of restored) {
    broadcast({ v: 1, type: 'session.changed', action: 'unarchive', result: 'done', sessionId, restoredIds })
  }
  return answer(archivedIn(all.text, active.text).slice(0, ARCHIVED_MOST))
}

/** The entries of `all` (listed with archived ones) that `active` (listed without) leaves out, as a device sees them. */
export function archivedIn(all: string, active: string): ArchivedSession[] {
  const shown = new Set(entriesIn(active).map(e => e.sessionId))
  const rows: ArchivedSession[] = []
  for (const e of entriesIn(all)) {
    const id = typeof e.sessionId === 'string' && desktopIdIn(e.sessionId) === e.sessionId ? e.sessionId : undefined
    if (!id || shown.has(id)) continue
    const at = timeOf(e.lastActivityAt)
    rows.push({
      sessionId: id, title: typeof e.title === 'string' ? e.title.replace(/\s+/g, ' ').trim().slice(0, TITLE_MOST) : '',
      ...(typeof e.cwd === 'string' && e.cwd && { path: e.cwd }), ...(at !== undefined && { activeAt: Math.round(at) }),
    })
  }
  return rows
}

/** Whether Desktop's list of sessions not archived holds `desktopId`; undefined when it cannot be read. */
export async function isListed($: EngineInterface, desktopId: string): Promise<boolean | undefined> {
  const listed = await callWaiting($, DESKTOP_LIST, { limit: LISTED_MOST }, QUICK_MS)
  return listed.outcome === 'done' ? entriesIn(listed.text).some(e => e.sessionId === desktopId) : undefined
}

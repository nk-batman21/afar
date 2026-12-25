import type { EngineInterface } from 'claude-code'
import type { Message } from '../vendor/deps.js'
import { versionedStore } from '../compat/store'
import { isSpareFolder, shownPath } from '../launch/places'
import { BUILD_ID } from '../build'

export type Summary = Extract<Message, { type: 'session.update' }>['session']
/**
 * `endedAt`: when a live process found its heartbeat overdue; the row then waits to be dropped. `isTurn`: the main
 * conversation's turn runs, which the status alone cannot tell, as it is `working` for a background agent too
 * (2.1.335); absent in a row an older Afar wrote. `build`: the code its process runs (build.ts), for /afar doctor; absent
 * from an Afar older than it.
 */
export type Member = {
  owner: string; summary: Summary; seen: number; activity: number; decisionPending: boolean; isTurn?: boolean; endedAt?: number
  build?: string
}

/** Three missed heartbeats (one a minute): the process is gone, and phones see its session ended. */
export const FRESH_MS = 180_000
/** How long a row whose process is gone stays listed as ended, so a phone opened later still learns it ended. */
export const KEEP_ENDED_MS = 86_400_000
/** A longer gap between this process's looks at the book is a sleep or a stall, when no one could beat. */
const GAP_MS = 10_000
const REGISTRY = 'mirror.sessions'
const PRESENCE = 'mirror.ping'
/** Sessions whose mirror closed cleanly, by id, with when: their rows are gone from the registry. */
const CLOSED = 'mirror.closed'
/**
 * How long a clean close is remembered: past the time a transcript written by
 * a session Afar does not know reads as one running outside Afar (launch/resume.ts RUNNING_MS).
 */
export const CLOSED_KEEP_MS = 15 * 60_000
/** Conditional writes tried while other sessions write the same key. */
const TRIES = 8
/** The newest activity a device opened each session at (Summary `seenAt`), by id: kept past a restart of its process. */
const SEEN = 'mirror.seen'
/** Sessions whose mark is kept: those with the newest marks. */
const SEEN_MOST = 300

/** The clean closes still remembered at `time`. */
function recentCloses(value: unknown, time: number): Record<string, number> {
  if (typeof value !== 'object' || value === null) return {}
  return Object.fromEntries(Object.entries(value).filter(([, at]) => typeof at === 'number' && time - at < CLOSED_KEEP_MS))
}

/**
 * How often the hub polls the relay (architecture.md, Connection modes). Each
 * poll is a relay request that the shared relay's free daily allowance pays
 * for, so one second only while pairing or while a decision waits on a phone
 * that has Afar open. With every phone closed a waiting decision keeps the
 * active pace, and its permission hook rings the bell (bridge/hub.ts) when a
 * phone opens or answers, which brings the next poll forward.
 */
export function pollInterval(present: boolean, waiting: boolean, active: boolean, pairing = false): number {
  return pairing || (waiting && present) ? 1000 : present ? 3000 : active || waiting ? 15_000 : 60_000
}

/**
 * The time as this process watched it. Before it started and through each gap
 * (a sleep stops every process at once) no heartbeat could be written, so that
 * time never makes one overdue: a session alive before a sleep stays so after.
 */
export function watchClock(now: () => number = Date.now) {
  let last: number | undefined
  let blind: { from: number; to: number }[] = []
  return {
    look() {
      const time = now()
      if (last === undefined || time - last > GAP_MS) blind = [...blind.slice(-7), { from: last ?? -Infinity, to: time }]
      last = time
      return time
    },
    /** How long this process watched between `since` and `time`. */
    watched(since: number, time: number) {
      return blind.reduce((left, b) => left - Math.max(0, Math.min(b.to, time) - Math.max(b.from, since)), time - since)
    },
  }
}
const processClock = watchClock()
/** The members as this process last read them, for what must not wait on the engine (a ping's answer). */
let lastMembers: Member[] | undefined
const closeListeners = new Set<(members: Member[]) => void>()

/** Notified by the hub's normal registry reads. A missed heartbeat still has a row. */
export function onSessionRemoved(sessionId: string, removed: () => void) {
  const listener = (members: Member[]) => { if (!members.some(m => m.summary.sessionId === sessionId)) removed() }
  closeListeners.add(listener)
  return () => closeListeners.delete(listener)
}

export function registry($: EngineInterface, clock = processClock) {
  /** An ended row is marked, not judged again: a process started later must not bring it back to life. */
  const sweep = (members: Member[], time: number) => members
    .filter(m => m.endedAt === undefined || time - m.endedAt <= KEEP_ENDED_MS)
    .map(m => m.endedAt === undefined && clock.watched(m.seen, time) > FRESH_MS ? { ...m, endedAt: time } : m)
  async function edit(update: (list: Member[], time: number) => Member[]) {
    for (;;) {
      const held = await versionedStore($).get(REGISTRY, { isVersioned: true })
      const time = clock.look()
      const members = sweep((held.value ?? []) as Member[], time)
      if ((await versionedStore($).set(REGISTRY, update(members, time), { ifVersion: held.version })).isSet) return
    }
  }
  async function members() {
    const stored = (await versionedStore($).get(REGISTRY) ?? []) as Member[]
    const swept = sweep(stored, clock.look())
    lastMembers = swept
    for (const listener of closeListeners) listener(swept)
    // A new verdict is written down at once, for every process to share.
    if (swept.length !== stored.length || swept.some((m, i) => m !== stored[i])) await edit(list => list).catch(() => {})
    return swept
  }
  return {
    /** The members alive now. */
    read: async () => (await members()).filter(m => m.endedAt === undefined),
    /** A phone's session list: the live sessions, and as ended those whose process is gone. */
    list: async (): Promise<Summary[]> => listOf(await members()),
    /** The list as this process last read the registry (each session's tick does every second); none before. */
    known: (): Summary[] | undefined => lastMembers && listOf(lastMembers),
    ping: async () => { await versionedStore($).set(PRESENCE, Date.now()) },
    presence: async () => Number(await versionedStore($).get(PRESENCE) ?? 0),
    write(owner: string, summary: Summary, activity: number, claim = false, decisionPending = false, isTurn = false) {
      return edit((list, time) => {
        const previous = list.find(m => m.summary.sessionId === summary.sessionId)
        if (previous && previous.owner !== owner && !claim) return list
        return [...list.filter(m => m.summary.sessionId !== summary.sessionId),
          { owner, summary, seen: time, activity, decisionPending, isTurn, build: BUILD_ID }]
      })
    },
    /** Takes the owner's rows out, remembering their sessions as closed by Afar for a while. */
    async remove(owner: string) {
      let closed: string[] = []
      await edit(list => {
        closed = list.filter(m => m.owner === owner).map(m => m.summary.sessionId)
        return list.filter(m => m.owner !== owner)
      })
      if (closed.length) await noteClosed(closed).catch(() => {})
    },
    /** Sessions Afar closed cleanly in the last CLOSED_KEEP_MS: none of them runs outside Afar. */
    closed: async () => new Set(Object.keys(recentCloses(await versionedStore($).get(CLOSED), Date.now()))),
  }
  async function noteClosed(ids: string[]) {
    for (let tries = 0; tries < TRIES; tries++) {
      const held = await versionedStore($).get(CLOSED, { isVersioned: true })
      const time = Date.now()
      const kept = recentCloses(held.value, time)
      for (const id of ids) kept[id] = time
      if ((await versionedStore($).set(CLOSED, kept, { ifVersion: held.version })).isSet) return
    }
  }
}

function seenMarks(value: unknown): Record<string, number> {
  if (typeof value !== 'object' || value === null) return {}
  return Object.fromEntries(Object.entries(value).filter(([, at]) => typeof at === 'number' && Number.isSafeInteger(at) && at > 0))
}

/** The activity a device last opened the session at, as any process of this computer kept it; none when none did. */
export async function seenMark($: EngineInterface, sessionId: string): Promise<number | undefined> {
  return seenMarks(await versionedStore($).get(SEEN))[sessionId]
}

/** Keeps the session's mark when it is newer, and the SEEN_MOST newest marks. */
export async function noteSeen($: EngineInterface, sessionId: string, at: number): Promise<void> {
  for (let tries = 0; tries < TRIES; tries++) {
    const held = await versionedStore($).get(SEEN, { isVersioned: true })
    const marks = seenMarks(held.value)
    if ((marks[sessionId] ?? 0) >= at) return
    marks[sessionId] = at
    const kept = Object.fromEntries(Object.entries(marks).sort((a, b) => b[1] - a[1]).slice(0, SEEN_MOST))
    if ((await versionedStore($).set(SEEN, kept, { ifVersion: held.version })).isSet) return
  }
}

function listOf(members: Member[]): Summary[] {
  // A session parked before anyone asked for one is nobody's yet, though it may hold the link for the computer.
  return members.filter(m => !isSpareFolder(m.summary.folder ?? '')).map(m => (m.endedAt === undefined ? m.summary : { ...m.summary, status: 'ended' }))
}

export function shortenFolder(path: string, home?: string) {
  const folder = shownPath(path)
  if (!home) return folder
  const windows = /^[a-z]:[\\/]|^\\\\/i.test(folder)
  const normalize = (s: string) => windows ? s.replace(/\\/g, '/').toLowerCase() : s
  const base = normalize(home).replace(/\/+$/, '')
  const compared = normalize(folder)
  if (compared === base) return '~'
  return compared.startsWith(base + '/') ? '~' + folder.slice(base.length) : folder
}

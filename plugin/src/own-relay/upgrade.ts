import type { EngineInterface } from 'claude-code'
import { atom, read, update } from 'claude-code'

import type { Helper } from '../browser/core-download'
import { CORE_RELEASE } from '../browser/core-release'
import { namedHelper } from '../browser/folders'
import { isAnyPairing } from '../bridge/hub'
import { linkHelper } from '../bridge/socket'
import { sameFiles } from '../compat/files'
import { fetchCompat } from '../compat/http'
import { versionedStore } from '../compat/store'
import { isOldCode } from '../build'
import { afarLines } from '../log-lines'
import { askAnywhere } from '../mirror/asks'
import { registry, type Member } from '../mirror/registry'
import { HERE_KEY } from './home'
import { namedNet, obtainNet, type NetBinary } from './net-download'
import { installNetService, netBinary, netIsSetUp } from './net-service'
import { COPIES_KEY, installRelayService, relayBinary, relayPlan, relaySettings, reviveRelay, type Copies, type RelayPlan } from './service'

// Keeps the relay on this computer on the programs this Afar runs
// (docs/no-server.md, "Updates"). Its service runs copies of afar-core and
// afar-net in its own folder (service.ts, net-service.ts), which only a setup
// refreshed; so at a session's start, once per process, each copy is compared
// with the program Afar would run now, and one that differs is replaced and
// its service started again by the install's own stop, place and start steps,
// the rooms kept in `data`. One session does it at a time, under a lease in
// the store, once per program found (a hot reload of Afar starts none). A
// restart costs phones a few seconds of reconnecting and interrupts nothing on
// the computer, so it waits only until no session's main turn runs and nothing
// waits on the person; background agents and commands do not count. Past
// QUIET_CAP_MS it goes at the first look with nothing waiting on the person,
// and `/afar relay update` makes it go at once. Open phones are told first,
// then it watches the relay answer again here and at its public address.
// Nothing in it holds a session's turn: it runs in the background, on timers.
// A program AFAR_CORE_BIN or AFAR_NET_BIN names, which no pin checks, is run
// only when the setup accepted that same path; a new path is asked about on
// the computer, never answered on a phone (home.ts, phoneFor).

export const UPDATE_YES = 'Update it'
/** The last update's outcome, for /afar doctor. */
export const UPDATED_KEY = 'relay.here.updated'
/** Paths AFAR_CORE_BIN or AFAR_NET_BIN named that the person said no to: not asked about again. */
export const DECLINED_KEY = 'relay.here.declined'
export const LEASE_KEY = 'relay.here.updating'
/** Each program an update ran, as found (path, size, time): the same one is never run again, a rebuild is. */
export const TRIED_KEY = 'relay.here.tried'
/** Longer than a stop, a copy, a start and the watch after it, so a holder that died is taken over after it; renewed while it waits. */
export const LEASE_MS = 5 * 60_000
/** How often the wait for quiet looks at the sessions, renewing the lease each time. */
export const QUIET_LOOK_MS = 5000
/** Never quiet for this long: the update goes at the first look with no decision or question pending. */
export const QUIET_CAP_MS = 30 * 60_000
/** While an update waits for quiet, when that began and until when its holder renewed it, for /afar doctor. */
export const READY_KEY = 'relay.here.ready'
/** `/afar relay update` while a session holds the lease: that holder, which then goes at its next look. */
export const NOW_KEY = 'relay.here.now'
/** How long open phones get to hear that the relay restarts before it stops. */
export const WARN_MS = 3000
/** Back here and at the public address within this long after the restart: one quiet line. */
export const CALM_MS = 60_000
/** Still not back after this long: said as something to fix. */
export const DOWN_MS = 4 * 60_000
const BACK_GAP_MS = 2000
/**
 * The programs this process last looked at the relay here for: a hot reload of
 * Afar keeps it, so it starts no update unless the programs changed since (a
 * new release pinned, or a rebuild at AFAR_CORE_BIN or AFAR_NET_BIN). An older
 * Afar kept `true`, which matches no programs.
 */
const checked = atom({ plugin: 'afar', key: 'relayChecked' } as const, '' as string | boolean)

export type Updated = { at: number; text: string; level: 'ok' | 'fix' | 'note' }
type Lease = { owner: string; until: number }
type Ready = { since: number; until: number }
/**
 * A copy in the relay's folder that differs from the program Afar runs now;
 * `isNamed` when an environment variable names that program, `found` its
 * path, size and time (TRIED_KEY).
 */
export type Program = { which: keyof Copies; from: string; to: string; isNamed: boolean; found?: string }
type Tried = Partial<Record<keyof Copies, string>>

export type UpdateDeps = {
  /** Whether a person at this computer can answer a question; a phone never may. */
  canAsk: boolean
  /** afar-core as Afar would run it now: by default the hub's own fetch, so one download serves both. */
  helper?: () => Promise<Helper>
  /** afar-net as Afar would run it now. */
  net?: () => Promise<NetBinary>
}

/** This process's name on the lease. */
const self = crypto.randomUUID()

/** Tells the phones open now that the relay restarts (`relay.restart`); false with none to tell. Set by the mirror. */
let tellPhones: (() => boolean) | undefined
export function onRelayRestart(tell: (() => boolean) | undefined): void {
  tellPhones = tell
}

/** The programs Afar runs now, as found: the pinned release, and each program a variable names by path, size and time. */
async function programsNow($: EngineInterface): Promise<string> {
  const [core, net] = await Promise.all([namedHelper($).catch(() => undefined), namedNet($).catch(() => undefined)])
  const found = await Promise.all([core, net].map(path => (path ? foundAs($, path) : undefined)))
  return [CORE_RELEASE.version, ...found].join(';')
}

/**
 * At a session's start: updateRelayHere in the background, once per process
 * and programs, never awaited; false when this process already looked for the
 * programs it runs now (a hot reload with the same ones). `isNow` right after
 * the person updated Afar (update/reload.ts): the relay follows in the same
 * step, without waiting for quiet, as `/afar relay update` does.
 */
export async function updateRelayHereOnce($: EngineInterface, canAsk: boolean, isNow = false): Promise<boolean> {
  const programs = await programsNow($)
  if ((await read($, checked)) === programs) return false
  await update($, checked, () => programs)
  void updateRelayHere($, { canAsk }, isNow).catch(() => {})
  return true
}

/** How often a running session looks again for programs rebuilt or replaced since it started. */
export const RECHECK_MS = 5 * 60_000

/**
 * Looks again every RECHECK_MS, so a new afar-core or afar-net put in place
 * while sessions run reaches the relay with no session started or reloaded:
 * updateRelayHereOnce does nothing while the programs are the ones it saw,
 * and the update itself still waits for quiet and takes the lease. Asks
 * nothing: a path newly named waits for a session with the person there.
 */
export function recheckRelayHere($: EngineInterface): { cancel(): void } {
  return $.clock.every(RECHECK_MS, () => void updateRelayHereOnce($, false).catch(() => {}))
}

/**
 * Brings the relay here up to the programs Afar runs now. The line it said,
 * or undefined when there was nothing to do, nothing allowed, or another
 * session does it.
 */
export async function updateRelayHere($: EngineInterface, deps: UpdateDeps, isNow = false): Promise<string | undefined> {
  // Older code pins older programs: a session on the folder's code updates the relay, never this one (build.ts).
  if (await isOldCode($)) return undefined
  const plan = await planHere($)
  const stale = plan ? await staleCopies($, plan, deps) : []
  // The lease comes before the question, so two sessions starting together never both ask.
  if (!plan || !(await takeUpdate($))) return undefined
  if (stale.length) return await updateHeld($, plan, stale, deps, isNow)
  // Under the lease, so never between another session's stop and start.
  await reviveRelay($, plan).finally(() => releaseUpdate($))
  return undefined
}

export const NOT_HERE = 'Afar did not set up a relay on this computer, so there is nothing to update. /afar relay sets one up.'
export const UP_TO_DATE = 'The relay on this computer already runs the programs this Afar runs.'
export const UPDATING_NOW = 'Afar is updating the relay on this computer now; phones reconnect in a few seconds, and the transcript says when it is done.'
export const TYPE_UPDATE_HERE = 'Type /afar relay update at this computer to update the relay on it now.'
export const OLD_CODE = 'This session runs older Afar code than the plugin folder holds, so it does not update the relay. ' +
  'Type /reload-plugins here, or start a new session, then /afar relay update.'
export const HANDED_NOW = 'A session waiting for quiet updates the relay on this computer now instead; /afar doctor says when it is done.'

/**
 * `/afar relay update`: the update at once, without waiting for quiet, under
 * the lease all the same; a program tried before is tried again. A session
 * holding the lease is asked to go now instead. Only as typed at this
 * computer (`origin` `composer`): never from a phone, a plugin or Claude. What
 * to say at once, and the update under way.
 */
export async function updateRelayNow($: EngineInterface, origin: { kind: string } | undefined, deps: Omit<UpdateDeps, 'canAsk'> = {}):
  Promise<{ text: string; done?: Promise<string | undefined> }> {
  if (origin?.kind !== 'composer') return { text: TYPE_UPDATE_HERE }
  if (await isOldCode($)) return { text: OLD_CODE }
  const plan = await planHere($)
  if (!plan) return { text: NOT_HERE }
  const stale = await staleCopies($, plan, deps, true)
  if (!stale.length) return { text: UP_TO_DATE }
  const held = await $.store.get(LEASE_KEY) as Lease | undefined
  const isHeld = held !== undefined && held.until > Date.now()
  if (isHeld || !(await takeUpdate($))) {
    const holder = isHeld ? held : (await $.store.get(LEASE_KEY)) as Lease | undefined
    if (holder) await $.store.set(NOW_KEY, { owner: holder.owner })
    return { text: HANDED_NOW }
  }
  return { text: UPDATING_NOW, done: updateHeld($, plan, stale, { ...deps, canAsk: true }, true) }
}

/** The update under this process's lease, let go of at the end; `isNow` goes without waiting for quiet. */
async function updateHeld($: EngineInterface, plan: RelayPlan, stale: Program[], deps: UpdateDeps, isNow: boolean):
  Promise<string | undefined> {
  try {
    const programs = await allowed($, stale, deps.canAsk)
    // An answer can take minutes: the lease runs from now again, and the copies are compared again after the wait.
    if (!programs.length || !(await takeUpdate($)) || !(isNow || await waitForQuiet($))) return undefined
    const left = (await Promise.all(programs.map(async p => (await sameFiles($, p.from, p.to)) ? undefined : p)))
      .filter((p): p is Program => p !== undefined)
    if (!left.length) return undefined
    // Noted before the stop, so a program that fails here is not run again until it changes.
    const tried = (await $.store.get(TRIED_KEY) ?? {}) as Tried
    await $.store.set(TRIED_KEY, { ...tried, ...Object.fromEntries(left.map(p => [p.which, p.found])) })
    if (tellPhones?.()) await pause($, WARN_MS)
    return await apply($, plan, left)
  } finally {
    if ((await $.store.get(NOW_KEY) as { owner?: string } | undefined)?.owner === self) await $.store.delete(NOW_KEY)
    await releaseUpdate($)
  }
}

/** The relay here as its service runs it, when this machinery set it up and it is in use; undefined otherwise. */
async function planHere($: EngineInterface): Promise<RelayPlan | undefined> {
  if (!(await $.store.get(HERE_KEY))) return undefined
  const found = await relayPlan($, '', '')
  const settings = found && await relaySettings($, found)
  return found && settings ? { ...found, ...settings } : undefined
}

/**
 * The copies that differ from what Afar runs now: afar-core always, afar-net
 * where it publishes the relay here. Each program once, unless `isAgain`.
 */
async function staleCopies($: EngineInterface, plan: RelayPlan, deps: Omit<UpdateDeps, 'canAsk'>, isAgain = false): Promise<Program[]> {
  const programs = await differing($, plan, deps)
  const tried = (await $.store.get(TRIED_KEY) ?? {}) as Tried
  for (const p of programs) p.found = await foundAs($, p.from)
  return programs.filter(p => isAgain || p.found === undefined || tried[p.which] !== p.found)
}

/** A program as found, by path, size and time: a rebuild at the same path is a new one. */
async function foundAs($: EngineInterface, path: string): Promise<string | undefined> {
  const stat = await $.fs.stat(path).catch(() => undefined)
  return stat ? `${path}|${stat.size}|${stat.mtimeMs}` : undefined
}

async function differing($: EngineInterface, plan: RelayPlan, deps: Omit<UpdateDeps, 'canAsk'>): Promise<Program[]> {
  const programs: Program[] = []
  const helper = await (deps.helper ?? (() => linkHelper($)))().catch(() => undefined)
  if (helper && 'binary' in helper && !(await sameFiles($, helper.binary, relayBinary(plan)))) {
    programs.push({ which: 'core', from: helper.binary, to: relayBinary(plan), isNamed: await namedHelper($) === helper.binary })
  }
  if (await netIsSetUp($, plan)) {
    const net = await (deps.net ?? (() => obtainNet($)))().catch(() => undefined)
    if (net && 'binary' in net && !(await sameFiles($, net.binary, netBinary(plan)))) {
      programs.push({ which: 'net', from: net.binary, to: netBinary(plan), isNamed: await namedNet($) === net.binary })
    }
  }
  return programs
}

const VARIABLE: Record<keyof Copies, string> = { core: 'AFAR_CORE_BIN', net: 'AFAR_NET_BIN' }

/** The question for programs an environment variable names at a path the relay here never ran, as the setup's own (home.ts). */
export function newPathQuestion(programs: readonly Program[]): string {
  const named = programs.map(p => `${p.from} (${VARIABLE[p.which]})`)
  return `Afar will update its relay on this computer to ${named.length === 1 ? 'the program' : 'the programs'} at ${named.join(' and ')}, ` +
    'which Afar does not check and this relay has not run before, and start it again. Go ahead?'
}

/**
 * The programs that may run: pinned ones, and a named one at the path the
 * setup accepted. A new path is asked about on the computer once; without a
 * person there, or after a no, the relay keeps its copy and /afar doctor says why.
 */
async function allowed($: EngineInterface, programs: Program[], canAsk: boolean): Promise<Program[]> {
  const copies = (await $.store.get(COPIES_KEY) ?? {}) as Copies
  const fresh = programs.filter(p => p.isNamed && copies[p.which] !== p.from)
  if (!fresh.length) return programs
  const declined = (await $.store.get(DECLINED_KEY) ?? {}) as Copies
  const asking = fresh.filter(p => declined[p.which] !== p.from)
  const isYes = canAsk && asking.length > 0 && await askAnywhere($, newPathQuestion(asking),
    { options: ['No', UPDATE_YES], header: 'Relay', phone: 'show' }).catch(() => 'No') === UPDATE_YES
  if (isYes) return programs.filter(p => !fresh.includes(p) || asking.includes(p))
  if (canAsk && asking.length) await $.store.set(DECLINED_KEY, { ...declined, ...Object.fromEntries(asking.map(p => [p.which, p.from])) })
  await note($, `The relay on this computer keeps its earlier copy: ${fresh.map(p => `${VARIABLE[p.which]} now names ${p.from}`).join(' and ')}, ` +
    'which it has not run before. Set it up again from /afar relay to run it.', 'note')
  return programs.filter(p => !fresh.includes(p))
}

/** Takes the update's lease for `owner`: false while another session holds one that has not run out. */
export async function takeUpdate($: EngineInterface, owner = self, now = Date.now()): Promise<boolean> {
  for (let tries = 0; tries < 3; tries++) {
    const held = await versionedStore($).get(LEASE_KEY, { isVersioned: true })
    const lease = held.value as Lease | undefined
    if (lease && lease.owner !== owner && lease.until > now) return false
    if ((await versionedStore($).set(LEASE_KEY, { owner, until: now + LEASE_MS }, { ifVersion: held.version })).isSet) return true
  }
  return false
}

export async function releaseUpdate($: EngineInterface, owner = self): Promise<void> {
  const held = await versionedStore($).get(LEASE_KEY, { isVersioned: true })
  if ((held.value as Lease | undefined)?.owner === owner) await versionedStore($).delete(LEASE_KEY, { ifVersion: held.version })
}

/**
 * What the sessions do now, for a restart: `deciding` while a decision or a
 * question waits on the person (or nobody can tell), `turning` while a main
 * turn runs, its words streaming to the phones, else `quiet`. Background
 * agents and commands do not count: the restart cuts none of them short. A
 * row an older Afar wrote says nothing of its turn, so its status stands in.
 */
export function quietness(members: readonly Member[] | undefined): 'deciding' | 'turning' | 'quiet' {
  if (!members || members.some(m => m.decisionPending || m.summary.status === 'waiting')) return 'deciding'
  return members.some(m => m.isTurn ?? m.summary.status === 'working') ? 'turning' : 'quiet'
}

/**
 * Waits until the sessions are quiet at two looks in a row; past QUIET_CAP_MS
 * until nothing waits on the person, at one look; and not at all once
 * `/afar relay update` asked this holder to go. The lease is renewed at each
 * look; false once another session holds it, and a process that ends first
 * leaves the update, noted nowhere, to a later session.
 */
async function waitForQuiet($: EngineInterface): Promise<boolean> {
  const since = await $.clock.now()
  let calm = 0
  try {
    for (;;) {
      if (!(await takeUpdate($))) return false
      const [members, now, asked, isPairing] = await Promise.all([registry($).read().catch(() => undefined), $.clock.now(),
        $.store.get(NOW_KEY), isAnyPairing($).catch(() => false)])
      if ((asked as { owner?: string } | undefined)?.owner === self) return true
      // A code on screen waits like a question: the relay here keeps its tickets in memory, so a restart would void it.
      const state = isPairing ? 'deciding' : quietness(members)
      if (state !== 'deciding' && now - since >= QUIET_CAP_MS) return true
      calm = state === 'quiet' ? calm + 1 : 0
      if (calm === 2) return true
      await $.store.set(READY_KEY, { since, until: Date.now() + LEASE_MS } satisfies Ready)
      await pause($, QUIET_LOOK_MS)
    }
  } finally {
    await $.store.delete(READY_KEY)
  }
}

/** A timer, not `$.clock.sleep`, whose wait is the calling hook's own time: nothing here may hold a session's turn. */
function pause($: EngineInterface, ms: number): Promise<void> {
  return new Promise(resolve => { $.clock.after(ms, resolve) })
}

/** Replaces each copy and starts its service again; a copy that could not be replaced starts again as it was. */
async function apply($: EngineInterface, plan: RelayPlan, programs: Program[]): Promise<string> {
  const core = programs.find(p => p.which === 'core')
  if (core) {
    const installed = await installRelayService($, { ...plan, helper: core.from })
    if (installed !== 'started' && installed !== 'at-boot') {
      await installRelayService($, { ...plan, helper: relayBinary(plan) })
      return said($, "Afar couldn't update the relay on this computer, so it runs its earlier afar-core. " +
        'Afar tries again once it updates next; to update it now, set it up again from /afar relay.', 'fix')
    }
  }
  const net = programs.find(p => p.which === 'net')
  if (net && await installNetService($, plan, net.from) !== 'started') {
    await installNetService($, plan, netBinary(plan))
    return said($, `${core ? 'Afar updated afar-core in the relay on this computer, but' : 'Afar'} couldn't update its built-in ` +
      'Tailscale node, so it runs its earlier afar-net. To update it, set it up again from /afar relay.', 'fix')
  }
  const names = (version: string) => [
    ...(core ? [`afar-core ${version}`] : []),
    ...(net ? [net.isNamed ? `the afar-net ${VARIABLE.net} names` : `afar-net ${CORE_RELEASE.version}`.trim()] : []),
  ].join(' and ')
  return await watchBack($, plan.port, names)
}

type Here = { base?: string; builtIn?: true }

/**
 * After the restart: one quiet line once the relay answers here and at its
 * public address within about a minute; otherwise that phones are
 * reconnecting, and a second line once they can, or after a few minutes what
 * is wrong and its fix. Each line is also /afar doctor's.
 */
async function watchBack($: EngineInterface, port: number, names: (version: string) => string): Promise<string> {
  const here = (await $.store.get(HERE_KEY) ?? {}) as Here
  const started = await $.clock.now()
  const soon = await backBy($, port, here.base, started + CALM_MS)
  if (soon.version && soon.isPublic) return said($, `Updated the relay on this computer to ${names(soon.version)}.`, 'ok')
  await said($, 'Afar updated the relay on this computer and started it again; phones are reconnecting.', 'note')
  const late = await backBy($, port, here.base, started + DOWN_MS)
  if (late.version && late.isPublic) {
    return said($, `Updated the relay on this computer to ${names(late.version)}; phones reach it again.`, 'ok')
  }
  const minutes = Math.round(DOWN_MS / 60_000)
  if (!late.version) {
    return said($, `Afar updated the relay on this computer, but it has not answered at http://127.0.0.1:${port} for ${minutes} minutes. ` +
      'Its service starts it again every 10 seconds; if it stays down, set it up again from /afar relay.', 'fix')
  }
  const why = here.builtIn ? "Afar's built-in Tailscale node does not publish it" : 'Tailscale Funnel does not publish it'
  return said($, `The relay on this computer runs afar-core ${late.version}, but phones have not reached it at ${here.base} ` +
    `for ${minutes} minutes: ${why}. Set it up again from /afar relay.`, 'fix')
}

type Back = { version?: string; isPublic: boolean }

/** Looks every few seconds, until `until`, for the relay here to answer on its loopback port and at its public address. */
async function backBy($: EngineInterface, port: number, base: string | undefined, until: number): Promise<Back> {
  for (;;) {
    const version = await localVersion($, port)
    const back = { version, isPublic: version !== undefined && (!base || await answersAt($, base)) }
    if ((back.version && back.isPublic) || await $.clock.now() >= until) return back
    await pause($, BACK_GAP_MS)
  }
}

/** The version the relay on its loopback port says it runs; undefined while it does not answer. */
async function localVersion($: EngineInterface, port: number): Promise<string | undefined> {
  const info = await fetchCompat($, `http://127.0.0.1:${port}/v1/info`, { timeoutMs: 2000 })
    .then(r => (r.ok ? JSON.parse(r.text) as { afar?: unknown; version?: unknown } : undefined)).catch(() => undefined)
  if (info?.afar !== 1) return undefined
  return typeof info.version === 'string' && /^[\w.+-]{1,32}$/.test(info.version) ? info.version : 'of this Afar'
}

/** Whether an Afar relay answers at the public address phones use. */
async function answersAt($: EngineInterface, base: string): Promise<boolean> {
  return fetchCompat($, `${base}/v1/info`, { timeoutMs: 5000 })
    .then(r => r.ok && (JSON.parse(r.text) as { afar?: unknown }).afar === 1).catch(() => false)
}

async function note($: EngineInterface, text: string, level: Updated['level']): Promise<void> {
  await $.store.set(UPDATED_KEY, { at: Date.now(), text, level } satisfies Updated)
}

/** Kept for /afar doctor and said once in the transcript. */
async function said($: EngineInterface, text: string, level: Updated['level']): Promise<string> {
  await note($, text, level)
  afarLines.add(text)
  $.ui.log(text)
  return text
}

/** The last update's outcome while the relay here is set up, for /afar doctor. */
export async function lastUpdate($: EngineInterface): Promise<Updated | undefined> {
  const [here, updated] = await Promise.all([$.store.get(HERE_KEY), $.store.get(UPDATED_KEY)])
  return here ? updated as Updated | undefined : undefined
}

/** Whether a newer relay waits for quiet now, while the relay here is set up, for /afar doctor. */
export async function updateWaits($: EngineInterface, now = Date.now()): Promise<boolean> {
  const [here, ready] = await Promise.all([$.store.get(HERE_KEY), $.store.get(READY_KEY)])
  return Boolean(here) && typeof (ready as Ready | undefined)?.until === 'number' && (ready as Ready).until > now
}

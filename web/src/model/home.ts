import { isBarePath, sessionName } from "./folder-name";
import type { Conversation, Project, Session, Surface } from "./types";

// The home screen's lists (DESIGN-V2 "Home"): every session on the computer, live
// in Afar or closed, as needs you, recent, and under its project folder.

/** How many sessions Recent shows, and a project shows before "Show N more". */
export const RECENT_COUNT = 5;
export const PROJECT_FIRST = 5;

/**
 * A live session's state; "active" for a conversation a Claude Code without Afar may be running (it changed in
 * the last few minutes, and no Afar session has it); "closed" for one no Claude Code runs now.
 */
export type EntryState = "working" | "waiting" | "idle" | "active" | "closed";

export interface HomeEntry {
  id: string;
  title: string;
  /** Display form of its folder. */
  folder: string;
  /** The computer's own path of its folder, when known. */
  path?: string;
  usedAt: number;
  state: EntryState;
  /** What a live session is doing; a waiting one's question. */
  activity?: string;
  isTrusted?: boolean;
  /** Remote Control also shows it on the person's Claude account (its computer said so). */
  alsoVisible?: boolean;
  /** How many of its subagents work, in the background too once its turn is over. */
  agents?: number;
  /** How many commands it left in the background still run. */
  background?: number;
  /** The newest activity any device opened it at, by the computer's clock: only activity after it is unread. */
  seenAt?: number;
  /** Where a live session runs, and on which account (model/environment.ts); a closed one could open anywhere. */
  surface?: Surface;
  /** Claude Desktop ran it, as the computer's list of conversations says: a closed one can be archived there. */
  isDesktop?: boolean;
  accountId?: string;
  email?: string;
}

/** Where a live session runs, for its row's badge. */
const runsOn = (s: Session) => ({ surface: s.surface, accountId: s.accountId, ...(s.email && { email: s.email }) });

export interface ProjectGroup {
  /** Its path, or its display folder when the computer named no path. */
  key: string;
  /** Its display folder as compared: the same before and after the computer names the path, so lists key their sections by it. */
  row: string;
  name: string;
  folder: string;
  path?: string;
  usedAt: number;
  /** The home folder: a session starts there from the phone only where the computer says so, with no window. */
  isHome: boolean;
  isTrusted?: boolean;
  /** Newest first. */
  entries: HomeEntry[];
}

/** A folder a session can be started in from the phone; `newName` makes a new folder of that name inside `path` first. */
export interface StartTarget {
  path: string;
  name: string;
  folder: string;
  isTrusted?: boolean;
  newName?: string;
  /** The home folder: Claude Code asks about it at every start, so the phone does too, and it runs with no window. */
  isHome?: boolean;
}

const lastName = (folder: string) => sessionName({ title: "", folder }) || folder;
const isLive = (s: Session) => s.state !== "ended";

/**
 * When a session last had real activity: the computer's word, else (an older computer) when this phone saw its
 * summary change. Never a restart: the computer keeps a restarted session's time.
 */
export const activeAt = (s: Pick<Session, "activeAt" | "updatedAt">) => s.activeAt ?? s.updatedAt;

function fromSession(s: Session): HomeEntry {
  return {
    id: s.id, title: sessionName(s), folder: s.folder, usedAt: activeAt(s),
    ...(s.seenAt && s.activeAt !== undefined && { seenAt: s.seenAt }),
    state: isLive(s) ? s.state as Exclude<EntryState, "closed"> : "closed", activity: s.activity,
    ...(s.alsoVisible && isLive(s) && { alsoVisible: true }),
    ...(s.agents && isLive(s) && { agents: s.agents }),
    ...(s.background && isLive(s) && { background: s.background }),
    ...(isLive(s) && runsOn(s)),
  };
}

/** Parked by Claude Code before anyone asked for a session, in a folder of its own: nobody's yet. */
const isSpare = (s: Session) => /[\\/]spares[\\/]spare-[^\\/]+$/.test(s.folder);

/**
 * Every session the phone knows of: the computer's conversations, each one a live
 * session has taken from that session (its state, its title once it has one), and
 * the live sessions the computer did not list (just started, or an older Afar).
 */
export function homeEntries(sessions: readonly Session[], conversations: readonly Conversation[]): HomeEntry[] {
  const live = new Map(sessions.filter(isLive).map(s => [s.id, s]));
  const entries = new Map<string, HomeEntry>();
  for (const c of conversations) {
    const s = live.get(c.sessionId);
    // The live session's title, unless it is only a path and the computer's (the first prompt where Claude Code gave none) is not.
    const isNamed = !!s?.title.trim() && !(isBarePath(s.title) && c.title.trim() && !isBarePath(c.title));
    const title = sessionName({ title: isNamed ? s!.title : c.title, folder: c.folder || s?.folder });
    entries.set(c.sessionId, {
      // A live session's own time wins: its transcript file's time moves when Claude Code restarts it.
      id: c.sessionId, title, folder: c.folder || s?.folder || "", usedAt: s?.activeAt ?? Math.max(c.usedAt, s?.updatedAt ?? 0),
      ...(s?.seenAt && s.activeAt !== undefined && { seenAt: s.seenAt }),
      // Open in a session this phone has not heard of yet: it is live all the same.
      state: s ? (s.state as Exclude<EntryState, "closed">) : c.isOpen ? "idle" : c.isActive ? "active" : "closed",
      ...(s && { activity: s.activity }),
      ...(s?.alsoVisible && { alsoVisible: true }),
      ...(s?.agents && { agents: s.agents }),
      ...(s?.background && { background: s.background }),
      ...(s && runsOn(s)),
      ...(c.path && { path: c.path }),
      ...(c.isTrusted !== undefined && { isTrusted: c.isTrusted }),
      ...(c.isDesktop && { isDesktop: true }),
    });
  }
  for (const s of sessions) if (!entries.has(s.id) && !isSpare(s)) entries.set(s.id, fromSession(s));
  return [...entries.values()].sort((a, b) => b.usedAt - a.usedAt);
}

/**
 * What of the computer's sessions the conversations list follows: which run and in what state. A change (one started,
 * ended, or finished a turn, its first prompt written by then) is when that list may read differently.
 */
export function sessionsKey(sessions: readonly Pick<Session, "id" | "state">[]): string {
  return sessions.map(s => s.id + ":" + s.state).sort().join(",");
}

/** Live sessions waiting on a decision, newest first. */
export const needsYou = (entries: readonly HomeEntry[]) => entries.filter(e => e.state === "waiting");

export const recentEntries = (entries: readonly HomeEntry[]) => entries.slice(0, RECENT_COUNT);

/** A folder only Windows writes: a drive's, a share's, or one under the home folder with a backslash. */
const isWindowsFolder = (folder: string) => /^[a-z]:[\\/]|^\\\\|^~\\/i.test(folder);

// Live rows may only have a display folder. History already reports the parent project.
export function projectFolder(folder: string): string {
  return isWindowsFolder(folder) ? folder.replace(/[\\/]\.claude[\\/]worktrees[\\/][^\\/]+.*$/i, "")
    : folder.replace(/\/\.claude\/worktrees\/[^/]+.*$/, "");
}

/** How a folder compares: Windows ignores case and takes either slash. `~/code` reads alike on every system, so `isWindows` says. */
function groupKey(folder: string, isWindows: boolean): string {
  return isWindowsFolder(folder) || (isWindows && folder.startsWith("~/"))
    ? folder.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase() : folder;
}

/** A folder Claude Desktop made for one session started with no project. */
export const isScratchFolder = (folder: string) => /[\\/]scratch-workspaces[\\/][^\\/]+[\\/][^\\/]+[\\/]scratch-[^\\/]+$/i.test(folder);

/** The project sections of a sidebar: the folders with a session in them. */
export function sidebarGroups(entries: readonly HomeEntry[], projects: readonly Project[], home: Project | undefined, scratchName: string): ProjectGroup[] {
  return withScratch(projectGroups(entries, projects, home).filter(g => g.entries.length > 0), scratchName);
}

/** The groups with Desktop's scratch folders as one, which has no folder to start a session in. */
export function withScratch(groups: readonly ProjectGroup[], scratchName: string): ProjectGroup[] {
  const result: ProjectGroup[] = [];
  let scratch: ProjectGroup | undefined;
  for (const g of groups) {
    if (!isScratchFolder(g.path ?? g.folder)) {
      result.push(g);
      continue;
    }
    if (!scratch) {
      scratch = { key: "desktop:scratch", row: "desktop:scratch", folder: scratchName, name: scratchName,
        usedAt: g.usedAt, isHome: false, entries: [] };
      result.push(scratch);
    }
    scratch.entries.push(...g.entries);
  }
  scratch?.entries.sort((a, b) => b.usedAt - a.usedAt);
  return result;
}

/**
 * One group per project folder, most recently used first: the folders of the
 * entries, and the projects the computer offers even with no session yet. An
 * entry with no path joins the folder of the same display name.
 */
export function projectGroups(entries: readonly HomeEntry[], projects: readonly Project[] = [], home?: Project): ProjectGroup[] {
  const isWindows = [...(home ? [home] : []), ...projects, ...entries].some(p => isWindowsFolder(p.path ?? p.folder));
  const keyOf = (folder: string) => groupKey(folder, isWindows);
  const pathOf = new Map<string, string>();
  for (const e of entries) if (e.path) pathOf.set(keyOf(projectFolder(e.folder)), projectFolder(e.path));
  for (const p of projects) pathOf.set(keyOf(projectFolder(p.folder)), projectFolder(p.path));
  if (home) pathOf.set(keyOf(home.folder), home.path);

  const groups = new Map<string, ProjectGroup>();
  const groupOf = (rawFolder: string, rawPath?: string) => {
    const folder = projectFolder(rawFolder);
    const path = rawPath ? projectFolder(rawPath) : pathOf.get(keyOf(folder));
    const key = keyOf(path ?? folder);
    let group = groups.get(key);
    if (!group) {
      // "~" is how the computer shows the home folder, should it not name it.
      const isHome = folder === "~" || (home !== undefined && (key === keyOf(home.path) || keyOf(folder) === keyOf(home.folder)));
      // The home folder goes by its own name ("dev"), as the computer names it.
      group = { key, row: keyOf(folder), name: isHome && home ? home.name : lastName(folder), folder, ...(path && { path }), usedAt: 0, isHome, entries: [] };
      groups.set(key, group);
    }
    return group;
  };
  for (const p of projects) {
    const group = groupOf(p.folder, p.path);
    group.usedAt = Math.max(group.usedAt, p.usedAt ?? 0);
    if (p.isTrusted !== undefined) group.isTrusted = p.isTrusted;
  }
  for (const e of entries) {
    const group = groupOf(e.folder, e.path);
    // Its newest conversation dates a project: the computer's own time for one is its newest transcript file's,
    // which Claude Code moves when it restarts a session there. A project with none keeps that time.
    if (!group.entries.length) group.usedAt = 0;
    group.entries.push(e);
    group.usedAt = Math.max(group.usedAt, e.usedAt);
    // The project list says it first; else the newest conversation there.
    if (group.isTrusted === undefined && e.isTrusted !== undefined) group.isTrusted = e.isTrusted;
  }
  return [...groups.values()].sort((a, b) => b.usedAt - a.usedAt);
}

/** Names more than one project has: those rows show their folder too. */
export function sharedNames(groups: readonly ProjectGroup[]): Set<string> {
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const g of groups) (seen.has(g.name) ? shared : seen).add(g.name);
  return shared;
}

/**
 * Where new sessions can start: the project folders with a path, and the home folder where the computer opens it
 * (`home.canOpen`), always asked about first, as Claude Code asks about it at every start.
 */
export function startTargets(groups: readonly ProjectGroup[], home?: Project): StartTarget[] {
  return groups.flatMap((g): StartTarget[] => {
    if (!g.path) return [];
    if (g.isHome) return home?.canOpen ? [{ path: g.path, name: g.name, folder: g.folder, isTrusted: false, isHome: true }] : [];
    return [{ path: g.path, name: g.name, folder: g.folder, ...(g.isTrusted !== undefined && { isTrusted: g.isTrusted }) }];
  });
}

const comparable = (text: string) => text.trim().toLowerCase();

/** Whether the entry's title or folder holds the search, as typed. */
export function matches(entry: Pick<HomeEntry, "title" | "folder">, query: string): boolean {
  const q = comparable(query);
  return !q || comparable(`${entry.title}\n${entry.folder}`).includes(q);
}

const liveFirst = (a: HomeEntry, b: HomeEntry) => Number(b.state !== "closed") - Number(a.state !== "closed") || b.usedAt - a.usedAt;

/**
 * A search's results, grouped like the home list: the sessions the phone holds
 * that match, and the computer's own matches among its older conversations.
 * Live sessions first, in their group and among groups.
 */
export function searchGroups(entries: readonly HomeEntry[], found: readonly HomeEntry[], query: string,
  projects: readonly Project[] = [], home?: Project): ProjectGroup[] {
  const shown = new Map<string, HomeEntry>();
  // The phone's own entry of a session wins: it knows whether it runs.
  for (const e of found) shown.set(e.id, e);
  for (const e of entries) if (matches(e, query)) shown.set(e.id, e);
  const groups = projectGroups([...shown.values()], projects, home).filter(g => g.entries.length > 0);
  for (const g of groups) g.entries.sort(liveFirst);
  return groups.sort((a, b) => liveFirst(a.entries[0]!, b.entries[0]!));
}

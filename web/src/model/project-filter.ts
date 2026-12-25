import { PATHS_MOST } from "@afar/protocol";

import { sessionName } from "./folder-name";
import { isScratchFolder, projectFolder, projectGroups, startTargets, type HomeEntry, type ProjectGroup, type StartTarget } from "./home";
import type { Project } from "./types";

// The project filter: the person narrows the phone's lists to one or a few project
// folders of a computer, or keeps All projects (an empty filter). Waiting sessions
// are never hidden: Needs you lists them all, those outside the filter tagged.

export type FilterProject = { path: string; name: string; folder: string };
/** The chosen projects; empty means All projects. */
export type ProjectFilter = readonly FilterProject[];

/** How a path or display folder compares: case-insensitively, either slash (Windows paths). */
const placeKey = (place: string) => {
  const key = projectFolder(place).replace(/\\/g, "/").toLowerCase();
  return key.length > 1 ? key.replace(/\/+$/, "") : key;
};

/** True with All, else when the place's path equals a chosen path (case-insensitively, slashes either way), else its display folder equals a chosen folder. */
export function inFilter(filter: ProjectFilter, place: { path?: string; folder: string }): boolean {
  if (filter.length === 0) return true;
  const path = place.path === undefined ? undefined : placeKey(place.path);
  const folder = placeKey(place.folder);
  return filter.some(p => placeKey(p.path) === path) || filter.some(p => placeKey(p.folder) === folder);
}

/** "All projects", "shop-api" or "shop-api + site" (1-2 names), "3 projects" (3+): the UI words it with t(). */
export type FilterLabel = { kind: "all" } | { kind: "names"; names: string[] } | { kind: "count"; count: number };

export function filterLabel(filter: ProjectFilter): FilterLabel {
  if (filter.length === 0) return { kind: "all" };
  if (filter.length <= 2) return { kind: "names", names: filter.map(p => p.name) };
  return { kind: "count", count: filter.length };
}

const isBusy = (e: HomeEntry) => e.state === "working" || e.state === "waiting";

/** How many projects outside the filter have a live session working or waiting (0 with All). */
export function otherActive(filter: ProjectFilter, entries: readonly HomeEntry[]): number {
  if (filter.length === 0) return 0;
  // A live session names only its display folder, so projects count by it.
  return new Set(entries.filter(e => isBusy(e) && !inFilter(filter, e)).map(e => placeKey(e.folder))).size;
}

/** The filter with the project added or removed (by path). */
export function toggled(filter: ProjectFilter, project: FilterProject): ProjectFilter {
  const key = placeKey(project.path);
  if (filter.some(p => placeKey(p.path) === key)) return filter.filter(p => placeKey(p.path) !== key);
  // The computer takes at most this many in one ask.
  if (filter.length >= PATHS_MOST) return filter;
  return [...filter, { path: project.path, name: project.name, folder: project.folder }];
}

/** A stable key for a set of paths, as a filter or the computer's echo names them: "" for All. */
export function pathsKey(paths: readonly string[]): string {
  return [...new Set(paths.map(placeKey))].sort().join("\n");
}

/** A stable key (sorted lower-cased paths), "" for All. */
export function filterKey(filter: ProjectFilter): string {
  return pathsKey(filter.map(p => p.path));
}

/** One row of the filter sheet/popover. */
export type FilterChoice = FilterProject & { sessions?: number; usedAt?: number; isChosen: boolean; isLive?: boolean };

const isLive = (e: HomeEntry) => e.state === "working" || e.state === "waiting" || e.state === "idle";

/**
 * Every project the computer lists (and the home folder if it has sessions), the folders of sessions it lists no project
 * for, plus chosen ones it no longer lists: those with sessions first, then the most recently used. isLive: a live
 * session working/waiting/idle there.
 */
export function filterChoices(projects: readonly Project[], home: Project | undefined, entries: readonly HomeEntry[],
  filter: ProjectFilter): FilterChoice[] {
  type Listed = FilterProject & { sessions?: number; usedAt?: number };
  const hasEntry = (p: FilterProject) => entries.some(e => inFilter([p], e));
  const listed: Listed[] = [...projects];
  if (home && ((home.sessions ?? 0) > 0 || hasEntry(home))) listed.push(home);
  for (const g of projectGroups(entries, projects, home)) {
    if (!g.path || !g.entries.length) continue;
    // A scratch folder's own name says nothing: its session's title does.
    const name = isScratchFolder(g.path) ? g.entries[0]!.title : g.name;
    listed.push({ path: g.path, folder: g.folder, name });
  }
  const byKey = new Map<string, FilterChoice>();
  const add = (p: FilterProject & { sessions?: number; usedAt?: number }) => {
    const key = placeKey(p.path);
    if (byKey.has(key)) return;
    const own = entries.filter(e => inFilter([p], e));
    const usedAt = Math.max(p.usedAt ?? 0, ...own.map(e => e.usedAt));
    byKey.set(key, {
      path: p.path, name: p.name, folder: p.folder,
      ...(p.sessions !== undefined && { sessions: p.sessions }),
      ...(usedAt > 0 && { usedAt }),
      isChosen: filter.length > 0 && inFilter(filter, p),
      ...(own.some(isLive) && { isLive: true }),
    });
  };
  for (const p of listed) add(p);
  // Chosen once, gone from the computer's list since: still there to untick.
  for (const p of filter) add(p);
  // An older computer does not say how many it keeps: as one with some.
  const isUsed = (c: FilterChoice) => c.sessions !== 0 || hasEntry(c);
  return [...byKey.values()].sort((a, b) => Number(isUsed(b)) - Number(isUsed(a)) || (b.usedAt ?? 0) - (a.usedAt ?? 0) || a.name.localeCompare(b.name));
}

/** A waiting session for Needs you; `outside` names its project when the filter hides that project. */
export type NeedEntry = HomeEntry & { outside?: string };

/** The project's name as the lists show it: the computer's name for it, else its folder's last part. */
function projectName(entry: HomeEntry, projects: readonly Project[], home: Project | undefined): string {
  const named = projects.find(p => inFilter([p], entry)) ?? (home && inFilter([home], entry) ? home : undefined);
  return named?.name ?? (sessionName({ title: "", folder: entry.folder }) || entry.folder);
}

/** Every waiting session on the computer, newest first, whatever the filter: those outside it are tagged with their project. */
export function filterNeeds(entries: readonly HomeEntry[], filter: ProjectFilter, projects: readonly Project[] = [],
  home?: Project): NeedEntry[] {
  return entries.filter(e => e.state === "waiting").sort((a, b) => b.usedAt - a.usedAt)
    .map(e => (inFilter(filter, e) ? e : { ...e, outside: projectName(e, projects, home) }));
}

/** The project groups inside the filter: only the chosen projects, those with no session yet too. */
export function filterGroups(entries: readonly HomeEntry[], projects: readonly Project[], home: Project | undefined,
  filter: ProjectFilter): ProjectGroup[] {
  if (filter.length === 0) return projectGroups(entries, projects, home);
  const shown = projects.filter(p => inFilter(filter, p));
  for (const p of filter) if (!shown.some(s => inFilter([p], s))) shown.push({ path: p.path, folder: p.folder, name: p.name });
  return projectGroups(entries.filter(e => inFilter(filter, e)), shown, home);
}

/** Where new sessions can start; with exactly one project chosen, that one first, so a new session defaults to it. */
export function filterTargets(groups: readonly ProjectGroup[], home: Project | undefined, filter: ProjectFilter): StartTarget[] {
  const targets = startTargets(groups, home);
  if (filter.length !== 1) return targets;
  const chosen = targets.findIndex(t => inFilter(filter, t));
  return chosen <= 0 ? targets : [targets[chosen]!, ...targets.slice(0, chosen), ...targets.slice(chosen + 1)];
}

const storageKey = (room: string) => `afar:project-filter:${room}`;

const isFilterProject = (value: unknown): value is FilterProject => {
  const p = value as Partial<FilterProject> | null;
  return typeof p === "object" && p !== null && typeof p.path === "string" && p.path.length > 0
    && typeof p.name === "string" && typeof p.folder === "string";
};

/** The filter kept for the computer in `room` on this device; All when none, or when what is kept is not one. */
export function readProjectFilter(room: string | undefined, storage?: Pick<Storage, "getItem">): ProjectFilter {
  if (!room) return [];
  try {
    // Read inside the try: a browser that blocks storage throws on the read itself.
    const saved = JSON.parse((storage ?? localStorage).getItem(storageKey(room)) ?? "[]") as unknown;
    if (!Array.isArray(saved)) return [];
    const filter: FilterProject[] = [];
    for (const p of saved) {
      if (!isFilterProject(p) || filter.length >= PATHS_MOST || filter.some(f => placeKey(f.path) === placeKey(p.path))) continue;
      filter.push({ path: p.path, name: p.name, folder: p.folder });
    }
    return filter;
  } catch {
    return [];
  }
}

/** Keeps the filter for the computer in `room` on this device; All keeps nothing. */
export function keepProjectFilter(room: string | undefined, filter: ProjectFilter,
  storage?: Pick<Storage, "setItem" | "removeItem">): void {
  if (!room) return;
  try {
    const store = storage ?? localStorage;
    if (filter.length === 0) store.removeItem(storageKey(room));
    else store.setItem(storageKey(room), JSON.stringify(filter.map(({ path, name, folder }) => ({ path, name, folder }))));
  } catch {
    // A full or blocked storage: the filter holds until the app closes.
  }
}

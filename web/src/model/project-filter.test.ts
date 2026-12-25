import { PATHS_MOST } from "@afar/protocol";
import { describe, expect, it } from "vitest";

import type { HomeEntry } from "./home";
import {
  filterChoices, filterGroups, filterKey, filterLabel, filterNeeds, filterTargets, inFilter, keepProjectFilter, otherActive,
  pathsKey, readProjectFilter, toggled, type FilterProject,
} from "./project-filter";
import type { Project } from "./types";

const shop: FilterProject = { path: "/h/code/shop", name: "shop", folder: "~/code/shop" };
const site: FilterProject = { path: "/h/code/site", name: "site", folder: "~/code/site" };
const tools: FilterProject = { path: "/h/code/tools", name: "tools", folder: "~/code/tools" };
const home: Project = { path: "/h", folder: "~", name: "me", canOpen: true };

const entry = (id: string, state: HomeEntry["state"], folder: string, usedAt: number, path?: string): HomeEntry =>
  ({ id, title: id, folder, usedAt, state, ...(path && { path }) });

/** A store standing in for localStorage. */
function memory() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

describe("inFilter", () => {
  it("lets everything through with All", () => {
    expect(inFilter([], { folder: "~/anything" })).toBe(true);
  });

  it("matches a path whatever its case and slashes, else the display folder a live session names", () => {
    const work = { path: "D:\\Work\\Shop", name: "Shop", folder: "D:\\Work\\Shop" };
    expect(inFilter([work], { path: "d:/work/shop/", folder: "elsewhere" })).toBe(true);
    expect(inFilter([shop], { folder: "~/code/shop" })).toBe(true);
    expect(inFilter([shop], { path: "/h/code/site", folder: "~/code/site" })).toBe(false);
    expect(inFilter([shop], { folder: "~/code/shop-old" })).toBe(false);
  });
});

describe("filterLabel", () => {
  it("names one or two projects and counts more", () => {
    expect(filterLabel([])).toEqual({ kind: "all" });
    expect(filterLabel([shop])).toEqual({ kind: "names", names: ["shop"] });
    expect(filterLabel([shop, site])).toEqual({ kind: "names", names: ["shop", "site"] });
    expect(filterLabel([shop, site, tools])).toEqual({ kind: "count", count: 3 });
  });
});

describe("otherActive", () => {
  const entries = [
    entry("a", "working", "~/code/site", 9), entry("b", "waiting", "~/code/site", 8, "/h/code/site"),
    entry("c", "waiting", "~/code/tools", 7), entry("d", "idle", "~/code/garden", 6), entry("e", "working", "~/code/shop", 5),
    entry("f", "active", "~/code/sketch", 4), entry("g", "closed", "~/code/old", 3),
  ];

  it("counts the projects outside the filter with a session working or waiting, each once", () => {
    expect(otherActive([shop], entries)).toBe(2);
    expect(otherActive([shop, site], entries)).toBe(1);
  });

  it("counts none with All", () => {
    expect(otherActive([], entries)).toBe(0);
  });
});

describe("toggled", () => {
  it("adds a project, and removes it by its path", () => {
    const one = toggled([], { ...shop, extra: true } as FilterProject);
    expect(one).toEqual([shop]);
    expect(toggled(toggled(one, site), { ...shop, path: "/H/code/shop" })).toEqual([site]);
  });

  it("adds none past the most one ask takes", () => {
    let filter = toggled([], shop);
    for (let i = 1; i < PATHS_MOST; i++) filter = toggled(filter, { path: `/p/${i}`, name: `p${i}`, folder: `~/p/${i}` });
    expect(toggled(filter, site)).toHaveLength(PATHS_MOST);
  });
});

describe("filterKey", () => {
  it("is the same for the same projects in any order or case, and empty for All", () => {
    expect(filterKey([shop, site])).toBe(filterKey([site, { ...shop, path: "/H/Code/Shop" }]));
    expect(filterKey([shop])).not.toBe(filterKey([site]));
    expect(filterKey([])).toBe("");
    expect(pathsKey(["/h/code/site", "/h/code/shop"])).toBe(filterKey([shop, site]));
  });
});

describe("filterChoices", () => {
  const projects: Project[] = [
    { ...shop, usedAt: 10, sessions: 4 }, { ...site, usedAt: 30, sessions: 2 }, { ...tools, usedAt: 20 },
  ];

  it("lists the computer's projects, newest first, marks the chosen and those with a live session", () => {
    const entries = [entry("a", "idle", "~/code/tools", 25), entry("b", "closed", "~/code/shop", 40, "/h/code/shop")];
    const choices = filterChoices(projects, home, entries, [shop]);
    expect(choices.map(c => [c.name, c.usedAt, c.isChosen, c.isLive ?? false, c.sessions])).toEqual([
      ["shop", 40, true, false, 4], ["site", 30, false, false, 2], ["tools", 25, false, true, undefined],
    ]);
  });

  it("offers the home folder once it has sessions, and keeps a chosen project the computer no longer lists", () => {
    const gone = { path: "/h/code/gone", name: "gone", folder: "~/code/gone" };
    expect(filterChoices(projects, home, [], []).some(c => c.path === home.path)).toBe(false);
    const withHome = filterChoices(projects, { ...home, sessions: 2, usedAt: 50 }, [], [gone]);
    expect(withHome.map(c => [c.name, c.isChosen])).toEqual([["me", false], ["site", false], ["tools", false], ["shop", false], ["gone", true]]);
    expect(filterChoices(projects, home, [entry("w", "waiting", "~", 5)], []).find(c => c.path === home.path)?.isLive).toBe(true);
  });

  it("lists the projects sessions ran in, those the computer listed none for too, and not the ones with none", () => {
    const listed: Project[] = [{ ...shop, usedAt: 30, sessions: 0 }, { ...site, usedAt: 20, sessions: 1 }];
    const scratch = "/h/Claude/scratch-workspaces/a/b/scratch-2026-01-02-c";
    const entries = [entry("a", "idle", "~/code/tools", 25, tools.path), entry("Set up", "closed", scratch, 5, scratch)];
    expect(filterChoices(listed, home, entries, []).map(c => [c.name, c.path, c.isLive ?? false])).toEqual([
      ["tools", tools.path, true], ["site", site.path, false], ["Set up", scratch, false],
    ]);
    expect(filterChoices(listed, home, entries, [shop]).map(c => c.name)).toContain("shop");
    // A computer with no session yet: every project it knows.
    expect(filterChoices([listed[0]!], home, [], []).map(c => c.name)).toEqual(["shop"]);
  });
});

describe("the home lists with a filter", () => {
  const projects: Project[] = [{ ...shop, usedAt: 5 }, { ...site, usedAt: 4 }, { ...tools, usedAt: 3 }];
  const entries = [
    entry("w-site", "waiting", "~/code/site", 90), entry("w-shop", "waiting", "~/code/shop", 80),
    entry("w-home", "waiting", "~", 70), entry("c-shop", "closed", "~/code/shop", 60, "/h/code/shop"),
  ];

  it("lists every waiting session, newest first, naming the project of those the filter hides", () => {
    expect(filterNeeds(entries, [shop], projects, home).map(e => [e.id, e.outside])).toEqual([
      ["w-site", "site"], ["w-shop", undefined], ["w-home", "me"],
    ]);
    expect(filterNeeds(entries, [], projects, home).every(e => e.outside === undefined)).toBe(true);
  });

  it("groups only the chosen projects, one with no session yet too, and everything with All", () => {
    expect(filterGroups(entries, projects, home, [shop, tools]).map(g => [g.name, g.entries.map(e => e.id)])).toEqual([
      ["shop", ["w-shop", "c-shop"]], ["tools", []],
    ]);
    const gone = { path: "/h/code/gone", name: "gone", folder: "~/code/gone" };
    expect(filterGroups(entries, projects, home, [gone]).map(g => g.name)).toEqual(["gone"]);
    expect(filterGroups(entries, projects, home, []).map(g => g.name)).toEqual(["site", "shop", "me", "tools"]);
  });

  it("starts a new session in the one project chosen, any project still offered", () => {
    const groups = filterGroups(entries, projects, home, []);
    expect(filterTargets(groups, home, []).map(t => t.name)).toEqual(["site", "shop", "me", "tools"]);
    expect(filterTargets(groups, home, [tools]).map(t => t.name)).toEqual(["tools", "site", "shop", "me"]);
    // With two chosen, the computer's order stays.
    expect(filterTargets(groups, home, [tools, shop]).map(t => t.name)).toEqual(["site", "shop", "me", "tools"]);
  });
});

describe("the filter kept per computer", () => {
  it("keeps one per room, and All keeps nothing", () => {
    const store = memory();
    keepProjectFilter("room-a", [shop, site], store);
    keepProjectFilter("room-b", [tools], store);
    expect(readProjectFilter("room-a", store)).toEqual([shop, site]);
    expect(readProjectFilter("room-b", store)).toEqual([tools]);
    keepProjectFilter("room-a", [], store);
    expect(store.items.has("afar:project-filter:room-a")).toBe(false);
    expect(readProjectFilter("room-a", store)).toEqual([]);
    expect(readProjectFilter(undefined, store)).toEqual([]);
  });

  it("reads anything else as All, skips broken rows and repeats, and takes at most what one ask takes", () => {
    const store = memory();
    store.setItem("afar:project-filter:r", "{not json");
    expect(readProjectFilter("r", store)).toEqual([]);
    store.setItem("afar:project-filter:r", JSON.stringify({ path: "/x" }));
    expect(readProjectFilter("r", store)).toEqual([]);
    store.setItem("afar:project-filter:r", JSON.stringify([shop, { path: "", name: "x", folder: "x" }, { name: "y" }, { ...shop, path: "/H/code/shop" }, site]));
    expect(readProjectFilter("r", store)).toEqual([shop, site]);
    const many = Array.from({ length: PATHS_MOST + 5 }, (_, i) => ({ path: `/p/${i}`, name: `p${i}`, folder: `~/p/${i}` }));
    store.setItem("afar:project-filter:r", JSON.stringify(many));
    expect(readProjectFilter("r", store)).toHaveLength(PATHS_MOST);
  });

  it("holds when the storage refuses", () => {
    const refusing = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); }, removeItem: () => {} };
    expect(readProjectFilter("r", refusing)).toEqual([]);
    expect(() => keepProjectFilter("r", [shop], refusing)).not.toThrow();
  });
});

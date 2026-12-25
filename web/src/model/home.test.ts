import { describe, expect, it } from "vitest";

import { homeEntries, matches, needsYou, projectGroups, recentEntries, searchGroups, sessionsKey, sidebarGroups, sharedNames, startTargets } from "./home";
import type { Conversation, Project, Session } from "./types";

const conversation = (sessionId: string, title: string, folder: string, usedAt: number, more: Partial<Conversation> = {}): Conversation =>
  ({ sessionId, title, folder, path: `/h${folder.slice(1)}`, usedAt, ...more });
const session = (id: string, state: Session["state"], folder: string, updatedAt: number, title = ""): Session =>
  ({ id, title, folder, surface: "cli", accountId: "default", state, activity: state === "waiting" ? "Run npm test?" : "", updatedAt });
const home: Project = { path: "/h", folder: "~", name: "me" };

describe("homeEntries", () => {
  it("say where a live session runs and on which account, and nothing for a closed one", () => {
    const desk = { ...session("a", "idle", "~/code/shop", 3), surface: "desktop" as const, accountId: "personal", email: "me@example.com" };
    const entries = homeEntries([desk, session("b", "ended", "~/code/shop", 2)], [conversation("a", "Cart", "~/code/shop", 1)]);
    expect(entries.map(e => [e.id, e.surface, e.accountId, e.email])).toEqual([
      ["a", "desktop", "personal", "me@example.com"], ["b", undefined, undefined, undefined],
    ]);
  });

  it("lists every conversation, live ones with their session's state and closed ones as closed, newest first", () => {
    const entries = homeEntries(
      [session("a", "working", "~/code/shop", 50), session("b", "ended", "~/code/shop", 40)],
      [conversation("a", "Cart rounding", "~/code/shop", 10), conversation("b", "Old work", "~/code/shop", 40), conversation("c", "", "~/code/garden", 30)],
    );
    expect(entries.map(e => [e.id, e.state, e.title, e.usedAt])).toEqual([
      ["a", "working", "Cart rounding", 50], ["b", "closed", "Old work", 40], ["c", "closed", "garden", 30],
    ]);
  });

  it("dates and orders a live session by its last real activity, not by when a restart sent it again or moved its file", () => {
    const restarted = { ...session("a", "idle", "~/code/shop", 9_000), activeAt: 1_000, seenAt: 1_000 };
    const entries = homeEntries([restarted, { ...session("b", "idle", "~/code/shop", 8_000), activeAt: 2_000 }],
      [conversation("a", "Cart rounding", "~/code/shop", 9_500), conversation("c", "Older", "~/code/shop", 1_500)]);
    expect(entries.map(e => [e.id, e.usedAt, e.seenAt])).toEqual([["b", 2_000, undefined], ["c", 1_500, undefined], ["a", 1_000, 1_000]]);
    // An older computer says no time: the phone's own stands, as before.
    expect(homeEntries([session("old", "idle", "~", 7_000)], []).map(e => e.usedAt)).toEqual([7_000]);
  });

  it("keeps a live session the computer did not list, and counts one open in a session not heard of yet as live", () => {
    const entries = homeEntries([session("new", "idle", "~/code/site", 5, "Hero copy")], [conversation("c", "x", "~/code/shop", 1, { isOpen: true })]);
    expect(entries.map(e => [e.id, e.state, e.path])).toEqual([["new", "idle", undefined], ["c", "idle", "/h/code/shop"]]);
  });

  it("leaves out a session Claude Code parked before anyone asked for one", () => {
    const parked = [session("spare", "idle", "~/.claude/spares/spare-Ab12Cd", 9), session("win", "ended", "~\\.claude\\spares\\spare-Ab12Cd", 8)];
    expect(homeEntries([...parked, session("mine", "idle", "~/code/spares", 1)], []).map(e => e.id)).toEqual(["mine"]);
  });

  it("marks one a Claude Code without Afar may run as active, and an open one as live, whatever else it says", () => {
    const entries = homeEntries([session("live", "idle", "~", 9)], [
      conversation("run", "Receipts", "~", 8, { isActive: true }), conversation("open", "Photos", "~", 7, { isOpen: true, isActive: true }),
      conversation("live", "Notes", "~", 6, { isActive: true }), conversation("old", "Disk", "~", 5),
    ]);
    expect(entries.map(e => [e.id, e.state])).toEqual([["live", "idle"], ["run", "active"], ["open", "idle"], ["old", "closed"]]);
  });

  it("labels a live session its computer reports as also visible to the Claude account, and never a closed one", () => {
    const shown = { ...session("a", "idle", "~/code/shop", 3), alsoVisible: true };
    const gone = { ...session("b", "ended", "~/code/shop", 2), alsoVisible: true };
    const entries = homeEntries([shown, gone, session("c", "idle", "~", 1)], [conversation("a", "Cart", "~/code/shop", 1)]);
    expect(entries.map(e => [e.id, e.alsoVisible])).toEqual([["a", true], ["b", undefined], ["c", undefined]]);
  });

  it("takes the live session's title once it has one", () => {
    const [entry] = homeEntries([session("a", "idle", "~/code/shop", 1, "Fix the cart")], [conversation("a", "fix it", "~/code/shop", 1)]);
    expect(entry!.title).toBe("Fix the cart");
  });

  it("names a session whose title is only a path by its first prompt, else by that path's last folder", () => {
    const path = "/home/dev/WORKSPACE/shop";
    const [prompted] = homeEntries([session("a", "idle", "~/WORKSPACE/shop", 1, path)], [conversation("a", "fix the cart", "~/WORKSPACE/shop", 1)]);
    expect(prompted!.title).toBe("fix the cart");
    const [bare] = homeEntries([session("a", "idle", "~/WORKSPACE/shop", 1, path)], [conversation("a", path, "~/WORKSPACE/shop", 1)]);
    expect(bare!.title).toBe("shop");
  });
});

describe("the home lists", () => {
  const entries = homeEntries(
    [session("w", "waiting", "~/code/shop", 90), session("r", "working", "~/code/site", 80)],
    [
      conversation("w", "Migrate", "~/code/shop", 90), conversation("r", "Hero", "~/code/site", 80),
      ...[1, 2, 3, 4, 5].map(n => conversation(`s${n}`, `Shop ${n}`, "~/code/shop", 70 - n)),
      conversation("h", "Notes", "~", 20),
    ],
  );

  it("put the waiting sessions under Needs you and the five newest under Recent", () => {
    expect(needsYou(entries).map(e => e.id)).toEqual(["w"]);
    expect(recentEntries(entries).map(e => e.id)).toEqual(["w", "r", "s1", "s2", "s3"]);
  });

  it("groups live Claude worktrees with Windows history without changing launch paths or POSIX case", () => {
    const root = "D:/Code/Shop";
    const live = session("live", "idle", "d:\\code\\SHOP\\.claude\\worktrees\\spare-abc", 9);
    const rows = homeEntries([live], [conversation("saved", "Saved", "d:/code/shop", 4, { path: "d:/code/shop/" })]);
    const groups = projectGroups(rows, [{ folder: root, path: root, name: "Shop" }]);
    expect(groups.map(g => [g.name, g.path, g.entries.length])).toEqual([["Shop", root, 2]]);
    expect(rows.find(e => e.id === "live")?.folder).toBe(live.folder);
    expect(projectGroups(homeEntries([session("x", "idle", "/A", 1), session("y", "idle", "/a", 2)], []))).toHaveLength(2);
  });

  it("takes either slash and any case under the home folder of a Windows computer, and neither on others", () => {
    const rows = homeEntries([session("bash", "idle", "~/Code/Shop", 9), session("desk", "idle", "~\\code\\shop\\.claude\\worktrees\\spare", 8)], []);
    const shop = { path: "C:\\Users\\me\\Code\\Shop", folder: "~\\Code\\Shop", name: "Shop" };
    expect(projectGroups(rows, [shop]).map(g => [g.name, g.path, g.entries.map(e => e.id)])).toEqual([["Shop", shop.path, ["bash", "desk"]]]);
    // Before the project list arrives, the home folder's path says which system it is.
    expect(projectGroups(rows, [], { path: "C:\\Users\\me", folder: "~", name: "me" })).toHaveLength(1);
    const posix = homeEntries([session("a", "idle", "~/Code/Shop", 2), session("b", "idle", "~/code/shop", 1)], []);
    expect(projectGroups(posix, [], home)).toHaveLength(2);
  });

  it("keeps a section's row key when the project list names its path", () => {
    const rows = homeEntries([session("live", "idle", "~\\code\\SHOP", 9), session("tmp", "idle", "C:\\x\\scratch-workspaces\\a\\b\\scratch-1", 8)], []);
    const listed = [{ path: "C:\\Users\\me\\Code\\Shop", folder: "~\\Code\\Shop", name: "Shop" }];
    const before = sidebarGroups(rows, [], undefined, "Scratch sessions");
    const after = sidebarGroups(rows, listed, undefined, "Scratch sessions");
    expect(after.map(g => g.key)).not.toEqual(before.map(g => g.key));
    expect(after.map(g => g.row)).toEqual(before.map(g => g.row));
    expect(new Set(after.map(g => g.row)).size).toBe(2);
  });

  it("combines only Desktop scratch workspaces in the sidebar", () => {
    const folder = "C:/Claude-Data/profile/scratch-workspaces/a/b/scratch-";
    const rows = homeEntries([session("a", "idle", folder + "1", 2), session("b", "idle", folder + "2", 3),
      session("c", "idle", "C:/code/scratch-3", 1)], []);
    const groups = sidebarGroups(rows, [], undefined, "Scratch sessions");
    expect(groups.map(g => g.entries.map(e => e.id))).toEqual([["b", "a"], ["c"]]);
    expect(groups[0]?.path).toBeUndefined();
  });

  it("group sessions under their folder, most recently used first, the home folder's too, with projects that have none yet", () => {
    const projects: Project[] = [{ path: "/h/code/garden", folder: "~/code/garden", name: "garden", usedAt: 85, isTrusted: false }];
    const groups = projectGroups(entries, projects, home);
    expect(groups.map(g => [g.name, g.entries.length, g.isHome])).toEqual([
      ["shop", 6, false], ["garden", 0, false], ["site", 1, false], ["me", 1, true],
    ]);
    expect(groups[0]!.entries.map(e => e.id)).toEqual(["w", "s1", "s2", "s3", "s4", "s5"]);
    // An older computer refuses new sessions in the home folder.
    expect(startTargets(groups, home).map(t => [t.name, t.path, t.isTrusted])).toEqual([
      ["shop", "/h/code/shop", undefined], ["garden", "/h/code/garden", false], ["site", "/h/code/site", undefined],
    ]);
    // One that opens it there, with no window, is asked about it every time.
    expect(startTargets(projectGroups(entries, projects, { ...home, canOpen: true }), { ...home, canOpen: true }).at(-1))
      .toEqual({ path: "/h", name: "me", folder: "~", isTrusted: false, isHome: true });
  });

  it("date a project by its newest conversation, not by its newest transcript file, which a restart moves", () => {
    const restarted: Project[] = [{ path: "/h/code/site", folder: "~/code/site", name: "site", usedAt: 1_000 },
      { path: "/h/code/garden", folder: "~/code/garden", name: "garden", usedAt: 85 }];
    expect(projectGroups(entries, restarted).map(g => [g.name, g.usedAt])).toEqual([["shop", 90], ["garden", 85], ["site", 80], ["~", 20]]);
  });

  it("put a session with no path in the folder of the same name", () => {
    const groups = projectGroups(homeEntries([session("x", "idle", "~/code/shop", 99)], [conversation("a", "A", "~/code/shop", 1)]));
    expect(groups.map(g => [g.key, g.entries.map(e => e.id)])).toEqual([["/h/code/shop", ["x", "a"]]]);
  });

  it("name the folders two projects share", () => {
    const groups = projectGroups(homeEntries([], [conversation("a", "A", "~/code/api", 2), conversation("b", "B", "~/work/api", 1),
      conversation("c", "C", "~/code/site", 1)]));
    expect([...sharedNames(groups)]).toEqual(["api"]);
  });
});

describe("search", () => {
  const entries = homeEntries([session("live", "working", "~/code/shop", 5)],
    [conversation("live", "Cart totals", "~/code/shop", 5), conversation("old", "Cart page", "~/code/site", 9), conversation("x", "Fonts", "~/code/site", 8)]);

  it("matches title or folder, in any case", () => {
    expect(entries.filter(e => matches(e, " CART ")).map(e => e.id)).toEqual(["old", "live"]);
    expect(entries.filter(e => matches(e, "site")).map(e => e.id)).toEqual(["old", "x"]);
  });

  it("groups the matches like the home list, live first, with the computer's older matches added", () => {
    const found = homeEntries([], [conversation("older", "Cart api", "~/code/shop", 1)]);
    const groups = searchGroups(entries, found, "cart");
    expect(groups.map(g => [g.name, g.entries.map(e => e.id)])).toEqual([["shop", ["live", "older"]], ["site", ["old"]]]);
  });

  it("keeps the phone's own entry of a session the computer found too", () => {
    const found = homeEntries([], [conversation("live", "Cart totals", "~/code/shop", 5)]);
    expect(searchGroups(entries, found, "cart")[0]!.entries[0]!.state).toBe("working");
  });
});

describe("sessionsKey", () => {
  it("changes when a session starts, ends or changes state, never for its activity, time or order", () => {
    const a = session("a", "working", "~/code/shop", 1), b = session("b", "idle", "~/code/api", 2);
    const key = sessionsKey([a, b]);
    expect(sessionsKey([b, { ...a, activity: "Reading files", updatedAt: 9, title: "Cart" }])).toBe(key);
    expect(sessionsKey([a, { ...b, state: "working" }])).not.toBe(key);
    expect(sessionsKey([a])).not.toBe(key);
    expect(sessionsKey([a, b, session("c", "idle", "~/code/new", 3)])).not.toBe(key);
  });
});

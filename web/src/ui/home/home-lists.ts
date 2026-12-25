import { createMemo } from "solid-js";

import { remote } from "../../app/remote";
import { t } from "../../i18n";
import { homeEntries, projectGroups, withScratch, type ProjectGroup } from "../../model/home";
import { filterGroups, filterNeeds, filterTargets, inFilter, otherActive } from "../../model/project-filter";
import { pinnedFirst } from "../../model/session-actions";

/**
 * The project sections: the folders with a session, as the computer's own list has them, or every project while none
 * has one. A project with none is still offered where a new session starts (`targets`), and stays while it is chosen.
 */
function sections(groups: readonly ProjectGroup[], isChosen: boolean): ProjectGroup[] {
  const used = isChosen ? [] : groups.filter(g => g.entries.length > 0);
  return withScratch(used.length ? used : groups, t("desk.scratchSessions"));
}

/**
 * Every session on the shown computer inside the project filter, its project folders, and where a new session can
 * start; Needs you over every project, and how many projects outside the filter have a session at work.
 * With All projects, the lists are the computer's whole lists.
 */
export function homeLists() {
  const everywhere = createMemo(() => homeEntries(remote.sessions(), remote.conversations().conversations));
  const filter = () => remote.projectFilter();
  const entries = createMemo(() => everywhere().filter(e => inFilter(filter(), e)));
  const groups = createMemo(() => filterGroups(entries(), remote.projects().projects, remote.projects().home, filter()));
  // A new session may start in any project: the filter only puts the one chosen first.
  const groupsEverywhere = createMemo(() =>
    (filter().length === 0 ? groups() : projectGroups(everywhere(), remote.projects().projects, remote.projects().home)));
  const targets = createMemo(() => filterTargets(groupsEverywhere(), remote.projects().home, filter()));
  const needs = createMemo(() => filterNeeds(everywhere(), filter(), remote.projects().projects, remote.projects().home));
  const othersActive = createMemo(() => otherActive(filter(), everywhere()));
  // The pinned sessions show first, in their own group; the lists under it hold the rest.
  const split = createMemo(() => pinnedFirst(entries(), remote.pins()));
  const pinned = () => split().pinned;
  const unpinned = () => split().rest;
  const listedGroups = createMemo(() => sections(pinned().length === 0 ? groups()
    : filterGroups(unpinned(), remote.projects().projects, remote.projects().home, filter()), filter().length > 0));
  return { entries, groups, targets, needs, othersActive, pinned, unpinned, listedGroups };
}

import { t } from "../../i18n";
import { filterLabel, type FilterChoice, type ProjectFilter } from "../../model/project-filter";

/** The filter as its chip reads: "All projects", "shop-api + site", or "3 projects". */
export function filterText(filter: ProjectFilter): string {
  const label = filterLabel(filter);
  if (label.kind === "all") return t("filter.all");
  if (label.kind === "names") return label.names.join(" + ");
  return t("filter.count", { count: label.count });
}

/** "1 other project active", "3 other projects active". */
export const othersText = (count: number) => (count === 1 ? t("filter.othersActiveOne") : t("filter.othersActive", { count }));

/** "1 session", "12 sessions". */
export const sessionsText = (count: number) => (count === 1 ? t("filter.sessionsOne") : t("filter.sessions", { count }));

/** Lower case without accents (đ as d), so "du an" finds "Dự án". */
const folded = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase();

/**
 * The choices whose name or folder holds the search, in any case and without its accents: names that start with it,
 * then names that hold it, then folders. Most projects share the folders above them, which a letter or two matches.
 */
export function matchingChoices(choices: readonly FilterChoice[], query: string): readonly FilterChoice[] {
  const q = folded(query.trim());
  if (!q) return choices;
  const rank = (c: FilterChoice) => {
    const name = folded(c.name);
    return name.startsWith(q) ? 0 : name.includes(q) ? 1 : folded(c.folder).includes(q) ? 2 : 3;
  };
  return [0, 1, 2].flatMap(wanted => choices.filter(c => rank(c) === wanted));
}

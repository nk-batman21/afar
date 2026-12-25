import { describe, expect, it } from "vitest";

import type { FilterChoice } from "../../model/project-filter";
import { filterText, matchingChoices, othersText, sessionsText } from "./filter-text";

const project = (name: string) => ({ path: `/home/dev/code/${name}`, name, folder: `~/code/${name}` });
const choice = (name: string): FilterChoice => ({ ...project(name), isChosen: false });

describe("the project filter's words", () => {
  it("name All, one or two projects, then a count", () => {
    expect(filterText([])).toBe("All projects");
    expect(filterText([project("shop-api")])).toBe("shop-api");
    expect(filterText([project("shop-api"), project("site")])).toBe("shop-api + site");
    expect(filterText([project("shop-api"), project("site"), project("tools")])).toBe("3 projects");
  });

  it("count one apart from many", () => {
    expect(othersText(1)).toBe("1 other project active");
    expect(othersText(4)).toBe("4 other projects active");
    expect(sessionsText(1)).toBe("1 session");
    expect(sessionsText(12)).toBe("12 sessions");
  });

  it("find a choice by its name or its folder, whatever the case", () => {
    const choices = [choice("shop-api"), choice("site"), choice("Tools")];
    expect(matchingChoices(choices, "  ").map(c => c.name)).toEqual(["shop-api", "site", "Tools"]);
    expect(matchingChoices(choices, "TOO").map(c => c.name)).toEqual(["Tools"]);
    expect(matchingChoices(choices, "code/s").map(c => c.name)).toEqual(["shop-api", "site"]);
  });

  it("puts a name that starts with the search first, then one that holds it, then folders, accents or not", () => {
    const choices = [choice("code-notes"), choice("site"), choice("my-code"), choice("Dự án")];
    expect(matchingChoices(choices, "co").map(c => c.name)).toEqual(["code-notes", "my-code", "site", "Dự án"]);
    expect(matchingChoices(choices, "du an").map(c => c.name)).toEqual(["Dự án"]);
    expect(matchingChoices(choices, "nothing")).toEqual([]);
  });
});

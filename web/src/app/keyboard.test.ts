import { describe, expect, it } from "vitest";

import { overlayOf } from "./keyboard";

const view = (height: number, offsetTop = 0, scale = 1) => ({ height, offsetTop, scale });

describe("overlayOf", () => {
  it("says how much of the page's foot the keyboard covers, less what the browser moved the page up", () => {
    expect(overlayOf(844, view(508))).toEqual({ inset: 336, top: 0 });
    expect(overlayOf(844, view(508, 100))).toEqual({ inset: 236, top: 100 });
  });

  it("takes no keyboard from a browser's bars, a pinch, or a page the keyboard resized", () => {
    for (const none of [view(844), view(760), view(400, 50, 2), undefined, null]) expect(overlayOf(844, none)).toEqual({ inset: 0, top: 0 });
    expect(overlayOf(508, view(508))).toEqual({ inset: 0, top: 0 });
  });
});

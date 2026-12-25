// The phone's keyboard, as pages can tell it. iOS lays it over the page and
// shrinks only the visual viewport; Android resizes the page itself
// (index.html's interactive-widget), which then has nothing under it.

/** What a keyboard takes at least of the screen's height; a browser's bars take less. */
const KEYBOARD_PX = 120;

export interface KeyboardOverlay {
  /** How much of the page's foot lies under the keyboard, in px; 0 when it is down or the page is pinched. */
  inset: number;
  /** How far the browser moved the page up to show the field, in px. */
  top: number;
}

/** `pageHeight`: the layout viewport's, which the keyboard leaves alone. */
export function overlayOf(pageHeight: number, view: Pick<VisualViewport, "height" | "offsetTop" | "scale"> | null | undefined): KeyboardOverlay {
  if (!view || view.scale !== 1 || pageHeight - view.height <= KEYBOARD_PX) return { inset: 0, top: 0 };
  const top = Math.max(0, view.offsetTop);
  return { inset: Math.max(0, pageHeight - view.height - top), top };
}

export const keyboardOverlay = () => overlayOf(document.documentElement.clientHeight, window.visualViewport);

/** Runs `follow` now and on each move of the keyboard; the answer ends it. */
export function followKeyboard(follow: (overlay: KeyboardOverlay) => void): () => void {
  const view = window.visualViewport;
  const run = () => follow(keyboardOverlay());
  run();
  view?.addEventListener("resize", run);
  view?.addEventListener("scroll", run);
  return () => {
    view?.removeEventListener("resize", run);
    view?.removeEventListener("scroll", run);
  };
}

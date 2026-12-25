import { Show, createEffect, createSignal, onCleanup, type JSX } from "solid-js";

import { isDesktop } from "../../app/desktop";
import { t } from "../../i18n";
import { ComposerDrag } from "./composer-drag";
import "../../styles/composer-grip.css";

/** Room kept between the grown box and the screen's bar. */
const ROOM_PX = 12;
const SETTLE_MS = 260;
/** How far past fitting its text a field under the finger is a tall editor: room for the buttons under a line. */
const TALL_PX = 48;
/** What a keyboard takes at least of the screen's height; a browser's bars take less. */
const KEYBOARD_PX = 120;
/** tokens.css's --spring. */
const SPRING = "cubic-bezier(0.2, 0.9, 0.22, 1.12)";

const reducesMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Message boxes grown or growing now: the list behind them then has no room to pull (PullRefresh reads it). */
const [grownBoxes, setGrownBoxes] = createSignal(0);
export const isComposerGrown = () => grownBoxes() > 0;

export interface ComposerExpand {
  /** Grown to the tallest: the field keeps that height whatever is typed. */
  isExpanded: () => boolean;
  /** Under the finger: the field follows it, with no cap of its own. */
  isGrowing: () => boolean;
  /** Taller than its first lines, grown or on the way: the text takes the box's whole width, the buttons its foot. */
  isTall: () => boolean;
  /** Back to fitting the text, as a send does (it fits the text even when not grown). */
  collapse: () => void;
  /** The grabber on the box's top edge, on a phone. */
  Grip: () => JSX.Element;
}

/**
 * The message box grows up into a tall editor, as in Claude's iOS app: drag the
 * grabber on its top edge up (or tap it) and the field grows to most of the
 * screen, the bar above and the keyboard left clear; drag it down, tap it or
 * send and it fits its text again. The buttons stay at the box's foot.
 */
export function createComposerExpand(opts: {
  field: () => HTMLTextAreaElement | undefined;
  /** The whole composer: the chips over the field stay on screen with it. */
  wrap: () => HTMLElement | undefined;
  /** The most the field grows by itself as text comes in. */
  cap: () => number;
  /** Fits the field to its text again. */
  refit: () => void;
}): ComposerExpand {
  const [isExpanded, setExpanded] = createSignal(false);
  const [isGrowing, setGrowing] = createSignal(false);
  const [isTall, setTall] = createSignal(false);
  const drag = new ComposerDrag();
  let min = 0;
  let max = 0;

  /** The field's height when it only fits its text, beside the buttons. */
  const fitted = (box: HTMLTextAreaElement) => {
    const was = box.style.height;
    const wasTall = isTall();
    setTall(false);
    box.style.height = "";
    const height = Math.min(box.scrollHeight, opts.cap());
    box.style.height = was;
    setTall(wasTall);
    return height;
  };

  /**
   * The tallest the field may be: the composer's top meets the screen's bar (or,
   * with the keyboard up, the top of what is visible), and a list that shares the
   * screen with it gives up no more than its own height.
   */
  const tallest = (box: HTMLTextAreaElement) => {
    const wrap = opts.wrap();
    if (!wrap) return box.offsetHeight;
    const screen = wrap.closest(".screen");
    const { top, bottom } = wrap.getBoundingClientRect();
    const barBottom = screen?.querySelector(":scope > header")?.getBoundingClientRect().bottom ?? 0;
    const view = window.visualViewport;
    const viewTop = view?.offsetTop ?? 0;
    const viewBottom = viewTop + (view?.height ?? innerHeight);
    let room = top - Math.max(barBottom, viewTop) - ROOM_PX;
    // In the page's flow (a thread), only the list that fills the rest of the screen can make way.
    const fill = screen ? [...screen.children].find(child => !child.contains(wrap) && getComputedStyle(child).flexGrow !== "0") : undefined;
    if (fill instanceof HTMLElement && wrap.closest(".start-dock") === null) room = Math.min(room, fill.offsetHeight);
    // The thread's list can already be at zero after a resize, with the composer running past the screen's foot.
    const overflow = Math.max(0, bottom - Math.min(viewBottom, screen?.getBoundingClientRect().bottom ?? innerHeight));
    return Math.max(0, box.getBoundingClientRect().height + room - overflow);
  };

  const screenOf = () => opts.wrap()?.closest<HTMLElement>(".screen");
  const fitExpanded = (box: HTMLTextAreaElement) => {
    const screen = screenOf();
    const view = window.visualViewport;
    // An overlaid keyboard shrinks or pans only the visual viewport. Fit the screen to it
    // so the header and bottom controls both stay visible. Let the browser handle pinch zoom.
    screen?.style.setProperty("--composer-view-height", view?.scale === 1 ? `${view.height}px` : "");
    screen?.style.setProperty("--composer-view-top", view?.scale === 1 ? `${view.offsetTop}px` : "");
    // iOS keeps the home bar's inset while the keyboard covers that bar: the box then stood off the keyboard by it.
    const isKeyboardUp = view?.scale === 1 && document.documentElement.clientHeight - view.height > KEYBOARD_PX;
    if (isKeyboardUp) screen?.style.setProperty("--safe-bottom", "0px");
    else screen?.style.removeProperty("--safe-bottom");
    const to = tallest(box);
    box.style.height = `${to}px`;
    return to;
  };

  const settle = (box: HTMLTextAreaElement, from: number, to: number) => {
    if (reducesMotion() || Math.abs(from - to) < 1) return;
    box.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: SETTLE_MS, easing: SPRING });
  };

  const expand = (box: HTMLTextAreaElement) => {
    const from = box.offsetHeight;
    setExpanded(true);
    setTall(true);
    const to = fitExpanded(box);
    settle(box, from, to);
    box.focus({ preventScroll: true });
  };

  const collapse = () => {
    const box = opts.field();
    if (!isExpanded() || !box) return opts.refit();
    const from = box.offsetHeight;
    setExpanded(false);
    setTall(false);
    opts.refit();
    settle(box, from, box.offsetHeight);
  };

  createEffect(() => {
    if (!isExpanded() && !isGrowing()) return;
    setGrownBoxes(count => count + 1);
    onCleanup(() => setGrownBoxes(count => count - 1));
  });

  // While grown, it keeps to the screen as the keyboard comes and goes or the window turns.
  createEffect(() => {
    if (!isExpanded()) return;
    const screen = screenOf();
    let frame = 0;
    const fit = () => {
      frame = 0;
      const box = opts.field();
      if (!box || isGrowing()) return;
      box.getAnimations().forEach(running => running.cancel());
      fitExpanded(box);
    };
    const scheduleFit = () => {
      if (frame === 0) frame = requestAnimationFrame(fit);
    };
    const view = window.visualViewport;
    view?.addEventListener("resize", scheduleFit);
    view?.addEventListener("scroll", scheduleFit);
    addEventListener("resize", scheduleFit);
    onCleanup(() => {
      cancelAnimationFrame(frame);
      view?.removeEventListener("resize", scheduleFit);
      view?.removeEventListener("scroll", scheduleFit);
      removeEventListener("resize", scheduleFit);
      screen?.style.removeProperty("--composer-view-height");
      screen?.style.removeProperty("--composer-view-top");
      screen?.style.removeProperty("--safe-bottom");
    });
  });

  const onDown = (event: PointerEvent) => {
    // Kept off the button, the focus stays in the field, and so does the keyboard.
    event.preventDefault();
    const box = opts.field();
    if (!box || event.button !== 0) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    box.getAnimations().forEach(running => running.cancel());
    min = fitted(box);
    max = Math.max(min, tallest(box));
    drag.start(event.clientY, event.timeStamp, box.offsetHeight);
    setGrowing(true);
  };
  const onMove = (event: PointerEvent) => {
    const box = opts.field();
    if (!isGrowing() || !box) return;
    const height = drag.move(event.clientY, event.timeStamp, min, max);
    setTall(height > min + TALL_PX);
    box.style.height = `${height}px`;
  };
  const onUp = (event: PointerEvent) => {
    const box = opts.field();
    if (!isGrowing() || !box) return;
    setGrowing(false);
    const how = drag.end(event.timeStamp, min, max);
    const isGoingUp = how === "expand" || (how === "tap" && !isExpanded());
    if (isGoingUp) return expand(box);
    const from = box.offsetHeight;
    setExpanded(false);
    setTall(false);
    opts.refit();
    settle(box, from, box.offsetHeight);
  };
  const onCancel = () => {
    if (!isGrowing()) return;
    setGrowing(false);
    setTall(isExpanded());
    const box = opts.field();
    if (box && isExpanded()) fitExpanded(box);
    else opts.refit();
  };
  // The keyboard's Enter or Space on the grabber, which a pointer never sends.
  const onClick = (event: MouseEvent) => {
    const box = opts.field();
    if (event.detail !== 0 || !box) return;
    if (isExpanded()) collapse();
    else expand(box);
  };

  const Grip = () => (
    <Show when={!isDesktop()}>
      <button
        type="button"
        class="composer-grip"
        aria-label={isExpanded() ? t("composer.shrink") : t("composer.expand")}
        aria-expanded={isExpanded()}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onCancel}
        onClick={onClick}
      >
        <i aria-hidden="true" />
      </button>
    </Show>
  );

  return { isExpanded, isGrowing, isTall, collapse, Grip };
}

import { Show, createEffect, createSignal, onCleanup, type JSX } from "solid-js";
import { Portal } from "solid-js/web";

import { isDesktop } from "../app/desktop";
import { followKeyboard } from "../app/keyboard";
import { t } from "../i18n";
import { Icon } from "./Icon";
import { dialogFocus } from "./dialog-focus";
import { SheetDrag, type SheetRelease } from "./sheet-drag";
import "../styles/sheet.css";

/** The spring a released sheet settles with, and the glide it leaves with (tokens.css's --spring and --ease). */
const SPRING = "cubic-bezier(0.2, 0.9, 0.22, 1.12)";
const GLIDE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const SETTLE_MS = 320;
/** How fast a closing sheet leaves at the least, in px per ms: a slow drop still goes briskly. */
const LEAVE_SPEED = 1.6;
/** How much the backdrop lightens as a sheet is dragged its own height down. */
const BACKDROP_FADE = 0.8;
const SCROLLS = /(auto|scroll|overlay)/;

// All open sheets share one history entry, so the back gesture closes them and
// handing over from one sheet to another (session sheet to commands) never
// pops the new one's entry.
let openSheets = 0;
let ownsEntry = false;
const [sheetCount, setSheetCount] = createSignal(0);

/** A sheet is open: the page behind it takes no gesture meanwhile (pull to refresh reads it). */
export const isSheetOpen = () => sheetCount() > 0;

let returningTo: string | undefined;
const reopened = new WeakSet<PopStateEvent>();

function pushEntry() {
  history.pushState({ sheet: true }, "", location.href);
  ownsEntry = true;
}

function claimEntry() {
  openSheets += 1;
  setSheetCount(openSheets);
  if (!ownsEntry && returningTo !== location.href) pushEntry();
}

function releaseEntry() {
  openSheets -= 1;
  setSheetCount(openSheets);
  setTimeout(() => {
    if (openSheets > 0 || !ownsEntry) return;
    ownsEntry = false;
    if (!history.state?.sheet) return;
    // Back is asynchronous. A new sheet on this route waits for the old entry
    // to be removed, then takes its place without consuming the person's next Back.
    returningTo = location.href;
    addEventListener("popstate", event => {
      const sameRoute = location.href === returningTo;
      returningTo = undefined;
      if (sameRoute && openSheets > 0 && !ownsEntry && !event.state?.sheet) {
        reopened.add(event);
        pushEntry();
      }
    }, { once: true, capture: true });
    history.back();
  });
}

const reducesMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The nearest box from `from` up to the sheet that scrolls up and down and has more to show. */
function scrollerIn(from: EventTarget | null, sheet: HTMLElement): HTMLElement | undefined {
  for (let el = from instanceof Element ? from : null; el && el !== sheet; el = el.parentElement) {
    if (el instanceof HTMLElement && el.scrollHeight > el.clientHeight + 1 && SCROLLS.test(getComputedStyle(el).overflowY)) return el;
  }
  return undefined;
}

/** Whether `box` can still scroll the way a finger moving `dy` px (down positive) takes it. */
function canScroll(box: HTMLElement | undefined, dy: number): boolean {
  if (!box || dy === 0) return true;
  return dy > 0 ? box.scrollTop > 0 : box.scrollTop + box.clientHeight < box.scrollHeight - 1;
}

/**
 * A bottom sheet. It springs up over a dimmed backdrop and closes on the
 * backdrop, Escape, the phone's back gesture or a swipe down, as on iOS: the
 * grabber, the title and anything that does not scroll drag the sheet, which
 * follows the finger and closes past a distance or after a flick, else springs
 * back; on content that scrolls, a swipe down scrolls it to its top first. The
 * page behind never moves meanwhile. In the desktop layout it is a centred
 * dialog with a close button instead, whatever the pointer (a touch laptop
 * reports no hover).
 */
export function Sheet(props: { isOpen: boolean; label: string; onClose: () => void; isTall?: boolean; children: JSX.Element }) {
  const drag = new SheetDrag();
  let section: HTMLElement | undefined;
  let backdrop: HTMLDivElement | undefined;
  /** The sheet's height when the drag began, read once so a move never lays the page out. */
  let height = 0;
  /** Leaving after a swipe: touches wait for it to go. */
  let isLeaving = false;
  /** A drag just ended on the grabber: the click its release makes is not a tap to close. */
  let isAfterDrag = false;
  let isMouseDrag = false;

  const close = () => props.isOpen && props.onClose();

  createEffect(() => {
    if (!props.isOpen) return;
    isLeaving = false;
    claimEntry();
    const onPop = (event: PopStateEvent) => {
      if (reopened.has(event)) return;
      ownsEntry = false;
      close();
    };
    addEventListener("popstate", onPop);
    onCleanup(() => {
      removeEventListener("popstate", onPop);
      releaseEntry();
    });
  });

  const paint = () => {
    if (!section || !backdrop) return;
    section.style.translate = drag.offset ? `0 ${drag.offset}px` : "";
    const share = Math.min(1, Math.max(0, drag.offset) / (height || 1));
    backdrop.style.opacity = share ? String(1 - share * BACKDROP_FADE) : "";
  };

  /** Back where it rests, with a spring from where the finger left it. */
  const settle = () => {
    if (!section || !backdrop) return;
    const from = drag.offset;
    const fade = backdrop.style.opacity || "1";
    drag.offset = 0;
    paint();
    if (!from || reducesMotion()) return;
    section.animate([{ translate: `0 ${from}px` }, { translate: "0 0" }], { duration: SETTLE_MS, easing: SPRING });
    backdrop.animate([{ opacity: fade }, { opacity: 1 }], { duration: SETTLE_MS, easing: GLIDE });
  };

  /** Down and away at least as fast as the finger went, then closed once it is gone. */
  const leave = (speed: number) => {
    if (!section || !backdrop) return close();
    isLeaving = true;
    const from = drag.offset;
    const fade = backdrop.style.opacity || "1";
    section.style.translate = "0 100%";
    backdrop.style.opacity = "0";
    // A sheet its screen keeps open (it ignored the close) comes back rather than staying out of sight.
    const gone = () => {
      close();
      if (!props.isOpen) return;
      isLeaving = false;
      drag.offset = 0;
      paint();
    };
    if (reducesMotion()) return gone();
    const duration = Math.min(SETTLE_MS, Math.max(120, (height - from) / Math.max(speed, LEAVE_SPEED)));
    const going = section.animate([{ translate: `0 ${from}px` }, { translate: "0 100%" }], { duration, easing: GLIDE });
    backdrop.animate([{ opacity: fade }, { opacity: 0 }], { duration, easing: GLIDE });
    void going.finished.then(gone, gone);
  };

  const release = (how: SheetRelease, speed = 0) => {
    if (how === "none") return;
    isAfterDrag = true;
    if (how === "close") leave(speed);
    else settle();
  };

  /** Touch: the drag, and the hold that keeps the page behind still. Listeners not passive, so moves can be held. */
  const takeTouches = (sheet: HTMLElement) => {
    section = sheet;
    dialogFocus(sheet, close);
    let scroller: HTMLElement | undefined;
    let lastY = 0;
    const onStart = (event: TouchEvent) => {
      isAfterDrag = false;
      if (isDesktop() || isLeaving) return;
      const touch = event.touches[0];
      if (event.touches.length !== 1 || !touch) return release(drag.cancel());
      scroller = scrollerIn(event.target, sheet);
      const isOnHandle = event.target instanceof Element && event.target.closest(".sheet-handle") !== null;
      height = sheet.offsetHeight;
      lastY = touch.clientY;
      // Caught while it still springs back: the finger takes it from where it rests.
      [...sheet.getAnimations(), ...(backdrop?.getAnimations() ?? [])].forEach(running => running.cancel());
      drag.start(touch.clientX, touch.clientY, event.timeStamp, isOnHandle || !scroller ? "handle" : "content");
    };
    const onMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (isDesktop() || !touch) return;
      if (isLeaving) return event.cancelable && event.preventDefault();
      const dy = touch.clientY - lastY;
      lastY = touch.clientY;
      const atTop = !scroller || scroller.scrollTop <= 0;
      const how = drag.move(touch.clientX, touch.clientY, event.timeStamp, atTop, event.cancelable);
      if (how === "drag") paint();
      // The content scrolls on its own; where it has no more to scroll the move stops there, never reaching the page.
      const isHeld = how === "drag" || how === "hold" || (how === "scroll" && !canScroll(scroller, dy));
      if (isHeld && event.cancelable) event.preventDefault();
    };
    const onEnd = (event: TouchEvent) => {
      if (event.touches.length > 0) return;
      const speed = drag.speedDown(event.timeStamp);
      release(drag.end(event.timeStamp, height), speed);
    };
    const onCancel = () => release(drag.cancel());
    sheet.addEventListener("touchstart", onStart, { passive: true });
    sheet.addEventListener("touchmove", onMove, { passive: false });
    sheet.addEventListener("touchend", onEnd, { passive: true });
    sheet.addEventListener("touchcancel", onCancel, { passive: true });
    onCleanup(() => {
      sheet.removeEventListener("touchstart", onStart);
      sheet.removeEventListener("touchmove", onMove);
      sheet.removeEventListener("touchend", onEnd);
      sheet.removeEventListener("touchcancel", onCancel);
    });
  };

  /** The dimmed page behind: a finger on it never scrolls or bounces what is under it. */
  const holdBackdrop = (el: HTMLDivElement) => {
    backdrop = el;
    const hold = (event: TouchEvent) => event.cancelable && event.preventDefault();
    el.addEventListener("touchmove", hold, { passive: false });
    onCleanup(() => el.removeEventListener("touchmove", hold));
  };

  /** Over the keyboard, not under it: a sheet that got short as its search narrowed the list was gone from sight. */
  const standOnKeyboard = (layer: HTMLDivElement) => onCleanup(followKeyboard(({ inset, top }) => {
    layer.classList.toggle("is-typing", inset > 0);
    layer.style.setProperty("--keyboard", `${inset}px`);
    layer.style.setProperty("--keyboard-top", `${top}px`);
  }));

  // A mouse on a narrow window drags the grabber too; touch has its own listeners above.
  const onPointerDown = (event: PointerEvent) => {
    isAfterDrag = false;
    if (isDesktop() || event.pointerType === "touch" || isLeaving || !section) return;
    isMouseDrag = true;
    height = section.offsetHeight;
    drag.start(event.clientX, event.clientY, event.timeStamp, "handle");
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent) => {
    if (isMouseDrag && drag.move(event.clientX, event.clientY, event.timeStamp, true, true) === "drag") paint();
  };
  const onPointerUp = (event: PointerEvent) => {
    if (!isMouseDrag) return;
    isMouseDrag = false;
    const speed = drag.speedDown(event.timeStamp);
    release(drag.end(event.timeStamp, height), speed);
  };
  const onPointerCancel = () => {
    if (!isMouseDrag) return;
    isMouseDrag = false;
    release(drag.cancel());
  };
  const onHandleClick = (event: MouseEvent) => {
    // A keyboard press (no pointer, detail 0) always closes; the release of a drag never does.
    if (isAfterDrag && event.detail !== 0) return void (isAfterDrag = false);
    close();
  };

  return (
    <Show when={props.isOpen}>
      <Portal>
        <div class="sheet-layer" classList={{ "is-desk": isDesktop() }} ref={standOnKeyboard}>
          <div class="sheet-backdrop" ref={holdBackdrop} onClick={close} />
          <section
            ref={takeTouches}
            class="sheet"
            role="dialog"
            tabIndex={-1}
            aria-modal="true"
            aria-label={props.label}
            classList={{ tall: props.isTall === true }}
          >
            <button
              class="sheet-handle"
              aria-label={t("common.close")}
              onClick={onHandleClick}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerCancel}
            >
              <i aria-hidden="true" />
              <Icon name="x" size={16} class="sheet-x" />
            </button>
            <div class="sheet-body">{props.children}</div>
          </section>
        </div>
      </Portal>
    </Show>
  );
}

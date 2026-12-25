import { Show, createEffect, createSignal, onCleanup, onMount, type JSX } from "solid-js";

import { enterSends } from "../../app/enter-sends";
import { t } from "../../i18n";
import { enterSendsNow } from "../../model/enter-key";
import type { StartTarget } from "../../model/home";
import { Icon } from "../Icon";
import type { Attachments } from "../thread/attachments";
import { AttachInputs, AttachmentTrays } from "../thread/AttachmentTrays";
import { menuStep } from "../thread/composer-keys";
import { createComposerExpand } from "../thread/composer-expand";

/** Lines the field grows to before it scrolls. */
const MAX_HEIGHT = 120;

/**
 * The floating composer that starts a new session (Codex's "Ask Codex" pill):
 * "+" adds photos and files and picks the folder, the placeholder names it ("New
 * session in shop", the folder's name a button too), and the arrow starts it
 * with the text typed and what it carries. Pictures pasted into the field join
 * it as in a thread. Without `attachments`, "+" picks the folder.
 */
export function StartComposer(props: {
  target: StartTarget | undefined;
  text: string;
  onText: (text: string) => void;
  onSend: (prompt: string) => void;
  onPick: () => void;
  /** What the first message carries (ui/thread/attachments.tsx); the parent takes it on send. */
  attachments?: Attachments;
  isBusy?: boolean;
  autofocus?: boolean;
  /** On Home an empty composer opens the target's New session screen when activated. */
  onOpenDraft?: (target: StartTarget) => void;
  /** The model, effort and mode line, kept in the dock with the field so it never hides behind it. */
  footer?: JSX.Element;
  /** The screen's header names the folder and changes it: the field reads as a plain message box, with no folder to tap. */
  isFolderInHeader?: boolean;
  /** A grabber on the box's top edge grows it into a tall editor (the New session screen). */
  canExpand?: boolean;
}) {
  let box: HTMLTextAreaElement | undefined;
  let dock: HTMLDivElement | undefined;
  const fit = () => {
    // Grown into the tall editor, the field keeps its height whatever is typed.
    if (!box || expand.isExpanded() || expand.isGrowing()) return;
    // Measured at rest: a height still settling would read as the text's.
    box.getAnimations().forEach(running => running.cancel());
    box.style.height = "";
    box.style.height = `${Math.min(box.scrollHeight, MAX_HEIGHT)}px`;
  };
  // "New session in {project}": the words around the folder's name, in the phone's language.
  const around = () => t("home.startIn").split("{project}");
  const carries = () => (props.attachments?.photos().length ?? 0) > 0 || (props.attachments?.files().length ?? 0) > 0;
  const isPreparing = () => (props.attachments?.preparing() ?? 0) > 0;
  const draftTarget = () => props.onOpenDraft && !props.text && !props.attachments?.isHolding() && props.target;
  const canSend = () => (props.text.trim().length > 0 || carries()) && !isPreparing() && !props.isBusy;
  const expand = createComposerExpand({ field: () => box, wrap: () => dock, cap: () => MAX_HEIGHT, refit: () => fit() });
  const send = () => {
    if (!canSend()) return;
    // No folder yet: picking one comes first, and the text waits.
    if (!props.target) return props.onPick();
    props.onSend(props.text.trim());
    // Grown, the field settles back to one line once the text has gone.
    queueMicrotask(expand.collapse);
  };
  onMount(() => {
    if (props.autofocus) box?.focus();
  });

  // "+" opens photos, files and the folder, its items reached with the arrow keys; a press elsewhere or Escape closes it.
  const [isMenuOpen, setMenuOpen] = createSignal(false);
  let menuWrap: HTMLDivElement | undefined;
  let plus: HTMLButtonElement | undefined;
  let menu: HTMLDivElement | undefined;
  let photoPicker: HTMLInputElement | undefined;
  let filePicker: HTMLInputElement | undefined;
  const items = () => [...(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])];
  const focusItem = (key: string) => {
    const all = items();
    const next = menuStep(key, all.indexOf(document.activeElement as HTMLButtonElement), all.length);
    if (next === undefined) return false;
    all[next]?.focus();
    return true;
  };
  const closeMenu = () => {
    setMenuOpen(false);
    plus?.focus();
  };
  createEffect(() => {
    if (!isMenuOpen()) return;
    const outside = (e: Event) => !menuWrap?.contains(e.target as Node) && setMenuOpen(false);
    const escape = (e: KeyboardEvent) => e.key === "Escape" && closeMenu();
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    onCleanup(() => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    });
  });
  const openMenu = (key?: string) => {
    setMenuOpen(true);
    if (key) queueMicrotask(() => focusItem(key));
  };
  const fromMenu = (action: () => void) => {
    closeMenu();
    action();
  };

  const projectButton = (target: StartTarget) => (
    <button type="button" class="start-project" tabIndex={-1} onPointerDown={e => e.preventDefault()} onClick={props.onPick}>
      <span>{target.name}</span>
      <Icon name="caretDown" size={11} />
    </button>
  );

  return (
    <div class="start-dock" ref={dock}>
      {/* Once text hides the placeholder, the folder it starts in stays named above the field. */}
      <Show when={props.text || carries() ? props.target : undefined}>
        {target => (
          <button type="button" class="start-chip" onPointerDown={e => e.preventDefault()} onClick={props.onPick}>
            <Icon name="folderClosed" size={13} />
            <span>{target().name}</span>
            <Icon name="caretDown" size={10} />
          </button>
        )}
      </Show>
      <Show when={props.attachments}>{attachments => <div class="start-trays"><AttachmentTrays attachments={attachments()} /></div>}</Show>
      <form
        class="start-pill"
        classList={{ "is-expanded": expand.isExpanded(), "is-growing": expand.isGrowing(), "is-tall": expand.isTall() }}
        onSubmit={e => {
          e.preventDefault();
          send();
        }}
      >
        <Show when={props.canExpand}><expand.Grip /></Show>
        <Show when={props.attachments} fallback={
          <button type="button" class="start-plus" aria-label={t("home.startPick")} onClick={props.onPick}>
            <Icon name="plus" size={20} />
          </button>
        }>
          {attachments => (
            <div class="composer-more" ref={menuWrap}>
              <button
                ref={plus}
                type="button"
                class="start-plus"
                aria-label={t("home.startMore")}
                aria-haspopup="menu"
                aria-expanded={isMenuOpen()}
                onClick={e => (isMenuOpen() ? setMenuOpen(false) : openMenu(e.detail === 0 ? "Home" : undefined))}
                onKeyDown={e => {
                  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
                  e.preventDefault();
                  openMenu(e.key === "ArrowUp" ? "End" : "Home");
                }}
              >
                <Icon name="plus" size={20} />
              </button>
              <Show when={isMenuOpen()}>
                <div class="composer-menu" role="menu" ref={menu} onKeyDown={e => {
                  if (focusItem(e.key)) e.preventDefault();
                  else if (e.key === "Tab") setMenuOpen(false);
                }}>
                  <button type="button" role="menuitem" disabled={!attachments().canPhotos()} onClick={() => fromMenu(() => photoPicker?.click())}>
                    <Icon name="image" size={18} />
                    <span>
                      {t("composer.photo")}
                      <Show when={!attachments().canPhotos()}><small>{t("composer.photoOffline")}</small></Show>
                    </span>
                  </button>
                  <Show when={attachments().canFiles() !== undefined}>
                    <button type="button" role="menuitem" disabled={!attachments().canFiles()} onClick={() => fromMenu(() => filePicker?.click())}>
                      <Icon name="paperclip" size={18} />
                      <span>
                        {t("composer.file.pick")}
                        <small>{t(attachments().canFiles() ? "composer.file.where" : "composer.photoOffline")}</small>
                      </span>
                    </button>
                  </Show>
                  <button type="button" role="menuitem" onClick={() => fromMenu(props.onPick)}>
                    <Icon name="folderClosed" size={18} />
                    <span>{t("home.startPick")}</span>
                  </button>
                </div>
              </Show>
              <AttachInputs attachments={attachments()} photoPicker={el => (photoPicker = el)} filePicker={el => (filePicker = el)} />
            </div>
          )}
        </Show>
        <div class="start-field">
          <Show when={draftTarget()} fallback={
            <textarea
              ref={el => {
                box = el;
                queueMicrotask(fit);
              }}
              rows={1}
              value={props.text}
              disabled={props.isBusy}
              aria-label={props.target ? t("home.startIn", { project: props.target.name }) : t("home.startPick")}
              onInput={e => {
                props.onText(e.currentTarget.value);
                fit();
              }}
              onPaste={e => {
                const pasted = [...(e.clipboardData?.files ?? [])];
                if (!pasted.length || !props.attachments) return;
                e.preventDefault();
                props.attachments.attach(pasted);
              }}
              enterkeyhint={enterSends() ? "send" : "enter"}
              onKeyDown={e => {
                if (!enterSendsNow(e, enterSends())) return;
                e.preventDefault();
                send();
              }}
            />
          }>
            {target => <button type="button" class="start-open" aria-label={t("home.startIn", { project: target().name })}
              onClick={() => props.onOpenDraft?.(target())} />}
          </Show>
          <Show when={!props.text}>
            <span class="start-placeholder" aria-hidden="true">
              <Show when={!(props.isFolderInHeader && props.target)} fallback={<span class="start-words">{t("composer.placeholder")}</span>}>
              <Show when={props.target} fallback={<span class="start-words">{t("home.startPick")}</span>}>
                {target => (
                  <>
                    <span class="start-words">{around()[0]}</span>
                    {projectButton(target())}
                    <Show when={around()[1]}>{words => <span class="start-words">{words()}</span>}</Show>
                  </>
                )}
              </Show>
              </Show>
            </span>
          </Show>
        </div>
        <button class="start-send" aria-label={t("composer.send")} disabled={!canSend()}>
          <Icon name="arrowUp" size={18} />
        </button>
      </form>
      {props.footer}
    </div>
  );
}

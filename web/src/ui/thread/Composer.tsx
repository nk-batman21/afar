import { For, Show, batch, createEffect, createMemo, createSignal, createUniqueId, on, onCleanup, untrack, type JSX } from "solid-js";

import { isDesktop } from "../../app/desktop";
import { enterSends } from "../../app/enter-sends";
import { enterSendsNow } from "../../model/enter-key";
import { t } from "../../i18n";
import { discardPhoto } from "../../app/photos";
import type { PhotoDraft } from "../../model/photos";
import type { FileDraft } from "../../model/files";
import type { QueuedPrompt, SlashCommand } from "../../model/types";
import { recentPrompts, rememberPrompt } from "../../remote/recent-prompts";
import { Icon } from "../Icon";
import { WorkingMark } from "../Mark";
import { Sheet } from "../Sheet";
import { createAttachments } from "./attachments";
import { AttachInputs, AttachmentTrays } from "./AttachmentTrays";
import { createComposerExpand } from "./composer-expand";
import { heldPress, menuStep, slashKey } from "./composer-keys";
import { lastEditable } from "./queued";
import { hasDraft, openQueuedDraft, type ComposerDraft } from "./queued-draft";

export interface QueueEditor {
  available(): boolean;
  open(item: QueuedPrompt): void;
}

/** The field grows to about 40% of the window, then scrolls inside (thread.css keeps the same cap). */
const growLimit = () => Math.round(innerHeight * 0.4);
/** Whether the browser sizes a text field to its text (CSS field-sizing). */
const SIZES_ITSELF = typeof CSS !== "undefined" && CSS.supports?.("field-sizing", "content") === true;

/**
 * The message box (ux.md, "Composer"), a pill as Codex draws it: "+" for photos
 * and commands, the field (16 px text so iOS never zooms, grows with the text),
 * and one round button. Send always sends; while Claude works the message waits
 * as a queued bubble above. Its action can stop the current step to send it next.
 * With nothing typed the button stops the turn. The model and mode pill opens the session sheet.
 */
export function Composer(props: {
  draft: string;
  isWorking: boolean;
  queue: QueuedPrompt[];
  /** The queued message the computer last took back: an Edit's words come into the box only then. */
  removed?: QueuedPrompt;
  pill: string | undefined;
  /** Under the box: the desktop's status line (ui/desktop/StatusLine.tsx). */
  footer?: JSX.Element;
  onDraft: (text: string) => void;
  /** Resolves once the message and its files have gone; `progress` hears each file's bytes sent so far. */
  onSend: (text: string, photos: PhotoDraft[], files: FileDraft[], progress: (fileId: string, sent: number) => void) => void | Promise<void>;
  onCommands: () => void;
  onSession: () => void;
  /** Photos go only from the tab that holds the link: parts are not kept in storage for another tab to send. */
  canAttach: boolean;
  /** The session's computer saves any file with a message (`hasFiles`), and the link is up. */
  canAttachFiles?: boolean;
  /** Hands the thread the way in for files dropped on it (wide screens). */
  onAttachReady?: (attach: (files: File[]) => void) => void;
  /** Hands the thread the way Edit puts a queued message back in this box, for the bubbles at the thread's end. */
  onEditReady?: (edit: QueueEditor | undefined) => void;
  /** A turn is under way, working or waiting on a decision: one Stop can end. */
  isTurnRunning: boolean;
  /** Ends the turn under way. */
  onStop: () => void;
  /** Stop the current step to send a queued message next, or take it back for editing. */
  onQueued: (action: "now" | "remove", item: QueuedPrompt) => void;
  /** This session's Claude Code reads waiting messages when the turn ends, not after the step under way. */
  waitsForTurn?: boolean;
  /** The commands this computer lets the phone run, asked for the first time "/" is typed. */
  loadCommands: () => Promise<SlashCommand[]>;
  /** The person typed a character or added a photo or file (a session not running wakes on it). */
  onActivity?: () => void;
  /** Shown in the empty box while idle (the desktop's "Type / for commands"); its name stays the usual one. */
  hint?: string;
}) {
  const [isRecentOpen, setRecentOpen] = createSignal(false);
  // A Stop pressed waits for the turn to end, then is a send button again; one the
  // computer never acted on can be pressed again after a few seconds.
  const [isStopSent, setStopSent] = createSignal(false);
  const stopPress = heldPress(setStopSent);
  onCleanup(() => stopPress.release());
  createEffect(() => {
    if (!props.isTurnRunning) stopPress.release();
  });
  const stopTurn = () => {
    stopPress.press();
    props.onStop();
  };
  // "+" opens photos and commands, its items reached with the arrow keys; a tap anywhere
  // else closes it, and Escape too, giving focus back to "+".
  const [isMenuOpen, setMenuOpen] = createSignal(false);
  let menuWrap: HTMLDivElement | undefined;
  let plus: HTMLButtonElement | undefined;
  let menu: HTMLDivElement | undefined;
  const menuItems = () => [...(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])];
  const focusItem = (key: string) => {
    const items = menuItems();
    const next = menuStep(key, items.indexOf(document.activeElement as HTMLButtonElement), items.length);
    if (next === undefined) return false;
    items[next]?.focus();
    return true;
  };
  const closeMenu = () => {
    setMenuOpen(false);
    plus?.focus();
  };
  const closeOutside = (e: Event) => {
    if (!menuWrap?.contains(e.target as Node)) setMenuOpen(false);
  };
  const closeOnEscape = (e: KeyboardEvent) => e.key === "Escape" && closeMenu();
  createEffect(() => {
    if (!isMenuOpen()) return;
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    onCleanup(() => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    });
  });
  // Opened from the keyboard, the menu takes focus at its first item (its last with the up arrow).
  const openMenu = (key?: string) => {
    setMenuOpen(true);
    if (key) queueMicrotask(() => focusItem(key));
  };
  const onPlusKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    openMenu(e.key === "ArrowUp" ? "End" : "Home");
  };
  const onMenuKey = (e: KeyboardEvent) => {
    if (focusItem(e.key)) e.preventDefault();
    else if (e.key === "Tab") setMenuOpen(false);
  };
  const fromMenu = (action: () => void) => {
    closeMenu();
    action();
  };
  let box: HTMLTextAreaElement | undefined;
  let wrap: HTMLDivElement | undefined;

  // Typing "/" at the start offers the commands, as Claude Code's typeahead does.
  const typed = () => /^\/(\S*)$/.exec(props.draft)?.[1];
  const [commands, setCommands] = createSignal<SlashCommand[]>();
  // Asked the first time "/" is typed; an empty answer (computer away) is asked
  // again the next time the person starts a command.
  let asked = false;
  createEffect(() => {
    if (typed() === undefined) {
      if (!commands()?.length) asked = false;
      return;
    }
    if (asked) return;
    asked = true;
    props.loadCommands().then(setCommands, () => setCommands([]));
  });
  const listId = createUniqueId();
  const optionId = (index: number) => `${listId}-option-${index}`;
  const [activeOption, setActiveOption] = createSignal(0);
  const [dismissed, setDismissed] = createSignal(false);
  createEffect(on(typed, () => {
    setActiveOption(0);
    setDismissed(false);
  }));
  const suggestions = createMemo(() => {
    const query = typed()?.toLowerCase();
    const list = commands();
    if (query === undefined || !list || dismissed()) return [];
    const starts = list.filter(c => c.name.toLowerCase().startsWith(query));
    const inside = list.filter(c => !starts.includes(c) && c.name.toLowerCase().includes(query));
    return [...starts, ...inside].slice(0, 6);
  });
  const pick = (name: string) => {
    props.onDraft(`/${name} `);
    queueMicrotask(() => {
      box?.focus();
      fit();
    });
  };

  // Photos and files picked, pasted or dropped for the next message (attachments.tsx); while a file sends its chip shows how far.
  const attachments = createAttachments({ photos: () => props.canAttach, files: () => props.canAttachFiles });
  const { photos, setPhotos, preparing, setPhotoNote, files, setFiles, setFileNote, attach } = attachments;
  const [sending, setSending] = createSignal<Record<string, number>>({});
  let picker: HTMLInputElement | undefined;
  let filePicker: HTMLInputElement | undefined;
  props.onAttachReady?.(attach);
  const isSendingFiles = () => Object.keys(sending()).length > 0;
  createEffect(() => {
    if (photos().length > 0 || files().length > 0 || preparing() > 0) untrack(() => props.onActivity?.());
  });

  const hasText = () => props.draft.trim().length > 0;
  const sendLabel = () => t(props.isTurnRunning && !props.draft.trimStart().startsWith("/") ? "composer.placeholderWorking" : "composer.send");
  const canSend = () => (hasText() || photos().length > 0 || files().length > 0) && preparing() === 0 && !isSendingFiles();
  // With nothing to send while a turn runs, the round button stops it.
  const isStopShown = () => props.isTurnRunning && !hasText() && photos().length === 0 && files().length === 0 && preparing() === 0;
  const fit = () => {
    // Grown into the tall editor, the field keeps its height whatever is typed.
    if (!box || expand.isExpanded() || expand.isGrowing()) return;
    // Measured at rest: a height still settling would read as the text's.
    box.getAnimations().forEach(running => running.cancel());
    box.style.height = "";
    // A desktop window's field sizes itself (desktop.css): measuring it would lay out the whole thread on every key.
    if (isDesktop() && SIZES_ITSELF) return;
    box.style.height = `${Math.min(box.scrollHeight, growLimit())}px`;
  };
  const expand = createComposerExpand({ field: () => box, wrap: () => wrap, cap: growLimit, refit: () => fit() });
  const [parked, setParked] = createSignal<ComposerDraft>();
  const currentDraft = (): ComposerDraft => ({ text: props.draft, photos: photos(), files: files() });
  const showDraft = (draft: ComposerDraft) => {
    props.onDraft(draft.text);
    setPhotos(draft.photos);
    setFiles(draft.files);
    setPhotoNote(undefined);
    setFileNote(undefined);
    queueMicrotask(() => {
      fit();
      box?.focus();
    });
  };
  const switchDraft = () => {
    const next = parked();
    if (!next || preparing() || isSendingFiles()) return;
    const current = currentDraft();
    batch(() => {
      setParked(hasDraft(current) ? current : undefined);
      showDraft(next);
    });
  };
  onCleanup(() => parked()?.photos.forEach(discardPhoto));
  const send = () => {
    if (!canSend()) return;
    rememberPrompt(props.draft);
    const sent = files();
    // The chips stay, each with how far it went, until the message has gone.
    setSending(Object.fromEntries(sent.map(f => [f.id, 0])));
    const done = Promise.resolve(props.onSend(props.draft.trim(), photos(), sent, (id, bytes) => setSending(all => ({ ...all, [id]: bytes }))));
    props.onDraft("");
    setPhotos([]);
    setPhotoNote(undefined);
    setFileNote(undefined);
    if (!sent.length) switchDraft();
    void done.catch(() => undefined).finally(() => {
      if (!sent.length) return;
      batch(() => {
        setFiles(list => list.filter(f => !sent.includes(f)));
        setSending({});
        // Let new text typed during the upload stay under the person's fingers.
        if (!hasDraft(currentDraft())) switchDraft();
      });
    });
    // Grown, the field settles back to one line once the text has gone.
    queueMicrotask(expand.collapse);
  };
  // Edit takes a queued message back and, once the computer says it did, puts it in the box, its photos too; sending it
  // again queues it anew. One Claude Code had by then goes into the turn, and its words stay out of the box.
  const [editing, setEditing] = createSignal<string | QueuedPrompt>();
  const editor: QueueEditor = {
    available: () => !editing() && !parked() && !preparing() && !isSendingFiles(),
    open(item) {
      if (!editor.available()) return;
      setEditing(item.id);
      props.onQueued("remove", item);
    },
  };
  createEffect(on(() => props.removed, item => {
    if (item && item.id === editing()) setEditing(item);
  }, { defer: true }));
  createEffect(() => {
    const pending = editing();
    if (!pending) return;
    if (typeof pending === "string") {
      // Removal and its receipt are separate signals. Let both settle before treating a vanished row as taken.
      if (!props.queue.some(item => item.id === pending && !item.isTaken)) {
        queueMicrotask(() => { if (editing() === pending) setEditing(undefined); });
      }
    } else if (!preparing() && !isSendingFiles()) {
      untrack(() => {
        const next = openQueuedDraft(currentDraft(), pending);
        setParked(next.parked);
        showDraft(next.active);
        setEditing(undefined);
      });
    }
  });
  props.onEditReady?.(editor);
  onCleanup(() => props.onEditReady?.(undefined));

  return (
    <div class="composer-wrap" ref={wrap}>
      <div class="composer-chips">
        <Show when={parked()}>
          <button type="button" class="pill" onClick={switchDraft} disabled={!!preparing() || isSendingFiles()}>
            <Icon name="notePencil" size={13} />
            {t("composer.switchDraft")}
          </button>
        </Show>
        <Show when={props.pill}>
          <button type="button" class="pill" onClick={props.onSession} aria-label={t("thread.menu")}>
            <Icon name="brain" size={13} />
            <span>{props.pill}</span>
            <Icon name="caretDown" size={11} />
          </button>
        </Show>
      </div>
      <Show when={suggestions().length > 0}>
        <ul id={listId} class="slash-suggest" role="listbox" aria-label={t("slash.title")}>
          <For each={suggestions()}>
            {(command, i) => (
              <li id={optionId(i())} role="option" aria-selected={i() === activeOption()}>
                <button type="button" tabIndex={-1} onPointerDown={e => e.preventDefault()} onClick={() => pick(command.name)}>
                  <span>
                    <b>{command.name}</b>
                    <small>{command.description}</small>
                  </span>
                  <Show when={command.source !== "built-in"}>
                    <span class="slash-source">{t(`slash.source.${command.source}`)}</span>
                  </Show>
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <AttachmentTrays attachments={attachments} sending={sending()} />
      <form
        class="composer"
        classList={{ "is-expanded": expand.isExpanded(), "is-growing": expand.isGrowing(), "is-tall": expand.isTall() }}
        onSubmit={e => {
          e.preventDefault();
          send();
        }}
      >
        <expand.Grip />
        <div class="composer-more" ref={menuWrap}>
          <button
            ref={plus}
            type="button"
            class="composer-plus"
            aria-label={t("composer.more")}
            aria-haspopup="menu"
            aria-expanded={isMenuOpen()}
            onClick={e => (isMenuOpen() ? setMenuOpen(false) : openMenu(e.detail === 0 ? "Home" : undefined))}
            onKeyDown={onPlusKey}
          >
            <Icon name="plus" size={20} />
          </button>
          <Show when={isMenuOpen()}>
            <div class="composer-menu" role="menu" ref={menu} onKeyDown={onMenuKey}>
              <button type="button" role="menuitem" disabled={!props.canAttach} onClick={() => fromMenu(() => picker?.click())}>
                <Icon name="image" size={18} />
                <span>
                  {t("composer.photo")}
                  <Show when={!props.canAttach}>
                    <small>{t("composer.photoOffline")}</small>
                  </Show>
                </span>
              </button>
              <Show when={props.canAttachFiles !== undefined}>
                <button type="button" role="menuitem" disabled={!props.canAttachFiles} onClick={() => fromMenu(() => filePicker?.click())}>
                  <Icon name="paperclip" size={18} />
                  <span>
                    {t("composer.file.pick")}
                    <small>{t(props.canAttachFiles ? "composer.file.where" : "composer.photoOffline")}</small>
                  </span>
                </button>
              </Show>
              <button type="button" role="menuitem" onClick={() => fromMenu(props.onCommands)}>
                <Icon name="terminal" size={18} />
                <span>{t("composer.commands")}</span>
              </button>
              <Show when={recentPrompts().length > 0}>
                <button type="button" role="menuitem" onClick={() => fromMenu(() => setRecentOpen(true))}>
                  <Icon name="clockCounterClockwise" size={18} />
                  <span>{t("composer.recent")}</span>
                </button>
              </Show>
            </div>
          </Show>
        </div>
        <AttachInputs attachments={attachments} photoPicker={el => (picker = el)} filePicker={el => (filePicker = el)} />
        <textarea
          ref={el => {
            box = el;
            queueMicrotask(fit);
          }}
          rows={1}
          value={props.draft}
          placeholder={props.isWorking ? t("composer.placeholderWorking") : props.hint ?? t("composer.placeholder")}
          aria-label={t("composer.placeholder")}
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-controls={suggestions().length ? listId : undefined}
          aria-activedescendant={suggestions().length ? optionId(activeOption()) : undefined}
          onInput={e => {
            props.onDraft(e.currentTarget.value);
            if (e.currentTarget.value.trim()) props.onActivity?.();
            fit();
          }}
          onPaste={e => {
            const pasted = [...(e.clipboardData?.files ?? [])];
            if (!pasted.length) return;
            e.preventDefault();
            attach(pasted);
          }}
          enterkeyhint={enterSends() ? "send" : "enter"}
          onKeyDown={e => {
            const completion = slashKey(e, activeOption(), suggestions().length);
            if (completion !== undefined) {
              e.preventDefault();
              e.stopPropagation();
              if (completion === "accept") pick(suggestions()[activeOption()]!.name);
              else if (completion === "dismiss") setDismissed(true);
              else {
                setActiveOption(completion);
                document.getElementById(optionId(completion))?.scrollIntoView({ block: "nearest" });
              }
              return;
            }
            if (enterSendsNow(e, enterSends())) {
              e.preventDefault();
              send();
              return;
            }
            // Up in an empty box edits the newest queued message, as desktop chat apps do.
            const last = e.key === "ArrowUp" && editor.available() && !hasDraft(currentDraft()) ? lastEditable(props.queue) : undefined;
            if (last) {
              e.preventDefault();
              editor.open(last);
            }
          }}
        />
        <Show
          when={isStopShown()}
          fallback={
            <button class="send" aria-label={sendLabel()} title={sendLabel()} disabled={!canSend()}>
              <Icon name="arrowUp" size={18} />
            </button>
          }
        >
          <button type="button" class="send is-stop" aria-label={t("composer.stop")} title={t("composer.stop")} disabled={isStopSent()} onClick={stopTurn}>
            <Show when={isStopSent()} fallback={<Icon name="stopFill" size={14} />}>
              <WorkingMark size={14} />
            </Show>
          </button>
        </Show>
      </form>
      {props.footer}
      <Sheet isOpen={isRecentOpen()} label={t("composer.recent")} onClose={() => setRecentOpen(false)}>
        <header class="sheet-title">
          <b>{t("composer.recent")}</b>
        </header>
        <p class="sheet-note">{t("composer.recentHint")}</p>
        <div role="list">
          <For each={recentPrompts()}>
            {prompt => (
              <button
                class="sheet-row recent-row"
                role="listitem"
                onClick={() => {
                  props.onDraft(prompt);
                  setRecentOpen(false);
                  queueMicrotask(() => {
                    fit();
                    box?.focus();
                  });
                }}
              >
                <span class="set-icon"><Icon name="clockCounterClockwise" size={17} /></span>
                <span class="recent-text">{prompt}</span>
              </button>
            )}
          </For>
        </div>
      </Sheet>
    </div>
  );
}

import { For, Match, Show, Switch, createSignal, onCleanup, onMount } from "solid-js";

import { t } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { canLock, isLockOn, turnLockOn } from "../app/lock";
import { enableNotifications } from "../app/notifications";
import { platform } from "../app/platform";
import { isPlainHttp } from "../model/plain-http";
import { failureLine, type LockFailure } from "../model/passkey";
import { afterPairing, chosenLabel, confirmLink, dropKeptTicket, pair, type PairFailure, type PairingLink, type PhonePairState } from "../remote/pairing";
import { lockLineVars } from "../ui/LockSettings";
import { WorkingMark } from "../ui/Mark";
import { PinSheet } from "../ui/PinSheet";
import { PairHeader } from "../ui/PairHeader";
import { PrivateTabNote } from "../ui/PrivateTabNote";
import { ScanView } from "../ui/ScanView";
import { Icon } from "../ui/Icon";
import type { IconName } from "../ui/icons";
import "../styles/pair.css";

const FAILURES: Record<PairFailure, { icon: IconName; title: MessageKey; hint: MessageKey }> = {
  expired: { icon: "timer", title: "pair.expired", hint: "pair.expiredHint" },
  cancelled: { icon: "xCircle", title: "pair.cancelled", hint: "pair.cancelledHint" },
  unreachable: { icon: "wifiSlash", title: "pair.unreachable", hint: "pair.unreachableHint" },
  "key-mismatch": { icon: "warningCircle", title: "pair.keyMismatch", hint: "pair.keyMismatchHint" },
  used: { icon: "link", title: "pair.used", hint: "pair.usedHint" },
};


/** Pairing on the phone: the code to type on the computer (for a link, the computer to confirm instead), then "Connected". */
export function Pair(props: { link: PairingLink | "expired" }) {
  const [state, setState] = createSignal<PhonePairState>(
    props.link === "expired"
      ? { step: "failed", reason: "expired" }
      : { step: "connecting", computer: props.link.computer },
  );
  const [now, setNow] = createSignal(Date.now());
  const abort = new AbortController();
  /**
   * What "Connected" asks next: the app lock first, the default path wherever the
   * phone has a screen lock (WebAuthn needs the tap), then notifications.
   */
  const [ask, setAsk] = createSignal<"lock" | "notify">();
  const [lockFailed, setLockFailed] = createSignal<LockFailure>();
  const [isPinOpen, setPinOpen] = createSignal(false);
  const [isScanning, setScanning] = createSignal(false);
  const [isBusy, setBusy] = createSignal(false);

  const enterHome = () => location.replace(afterPairing(state(), location.search));
  const onState = (next: PhonePairState) => {
    setState(next);
    if (next.step !== "connecting") dropKeptTicket();
    if (next.step === "paired") void canLock().then(can => (can && !isLockOn() ? setAsk("lock") : askNotify()));
  };
  const [name, setName] = createSignal("");
  // Plain http has no notifications (model/plain-http.ts): nothing to ask, home at once.
  const askNotify = () => (isPlainHttp() ? enterHome() : setAsk("notify"));
  const start = () => {
    if (props.link === "expired") return;
    if (props.link.byLink) void confirmLink(props.link, next => {
      if (next.step === "confirm") setName(next.label);
      onState(next);
    });
    else void pair(props.link, onState, abort.signal);
  };
  const confirmPairing = () => {
    if (props.link !== "expired") void pair(props.link, onState, abort.signal, chosenLabel(name()));
  };

  onMount(() => {
    onCleanup(whenVisible(start));
    const tick = setInterval(() => setNow(Date.now()), 1000);
    onCleanup(() => clearInterval(tick));
  });
  onCleanup(() => abort.abort());

  const turnOnNotifications = async () => {
    await enableNotifications();
    enterHome();
  };
  const turnOnLock = async () => {
    setBusy(true);
    const current = state();
    const result = await turnLockOn(current.step === "paired" ? current.computer : "");
    setBusy(false);
    setLockFailed(result.ok ? undefined : result.failure);
    if (result.ok) askNotify();
  };

  return (
    <div class="screen pair">
      <PairHeader />

      {/* One card on a wide screen (pair.css); on a phone it adds no box of its own. */}
      <div class="pair-card">
        {/* Pairing here is forgotten when a private tab closes: said before it is done. */}
        <PrivateTabNote text="private.pairing" />
        <main class="pair-main" aria-live="polite">
          <Switch>
            <Match when={state().step === "confirm" && (state() as Extract<PhonePairState, { step: "confirm" }>)}>
              {s => (
                <div class="pair-stage">
                  <h1 class="pair-title">{t("pair.linkTitle")}</h1>
                  <div class="pair-computer">
                    <Icon name="laptop" size={16} />
                    <b>{s().computer}</b>
                  </div>
                  <p class="pair-key">
                    <Icon name="shieldCheck" size={14} />
                    {t("pair.key", { fp: s().fingerprint })}
                  </p>
                  <p class="pair-hint">{t("pair.linkRelay", { relay: s().relay })}</p>
                  <label class="pair-name">
                    <span>{t("pair.linkName")}</span>
                    <input class="np-input" type="text" maxLength={40} autocomplete="off" value={name()}
                      onInput={e => setName(e.currentTarget.value)} />
                  </label>
                  <p class="pair-hint">{t("pair.linkHint", { computer: s().computer })}</p>
                </div>
              )}
            </Match>

            <Match when={state().step === "connecting" && (state() as Extract<PhonePairState, { step: "connecting" }>)}>
              {s => (
                <div class="pair-stage">
                  {/* The status sits under the digits, where the code's own status will be. */}
                  <div class="pair-code is-loading" aria-hidden="true">
                    <For each={[0, 1, 2, 3, 4, 5]}>{() => <span class="digit skel" />}</For>
                  </div>
                  <div class="pair-status">
                    <WorkingMark />
                    {t("pair.connecting", { computer: s().computer })}
                  </div>
                </div>
              )}
            </Match>

            <Match when={state().step === "code" && (state() as Extract<PhonePairState, { step: "code" }>)}>
              {s => (
                <div class="pair-stage">
                  <p class="pair-eyebrow">{t("pair.typeOn")}</p>
                  <div class="pair-computer">
                    <Icon name="laptop" size={16} />
                    <b>{s().computer}</b>
                  </div>
                  <div class="pair-code" role="img" aria-label={s().code.split("").join(" ")}>
                    <For each={s().code.split("")}>
                      {(digit, i) => (
                        <span class="digit" classList={{ gap: i() === 3 }} style={{ "--i": i() }}>
                          {digit}
                        </span>
                      )}
                    </For>
                  </div>
                  <p class="pair-key">
                    <Icon name="shieldCheck" size={14} />
                    {t("pair.key", { fp: s().fingerprint })}
                  </p>
                  <div class="pair-status">
                    <WorkingMark />
                    <span>{t("pair.waiting")}</span>
                    <span class="muted tabular">· {countdown(s().expiresAt, now())}</span>
                  </div>
                </div>
              )}
            </Match>

            <Match when={state().step === "paired" && (state() as Extract<PhonePairState, { step: "paired" }>)}>
              {s => (
                <div class="pair-stage">
                  <span class="pair-done">
                    <Icon name="checkCircleFill" size={56} />
                  </span>
                  <h1 class="pair-title">{t("pair.paired", { computer: s().computer })}</h1>
                  <p class="pair-hint">{t("pair.pairedHint", { computer: s().computer })}</p>
                </div>
              )}
            </Match>

            <Match when={state().step === "failed" && (state() as Extract<PhonePairState, { step: "failed" }>)}>
              {s => (
                <div class="pair-stage">
                  <span class="pair-fail">
                    <Icon name={FAILURES[s().reason].icon} size={40} />
                  </span>
                  <h1 class="pair-title">{t(FAILURES[s().reason].title)}</h1>
                  <p class="pair-hint">{t(FAILURES[s().reason].hint)}</p>
                </div>
              )}
            </Match>
          </Switch>
        </main>

        <Show when={state().step === "confirm"}>
          <footer class="pair-actions">
            <button class="cta" type="button" onClick={confirmPairing}>
              <Icon name="laptop" size={18} />
              {t("pair.linkConfirm")}
            </button>
          </footer>
        </Show>
        <Show when={state().step === "failed"}>
          <footer class="pair-actions">
            <button class="cta" type="button" onClick={() => setScanning(true)}>
              <Icon name="scan" size={18} />
              {t("welcome.scan")}
            </button>
          </footer>
        </Show>
        <Show when={state().step === "paired" && ask() === "lock"}>
          <footer class="pair-actions">
            <p class="pair-why" classList={{ "is-missed": lockFailed() !== undefined }} role="status">
              {lockFailed() ? t(failureLine(lockFailed()!, platform), lockLineVars()) : t("pair.lockWhy")}
            </p>
            <button class="cta" disabled={isBusy()} onClick={() => void turnOnLock()}>
              <Icon name="lock" size={18} />
              {t("pair.lock")}
            </button>
            {/* A passkey app or browser refused it: a PIN always works. */}
            <Show when={lockFailed()}>
              <button class="ghost" disabled={isBusy()} onClick={() => setPinOpen(true)}>
                <Icon name="key" size={16} />
                {t("settings.lockPin")}
              </button>
            </Show>
            <button class="ghost" disabled={isBusy()} onClick={askNotify}>
              {t("pair.later")}
            </button>
          </footer>
        </Show>
        <Show when={state().step === "paired" && ask() === "notify"}>
          <footer class="pair-actions">
            <p class="pair-why">{t("pair.notifyWhy")}</p>
            <button class="cta" onClick={() => void turnOnNotifications()}>
              <Icon name="bell" size={18} />
              {t("pair.notify")}
            </button>
            <button class="ghost" onClick={enterHome}>
              {t("pair.later")}
            </button>
          </footer>
        </Show>
      </div>
      <Show when={isScanning()}>
        <ScanView onClose={() => setScanning(false)} />
      </Show>
      <PinSheet isOpen={isPinOpen()} onClose={() => setPinOpen(false)} onDone={() => { setPinOpen(false); askNotify(); }} />
    </div>
  );
}

/**
 * Runs `work` once the page is in view, and returns the stop. A page the browser
 * loads ahead or as a link's preview must not say hello: the ticket works once,
 * and the page the person then opens would find it used.
 */
function whenVisible(work: () => void): () => void {
  const look = () => {
    if (document.visibilityState !== "visible") return;
    stop();
    work();
  };
  const stop = () => document.removeEventListener("visibilitychange", look);
  document.addEventListener("visibilitychange", look);
  look();
  return stop;
}

function countdown(expiresAt: number, now: number): string {
  const left = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}

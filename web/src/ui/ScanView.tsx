import { Show, createSignal, onCleanup, onMount } from "solid-js";
import { Portal } from "solid-js/web";

import { BlackFrameWatch, REOPEN_WAIT_MS, SAMPLE_EVERY_MS, isBlackSample, type WatchStep } from "../app/camera-watch";
import { isComputer } from "../app/computer";
import { canPairHere, openPairing, readPairingLink, type PairingAddress } from "../app/pairing-link";
import { qrDecoder } from "../app/qr-decoder";
import {
  HAVE_CURRENT_DATA,
  attachStream,
  blackCameraWayOut,
  createCameraVideo,
  frameSampler,
  openCamera,
  playCamera,
  type BlackCameraWayOut,
  type CameraProblem,
} from "../app/scan";
import { t } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { isInstalledApp } from "../remote/persist";
import { Icon } from "./Icon";
import { dialogFocus } from "./dialog-focus";
import { PairElsewhere } from "./PairElsewhere";
import { PairLinkForm } from "./PairLinkForm";
import "../styles/scan.css";

type ScanState = "starting" | "paused" | "scanning" | "wrong" | "found" | "elsewhere" | CameraProblem;

/** A frame every this many ms: quick to catch a code, easy on the battery. */
const READ_EVERY_MS = 100;
/** How long "not an Afar code" stays up after the camera last saw one. */
const WRONG_SHOWN_MS = 2_400;
/** What a camera that stays black says, by the way out that pairs this same app (app/scan.ts). */
const STUCK_TEXT: Record<BlackCameraWayOut, MessageKey> = {
  "camera-app": "scan.stuckCameraApp",
  "paste-from-camera": "scan.stuckCopyLink",
  paste: "scan.stuckPaste",
};

const PROBLEM_TEXT: Record<CameraProblem, MessageKey> = { denied: "scan.denied", missing: "scan.missing", insecure: "scan.insecure" };

const stopTracks = (stream: MediaStream | undefined) => stream?.getTracks().forEach(track => track.stop());

/**
 * The camera, full screen, reading the computer's pairing QR. Any computer's
 * pairing link reloads the page with it, so pairing runs here, in this
 * browser's own storage, beside the computers already paired; one whose relay
 * does not let this app in yet offers its own address instead. Any other code
 * is named as not Afar's and ignored.
 * A camera that stays black is opened again once, then the person is shown
 * another way to pair.
 */
export function ScanView(props: { onClose: () => void }) {
  const [state, setState] = createSignal<ScanState>("starting");
  const [isStuck, setStuck] = createSignal(false);
  const [found, setFound] = createSignal<PairingAddress>();
  const video = createCameraVideo();
  const wayOut = blackCameraWayOut({ userAgent: navigator.userAgent, isInstalled: isInstalledApp() });
  const watch = new BlackFrameWatch();
  let stream: MediaStream | undefined;
  let timer: number | undefined;
  let isDone = false;
  let isClosed = false;
  /** When the camera was let go to be opened again; undefined while it plays. */
  let restartedAt: number | undefined;

  const stop = () => {
    isDone = true;
    window.clearTimeout(timer);
    stopTracks(stream);
  };
  const close = () => {
    isClosed = true;
    stop();
    props.onClose();
  };
  const isPlaying = () => state() === "scanning" || state() === "wrong";

  /** A computer's code was read: the camera has done its part. */
  const take = async (link: PairingAddress) => {
    stop();
    setStuck(false);
    setFound(link);
    setState("found");
    const isHere = await canPairHere(link);
    if (isClosed) return;
    if (isHere) openPairing(link.fragment);
    else setState("elsewhere");
  };

  /** Plays a newly opened camera; false when the scanner closed meanwhile. */
  const show = async (opened: MediaStream): Promise<boolean> => {
    stream = opened;
    attachStream(video, opened);
    const isStarted = await playCamera(video);
    if (isDone) return false;
    if (!isStarted) setState("paused");
    else if (!isPlaying()) setState("scanning");
    return true;
  };

  /** Black frames from a live camera: let it go and open it again, as closing and opening the scanner would. */
  const restart = async () => {
    restartedAt = Date.now();
    stopTracks(stream);
    const opened = await openCamera();
    if (isDone) return void (typeof opened !== "string" && stopTracks(opened));
    if (typeof opened === "string") act(watch.giveUp());
    else await show(opened);
    restartedAt = undefined;
  };
  const act = (step: WatchStep) => {
    if (step === "restart") void restart();
    else if (step === "stuck" || step === "clear") setStuck(step === "stuck");
  };
  const sample = frameSampler();
  const watchFrame = (at: number) => {
    const track = stream?.getVideoTracks()[0];
    const isBlack = isBlackSample({
      luma: sample(video),
      isTrackMuted: track?.muted === true,
      isTrackEnded: track?.readyState === "ended",
    });
    act(watch.see(at, isBlack));
  };

  onMount(async () => {
    const opened = await openCamera();
    if (typeof opened === "string") return void setState(opened);
    if (isDone) return void stopTracks(opened);
    const [isShown, decode] = await Promise.all([show(opened), qrDecoder()]);
    if (!isShown || isDone) return;
    // A camera slower than the wait still takes the tap button away once its frames arrive.
    video.addEventListener("playing", () => {
      if (!isDone && state() === "paused") setState("scanning");
    });
    let wrongUntil = 0;
    let sampledAt = 0;
    const read = async () => {
      const now = Date.now();
      if (restartedAt !== undefined && now - restartedAt > REOPEN_WAIT_MS) act(watch.giveUp());
      const isReady = restartedAt === undefined && video.readyState >= HAVE_CURRENT_DATA;
      // Only a camera that plays in view is judged: a paused one waits for the tap, a hidden page is muted by iOS.
      if (isReady && isPlaying() && document.visibilityState === "visible" && now - sampledAt >= SAMPLE_EVERY_MS) {
        sampledAt = now;
        watchFrame(now);
      }
      const text = isReady ? await decode(video) : undefined;
      if (isDone) return;
      const link = text ? readPairingLink(text) : undefined;
      if (link) return void take(link);
      if (text) {
        wrongUntil = Date.now() + WRONG_SHOWN_MS;
        setState("wrong");
      } else if (state() === "wrong" && Date.now() > wrongUntil) {
        setState("scanning");
      }
      timer = window.setTimeout(() => void read(), READ_EVERY_MS);
    };
    void read();
  });
  onCleanup(() => {
    isClosed = true;
    stop();
  });

  const problem = () => {
    const now = state();
    return now === "denied" || now === "missing" || now === "insecure" ? now : undefined;
  };
  /** A tap is a gesture iOS accepts for playing, where starting on its own was refused. */
  const resume = () => {
    void video.play().then(() => {
      if (!isDone && state() === "paused") setState("scanning");
    }, () => {});
  };

  return (
    <Portal>
      <div class="scan" classList={{ "has-problem": problem() !== undefined || state() === "elsewhere" }} role="dialog" aria-modal="true" aria-labelledby="scan-title"
        tabIndex={-1} ref={el => dialogFocus(el, close)}>
        {/* Only siblings of the video fade or mask: iOS has left a camera black under such layers. */}
        <div class="scan-backdrop" aria-hidden="true" />
        {video}
        <div class="scan-shade" classList={{ "is-on": state() !== "starting" }} aria-hidden="true" />
        <div class="scan-frame" classList={{ "is-wrong": state() === "wrong", "is-found": state() === "found", "is-on": state() !== "starting" }} aria-hidden="true" />
        <Show when={!isStuck()}>
          <p class="scan-hint" aria-live="polite">
            {/* A computer's camera is not "this phone". */}
            {state() === "found" ? t("pair.connecting", { computer: found()!.computer })
              : state() === "wrong" ? t("scan.wrong") : t(isComputer() ? "scan.hintCamera" : "scan.hint")}
          </p>
        </Show>
        <Show when={state() === "paused"}>
          <button class="scan-start" type="button" onClick={resume}>
            <Icon name="camera" size={22} />
            {t("scan.start")}
          </button>
        </Show>
        <Show when={isStuck() && !problem()}>
          <div class="scan-help" role="status">
            <p>{t(STUCK_TEXT[wayOut])}</p>
            <Show when={wayOut === "camera-app"} fallback={<PairLinkForm goLabel={t("scan.linkGo")} />}>
              <button class="scan-help-close" type="button" onClick={close}>{t("scan.cancel")}</button>
            </Show>
          </div>
        </Show>
        <Show when={problem()}>
          {why => (
            <div class="scan-problem">
              <span class="scan-problem-icon"><Icon name="cameraSlash" size={26} /></span>
              <p>{t(PROBLEM_TEXT[why()])}</p>
              {/* Whatever keeps the camera out (plain http, no camera, access refused), the link pastes here and pairs this device. */}
              <PairLinkForm goLabel={t("scan.linkGo")} />
              <button class="cta" type="button" onClick={close}>
                <Icon name="caretLeft" size={17} />
                {t("scan.back")}
              </button>
            </div>
          )}
        </Show>
        <Show when={state() === "elsewhere" && found()}>
          {link => (
            <div class="scan-problem">
              <span class="scan-problem-icon"><Icon name="laptop" size={26} /></span>
              <PairElsewhere link={link()} />
              <button class="ghost" type="button" onClick={close}>{t("scan.back")}</button>
            </div>
          )}
        </Show>
        {/* Over the camera and over a problem alike: what this is, and the way out. */}
        <header class="scan-bar">
          <button class="scan-close" type="button" aria-label={t("scan.cancel")} onClick={close}>
            <Icon name="x" size={20} />
          </button>
          <h2 id="scan-title" class="scan-title">{t("scan.title")}</h2>
        </header>
      </div>
    </Portal>
  );
}

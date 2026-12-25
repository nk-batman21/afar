// The camera that reads the pairing QR inside the app. On iPhone the system code scanner
// opens links in a throwaway browser view whose storage is not Safari's or the
// Home Screen app's, so keys made there are lost when the person moves on.
// Scanning from the app keeps the keys where the person will use them.

import { meanLuma } from "./camera-watch";

/** Why the camera did not start, as the scan view words it; `insecure`: a page on plain http, where browsers give no camera. */
export type CameraProblem = "denied" | "missing" | "insecure";

/**
 * The back camera at 1080p where it has it: without a size iOS picks 640x480,
 * and the pairing code is dense, so it needs the pixels from across a desk
 * (qr-decoder.ts). `ideal` only, so any camera still opens.
 */
const CAMERA: MediaTrackConstraints = { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } };

/** The back camera, or why there is none to use. */
export async function openCamera(isSecure = globalThis.isSecureContext ?? true): Promise<MediaStream | CameraProblem> {
  if (!isSecure) return "insecure";
  if (!navigator.mediaDevices?.getUserMedia) return "missing";
  try {
    return await navigator.mediaDevices.getUserMedia({ video: CAMERA, audio: false });
  } catch (error) {
    const name = (error as { name?: string }).name;
    return name === "NotAllowedError" || name === "SecurityError" ? "denied" : "missing";
  }
}

/** `HTMLMediaElement.HAVE_CURRENT_DATA`, spelled out so this module also loads outside a browser. */
export const HAVE_CURRENT_DATA = 2;
/** How long the camera may take to show its first frame before the person is asked to tap. */
const FIRST_FRAME_MS = 1_500;

/**
 * Plays the camera in the page. iOS can refuse to play on its own (Low Power
 * Mode, or the tap that opened the scanner expired while the camera
 * permission was asked), which leaves the view black with the camera on, so
 * this resolves whether frames are actually coming.
 */
export function playCamera(video: HTMLVideoElement, waitMs = FIRST_FRAME_MS): Promise<boolean> {
  // play() may reject, or never settle until frames flow, so it races a timer.
  return new Promise(resolve => {
    let isSettled = false;
    const done = (isPlaying: boolean) => {
      if (isSettled) return;
      isSettled = true;
      clearTimeout(timer);
      video.removeEventListener("loadeddata", onData);
      resolve(isPlaying);
    };
    const onData = () => done(true);
    const timer = setTimeout(() => done(video.readyState >= HAVE_CURRENT_DATA), waitMs);
    video.addEventListener("loadeddata", onData);
    video.play().then(
      () => { if (video.readyState >= HAVE_CURRENT_DATA) done(true); },
      () => done(false),
    );
  });
}

/**
 * The camera's video element, with every flag set before it is in the page:
 * iOS reads `playsinline` and `muted` when playback starts, and an element
 * cloned from a template does not always carry them as properties.
 */
export function createCameraVideo(doc: Document = document): HTMLVideoElement {
  const video = doc.createElement("video");
  video.className = "scan-video";
  for (const name of ["playsinline", "muted", "autoplay"]) video.setAttribute(name, "");
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.autoplay = true;
  return video;
}

/** Shows `stream` in `video`, from a clean slate: a stale source left in place can keep the old, black picture. */
export function attachStream(video: HTMLVideoElement, stream: MediaStream): void {
  video.srcObject = null;
  video.srcObject = stream;
}

/** Frames are sampled this small: enough to tell black from a picture, and cheap once a second. */
const SAMPLE_SIZE = 24;

/** Reads how bright the camera's current frame is (mean luma, 0 to 255); undefined while it has no size. */
export function frameSampler(doc: Document = document): (video: HTMLVideoElement) => number | undefined {
  const canvas = doc.createElement("canvas");
  canvas.width = canvas.height = SAMPLE_SIZE;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  return video => {
    if (!context || !video.videoWidth || !video.videoHeight) return undefined;
    try {
      context.drawImage(video, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
      return meanLuma(context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data);
    } catch {
      return undefined;
    }
  };
}

/**
 * Where to send a person whose camera stays black. On an iPhone in Safari, the
 * Camera app opens the pairing link in Safari, the same storage as this tab.
 * A Home Screen app keeps storage of its own that no link opens into, so
 * there, and anywhere else, the link is pasted in instead.
 */
export type BlackCameraWayOut = "camera-app" | "paste-from-camera" | "paste";

type Platform = { userAgent: string; isInstalled: boolean };

export function blackCameraWayOut({ userAgent, isInstalled }: Platform): BlackCameraWayOut {
  if (!/iPhone|iPod/.test(userAgent)) return "paste";
  if (isInstalled) return "paste-from-camera";
  // Chrome, Firefox, Edge and the rest on iPhone: the Camera app opens the default browser, maybe not this one.
  return /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|GSA\//.test(userAgent) ? "paste" : "camera-app";
}

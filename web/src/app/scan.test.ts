import { describe, expect, it } from "vitest";

import { attachStream, blackCameraWayOut, createCameraVideo, openCamera } from "./scan";

const IPHONE_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const IPHONE_CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1";
const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

describe("blackCameraWayOut", () => {
  it("sends Safari on iPhone to the Camera app, which opens the link in Safari", () => {
    expect(blackCameraWayOut({ userAgent: IPHONE_SAFARI, isInstalled: false })).toBe("camera-app");
  });

  it("has the Home Screen app paste the link, since the Camera app opens Safari and not the app", () => {
    expect(blackCameraWayOut({ userAgent: IPHONE_SAFARI, isInstalled: true })).toBe("paste-from-camera");
  });

  it("has other browsers paste the link: the Camera app may open another one", () => {
    expect(blackCameraWayOut({ userAgent: IPHONE_CHROME, isInstalled: false })).toBe("paste");
    expect(blackCameraWayOut({ userAgent: ANDROID_CHROME, isInstalled: false })).toBe("paste");
    expect(blackCameraWayOut({ userAgent: ANDROID_CHROME, isInstalled: true })).toBe("paste");
  });
});

/** Just enough of a video element to see what is set on it, and in which order. */
function fakeVideo() {
  const events: string[] = [];
  const attributes = new Set<string>();
  const video = {
    attributes,
    setAttribute: (name: string) => void attributes.add(name),
    set srcObject(value: unknown) { events.push(value === null ? "cleared" : "stream"); },
  } as unknown as HTMLVideoElement & { attributes: Set<string> };
  return { video, events };
}

describe("createCameraVideo", () => {
  it("sets every flag iOS needs before the element is in the page", () => {
    const { video } = fakeVideo();
    const doc = { createElement: () => video } as unknown as Document;
    const made = createCameraVideo(doc) as typeof video;
    expect([...made.attributes].sort()).toEqual(["autoplay", "muted", "playsinline"]);
    expect([made.muted, made.defaultMuted, made.playsInline, made.autoplay]).toEqual([true, true, true, true]);
    expect(made.className).toBe("scan-video");
  });
});

describe("attachStream", () => {
  it("clears the old source before showing the new stream", () => {
    const { video, events } = fakeVideo();
    attachStream(video, {} as MediaStream);
    expect(events).toEqual(["cleared", "stream"]);
  });
});

describe("openCamera", () => {
  it("asks for no camera on plain http, where the browser has none to give", async () => {
    expect(await openCamera(false)).toBe("insecure");
  });
});

// Finds a QR code in the camera's picture. The pairing code is dense (65 modules
// a side) and sits inside the scanner's frame, so that part of the picture is
// read at the camera's own resolution. Shrinking the whole picture first left
// under two pixels a module, too few to read unless the code filled the frame.

/** Reads one frame of the camera: the QR's text, or undefined when none is in view. */
export type Decode = (video: HTMLVideoElement) => Promise<string | undefined>;

type NativeDetector = { detect(source: CanvasImageSource): Promise<{ rawValue: string }[]> };
type NativeDetectorClass = {
  new (options: { formats: string[] }): NativeDetector;
  getSupportedFormats?: () => Promise<string[]>;
};

type Size = { width: number; height: number };
export type Area = Size & { x: number; y: number };

/** The scanner's frame, as scan.css sizes it (`--size`), and the room around it a code may spill into. */
const FRAME = { ofWidth: 0.68, most: 280, slack: 1.4 };
/** The part in the frame is read at most this wide, the whole picture at most this long: slow phones keep up. */
const AIM_READ = 900;
const WHOLE_READ = 960;
/** Every third look takes the whole picture, for a code held outside the frame. */
const WHOLE_EVERY = 3;

/** The square of the camera's picture behind the scanner's frame; `shown` is the video's box on screen, which it covers. */
export function aimArea(picture: Size, shown: Size): Area {
  const whole = { x: 0, y: 0, ...picture };
  if (!shown.width || !shown.height) return whole;
  const shownPerPixel = Math.max(shown.width / picture.width, shown.height / picture.height);
  const frame = Math.min(shown.width * FRAME.ofWidth, FRAME.most) * FRAME.slack;
  const side = Math.min(Math.round(frame / shownPerPixel), picture.width, picture.height);
  return { x: Math.round((picture.width - side) / 2), y: Math.round((picture.height - side) / 2), width: side, height: side };
}

/** The browser's own QR reader where it has one (Chrome on Android), else jsQR, fetched only now. */
export async function qrDecoder(): Promise<Decode> {
  const Native = (globalThis as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector;
  const formats = Native ? await Native.getSupportedFormats?.().catch(() => []) : [];
  if (Native && formats?.includes("qr_code")) {
    const detector = new Native({ formats: ["qr_code"] });
    return async video => (await detector.detect(video).catch(() => []))[0]?.rawValue;
  }
  const { default: jsQR } = await import("jsqr");
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  let looks = 0;
  return async video => {
    const picture = { width: video.videoWidth, height: video.videoHeight };
    if (!context || !picture.width || !picture.height) return undefined;
    const isWhole = ++looks % WHOLE_EVERY === 0;
    const area = isWhole ? { x: 0, y: 0, ...picture } : aimArea(picture, { width: video.clientWidth, height: video.clientHeight });
    const scale = Math.min(1, (isWhole ? WHOLE_READ : AIM_READ) / Math.max(area.width, area.height));
    const width = Math.round(area.width * scale);
    const height = Math.round(area.height * scale);
    canvas.width = width;
    canvas.height = height;
    context.drawImage(video, area.x, area.y, area.width, area.height, 0, 0, width, height);
    // Afar draws its codes dark on white, so the picture is not tried inverted too.
    return jsQR(context.getImageData(0, 0, width, height).data, width, height, { inversionAttempts: "dontInvert" })?.data;
  };
}

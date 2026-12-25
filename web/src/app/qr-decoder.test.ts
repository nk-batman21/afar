import { describe, expect, it } from "vitest";

import { aimArea } from "./qr-decoder";

describe("aimArea", () => {
  it("takes the square behind the scanner's frame, at the camera's own size", () => {
    // A 390 x 844 phone shows a 1080 x 1920 picture 844 / 1920 to a pixel; its frame is 265 wide, with room around it.
    const area = aimArea({ width: 1080, height: 1920 }, { width: 390, height: 844 });
    expect(area.width).toBe(area.height);
    expect(area.width).toBeCloseTo((390 * 0.68 * 1.4 * 1920) / 844, -1);
    expect(area.x * 2 + area.width).toBeCloseTo(1080, -1);
    expect(area.y * 2 + area.height).toBeCloseTo(1920, -1);
  });

  it("never leaves the picture, and takes all of it while the video has no box", () => {
    expect(aimArea({ width: 480, height: 640 }, { width: 300, height: 300 }).width).toBeLessThanOrEqual(480);
    expect(aimArea({ width: 480, height: 640 }, { width: 0, height: 0 })).toEqual({ x: 0, y: 0, width: 480, height: 640 });
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";

import type { PairedComputer } from "./device-store";
import { canReach, checkMove, dropMove, keepMove, moved, MOVE_RETRY_MS, MoveRetry, pendingMove } from "./relay-move";

const paired = { room: "a".repeat(32), relay: "https://old.example", deviceId: "phone", deviceToken: "old", computer: "DEV" } as PairedComputer;
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

afterEach(() => vi.unstubAllGlobals());

describe("following a relay move", () => {
  it("switches only to a relay that answers as Afar and knows the new token", async () => {
    const calls: { url: string; headers?: HeadersInit }[] = [];
    let poll = 200;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      calls.push({ url, headers: init?.headers });
      return url.endsWith("/v1/info") ? answer(200, { afar: 1, version: "0.1.0", origins: [] }) : answer(poll, { messages: [], notices: [] });
    });
    expect(await checkMove(paired, "https://new.example", "fresh")).toBe(true);
    expect(calls.map(c => c.url)).toEqual(["https://new.example/v1/info", `https://new.example/v1/rooms/${paired.room}/poll?wait=0`]);
    expect(calls[1]!.headers).toEqual({ "x-afar-id": "phone", authorization: "Bearer fresh" });
    // Behind a proxy under a path, as the computer writes it: no trailing slash.
    expect(await checkMove(paired, "https://proxy.example/afar", "fresh")).toBe(true);
    expect(await checkMove(paired, "https://proxy.example/afar/", "fresh")).toBe(false);
    expect(await checkMove(paired, "http://new.example", "fresh")).toBe(false);
    poll = 401;
    expect(await checkMove(paired, "https://new.example", "fresh")).toBe(false);
    vi.stubGlobal("fetch", async () => answer(200, { hello: true }));
    expect(await checkMove(paired, "https://new.example", "fresh")).toBe(false);
    vi.stubGlobal("fetch", async () => { throw new TypeError("offline"); });
    expect(await checkMove(paired, "https://new.example", "fresh")).toBe(false);
  });

  it("moves to a computer's own relay that keeps its info from an app at another address", async () => {
    let poll: unknown = { messages: [] };
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.endsWith("/v1/info")) throw new TypeError("Failed to fetch");
      return answer(200, poll);
    });
    expect(await checkMove(paired, "https://new.example", "fresh")).toBe(true);
    poll = { hello: true };
    expect(await checkMove(paired, "https://new.example", "fresh")).toBe(false);
  });

  it("moves to plain http on a private network only from the app that relay serves (docs/private-network.md)", () => {
    // From the hosted https app: mixed content, never.
    expect(canReach("http://10.0.0.5:8080", "https://afar-app.example")).toBe(false);
    // From the app a plain-http relay serves: its own address only, the app's policy keeps other http addresses out.
    expect(canReach("http://10.0.0.5:8080", "http://10.0.0.5:8080")).toBe(true);
    expect(canReach("http://10.0.0.6:8080", "http://10.0.0.5:8080")).toBe(false);
    expect(canReach("https://relay.example.com", "http://10.0.0.5:8080")).toBe(true);
    // A public http host is never taken, even as the page's own address.
    expect(canReach("http://relay.example.com", "http://relay.example.com")).toBe(false);
    // An odd spelling of a private address is refused as written.
    expect(canReach("http://010.0.0.5:8080", "http://8.0.0.5:8080")).toBe(false);
  });

  it("keeps the keys, room and device, and changes the relay and token", () => {
    expect(moved(paired, "https://new.example", "fresh")).toEqual({ ...paired, relay: "https://new.example", deviceToken: "fresh" });
  });

  it("keeps a move until it is done, for the week the computer's message lasts", () => {
    localStorage.clear();
    keepMove("room", "https://new.example", "fresh", 1_000);
    expect(pendingMove("room", 2_000)).toEqual({ relay: "https://new.example", deviceToken: "fresh", at: 1_000 });
    expect(pendingMove("room", 1_000 + 7 * 86_400_000)).toBeUndefined();
    expect(pendingMove("other", 2_000)).toBeUndefined();
    dropMove("room");
    expect(pendingMove("room", 2_000)).toBeUndefined();
  });
});

describe("trying a move again while the old relay is up", () => {
  it("waits longer after each failed try, then every five minutes for as long as the move is kept", () => {
    vi.useFakeTimers();
    try {
      let tries = 0;
      const retry = new MoveRetry(() => { tries++; retry.failed(); });
      retry.failed();
      let elapsed = 0;
      for (const [i, wait] of [...MOVE_RETRY_MS, 300_000, 300_000].entries()) {
        vi.advanceTimersByTime(wait - 1);
        expect(tries).toBe(i);
        vi.advanceTimersByTime(1);
        elapsed += wait;
        expect(tries).toBe(i + 1);
      }
      // No window of its own: still trying after a quarter of an hour.
      expect(elapsed > 15 * 60_000).toBe(true);
      // The old relay went down: nothing more until its next ready, which starts again from the shortest wait.
      retry.stop();
      vi.advanceTimersByTime(3_600_000);
      expect(tries).toBe(MOVE_RETRY_MS.length + 2);
      retry.failed();
      vi.advanceTimersByTime(MOVE_RETRY_MS[0]!);
      expect(tries).toBe(MOVE_RETRY_MS.length + 3);
      retry.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { b64urlEncode } from "@afar/protocol";

import { dropKeptTicket, hasPairingTicket, takePairingLink, watchPairingLinks } from "./pairing";

const ORIGIN = "https://app.example";

/** A pairing link's fragment, as the computer's QR carries it. */
function ticketFragment(expiresAt = Date.now() + 60_000): string {
  return `#${new URLSearchParams({
    v: "1",
    relay: "https://relay.example",
    room: "room-1",
    ticketId: b64urlEncode(new Uint8Array(16).fill(1)),
    secret: b64urlEncode(new Uint8Array(32).fill(2)),
    fp: "ABCD 1234 EF56",
    expiresAt: String(expiresAt),
  })}&mk=machine-key&cn=Laptop`;
}

/** The page's address, history and tab storage as start-up sees them. */
function openAt(hash: string, tab = new Map<string, string>()) {
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => tab.get(key) ?? null,
    setItem: (key: string, value: string) => void tab.set(key, value),
    removeItem: (key: string) => void tab.delete(key),
  });
  const replaceState = vi.fn((_state: unknown, _title: string, url: string) => {
    location.hash = new URL(url, ORIGIN).hash;
  });
  vi.stubGlobal("location", { origin: ORIGIN, pathname: "/", hash });
  vi.stubGlobal("history", { replaceState });
  return replaceState;
}

describe("takePairingLink, at start-up", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads a pairing link opened from the Camera app and wipes the ticket from the address", () => {
    const replaceState = openAt(ticketFragment());
    const link = takePairingLink();
    expect(link).toMatchObject({ computer: "Laptop", machinePublicKey: "machine-key", ticket: { room: "room-1" } });
    expect(replaceState).toHaveBeenCalledWith(null, "", "/");
    expect(location.hash).toBe("");
  });

  it("says expired for a ticket past its time, so the pair screen shows that rather than Welcome", () => {
    openAt(ticketFragment(Date.now() - 1));
    expect(takePairingLink()).toBe("expired");
  });

  it("still pairs when the page has to load again before pairing started, and not after", () => {
    const tab = new Map<string, string>();
    openAt(ticketFragment(), tab);
    takePairingLink();
    openAt("", tab);
    expect(takePairingLink()).toMatchObject({ computer: "Laptop", ticket: { room: "room-1" } });
    dropKeptTicket();
    expect(takePairingLink()).toBeUndefined();
  });

  it("forgets a kept ticket past its time instead of showing it expired on every load", () => {
    const tab = new Map([["afar.pairing", ticketFragment(Date.now() - 1)]]);
    openAt("", tab);
    expect(takePairingLink()).toBeUndefined();
    expect(tab.size).toBe(0);
  });

  it("leaves an address without a ticket alone", () => {
    const replaceState = openAt("#mk=machine-key");
    expect(takePairingLink()).toBeUndefined();
    expect(replaceState).not.toHaveBeenCalled();
  });
});

describe("watchPairingLinks", () => {
  /** A window whose fragment changes without a load, as a link onto the open page does. */
  function fakeWindow() {
    const listeners: (() => void)[] = [];
    const win = {
      location: { hash: "", reload: vi.fn() },
      addEventListener: (_type: "hashchange", listener: () => void) => void listeners.push(listener),
      navigateTo(hash: string) {
        win.location.hash = hash;
        listeners.forEach(listener => listener());
      },
    };
    return win;
  }

  it("loads the page again when a pairing link lands on the page already open", () => {
    const win = fakeWindow();
    watchPairingLinks(win);
    win.navigateTo(ticketFragment());
    expect(win.location.reload).toHaveBeenCalledTimes(1);
  });

  it("ignores other fragment changes", () => {
    const win = fakeWindow();
    watchPairingLinks(win);
    win.navigateTo("#top");
    win.navigateTo("");
    expect(win.location.reload).not.toHaveBeenCalled();
  });

  it("knows a ticket fragment", () => {
    expect(hasPairingTicket(ticketFragment())).toBe(true);
    expect(hasPairingTicket("#ticketId=abc")).toBe(true);
    expect(hasPairingTicket("#mk=key")).toBe(false);
    expect(hasPairingTicket("")).toBe(false);
  });
});

describe("a pairing link for a browser (docs/server.md)", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A link to a real machine key, as the computer makes it; `by=link` unless `byLink` is false. */
  async function serverLink(byLink = true, otherKey = false) {
    const { exportPublicKey, fingerprint, generateKeyPair } = await import("@afar/protocol");
    const machine = await exportPublicKey((await generateKeyPair()).publicKey);
    const other = await exportPublicKey((await generateKeyPair()).publicKey);
    const fp = await fingerprint(machine);
    const fragment = `#${new URLSearchParams({
      v: "1", relay: "https://relay.example", room: "room-1",
      ticketId: b64urlEncode(new Uint8Array(16).fill(1)), secret: b64urlEncode(new Uint8Array(32).fill(2)),
      fp, expiresAt: String(Date.now() + 600_000),
    })}&${new URLSearchParams({ mk: otherKey ? other : machine, cn: "BA-SERVER-1", ...(byLink && { by: "link" }) })}`;
    openAt(fragment);
    const link = takePairingLink();
    if (!link || link === "expired") throw new Error("no link");
    return { link, fp };
  }

  it("is told apart from a QR by its by=link", async () => {
    expect((await serverLink()).link.byLink).toBe(true);
    expect((await serverLink(false)).link.byLink).toBe(false);
  });

  it("shows the server, its key and relay and a name for this browser before anything is sent", async () => {
    const { confirmLink } = await import("./pairing");
    const fetch = vi.fn();
    const { link, fp } = await serverLink();
    vi.stubGlobal("fetch", fetch);
    const states: unknown[] = [];
    await confirmLink(link, state => states.push(state));
    expect(states).toEqual([{ step: "confirm", computer: "BA-SERVER-1", fingerprint: fp, relay: "relay.example", label: expect.any(String) }]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refuses a link whose key is not the server's it names, before any hello", async () => {
    const { confirmLink } = await import("./pairing");
    const fetch = vi.fn();
    const { link } = await serverLink(true, true);
    vi.stubGlobal("fetch", fetch);
    const states: unknown[] = [];
    await confirmLink(link, state => states.push(state));
    expect(states).toEqual([{ step: "failed", reason: "key-mismatch" }]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("says hello under the chosen name and shows no code, as the server lets a link in without one", async () => {
    const { openWithTicket } = await import("@afar/protocol");
    const { pair } = await import("./pairing");
    const { link } = await serverLink();
    const sent: { url: string; body?: string }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { body?: string }) => {
      sent.push({ url, ...(init?.body !== undefined && { body: init.body }) });
      // The hello is taken; the reply says the ticket was used by someone else.
      return url.endsWith("/hello") ? new Response("{}", { status: 201 }) : new Response("{}", { status: 404 });
    }));
    const states: { step: string }[] = [];
    await pair(link, state => states.push(state), new AbortController().signal, "Work laptop");
    expect(states.map(s => s.step)).toEqual(["connecting", "failed"]);
    const hello = await openWithTicket(link.ticket, (JSON.parse(sent[0]!.body!) as { sealed: string }).sealed);
    expect(hello).toMatchObject({ kind: "hello", label: "Work laptop" });
  });

  describe("opened after another browser used it", () => {
    afterEach(() => vi.useRealTimers());

    /** Where pairing ends when the relay refuses the hello with `status` and `body`, at the link's expiry when `isLate`. */
    async function refusedHello(status: number, body: string, { byLink = true, isLate = false } = {}) {
      const { pair } = await import("./pairing");
      const { link } = await serverLink(byLink);
      if (isLate) {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(link.ticket.expiresAt);
      }
      vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status })));
      const states: unknown[] = [];
      await pair(link, state => states.push(state), new AbortController().signal);
      return states.at(-1);
    }
    const used = JSON.stringify({ error: "ticket-used" });
    const notFound = JSON.stringify({ error: "not-found" });

    it("says used while the first browser still waits for its welcome", async () => {
      expect(await refusedHello(409, used)).toEqual({ step: "failed", reason: "used" });
    });

    it("says used once the first browser took its welcome, before the link's time is up", async () => {
      expect(await refusedHello(404, notFound)).toEqual({ step: "failed", reason: "used" });
    });

    it("still says expired at or after the link's time", async () => {
      expect(await refusedHello(404, notFound, { isLate: true })).toEqual({ step: "failed", reason: "expired" });
    });

    it("reads only the relay's ticket-used as used: another 409 or a body that is not JSON is not", async () => {
      expect(await refusedHello(409, JSON.stringify({ error: "ticket-state" }))).toEqual({ step: "failed", reason: "cancelled" });
      expect(await refusedHello(409, "ticket-used")).toEqual({ step: "failed", reason: "cancelled" });
      expect(await refusedHello(409, "null")).toEqual({ step: "failed", reason: "cancelled" });
    });

    it("leaves a QR's reading as it was", async () => {
      expect(await refusedHello(409, used, { byLink: false })).toEqual({ step: "failed", reason: "cancelled" });
      expect(await refusedHello(404, notFound, { byLink: false })).toEqual({ step: "failed", reason: "expired" });
    });
  });

  it("cleans the typed name as the server does, and falls back to this device's own name", async () => {
    const { chosenLabel } = await import("./pairing");
    expect(chosenLabel("  QA laptop\u0007 ")).toBe("QA laptop");
    expect(Array.from(chosenLabel("x".repeat(60))).length).toBe(40);
    expect(chosenLabel("   ").length).toBeGreaterThan(0);
  });
});

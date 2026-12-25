import { b64urlEncode } from "@afar/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";

import { canPairHere, readPairingLink } from "./pairing-link";

const HERE = "https://app.example";
const THERE = "https://desk.tailnet.ts.net";
const TICKET = b64urlEncode(new Uint8Array(16).fill(1));

/** A computer's pairing link as its QR carries it: the app at `origin`, the ticket at `relay`. */
function linkAt(origin: string, { relay = origin, expiresAt = Date.now() + 60_000 } = {}): string {
  return `${origin}/#${new URLSearchParams({
    v: "1", relay, room: "room-1", ticketId: TICKET, secret: b64urlEncode(new Uint8Array(32).fill(2)),
    fp: "ABCD 1234 EF56", expiresAt: String(expiresAt), mk: "machine-key", cn: "Desk",
  })}`;
}

describe("readPairingLink", () => {
  it("reads a computer's link whatever address its QR opens the app at", () => {
    for (const origin of [HERE, THERE]) {
      const href = linkAt(origin);
      expect(readPairingLink(`  ${href}\n`)).toMatchObject({
        href, origin, host: new URL(origin).host, fragment: new URL(href).hash, relay: origin, ticketId: TICKET, computer: "Desk",
      });
    }
  });

  it("reads one past its time too, so the pair screen can say it expired", () => {
    expect(readPairingLink(linkAt(THERE, { expiresAt: 1 }))?.computer).toBe("Desk");
  });

  it("refuses links with no whole ticket, plain http off a private network, and text that is no link", () => {
    for (const text of [`${HERE}/settings`, `${HERE}/#mk=key`, `${HERE}/#ticketId=${TICKET}`, linkAt("http://desk.example"),
      "WIFI:S:home;T:WPA;P:secret;;", ""]) {
      expect(readPairingLink(text), text).toBeUndefined();
    }
  });
});

describe("canPairHere", () => {
  afterEach(() => vi.unstubAllGlobals());
  const link = (origin: string) => readPairingLink(linkAt(origin))!;

  it("pairs with this address's own computer without asking", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(await canPairHere(link(HERE), HERE)).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("asks another computer's relay on the route pairing uses, and takes any answer it lets this app read", async () => {
    const fetch = vi.fn(async (_url: string) => new Response("{}", { status: 404 }));
    vi.stubGlobal("fetch", fetch);
    expect(await canPairHere(link(THERE), HERE)).toBe(true);
    expect(fetch.mock.calls[0]![0]).toBe(`${THERE}/v1/tickets/${TICKET}/reply?wait=0`);
  });

  it("does not pair here when that relay refuses this address, or a plain-http one is out of an https page's reach", async () => {
    const fetch = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    vi.stubGlobal("fetch", fetch);
    expect(await canPairHere(link(THERE), HERE)).toBe(false);
    expect(await canPairHere(link("http://10.0.0.5:8787"), HERE)).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

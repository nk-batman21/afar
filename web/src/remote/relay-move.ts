import { isRelayAddress } from "@afar/protocol";

import { noteAppHome } from "./app-home";
import type { PairedComputer } from "./device-store";

// The phone's half of a relay move (plugin/src/own-relay/move.ts): the
// computer registered this phone on another relay under the same room and
// device id, and sent the address and a new token end-to-end encrypted. The
// phone switches only once that relay answers as Afar, lets this app in, and
// knows the new token. Until then the move is kept and tried again each time
// the link comes up, and while the old relay is up, after a growing wait
// (MoveRetry): a relay set up a moment ago can take minutes to answer while
// its address and certificate spread. The computer keeps reading the old
// relay for this phone until it hears it on the new one
// (plugin/src/own-relay/move.ts), so nothing is lost meanwhile.

type Move = { relay: string; deviceToken: string; at: number };

/** The relay keeps the move message a week; a move older than that is over. */
const MOVE_KEEP_MS = 7 * 86_400_000;
const moveKey = (room: string) => `afar:relay-move:${room}`;

/**
 * Whether this page can reach `relay` at all: https from anywhere; plain http
 * on a private network (docs/private-network.md) only from the app that relay
 * serves itself. An https page may not fetch http (mixed content), and the
 * app's policy (connect-src 'self' https: wss:) keeps a plain-http page off
 * every other plain-http address.
 */
export function canReach(relay: string, origin = globalThis.location?.origin ?? ""): boolean {
  if (!/^https?:\/\/[^\s/?#@]+(?:\/[^\s?#]*[^\s?#/])?$/.test(relay)) return false;
  if (relay.startsWith("https://")) return true;
  return isRelayAddress(relay) && new URL(relay).origin === origin;
}

export async function checkMove(paired: PairedComputer, relay: string, deviceToken: string, signal?: AbortSignal): Promise<boolean> {
  try {
    if (!canReach(relay)) return false;
    const said = await relayInfo(relay, signal);
    if (said && said.afar !== 1) return false;
    const poll = await fetch(`${relay}/v1/rooms/${paired.room}/poll?wait=0`, {
      headers: { "x-afar-id": paired.deviceId, authorization: `Bearer ${deviceToken}` },
      ...(signal && { signal }),
    });
    if (!poll.ok) return false;
    // A relay that kept its info to itself is known by its poll's answer.
    if (!said) return Array.isArray(((await poll.json()) as { messages?: unknown }).messages);
    noteAppHome(paired.room, relay, typeof said.app === "object" && said.app !== null);
    return true;
  } catch {
    return false;
  }
}

/**
 * What the relay says of itself; undefined when it refuses this page's address,
 * as a computer's own relay does for an app that came from another computer's:
 * only its room routes answer there.
 */
async function relayInfo(relay: string, signal?: AbortSignal): Promise<{ afar?: unknown; app?: unknown } | undefined> {
  try {
    const info = await fetch(`${relay}/v1/info`, signal ? { signal } : undefined);
    return info.ok ? ((await info.json()) as { afar?: unknown; app?: unknown }) : {};
  } catch {
    return undefined;
  }
}

/** The pairing as it is after the move: the same keys and room, the new relay and token. */
export function moved(paired: PairedComputer, relay: string, deviceToken: string): PairedComputer {
  return { ...paired, relay, deviceToken };
}

/** Keeps a move until it is done, before its message is acknowledged. */
export function keepMove(room: string, relay: string, deviceToken: string, now = Date.now()): void {
  localStorage.setItem(moveKey(room), JSON.stringify({ relay, deviceToken, at: now } satisfies Move));
}

/** A move not done yet, within the week the computer's message lasts. */
export function pendingMove(room: string, now = Date.now()): Move | undefined {
  try {
    const move = JSON.parse(localStorage.getItem(moveKey(room)) ?? "null") as Move | null;
    return move && typeof move.relay === "string" && typeof move.deviceToken === "string" && now - move.at < MOVE_KEEP_MS ? move : undefined;
  } catch {
    return undefined;
  }
}

export function dropMove(room: string): void {
  localStorage.removeItem(moveKey(room));
}

/** The waits between tries of a move the new relay did not take yet, then every five minutes for as long as it is kept. */
export const MOVE_RETRY_MS = [5_000, 15_000, 30_000, 60_000, 120_000, 300_000];

type Timers = { set(run: () => void, ms: number): unknown; clear(timer: unknown): void };
const timers: Timers = { set: (run, ms) => setTimeout(run, ms), clear: timer => clearTimeout(timer as ReturnType<typeof setTimeout>) };

/** Tries a kept move again while the phone stays on the old relay. */
export class MoveRetry {
  private tries = 0;
  private timer: unknown;

  constructor(private readonly attempt: () => void, private readonly clock: Timers = timers) {}

  /** A try failed: the next comes after a longer wait. */
  failed(): void {
    this.cancel();
    const wait = MOVE_RETRY_MS[Math.min(this.tries++, MOVE_RETRY_MS.length - 1)]!;
    this.timer = this.clock.set(() => {
      this.timer = undefined;
      this.attempt();
    }, wait);
  }

  /** Moved, dropped, or the old relay went down: its next ready tries at once, from the shortest wait. */
  stop(): void {
    this.cancel();
    this.tries = 0;
  }

  private cancel(): void {
    if (this.timer !== undefined) this.clock.clear(this.timer);
    this.timer = undefined;
  }
}

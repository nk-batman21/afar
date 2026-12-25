import {
  derivePairing,
  exportPublicKey,
  fingerprint,
  generateKeyPair,
  openWelcome,
  sealWithTicket,
  ticketFromUrl,
  type Hello,
  type Ticket,
} from "@afar/protocol";

import { deviceStore } from "./device-store";
import { forgetLink } from "./forget";
import { deviceLabel } from "./device-label";
import { keepStorage } from "./persist";

export type PairFailure = "expired" | "cancelled" | "unreachable" | "key-mismatch" | "used";

export type PhonePairState =
  | { step: "confirm"; computer: string; fingerprint: string; relay: string; label: string }
  | { step: "connecting"; computer: string }
  | { step: "code"; computer: string; code: string; fingerprint: string; expiresAt: number }
  | { step: "paired"; computer: string; session?: string }
  | { step: "failed"; reason: PairFailure };

/**
 * Reloads into the paired computer's live client, on the session the QR was
 * shown in when the computer named it (back from there is the session list).
 */
export function afterPairing(state: PhonePairState, search: string): string {
  const session = state.step === "paired" ? state.session : undefined;
  return (session ? `/s/${encodeURIComponent(session)}` : "/") + search;
}

/** What the QR carried, read once and wiped from the address bar. */
export type PairingLink = {
  ticket: Ticket;
  machinePublicKey: string;
  computer: string;
  /**
   * A pairing link (docs/server.md) rather than a QR: the person confirms the
   * computer and names this browser first, and no code follows. Only the
   * computer decides that a link needs no code; this only changes the screens.
   */
  byLink: boolean;
};

/** Where the ticket waits, in this tab only, until the pair screen has used it. */
const KEPT = "afar.pairing";

/**
 * Reads the ticket from the page address and removes it at once, so the secret
 * never sits in history or a shared screenshot. This tab keeps it until pairing
 * starts: a page that has to load again first (a script lost on a weak network,
 * a new build) still pairs, where it used to open on the welcome screen with no
 * code. Undefined when there is none.
 */
export function takePairingLink(): PairingLink | "expired" | undefined {
  const isInAddress = hasPairingTicket(location.hash);
  const hash = isInAddress ? location.hash : keptTicket();
  if (!hash) return undefined;
  if (isInAddress) {
    keepTicket(hash);
    history.replaceState(null, "", location.pathname);
  }
  const fragment = new URLSearchParams(hash.slice(1));
  try {
    const ticket = ticketFromUrl(`${location.origin}/#${fragment.toString()}`);
    return {
      ticket,
      machinePublicKey: fragment.get("mk") ?? "",
      computer: fragment.get("cn") || "your computer",
      byLink: fragment.get("by") === "link",
    };
  } catch {
    dropKeptTicket();
    return isInAddress ? "expired" : undefined;
  }
}

// A browser that refuses storage only loses the second chance.
function keptTicket(): string | undefined {
  try {
    return sessionStorage.getItem(KEPT) ?? undefined;
  } catch {
    return undefined;
  }
}

function keepTicket(hash: string): void {
  try {
    sessionStorage.setItem(KEPT, hash);
  } catch {}
}

/** Pairing answered (a code, a computer to confirm, or a failure): loading the page again no longer brings the ticket back. */
export function dropKeptTicket(): void {
  try {
    sessionStorage.removeItem(KEPT);
  } catch {}
}

/** Whether an address fragment carries a pairing ticket. */
export function hasPairingTicket(hash: string): boolean {
  return new URLSearchParams(hash.slice(1)).has("ticketId");
}

type LinkWindow = { addEventListener(type: "hashchange", listener: () => void): void; location: { hash: string; reload(): void } };

/**
 * A pairing link opened onto the page already showing (the same address with
 * a new fragment) changes only the fragment, so the page does not load again
 * and the ticket read at start-up is never read. Loading again pairs as a
 * fresh open does.
 */
export function watchPairingLinks(target: LinkWindow = window): void {
  target.addEventListener("hashchange", () => {
    if (hasPairingTicket(target.location.hash)) target.location.reload();
  });
}

const REPLY_WAIT_S = 25;
const RETRY_MS = [1_000, 2_000, 4_000, 8_000];

/** The longest name a browser is paired under; the computer keeps 40 characters too. */
const LABEL_MOST = 40;

/** Whether the link's computer key is the one its ticket names: a link for another server fails here, before any hello. */
async function keyMatches({ ticket, machinePublicKey }: PairingLink): Promise<boolean> {
  return !!machinePublicKey && (await fingerprint(machinePublicKey).catch(() => "")) === ticket.fp;
}

/**
 * A pairing link's first step: the computer it pairs with, its key and relay,
 * and a name for this browser, shown before anything is sent. Opening the link
 * alone (a chat app's preview, a link scanner) says nothing to the computer.
 */
export async function confirmLink(link: PairingLink, show: (state: PhonePairState) => void): Promise<void> {
  if (!(await keyMatches(link))) {
    show({ step: "failed", reason: "key-mismatch" });
    return;
  }
  const { ticket, computer } = link;
  show({ step: "confirm", computer, fingerprint: ticket.fp, relay: new URL(ticket.relay).host, label: deviceLabel() });
}

/** The name the person typed, cleaned as the computer cleans it; the device's own name when left empty. */
export function chosenLabel(typed: string): string {
  const clean = Array.from(typed.replace(/\p{Cc}/gu, "").trim()).slice(0, LABEL_MOST).join("").trimEnd();
  return clean || deviceLabel();
}

/**
 * The phone's half of pairing: prove the QR's key, say hello, show the code the
 * person types on the computer (none for a link), then wait for the computer's welcome.
 */
export async function pair(link: PairingLink, show: (state: PhonePairState) => void, signal: AbortSignal,
  label = deviceLabel()): Promise<void> {
  const { ticket, machinePublicKey, computer } = link;
  show({ step: "connecting", computer });

  if (!(await keyMatches(link))) {
    show({ step: "failed", reason: "key-mismatch" });
    return;
  }

  const keys = await generateKeyPair();
  const devicePublicKey = await exportPublicKey(keys.publicKey);
  const hello: Hello = { v: 1, kind: "hello", devicePublicKey, label };
  const helloStatus = await post(`${ticket.relay}/v1/tickets/${ticket.ticketId}/hello`, {
    sealed: await sealWithTicket(ticket, hello),
  }, signal, link);
  if (helloStatus !== "ok") {
    show({ step: "failed", reason: helloStatus });
    return;
  }

  const { key: pairKey, confirmCode } = await derivePairing({
    ownPrivateKey: keys.privateKey,
    ownPublicKey: devicePublicKey,
    peerPublicKey: machinePublicKey,
    role: "device",
    ticketId: ticket.ticketId,
    ticketSecret: ticket.secret,
  });
  // A link needs no code: the computer lets the first browser in, and this one waits for its welcome.
  if (!link.byLink) show({ step: "code", computer, code: confirmCode, fingerprint: ticket.fp, expiresAt: ticket.expiresAt });

  let retries = 0;
  while (!signal.aborted) {
    const reply = await getReply(ticket, signal);
    if (reply === "waiting") {
      retries = 0;
      continue;
    }
    if (reply === "retry") {
      // The relay keeps the reply until the ticket expires, so a lost response
      // on a weak network is worth another try while there is time.
      const delay = RETRY_MS[Math.min(retries++, RETRY_MS.length - 1)]!;
      if (Date.now() + delay >= ticket.expiresAt) {
        show({ step: "failed", reason: "unreachable" });
        return;
      }
      await pause(delay, signal);
      continue;
    }
    if (typeof reply !== "string") {
      show({ step: "failed", reason: reply.failure });
      return;
    }
    // Sealed with the pair key: whoever saw the QR holds the ticket key, not this one.
    const welcome = await openWelcome(pairKey, ticket.ticketId, reply).catch(() => undefined);
    if (!welcome) {
      show({ step: "failed", reason: "cancelled" });
      return;
    }
    const isSaved = await deviceStore.save({
      room: ticket.room,
      relay: ticket.relay,
      computer: welcome.computer,
      machinePublicKey,
      deviceId: welcome.deviceId,
      deviceToken: welcome.deviceToken,
      privateKey: keys.privateKey,
      pairKey,
      pairedAt: Date.now(),
    }).then(() => true, () => false);
    if (!isSaved) {
      show({ step: "failed", reason: "cancelled" });
      return;
    }
    // Pairing the same computer again starts its link afresh: the old device's
    // waiting messages and read position would stall or confuse the new one.
    forgetLink(ticket.room);
    void keepStorage();
    show({ step: "paired", computer: welcome.computer, ...(welcome.session && { session: welcome.session }) });
    return;
  }
}

async function post(url: string, body: unknown, signal: AbortSignal, link: PairingLink): Promise<"ok" | PairFailure> {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    if (response.ok) return "ok";
    if (link.byLink && (await wasUsed(response, link.ticket))) return "used";
    return response.status === 404 ? "expired" : response.status === 409 ? "cancelled" : "unreachable";
  } catch {
    return "unreachable";
  }
}

/**
 * Whether a link's hello was refused because another browser already used it.
 * The relay answers 409 "ticket-used" while that browser waits for its welcome,
 * and 404 once it has it and the ticket is gone: before the ticket's own expiry,
 * that 404 is a used link, not an expired one. Saying so tells the person a
 * link they did not open themselves has leaked.
 */
async function wasUsed(response: Response, ticket: Ticket): Promise<boolean> {
  if (response.status === 404) return Date.now() < ticket.expiresAt;
  if (response.status !== 409) return false;
  // Any other 409, or a body that is not the relay's JSON, keeps its old reading.
  const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
  return body?.error === "ticket-used";
}

/** "retry" for a network error, a busy relay (429) or a relay fault (5xx). */
async function getReply(ticket: Ticket, signal: AbortSignal): Promise<string | "waiting" | "retry" | { failure: PairFailure }> {
  if (Date.now() >= ticket.expiresAt) return { failure: "expired" };
  try {
    const response = await fetch(`${ticket.relay}/v1/tickets/${ticket.ticketId}/reply?wait=${REPLY_WAIT_S}`, { signal });
    if (response.status === 404) return { failure: Date.now() >= ticket.expiresAt ? "expired" : "cancelled" };
    if (response.status === 429 || response.status >= 500) return "retry";
    if (!response.ok) return { failure: "unreachable" };
    const { sealed } = (await response.json()) as { sealed: string | null };
    return sealed ?? "waiting";
  } catch {
    return signal.aborted ? "waiting" : "retry";
  }
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}

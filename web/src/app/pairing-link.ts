import { AfarError, ticketFromUrl } from "@afar/protocol";

import { canReach } from "../remote/relay-move";

// Taking a computer's pairing link, scanned or pasted, into the app that is
// open. Each computer may run a relay of its own, and its QR then opens the app
// at that relay's address. One app still holds every computer: the ticket names
// its relay, so it pairs here, in this app's own storage, wherever the link points.

/** A computer's pairing link, whatever address its QR opens the app at. */
export type PairingAddress = {
  href: string;
  /** The app's address in the link, as shown to the person. */
  host: string;
  origin: string;
  /** The ticket and the computer's key, as the page's own address would carry them. */
  fragment: string;
  relay: string;
  ticketId: string;
  computer: string;
};

/** Reads `text` as a pairing link, a past one included (the pair screen says it expired); undefined for anything else. */
export function readPairingLink(text: string): PairingAddress | undefined {
  try {
    const url = new URL(text.trim());
    const fields = new URLSearchParams(url.hash.slice(1));
    try {
      ticketFromUrl(url.href);
    } catch (error) {
      if (!(error instanceof AfarError && error.code === "expired")) return undefined;
    }
    return {
      href: url.href,
      host: url.host,
      origin: url.origin,
      fragment: url.hash,
      relay: fields.get("relay")!,
      ticketId: fields.get("ticketId")!,
      computer: fields.get("cn") || url.host,
    };
  } catch {
    return undefined;
  }
}

/** How long another computer's relay may take to say whether it lets this app in. */
const ASK_MS = 6_000;

/**
 * Whether this app can pair with the link's computer. Its own relay always lets
 * it in; another one is asked on the very route pairing uses. A relay from
 * before 0.1.1 refuses an app at another address, which reads here as no answer.
 */
export async function canPairHere(link: PairingAddress, origin = location.origin): Promise<boolean> {
  if (link.origin === origin) return true;
  if (!canReach(link.relay, origin)) return false;
  try {
    await fetch(`${link.relay}/v1/tickets/${link.ticketId}/reply?wait=0`, { signal: AbortSignal.timeout(ASK_MS) });
    return true;
  } catch {
    return false;
  }
}

/**
 * Pairs this browser from a link's fragment: the page reloads with it, so
 * pairing runs as when the link is opened, in this browser's own storage
 * (App.tsx reads it once and wipes it).
 */
export function openPairing(fragment: string): void {
  location.hash = fragment;
  location.reload();
}

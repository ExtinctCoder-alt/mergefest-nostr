import type { Event, Filter, Relay } from "nostr-tools";
import { FEED_KINDS } from "./events";

export type VerificationResult = {
  status: "exact" | "near" | "none" | "empty";
  exact: Event[];
  near: Event[];
};

// Kept the same as _STOPWORDS in server/chaupal/filters.py.
const STOPWORDS = new Set(
  "a an and are as at be by for from in is it of on or that the this to was with".split(" "),
);
const FORWARD_PREFIX = /^(?:fwd|fw|forwarded)\s*:\s*/i;
const SEARCH_TIMEOUT_MS = 8_000;

/** Strip leading "Fwd:" / "FW:" prefixes and collapse extra whitespace. */
export function normalizeForwardedText(text: string): string {
  let cleaned = text.trim();
  while (FORWARD_PREFIX.test(cleaned)) {
    cleaned = cleaned.replace(FORWARD_PREFIX, "").trim();
  }
  return cleaned.replace(/\s+/g, " ");
}

/** Whether the text has any word the relay can search for. */
export function hasSearchableWords(text: string): boolean {
  const words = normalizeForwardedText(text).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  return words.some((word) => !STOPWORDS.has(word.toLowerCase()));
}

/**
 * The relay decides which posts are close enough. This splits them into those that say the
 * same thing as the message (ignoring "Fwd:", case and extra spaces) and those that don't,
 * keeping both: a repost of a fake mustn't hide the department's denial.
 */
export function groupMatches(query: string, events: Event[]): VerificationResult {
  const wanted = normalizeForwardedText(query).toLowerCase();
  const exact: Event[] = [];
  const near: Event[] = [];
  for (const event of events) {
    const same = normalizeForwardedText(event.content).toLowerCase() === wanted;
    (same ? exact : near).push(event);
  }
  const status = exact.length ? "exact" : near.length ? "near" : "none";
  return { status, exact, near };
}

/**
 * Ask the relay for posts matching the message. `officials` are also asked for on their own,
 * so that many reposts of a fake can't push their post past the limit.
 */
export function verifyClaim(
  relay: Relay,
  query: string,
  officials: string[] = [],
): Promise<VerificationResult> {
  if (!hasSearchableWords(query)) {
    return Promise.resolve({ status: "empty", exact: [], near: [] });
  }
  if (!relay.connected) {
    return Promise.reject(new Error("Relay is offline — couldn't check this message."));
  }

  const search: Filter = { kinds: FEED_KINDS, search: normalizeForwardedText(query), limit: 20 };
  const filters = officials.length ? [search, { ...search, authors: officials }] : [search];

  return new Promise((resolve, reject) => {
    const events: Event[] = [];
    let settled = false;
    let subscription: { close: () => void } | null = null;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      subscription?.close();
      reject(new Error("Search timed out — couldn't check this message."));
    }, SEARCH_TIMEOUT_MS);

    subscription = relay.subscribe(filters, {
      eoseTimeout: SEARCH_TIMEOUT_MS + 2_000,
      onevent(event) {
        events.push(event);
      },
      oneose() {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        subscription?.close();
        if (!relay.connected) {
          reject(new Error("Connection lost — couldn't check this message."));
          return;
        }
        resolve(groupMatches(query, events));
      },
      onclose(reason) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error(reason || "Search closed before finishing."));
      },
    });
  });
}

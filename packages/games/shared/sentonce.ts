// For a large part of a game's views that seldom changes (the ground under a map). It is sent to the panels when it
// is new or when a panel asks for it; otherwise only its key is sent. A panel that opened late or missed a message
// asks.
import type { PanelTools } from "../../companion-kit/src/pagepanels.ts";

interface Keyed {
  /** Changes whenever the part does. A game page's keys start from `firstKey`. */
  key: number;
}
/** What the views hold: the whole part, or only its key. */
export type Sent<T extends Keyed> = T | Keyed;

const ASK = "whole-part";
/** The least time in milliseconds between two requests from a panel. */
const AGAIN_MS = 250;

/** The time now, so that a panel page that outlives a game page never takes the new page's part for the old one's. */
export const firstKey = () => Date.now();

/** The game page's side. */
export class SentOnce<T extends Keyed> {
  private sent: number | null = null;
  /** What to put in the views now: the whole part if it has not been sent, otherwise its key. */
  part(whole: T): Sent<T> {
    if (this.sent === whole.key) return { key: whole.key };
    this.sent = whole.key;
    return whole;
  }
  /** True when `action` was a panel's request for the part. The next look then holds it whole. */
  asked(action: unknown): boolean {
    if (action !== ASK) return false;
    this.sent = null;
    return true;
  }
}

/** A panel's side: keeps the part it last received. */
export class KeptPart<T extends Keyed> {
  private whole: T | null = null;
  private askedAt = -Infinity;
  /** The whole part that `sent` stands for, or null when it is not here yet; it is then asked for. */
  of(sent: Sent<T>, tools: PanelTools | undefined): T | null {
    if (Object.keys(sent).length > 1) this.whole = sent as T;
    if (this.whole?.key === sent.key) return this.whole;
    const now = Date.now();
    if (tools && now - this.askedAt > AGAIN_MS) {
      this.askedAt = now;
      // Not during this drawing: the answer may come, and draw, at once.
      queueMicrotask(() => tools.act(ASK));
    }
    return null;
  }
}

/** A list that only grows (a journal), as sent: the entries after those sent before. */
export interface Tail<T> {
  /** Another number for another list. */
  key: number;
  /** The index of the first of `items`, and the whole list's length. */
  from: number;
  count: number;
  items: readonly T[];
}
const ASK_TAIL = "tail-from";

/** The game page's side of a list that only grows. */
export class SentTail<T> {
  private key = 0;
  private sent = 0;
  /** Goes up with each request, so that the views' version changes. */
  asks = 0;
  part(key: number, list: readonly T[]): Tail<T> {
    const from = key === this.key ? this.sent : 0;
    this.key = key;
    this.sent = list.length;
    return { key, from, count: list.length, items: list.slice(from) };
  }
  /** True when `action` was a panel's request for missing entries. The next look then holds them. */
  asked(action: unknown): boolean {
    const a = action as { kind?: unknown; key?: unknown; have?: unknown } | null;
    if (a?.kind !== ASK_TAIL) return false;
    const have = a.key === this.key && Number.isInteger(a.have) ? Math.max(0, a.have as number) : 0;
    this.sent = Math.min(this.sent, have);
    this.asks++;
    return true;
  }
}

/** A panel page's side, shared by all its panels: whichever is shown receives the list for the others. */
export class KeptTail<T> {
  private key = 0;
  private askedAt = -Infinity;
  /** The list so far. A new array each time it grows. */
  list: readonly T[] = [];
  /** Adds `tail` to the list. True when the list is complete; otherwise the missing entries are asked for. */
  take(tail: Tail<T>, tools: PanelTools | undefined): boolean {
    if (tail.key !== this.key) {
      this.key = tail.key;
      this.list = [];
      this.askedAt = -Infinity;
    }
    const have = this.list.length;
    if (tail.from <= have && tail.count > have) this.list = this.list.concat(tail.items.slice(have - tail.from));
    if (this.list.length >= tail.count) return true;
    const now = Date.now();
    if (tools && now - this.askedAt > AGAIN_MS) {
      this.askedAt = now;
      queueMicrotask(() => tools.act({ kind: ASK_TAIL, key: tail.key, have }));
    }
    return false;
  }
}

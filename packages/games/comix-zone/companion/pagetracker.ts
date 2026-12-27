// Where the hero is on the page and how he got there, for the Page panel: the page and panel the
// game is in, the trail of panels behind him, and which panels have a picture. Pure: work RAM and
// the watcher's events in, plain values out; nothing is written to the game.
//
// The trail is what "cleared" means on the panel. It grows as the game moves from panel to panel,
// is cut back when the game goes back to a panel on it (a continue starts the page again), and
// after a loaded state keeps only what must be true: the panels on every way from the page's
// first panel to the one the hero stands in. A rewind into this sitting's own past is told from
// such a state by the frame count and by where the hero stood then, and gets the trail of then.

import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { family, hero, ITEM_SLOTS, page as pageNumber, panel as panelNumber, things, u16 } from "../memory.ts";
import { PANEL_ART_EVENT } from "../pageart.ts";
import { type Page, PAGES, readPage, surelyVisited } from "../pages.ts";

export interface PageView {
  /** The page, 0 to 5, or -1 outside play. */
  index: number;
  /** The panel the hero is in, or -1. */
  here: number;
  /** The panels behind him, in order, the one he is in last. */
  trail: number[];
  /** His feet on the page, or null outside play. */
  hero: { x: number; y: number } | null;
  /** Items lying in the panel he is in. */
  floor: { x: number; y: number }[];
  /** Whether the game still holds a hidden item in the panel he is in. */
  hidden: boolean;
  /** For each panel of this page with a picture, a number that changes when the picture does. */
  art: Record<number, number>;
}

/** The name a panel's picture is kept under in the game's storage. */
export const artKey = (page: number, panel: number): string => `page-art/${page}/${panel}`;

/** The game's record of an item that is hidden: nothing is drawn, and Down does not pick it up. */
const HIDDEN_ITEM = 0x3001;

const NOWHERE: PageView = { index: -1, here: -1, trail: [], hero: null, floor: [], hidden: false, art: {} };

/** How many looks at the game are remembered for telling a rewind: some minutes of play. */
const LOOKS = 12000;

export class PageTracker {
  private readonly rom: Uint8Array | null;
  private index = -1;
  private trail: number[] = [];
  /** Picture stamps, by page then panel. */
  private readonly stamps: Record<number, number>[] = [...Array(PAGES)].map(() => ({}));
  private stamp: number;
  private jumped = false;
  /** This sitting's own past: where the hero stood at each look, and the trail whenever it changed. */
  private looks: { frame: number; here: number; x: number; y: number }[] = [];
  private trails: { frame: number; trail: number[] }[] = [];

  /**
   * `since`: where this session's picture stamps start. A panel keeps the pictures it has fetched
   * by stamp, so two sessions must never share one: the page passes its clock.
   */
  constructor(rom: Uint8Array | null, since = 0) {
    this.rom = rom;
    this.stamp = since;
  }

  /** The layout of a page of this ROM, or null. */
  layout(index: number): Page | null {
    return this.rom ? readPage(this.rom, index) : null;
  }

  /** A picture known from an earlier session (its name was found in storage). */
  remember(page: number, panel: number): void {
    if (this.stamps[page] && !this.stamps[page][panel]) this.stamps[page][panel] = ++this.stamp;
  }

  /**
   * Takes one of the watcher's events. When it brought a picture, gives it back with the name to
   * keep it under and `kept` to call once it is kept: only then do the views say it is new, so
   * that a panel never asks storage for a picture that is not there yet.
   */
  event(ev: HookEvent): { key: string; bytes: Uint8Array; kept(): void } | null {
    if (ev.kind === "jump") this.jumped = true;
    if (ev.kind !== PANEL_ART_EVENT || !ev.data?.length) return null;
    const page = Number(ev.fields.page);
    const panel = Number(ev.fields.panel);
    const stamps = this.stamps[page];
    if (!stamps || !Number.isInteger(panel) || panel < 0) return null;
    return {
      key: artKey(page, panel),
      bytes: ev.data,
      kept: () => {
        stamps[panel] = ++this.stamp;
      },
    };
  }

  /**
   * The trail as it stood at `frame`, when a state that has just been put into the game is this
   * sitting's own past: the frame lies between two looks, and the hero stands where he stood
   * between them. Otherwise null.
   */
  private ownPast(frame: number, here: number, me: { x: number; y: number }): number[] | null {
    let at = this.looks.length - 1;
    while (at >= 0 && this.looks[at].frame > frame) at--;
    const before = this.looks[at];
    const after = before?.frame === frame ? before : this.looks[at + 1];
    if (!before || !after) return null;
    // Between two looks he can have moved: eight pixels a frame at most.
    const slack = Math.min(64, 8 * (after.frame - before.frame));
    const between = (value: number, a: number, b: number) => value >= Math.min(a, b) - slack && value <= Math.max(a, b) + slack;
    if ((before.here !== here && after.here !== here) || !between(me.x, before.x, after.x) || !between(me.y, before.y, after.y))
      return null;
    const then = this.trails.filter((kept) => kept.frame <= after.frame && kept.trail[kept.trail.length - 1] === here).pop();
    if (!then) return null;
    this.looks.length = at + 1;
    this.trails = this.trails.filter((kept) => kept.frame <= then.frame);
    return [...then.trail];
  }

  /** `frame`: the machine's frame count at this look, when the caller knows it. */
  view(ram: Uint8Array, frame?: number): PageView {
    const me = hero(ram);
    const index = pageNumber(ram);
    const layout = me ? this.layout(index) : null;
    const here = panelNumber(ram);
    if (!me || !layout || !layout.panels[here]) {
      // Outside play the trail is not forgotten: the title and a pause come and go.
      return NOWHERE;
    }
    const last = this.trail[this.trail.length - 1];
    if (index !== this.index || this.trail.length === 0) {
      // A new page: only what must be true.
      this.trail = surelyVisited(layout, here);
      this.looks = [];
      this.trails = [];
    } else if (this.jumped) {
      // A rewind keeps the way walked; any other state, in this very frame too, only what must be true.
      const walked = frame === undefined ? null : this.ownPast(frame, here, me);
      this.trail = walked ?? surelyVisited(layout, here);
      if (!walked) {
        this.looks = [];
        this.trails = [];
      }
    } else if (here !== last) {
      const at = this.trail.indexOf(here);
      const stepped = layout.panels[last]?.exits.some((exit) => exit.to === here);
      if (at >= 0) this.trail.length = at + 1;
      else if (stepped) this.trail.push(here);
      else this.trail = surelyVisited(layout, here);
    }
    this.index = index;
    this.jumped = false;
    if (frame !== undefined) {
      while (this.looks.length && this.looks[this.looks.length - 1].frame >= frame) this.looks.pop();
      this.looks.push({ frame, here, x: me.x, y: me.y });
      if (this.looks.length > LOOKS) this.looks.splice(0, LOOKS / 2);
      const kept = this.trails[this.trails.length - 1];
      if (!kept || kept.trail.join() !== this.trail.join()) this.trails.push({ frame, trail: [...this.trail] });
    }
    const all = things(ram);
    const frameOf = layout.panels[here];
    const hidden = all.some(
      (t) => t.kind === HIDDEN_ITEM && t.x >= frameOf.left && t.x <= frameOf.right && t.y >= frameOf.top - 16 && t.y <= frameOf.bottom,
    );
    const inHand = new Set(ITEM_SLOTS.map((slot) => u16(ram, slot)));
    const floor = all
      .filter((t) => family(t.kind) === "item" && t.kind !== HIDDEN_ITEM && !inHand.has(t.at))
      .map((t) => ({ x: t.x, y: t.y }));
    return { index, here, trail: [...this.trail], hero: { x: me.x, y: me.y }, floor, hidden, art: { ...this.stamps[index] } };
  }
}

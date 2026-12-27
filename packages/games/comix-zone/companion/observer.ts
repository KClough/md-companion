// The companion that runs in the game's page: work RAM and the watcher's events in, the panels'
// views out. It keeps each panel's picture in the game's storage on the device (the player's own
// console drew it; it never leaves the device), so the page is still drawn in after a restart,
// and presses an item's button when a slot is tapped. It also keeps the hints' switch (off until
// the player turns it on, and remembered) and how far the hint on show is opened. Nothing is
// written to the game's memory.

import type { HeldInput, PageObserver, PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import { type ArtMapPicture, decodeArtMap, encodeArtMap } from "../../shared/artmap.ts";
import { itemSlots, things } from "../memory.ts";
import { mergeArt } from "../pageart.ts";
import { type Card, card, releaseName } from "./card.ts";
import { hintFor, standingKinds } from "./hints.ts";
import type { Page } from "../pages.ts";
import { type PageView, PageTracker } from "./pagetracker.ts";

export interface Views {
  card: Card;
  page: PageView;
  /** The page's frames and ways as the ROM holds them (a panel's own page has no ROM), or null outside play. */
  layout: Page | null;
  hints: HintView;
}

export interface HintView {
  /** The player's switch: off until turned on, and remembered. */
  on: boolean;
  /** True when this frame, as it stands, has a hint. */
  offered: boolean;
  /** 0 closed, 1 the nudge, 2 the answer as well. A new frame, or another hint, starts closed. */
  opened: number;
  /** The words opened so far; empty while closed or switched off, so that nothing is given away. */
  nudge: string;
  answer: string;
}

/** What the hints' switch asks for. */
export interface SwitchHints {
  hints: boolean;
}
/** What a press of the Hint button asks for: the nudge, then the answer, then closed again. */
export interface MoreHint {
  hint: "more";
}

/** The name the switch is kept under in the game's storage. */
export const HINTS_KEY = "hints";

/** What a tap on an item slot asks for: slot 0, 1 or 2. */
export interface UseItem {
  use: number;
}

/** The console's X, Y and Z in the machine's order of buttons (Up is bit 0, Z bit 8, Y bit 9, X bit 10). */
const SLOT_BUTTONS = [1 << 10, 1 << 9, 1 << 8] as const;
/** Frames a tapped slot's button is held: long enough for the game, short enough to feel like a tap. */
const TAP_FRAMES = 6;

const BLANK = new Uint8Array(0x10000);

export function observer(rom: Uint8Array | null, store: PanelStore | null, now = 0): PageObserver<Views> {
  const release = releaseName(rom);
  const tracker = new PageTracker(rom, now);
  const hints = { on: false, opened: 0, id: "" };
  const see = (ram: Uint8Array, shown: Card, frame?: number): Views => {
    const page = tracker.view(ram, frame);
    const hint =
      page.index < 0 ? null : hintFor(page.index, page.here, standingKinds(things(ram)), page.hero?.y, itemSlots(ram).every(Boolean));
    if ((hint?.id ?? "") !== hints.id) {
      hints.id = hint?.id ?? "";
      hints.opened = 0;
    }
    const opened = hints.on && hint ? hints.opened : 0;
    return {
      card: shown,
      page,
      layout: page.index < 0 ? null : tracker.layout(page.index),
      hints: {
        on: hints.on,
        offered: hint !== null,
        opened,
        nudge: opened >= 1 && hint ? hint.nudge : "",
        answer: opened >= 2 && hint ? hint.answer : "",
      },
    };
  };
  let views = see(BLANK, card(BLANK, release));
  let last: Uint8Array | null = null;
  let press = { mask: 0, frames: 0 };
  // The picture last written, whole, so that the next small one needs no read (one panel at a time
  // is enough: the hero is in one), and what is being written for each panel.
  const whole = new Map<string, ArtMapPicture>();
  const writing = new Map<string, Promise<void>>();
  const again = () => {
    views = see(last ?? BLANK, views.card);
  };
  // The switch as the player left it.
  void store
    ?.get(HINTS_KEY)
    .then((bytes) => {
      hints.on = bytes?.[0] === 1;
      again();
    })
    .catch(() => {});
  // Pictures kept in earlier sessions.
  void store
    ?.keys("page-art/")
    .then((keys) => {
      for (const key of keys) {
        const [, page, panel] = key.split("/").map(Number);
        tracker.remember(page, panel);
      }
      again();
    })
    .catch(() => {});
  return {
    take(frame, ram, events) {
      for (const ev of events) {
        const keep = tracker.event(ev);
        if (!keep) continue;
        if (!store) {
          keep.kept();
          continue;
        }
        // The game starts each sitting with an empty picture, so a new one is laid over the kept
        // one and never takes its place. One at a time for each panel, in the order they came.
        const before = writing.get(keep.key) ?? Promise.resolve();
        const done = before
          .then(async () => {
            const fresh = decodeArtMap(keep.bytes);
            if (!fresh) return;
            const held = whole.get(keep.key) ?? decodeArtMap((await store.get(keep.key)) ?? new Uint8Array(0));
            const merged = mergeArt(held, fresh);
            whole.clear();
            whole.set(keep.key, merged);
            // The kept one stays as it is: nothing to write, nothing new to show.
            if (merged === held) return;
            await store.set(keep.key, merged === fresh ? keep.bytes : encodeArtMap(merged));
            keep.kept();
            again();
          })
          .catch(() => {})
          .finally(() => {
            if (writing.get(keep.key) === done) writing.delete(keep.key);
          });
        writing.set(keep.key, done);
      }
      if (!ram) return;
      last = ram;
      views = see(ram, card(ram, release), frame);
    },
    views: () => views,
    act(action) {
      const asked = action as Partial<UseItem & SwitchHints & MoreHint> | null;
      const slot = asked?.use;
      if (slot === 0 || slot === 1 || slot === 2) press = { mask: SLOT_BUTTONS[slot], frames: TAP_FRAMES };
      if (typeof asked?.hints === "boolean") {
        hints.on = asked.hints;
        hints.opened = 0;
        void store?.set(HINTS_KEY, Uint8Array.of(hints.on ? 1 : 0)).catch(() => {});
        again();
      }
      if (asked?.hint === "more" && hints.on && hints.id) {
        hints.opened = (hints.opened + 1) % 3;
        again();
      }
    },
    pad(_ram: Uint8Array, _held: HeldInput) {
      if (press.frames <= 0) return 0;
      press.frames--;
      return press.mask;
    },
  };
}

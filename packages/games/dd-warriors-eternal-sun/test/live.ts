// The game with its panels, as the player runs them, for tests: buttons in, the panel's views out.
// The machine, the game's watchers, the companion's feed and the panels' own logic; no page.

import { readFileSync } from "node:fs";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { decodeState, encodeState } from "../../../machine/src/state.ts";
import { CompanionFeed } from "../../../companion-kit/src/feed.ts";
import type { PanelLogic, PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import type { LandNow } from "../companion/mapbook.ts";
import { REWIND_EVERY, RewindHistory } from "../../../player/rewind.ts";
import { rewindControl } from "../../../player/rewindcontrol.ts";
import type { RewindParts } from "../../../player/rewindcontrol.ts";
import { findGames } from "../../library.ts";
import type { Book } from "../companion.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { game } from "../module.ts";

export const found = findGames().find((f) => f.known.game.id === game.id);
export type Presses = readonly (readonly [number, string])[];
type Views = { book: Book; party: unknown[]; map: unknown; land?: LandNow };

export interface Saved {
  bytes: Uint8Array;
  tag: string;
}

export class Live {
  readonly rom = new Uint8Array(readFileSync(found!.path));
  readonly kept: Record<string, unknown>;
  /** The companion storage the logic is given, as the page gives its own; null for none. */
  readonly store: PanelStore | null;
  machine!: Genesis;
  logic!: PanelLogic<Views>;
  views!: Views;
  /** Every event sent, for a look at what a stretch of play told. */
  readonly told: Record<string, string>[] = [];
  private feed!: CompanionFeed;
  private watch!: ReturnType<NonNullable<typeof game.watch>>;
  private readonly render: boolean;
  /** The player's own history of the last 30 seconds, when asked for. */
  private readonly history: RewindHistory | null;
  private tags = 0;
  /** The player as it was before a watcher could give play a tag of its own. */
  before: boolean;

  constructor(
    options: {
      kept?: Record<string, unknown>;
      battery?: Uint8Array;
      render?: boolean;
      rewind?: boolean;
      before?: boolean;
      store?: PanelStore;
    } = {},
  ) {
    this.history = options.rewind ? new RewindHistory(900) : null;
    this.render = options.render ?? false;
    this.before = options.before ?? false;
    this.kept = options.kept ?? {};
    this.store = options.store ?? null;
    this.power(options.battery);
  }

  /** The menu's Reset game: a new console with the old one's save memory and tag, and the page left open. */
  reset(): void {
    const { tag } = this.feed;
    this.power(undefined, false);
    this.feed.tag = tag;
  }

  /** Switches the console on, with the save memory as it was unless another is given, and the page opened afresh. */
  power(battery: Uint8Array | undefined = this.machine?.battery?.slice(), afresh = true): void {
    this.machine = new Genesis(this.rom, {
      render: this.render,
      sound: false,
      cartridge: readCartridge(this.rom, game.cartridge),
      ...(battery ? { battery } : {}),
    });
    this.feed = new CompanionFeed(this.machine, () => `play${++this.tags}`);
    const { feed } = this;
    const handed = {
      push: feed.push.bind(feed),
      get holding() {
        return feed.holding;
      },
    };
    this.watch = game.watch!(this.machine, this.before ? handed : feed);
    this.history?.clear();
    if (afresh) this.open();
  }

  /** Opens the panels' logic from what was kept. */
  open(): void {
    const kept = JSON.parse(JSON.stringify(this.kept)) as Record<string, unknown>;
    this.logic = pagePanels.open!({
      rom: this.rom,
      kept,
      store: this.store,
      keep: (name, value) => void (this.kept[name] = JSON.parse(JSON.stringify(value))),
    }) as unknown as PanelLogic<Views>;
    this.look();
  }

  look(): Book {
    this.views = this.logic.observe(this.machine.ram, this.machine.frame);
    return this.views.book;
  }

  press(frames: number, button = ""): void {
    const mask = button ? buttonMask(button) : 0;
    for (let i = 0; i < frames; i++) {
      this.machine.setButtons(0, mask);
      this.machine.runFrame();
      this.watch.afterFrame();
      for (const ev of this.feed.afterFrame()) {
        if (ev.fields.did) this.told.push(ev.fields);
        this.logic.event?.(ev);
      }
      if (this.history && this.machine.frame % REWIND_EVERY === 0)
        this.history.push(this.machine.snapshot(), this.machine.frame, this.feed.tag);
      if (this.machine.frame % 12 === 0) this.look();
    }
  }

  play(presses: Presses): Book {
    for (const [frames, button] of presses) this.press(frames, button);
    return this.look();
  }

  /** A saved state of the app's own, with the playthrough's tag it carries. */
  save(): Saved {
    return { bytes: encodeState(this.machine.snapshot()), tag: this.feed.tag };
  }
  restore(saved: Saved): void {
    this.machine.restore(decodeState(saved.bytes) as MachineState);
    this.jumped(saved.tag);
    this.history?.clear();
  }
  /** In the player's own order: what a watcher sends from its reset is thrown away. */
  private jumped(tag: string): void {
    this.watch.reset();
    this.feed.loaded(tag);
  }

  /** Holds the player's own Rewind until the picture is this many frames back, from the first moment or at its full speed. Returns the frame gone back to. */
  rewind(frames: number, full = false): number {
    const history = this.history!;
    const none = () => {};
    const control = rewindControl({
      state: { machine: this.machine, feed: this.feed, watch: this.watch, rewinding: false },
      history,
      audio: { clear: none },
      frameMs: () => 1000 / 60,
      syncWorldZoom: () => false,
      layoutChanged: none,
      jumpingFrom: none,
      afterJump: (tag: string) => this.jumped(tag),
      releaseInput: none,
      showBadge: none,
      say: none,
      log: none,
    } as unknown as RewindParts);
    const to = this.machine.frame - frames;
    const clock = performance.now;
    control.startRewind();
    // Held for ten seconds already: the player's rewind has its full speed after nine.
    if (full) performance.now = () => clock.call(performance) + 10000;
    try {
      while (history.frame! > to && history.size > 1) control.rewindStep(this.machine, 1000 / 60);
    } finally {
      performance.now = clock;
    }
    control.finishRewind();
    return history.frame!;
  }
}

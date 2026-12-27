// Plays a button list of ../bot on the local game file, frame by frame, with the watcher, the
// player's own event queue and the companion attached as the player attaches them. No game file: `romFile` is undefined and
// the tests that need one are skipped.

import { readFileSync } from "node:fs";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { CompanionFeed } from "../../../companion-kit/src/feed.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import type { GameWatch } from "../../../machine/src/game.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { GenesisOptions, MachineState } from "../../../machine/src/genesis.ts";
import { REWIND_EVERY, RewindHistory } from "../../../player/rewind.ts";
import { rewindControl } from "../../../player/rewindcontrol.ts";
import type { RewindParts } from "../../../player/rewindcontrol.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { BuckCompanion } from "../companion.ts";
import type { BuckViews } from "../companion.ts";
import { game } from "../module.ts";

export const romFile = findGames().find((g) => g.known.game.id === "buck-rogers")?.path;
export const skip = romFile ? false : "no Buck Rogers ROM found";

export interface Press {
  frames: number;
  /** The console's button bits, or null for "switch off and on". */
  held: number | null;
}

export const buttons = (name: string): Press[] =>
  readFileSync(new URL(`../bot/${name}.txt`, import.meta.url), "utf8")
    .split("\n")
    .filter((l) => /^\d/.test(l))
    .map((l) => {
      const [frames, held] = l.split(" ");
      return { frames: Number(frames), held: held === "power-off-and-on" ? null : held === "-" ? 0 : buttonMask(held) };
    });

export class Play {
  readonly rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  private readonly options: GenesisOptions;
  machine!: Genesis;
  companion!: BuckCompanion;
  events: HookEvent[] = [];
  /** What the companion asked to have kept, as the page's store gives it back. */
  kept: Record<string, unknown> = {};
  views: BuckViews | null = null;
  private feed!: CompanionFeed;
  private watch!: GameWatch;
  private tags = 0;

  constructor(options: GenesisOptions = {}) {
    this.options = { render: false, sound: true, cartridge: readCartridge(this.rom, game.cartridge), ...options };
    this.switchOn();
  }

  switchOn(battery?: Uint8Array): void {
    this.machine = new Genesis(this.rom, { ...this.options, ...(battery ? { battery } : {}) });
    this.feed = new CompanionFeed(this.machine, () => `play-${++this.tags}`);
    this.watch = game.watch!(this.machine, { push: (kind, fields, data) => this.feed.push(kind, fields, data) });
    this.openCompanion();
  }

  /** The page opened anew: only what was kept is left of the companion. */
  openCompanion(): void {
    this.companion = new BuckCompanion({
      rom: this.rom,
      kept: structuredClone(this.kept),
      keep: (name, data) => {
        this.kept[name] = structuredClone(data);
      },
    });
  }

  saveState(): { machine: MachineState; tag: string } {
    return { machine: structuredClone(this.machine.snapshot()), tag: this.feed.tag };
  }

  loadState(state: { machine: MachineState; tag: string }): void {
    this.machine.restore(structuredClone(state.machine));
    this.watch.reset?.();
    this.feed.loaded(state.tag);
  }

  /** Keeps the frames from here on, as the player does while Rewind is on. */
  private history: RewindHistory | null = null;
  recordRewind(): void {
    this.history = new RewindHistory(1800);
  }

  /** Holds the rewind key, by the player's own code, until the picture is `frames` back; gives the frame it shows. */
  rewind(frames: number): number {
    const history = this.history!;
    const none = () => {};
    const rewind = rewindControl({
      state: { machine: this.machine, feed: this.feed, watch: this.watch, rewinding: false },
      history,
      audio: { clear: none },
      audioL: new Float32Array(4096),
      audioR: new Float32Array(4096),
      frameMs: () => 1000 / 60,
      syncWorldZoom: () => false,
      layoutChanged: none,
      jumpingFrom: none,
      afterJump: (tag: string) => {
        this.watch.reset?.();
        this.feed.loaded(tag);
      },
      releaseInput: none,
      showBadge: none,
      say: none,
      log: none,
    } as unknown as RewindParts);
    const to = this.machine.frame - frames;
    rewind.startRewind();
    while (history.frame! > to && history.size > 1) rewind.rewindStep(this.machine, 1000 / 60);
    rewind.finishRewind();
    return history.frame!;
  }

  /** Frames from one delivery to the companion to the next: the player gives it what a picture of the screen shows, eight frames at speed 8. */
  every = 1;
  private waiting: HookEvent[] = [];

  frame(held: number): void {
    this.machine.setButtons(0, held);
    this.machine.runFrame();
    this.watch.afterFrame();
    this.waiting.push(...this.feed.afterFrame());
    if (this.machine.frame % this.every === 0)
      for (const ev of this.waiting.splice(0)) {
        this.events.push(ev);
        this.companion.event(ev);
      }
    if (this.history && this.machine.frame % REWIND_EVERY === 0)
      this.history.push(this.machine.snapshot(), this.machine.frame, this.feed.tag);
    if (this.machine.frame % (4 * this.every) === 0) this.look();
  }

  look(): BuckViews {
    this.views = this.companion.observe(this.machine.ram.slice(), this.machine.frame);
    return this.views;
  }

  /** Plays on; `each` sees every frame and may stop the play by returning true. */
  run(list: readonly Press[], each?: () => unknown): boolean {
    for (const { frames, held } of list) {
      if (held === null) this.switchOn(this.machine.battery!.slice());
      else
        for (let i = 0; i < frames; i++) {
          this.frame(held);
          if (each?.() === true) return true;
        }
    }
    return false;
  }
}

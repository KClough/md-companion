// What stands beside the console's picture. The game lists sprites only for what touches its screen, and brings a
// creature's picture to video memory only then. At the moment it lists its creatures, those it leaves out are listed
// here by the same sums, with their pictures from where the game takes them. They are shown from the game's next
// upload on, with the sprites of the same moment.
import type { Genesis } from "../../machine/src/genesis.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { cameraX, cameraY, HELSING, isShown, sameCode, SIGN, THING_COUNT, THINGS } from "./stage.ts";

/** Where the game begins to list its creatures, and where it sends a finished frame to the chip. */
const LIST = 0x1f3a4;
const UPLOAD = 0x19d58;
/** 1 while the creatures rest: a guardian is up. */
const REST = 0x4aa;
const CREATURES = 0x3468;
const COUNT = 40;
const SIZE = 0x80;
/** For each kind of picture where it was unpacked to in work RAM; 0: it lies plain in the cartridge, where this list says. */
const UNPACKED = 0x7b0;
const PLAIN = 0x1f46a;
/** Pictures of things to pick up, 32 x 32, and how high they float just now. */
const THING_ART = 0x7b2b8;
const FLOAT = 0x3082;
/** Van Helsing's picture in the list. */
const HELSING_ART = 1;
const TILE = 32;
const TILES = 0x10000 / TILE;
/** 40 creatures of up to four pieces, the things and Van Helsing. */
const MOST = 192;

interface Frame {
  count: number;
  entries: Int16Array;
  tiles: Uint8Array;
  used: number;
}
const frame = (): Frame => ({ count: 0, entries: new Int16Array(MOST * 4), tiles: new Uint8Array(0x10000), used: 0 });

export class Beside {
  shown = frame();
  private made = frame();
  private fresh = false;
  private readonly rom: Uint8Array;
  private readonly ram: Uint8Array;

  constructor(machine: Genesis) {
    this.rom = machine.rom;
    this.ram = machine.ram;
    if (!sameCode(machine.rom)) return;
    machine.onExec(LIST, () => {
      this.list();
      this.fresh = true;
    });
    machine.onExec(UPLOAD, () => {
      if (!this.fresh) return;
      [this.shown, this.made] = [this.made, this.shown];
      this.fresh = false;
    });
  }

  /** After a state was loaded: what stands there now. */
  read(): void {
    this.list();
    [this.shown, this.made] = [this.made, this.shown];
    this.fresh = false;
  }

  /** `all`: also what the game shows itself, for a comparison with its own list. */
  list(all = false): Frame {
    const { rom, ram, made } = this;
    made.count = 0;
    made.used = 0;
    const left = cameraX(ram);
    const top = cameraY(ram);
    const add = (x: number, y: number, w: number, h: number, look: number, turned: boolean, from: Uint8Array, at: number): void => {
      if (all || x >= 320 || y >= 224 || x + w <= 0 || y + h <= 0) this.piece(made, x, y, w, h, look, turned, from, at);
    };
    const float = rom[u32(ram, FLOAT) & 0xfffff];
    for (let i = 0, at = THINGS; i < THING_COUNT; i++, at += 8) {
      const kind = u16(ram, at + 4);
      if (!u16(ram, at) || !isShown(ram, kind, u16(ram, at + 6) !== 0)) continue;
      const y = u16(ram, at + 2) - top - float;
      add(u16(ram, at) - left, y, 32, 32, 0x6000, false, rom, THING_ART + (kind < SIGN ? kind : kind - 1) * 512);
    }
    if (ram[REST] !== 1)
      for (let i = 0, at = CREATURES; i < COUNT; i++, at += SIZE) {
        const x = u16(ram, at);
        if (x === 0 || x > 0x7fff) continue;
        const kind = u16(ram, at + 0x52) * 4;
        const unpacked = u32(ram, UNPACKED + kind);
        const art = (unpacked ? unpacked & 0xffff : u32(rom, PLAIN + kind)) + u16(ram, at + 0x44);
        const look = (ram[at + 0x56] << 13) & 0xe000;
        add(
          x - left,
          u16(ram, at + 2) - top,
          u16(ram, at + 0x4e),
          u16(ram, at + 0x50),
          look,
          !(ram[at + 8] & 1),
          unpacked ? ram : rom,
          art,
        );
      }
    if (u16(ram, HELSING))
      add(
        u16(ram, HELSING) - left,
        u16(ram, HELSING + 2) - top,
        32,
        64,
        0x6000,
        u16(ram, HELSING + 0x16) === 1,
        rom,
        u32(rom, PLAIN + HELSING_ART * 4),
      );
    return made;
  }

  /** One picture, cut into pieces of 32 x 32 as the game cuts it: down, then across. */
  private piece(f: Frame, x: number, y: number, w: number, h: number, look: number, turned: boolean, from: Uint8Array, at: number): void {
    const across = w >> 3;
    const down = (h + 7) >> 3;
    const bytes = across * down * TILE;
    if (!bytes || f.used + across * down > TILES || at + bytes > from.length) return;
    f.tiles.set(from.subarray(at, at + bytes), f.used * TILE);
    for (let i = 0; i < across; i += 4)
      for (let j = 0; j < down; j += 4) {
        const wide = Math.min(4, across - i);
        const high = Math.min(4, down - j);
        if (f.count >= MOST) return;
        const dx = turned ? across - i - wide : i;
        f.entries.set([x + dx * 8, y + j * 8, ((wide - 1) << 2) | (high - 1), look | (turned ? 0x800 : 0) | f.used], f.count++ * 4);
        f.used += wide * high;
      }
  }
}

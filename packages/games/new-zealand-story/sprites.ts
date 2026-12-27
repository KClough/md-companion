// What stands outside the console's picture. The game makes a round's enemies and things when the round begins and keeps each
// in its place, asleep or not; only then it leaves out what its own picture does not show ($B9A2). Those are laid out here the
// way the game lays out the others ($B9EC), from the same records. Their tiles are in video memory from the start.
import type { Genesis } from "../../machine/src/genesis.ts";
import { s8, s16, u16, u32 } from "../shared/bytes.ts";
import { ACROSS, CAMERA_X, CAMERA_Y, COUNT, DOWN, THING, THINGS } from "./level.ts";

const MAX = 200;
const SHOWN = 0x80;
const BLINKED_OUT = 0x10;
/** In a thing's place: base tile, picture list, picture, time left of it, turned round. */
const BASE = 0x1c;
const LIST = 0x1e;
const PICTURE = 0x22;
const TIMER = 0x26;
const TURNED = 0x27;

export class FarSprites {
  /** Four numbers a piece, as MapSource.extraEntry. */
  readonly entries = new Int16Array(MAX * 4);
  count = 0;

  /** Pixels round the console's picture. */
  collect({ ram, rom }: Genesis, left: number, right: number, top: number, bottom: number): void {
    this.count = 0;
    if (left + right + top + bottom === 0) return;
    const cameraX = s16(ram, CAMERA_X);
    const cameraY = s16(ram, CAMERA_Y);
    for (let i = 0, at = THINGS; i < COUNT; i++, at += THING) {
      if (u16(ram, at) === 0 || ram[at] & (SHOWN | BLINKED_OUT)) continue;
      const x = s16(ram, at + ACROSS) - cameraX;
      const y = s16(ram, at + DOWN) - cameraY;
      if (x < -left - 64 || x > 256 + right + 32 || y < -top - 64 || y > 224 + bottom + 32) continue;
      const base = u16(ram, at + BASE);
      const turn = ram[at + TURNED] ? 0x800 : 0;
      if (u32(ram, at + LIST) === 0) {
        // One picture that stays: its size and its entry are in the record itself.
        if (ram[at + TIMER]) this.add(x, y, ram[at + PICTURE], ((u16(ram, at + PICTURE + 2) ^ turn) + base) & 0xffff);
        continue;
      }
      let from = u32(ram, at + PICTURE) & 0xffffff;
      for (let piece = 0; piece < 32 && from + 6 < rom.length; piece++) {
        const entry = u16(rom, from);
        const flags = rom[from + 2];
        from += 3;
        const down = flags & 0x40 ? s8(rom, from++) : 0;
        const across = flags & 0x20 ? s8(rom, from++) : 0;
        const turned = flags & 0x10 ? s8(rom, from++) : 0;
        this.add(x + (turn ? turned : across), y + down, flags & 15, ((entry ^ turn) + base) & 0xffff);
        if (!(flags & 0x80)) break;
      }
    }
  }

  private add(x: number, y: number, size: number, entry: number): void {
    if (this.count < MAX) this.entries.set([x, y, size & 15, entry], this.count++ * 4);
  }
}

// The people and things beside the console's picture. The game keeps 17 of them with their places in the stage and
// lists sprites ($FA0BE) only for those near the picture. At the moment it makes that list, the ones it leaves out are
// listed here by the same sums. Their tiles are in video memory whether they are shown or not.
import type { Genesis } from "../../machine/src/genesis.ts";
import { u16 } from "../shared/bytes.ts";
import { ALL, BIG, cameraX, cameraY, THING_SIZE, THINGS } from "./stage.ts";

const LIST = 0xfa0be;
/** Letters are typed over a dark screen, as sprites: the pause and the end of a life. */
const TYPED = 0xfd9c0;
/** The energy bar in pixels, the score's digits up to a 0, and the grenades. */
const ENERGY = 0x147c;
const SCORE = 0x14b9;
const GRENADES = 0xff20;
/** Not 0 where the 17 are not shown. */
const NOBODY = 0xff21;
/** Set in a thing whose place is on the screen, not in the stage. */
const ON_SCREEN = 0x20;
/** The game shows a thing up to so far from the chip's origin, down and across. */
const DOWN = 0x15f;
const ACROSS = 0x1bf;
/** Three cells by four. */
const SIZE = 0x0b;
/** Big things that the game puts a little lower. */
const LOWER = new Set([0x18, 0x03]);

export class Things {
  /** Sprites of the status display, first in the game's list. */
  display = 0;
  count = 0;
  readonly entries = new Int16Array((BIG * 4 + ALL - BIG) * 4);
  private readonly ram: Uint8Array;

  constructor(machine: Genesis) {
    this.ram = machine.ram;
    machine.onExec(LIST, () => this.read());
    machine.onExec(TYPED, () => {
      this.display = 0;
      this.count = 0;
    });
  }

  read(): void {
    const { ram } = this;
    let digits = 0;
    while (digits < 8 && ram[SCORE + digits]) digits++;
    this.display = (ram[ENERGY + 1] >> 3) + 1 + digits + (ram[GRENADES] ? 2 : 0);
    this.count = 0;
    if (ram[NOBODY]) return;
    for (let i = 0; i < ALL; i++) {
      const at = THINGS + i * THING_SIZE;
      if (!ram[at] || ram[at + 7] & ON_SCREEN) continue;
      const big = i < BIG;
      const x = u16(ram, at + 2) - cameraX(ram);
      const y = u16(ram, at + 4) - cameraY(ram) + (big && LOWER.has(ram[at]) ? 4 : 0);
      if (y >= 0 && y < DOWN && x >= 0 && x < ACROSS && (big || x)) continue;
      const look = u16(ram, at + 10);
      if (!big) this.add(x, y, look);
      else
        for (let n = 0; n < 4; n++) {
          const mirrored = ram[at + 9] !== 0;
          this.add(x + (n & 1) * 24, y + (n >> 1) * 32, look + (mirrored ? (n ^ 1) * 12 + 0x800 : n * 12));
        }
    }
  }

  private add(x: number, y: number, look: number): void {
    this.entries.set([x - 128, y - 128, SIZE, look], this.count++ * 4);
  }
}

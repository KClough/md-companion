// What stands outside the console's picture. The game puts every target, monster and flipper of the table on it when
// the level begins, and leaves a piece out of its sprite list only when the piece is above or below its own picture;
// far away things sleep and are left out whole ($67CD4, $67B48). The same pieces are laid out here from the same records.
import type { Genesis } from "../../machine/src/genesis.ts";
import { s16, u16, u32 } from "../shared/bytes.ts";
import { ACROSS, CAMERA, pieces, things } from "./table.ts";

const MAX = 200;
/** Set once the sprite list for the next picture is whole ($67CC0). */
export const LIST_DONE = 0x827c;
/** Lines above and below the console's picture in which the game still keeps a piece. */
const KEPT_ABOVE = 32;
const KEPT_BELOW = 224;

export class FarSprites {
  /** Four numbers a piece, as MapSource.extraEntry. */
  readonly entries = new Int16Array(MAX * 4);
  count = 0;
  /** Pixels round the console's picture. */
  left = 0;
  right = 0;
  top = 0;
  bottom = 0;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
  }

  /** Before each frame. A frame the game was too slow for keeps the last list, as the chip does. */
  step(): void {
    const { ram, rom } = this.machine;
    if (this.left + this.right + this.top + this.bottom === 0) {
      this.count = 0;
      return;
    }
    if (ram[LIST_DONE] === 0) return;
    this.count = 0;
    const across = s16(ram, ACROSS);
    const camera = u16(ram, CAMERA);
    for (const thing of things(ram)) {
      const sleeps = ram[thing.at + 0x45] >= 0x80;
      const x = ((thing.x + across) << 23) >> 23;
      pieces(rom, ram, u32(ram, thing.at), u16(ram, thing.at + 0x42), x, thing.y - camera, (px, py, size, attr) => {
        if (!sleeps && py >= -KEPT_ABOVE && py < KEPT_BELOW) return;
        const wide = ((size >> 2) + 1) * 8;
        const high = ((size & 3) + 1) * 8;
        if (px + wide <= -this.left || px >= 320 + this.right || py + high <= -this.top || py >= 224 + this.bottom) return;
        if (this.count < MAX) this.entries.set([px, py, size, attr], this.count++ * 4);
      });
    }
  }
}

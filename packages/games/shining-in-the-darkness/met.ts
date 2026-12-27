// The chests, fountains and altars the party has faced from the square beside them. The game keeps no
// record of that, only of the squares walked, so it is remembered here, for as long as play runs on
// from it: a rewind, a loaded position or another adventure forgets it all, which shows too little
// and never too much. Pure.

import {
  FACING_ADDR,
  FLOOR_ADDR,
  GRID_SIZE,
  MAP_RAM,
  MAX_FLOOR,
  POS_X_ADDR,
  POS_Y_ADDR,
  VISITED_RAM,
  VISITED_STRIDE,
  inDungeon,
  isMet,
} from "./panels.ts";

/** More squares walked between two looks than this is another adventure, not steps. */
const STEPS = 8;

/** Whether the squares walked `now` can be those of `was` and a few steps more. */
function goesOn(was: Uint8Array, now: Uint8Array): boolean {
  if (was.length !== now.length) return false;
  let more = 0;
  for (let i = 0; i < now.length; i++) {
    if (was[i]! & ~now[i]!) return false;
    for (let b = now[i]! & ~was[i]!; b; b &= b - 1) more++;
  }
  return more <= STEPS;
}

export class Met {
  private readonly at = new Set<number>();
  private walked: Uint8Array | null = null;

  /** Time jumped: a rewind or a loaded position. */
  forget(): void {
    this.at.clear();
  }

  /** The squares met so far (floor * 1024 + y * 32 + x), with the one the party faces now. */
  look(ram: Uint8Array): ReadonlySet<number> {
    const now = ram.slice(VISITED_RAM, VISITED_RAM + (MAX_FLOOR + 1) * VISITED_STRIDE);
    if (this.walked && !goesOn(this.walked, now)) this.at.clear();
    this.walked = now;
    if (inDungeon(ram)) {
      const facing = ram[FACING_ADDR]! & 3;
      const x = ram[POS_X_ADDR]! + [0, 1, 0, -1][facing]!;
      const y = ram[POS_Y_ADDR]! + [-1, 0, 1, 0][facing]!;
      const at = y * GRID_SIZE + x;
      if (isMet(ram[MAP_RAM + at]!)) this.at.add(ram[FLOOR_ADDR]! * 1024 + at);
    }
    return this.at;
  }
}

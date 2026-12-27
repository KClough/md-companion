// Watches Monster World IV for the moment Asha comes through into another room, and says where
// she stood: the Map marks that doorway. Looked at after every frame, so nothing is lost when the
// panels see memory only now and then (fast-forward). Reads memory only.
//
// A door takes about a hundred frames: the room number changes first, the foreground layer leaves
// play while the room is redrawn, and Asha is given back to the player in the new room at the
// place she left the old one. A change that takes much longer (the title, a continue, a ride with
// the genie) is not a door, and neither is anything across a loaded state or a rewind.
//
// It also sends the room's picture for the Map: the whole foreground in the game's own art, from the same
// blocks the widescreen picture reads. Made once the room is lit and in play, and again when its blocks
// have changed (a bar gone from a door, a flame put out).

import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { type ArtMapFacts, artMapWatch } from "../shared/artmap.ts";
import { u16 } from "../shared/bytes.ts";
import { room } from "./status.ts";
import { layerEntry, layerInfo } from "./wideview.ts";

/** Asha is through: `room` is the key of the room entered, `x` and `y` her place there, on the ground. */
export const DOOR_EVENT = "mw4_door";
/** Asha has just been taken from the player to change rooms: the room on the Map stays until she is through. */
export const LEAVING_EVENT = "mw4_leaving";
/** Frames out of free play after which a change of room is no longer taken for a door. */
export const DOOR_FRAMES = 240;

/** Block flags in work RAM, one byte per block id: 1 is solid ground. */
const BLOCK_FLAGS = 0x6000;

/**
 * Asha's height standing on the ground under her. On her feet the block below her (row y / 16 + 1
 * of her column) is solid; when that block is empty she has come through in the air (a jump
 * across a road's edge), and the doorway belongs on the first solid block further down.
 */
function onTheGround(ram: Uint8Array, r: { x: number; y: number; stride: number; height: number }): number {
  const flag = (row: number) => ram[BLOCK_FLAGS + (u16(ram, 2 * (row * r.stride + (r.x >> 4))) & 1023)];
  const under = (r.y >> 4) + 1;
  if (under >= r.height || flag(under) !== 0) return r.y;
  for (let row = under + 1; row < r.height; row++) if (flag(row) === 1) return (row - 1) * 16;
  return r.y;
}

const ART: ArtMapFacts = {
  areaSize(_rom, ram) {
    const r = room(ram);
    return r && [r.width * 16, r.height * 16];
  },
  // The far layer moves at its own speed, so it has no one place behind the room: the plain back colour shows.
  cell: (_rom, ram, layer, x, y) => (layer === 0 ? layerEntry(ram, 0, x, y) : 0),
  inPlay: (machine) => room(machine.ram)?.playing === true,
  // Water, lava and ice move through colours of the second half: only the first half stands still in every room.
  settleSum(cram) {
    let sum = 0;
    for (let i = 0; i < 32; i++) sum += ((cram[i]! >> 1) & 7) + ((cram[i]! >> 5) & 7) + ((cram[i]! >> 9) & 7);
    return sum;
  },
  areaKey: (_rom, ram) => String(u16(ram, 0xcbb2) * 65536 + u16(ram, 0xcbb4)),
};
/** Frames between two looks at the room's blocks, and the looks they must stay as they are before a new picture. */
const LOOK_EVERY = 40;

/** A number that changes with the room's blocks. */
function blockSum(ram: Uint8Array): number {
  const layer = layerInfo(ram, 0);
  if (!layer) return 0;
  let sum = 1;
  const end = layer.base + layer.stride * layer.heightCells;
  for (let at = layer.base; at < end; at += 2) sum = (Math.imul(sum, 31) + u16(ram, at)) | 0;
  return sum;
}

export function watch(machine: Genesis, feed: WatchFeed): GameWatch {
  const art = artMapWatch(ART)(machine, feed);
  let drawn = { key: -1, sum: 0 };
  let seen = 0;
  let frames = 0;
  const follow = (key: number) => {
    if (++frames % LOOK_EVERY) return;
    const sum = blockSum(machine.ram);
    if (key !== drawn.key) drawn = { key, sum };
    else if (sum !== drawn.sum && sum === seen) {
      drawn = { key, sum };
      art.reset();
    }
    seen = sum;
  };
  let last = -1;
  let away = 0;
  return {
    afterFrame() {
      art.afterFrame();
      const ram = machine.ram;
      const r = room(ram);
      if (!r || !r.playing) {
        if (last < 0) return;
        // The first frame out of play: a door shows as another area or room number over the old
        // layer, or as the layer leaving play. The item screen keeps the numbers and the layer.
        const selected = u16(ram, 0xcbb2) * 65536 + u16(ram, 0xcbb4);
        if (away === 0 && ram[0x96c1] === 0 && (selected !== last || ram[0xc716] === 0x80)) feed.push(LEAVING_EVENT, {});
        if (++away > DOOR_FRAMES) last = -1;
        return;
      }
      if (last >= 0 && last !== r.key) feed.push(DOOR_EVENT, { room: String(r.key), x: String(r.x), y: String(onTheGround(ram, r)) });
      last = r.key;
      away = 0;
      follow(r.key);
    },
    reset() {
      art.reset();
      drawn = { key: -1, sum: 0 };
      last = -1;
      away = 0;
    },
  };
}

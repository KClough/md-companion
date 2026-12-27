// The Map page's pictures of the ground. A stage's layout lies in work RAM whole, but the art of its later parts is loaded
// on the way, while the camera stands still, so each part gets a picture of its own, made while its art is there.
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { artMapWatch } from "../shared/artmap.ts";
import { u16 } from "../shared/bytes.ts";
import { ACTIVE, CAMERA_X, CAMERA_Y, LAYOUT, playing, STAGE, stageEntry } from "./wideview.ts";

/** A part in the layout's 256-pixel pieces, and the camera's place its art is there from. */
interface Part {
  from: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  name: string;
}
// Left out: the mine's track, which goes round, the ship's columns, which move each by itself, and the flight.
const PARTS: Record<number, readonly Part[]> = {
  0: [
    { from: 0, left: 0, right: 13, top: 7, bottom: 8, name: "The wood" },
    { from: 3297, left: 13, right: 25, top: 2, bottom: 8, name: "The pyramid" },
    { from: 6144, left: 24, right: 32, top: 6, bottom: 8, name: "The log fort" },
  ],
  12: [{ from: 0, left: 0, right: 12, top: 0, bottom: 1, name: "The fortress" }],
  16: [
    { from: 0, left: 0, right: 21, top: 0, bottom: 1, name: "The road" },
    { from: 5377, left: 21, right: 26, top: 0, bottom: 1, name: "The end of the road" },
  ],
};

export interface Ground {
  key: string;
  name: string;
  /** Which part of how many. */
  part: number;
  parts: number;
  width: number;
  height: number;
  /** In pixels of the picture: the player, and the left top corner of the console's picture. */
  x: number;
  y: number;
  viewX: number;
  viewY: number;
}
function partOf(ram: Uint8Array): { all: readonly Part[]; n: number } | null {
  const all = PARTS[u16(ram, STAGE)];
  if (!all) return null;
  const x = u16(ram, CAMERA_X);
  const n = all.findLastIndex((p) => x >= p.from);
  const p = all[n];
  // The palace lies under the fortress on the same layout; between two stages the layout is empty.
  if (!p || u16(ram, CAMERA_Y) >= p.bottom * 256 || !ram[LAYOUT + (p.bottom - 1) * 32 + p.left]) return null;
  return { all, n };
}
const keyOf = (ram: Uint8Array, n: number): string => `gunstar ${u16(ram, STAGE)} ${n}`;

export function ground(ram: Uint8Array): Ground | null {
  const at = partOf(ram);
  if (!at) return null;
  const p = at.all[at.n];
  const [viewX, viewY] = [u16(ram, CAMERA_X) - p.left * 256, u16(ram, CAMERA_Y) - p.top * 256];
  const who = ram[ACTIVE] & 1 ? 0xa400 : 0xa600;
  const [width, height] = [(p.right - p.left) * 256, (p.bottom - p.top) * 256];
  return {
    key: keyOf(ram, at.n),
    name: p.name,
    part: at.n + 1,
    parts: at.all.length,
    width,
    height,
    x: Math.max(0, Math.min(width - 1, viewX + u16(ram, who + 0x10) - 128)),
    y: Math.max(0, Math.min(height - 1, viewY + u16(ram, who + 0x14) - 128)),
    viewX,
    viewY,
  };
}

/** Wherever the ground is up, also where the picture itself keeps the console's width. */
export const mapped = (m: Genesis): boolean => playing(m.ram) && partOf(m.ram) !== null;

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  return artMapWatch(
    {
      areaSize: (_rom, ram) => {
        const g = ground(ram);
        return g && [g.width, g.height];
      },
      areaKey: (_rom, ram) => ground(ram)?.key ?? "",
      inPlay: mapped,
      settleSum: () => 0,
      // The ground alone, one entry for both planes: what lies behind it moves at a speed of its own.
      cell(_rom, ram, _layer, x, y) {
        const at = partOf(ram);
        return at ? stageEntry(ram, x + at.all[at.n].left * 32, y + at.all[at.n].top * 32) : 0;
      },
    },
    { calmFrames: 90 },
  )(machine, sink);
}

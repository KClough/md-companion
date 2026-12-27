// The game has already loaded the town's tile bank. Build only the cells
// the player has seen, leaving tile zero of our own picture for the void.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { wideRenderer } from "../../wideview/render.ts";
import { composeCell, cramBrightnessSum, encodeArtMap } from "../shared/artmap.ts";
import { u16 } from "../shared/bytes.ts";
import { areaKey, COMBATANT_DATA, fieldLayout } from "./panels.ts";
import { ForceView } from "./wideview.ts";

export const TOWN_MAP = "force_town";
/** The whole battlefield's ground, once a battle: fields.key "" when it is over. */
export const BATTLE_GROUND = "force_ground";
/** The units' pictures in a row, by their place in the combatant table; colour 0 is clear. */
export const BATTLE_UNITS = "force_units";
export interface TownMap {
  key: string;
  art: string;
  x: number;
  y: number;
}

interface Area {
  key: number;
  columns: number;
  rows: number;
}
/** The ground's picture; `seen` leaves out the cells the player has not looked at. */
function picture(m: Genesis, area: Area, seen: ArrayLike<number> | null, tile: (x: number, y: number) => number) {
  const { columns, rows, key } = area;
  const { cram, vram, reg } = m.vdp;
  const grid = new Uint16Array(columns * rows);
  const ids = new Map<number, number>();
  for (let i = 0; i < grid.length; i++) {
    if (seen && !seen[i]) continue;
    const word = tile(i % columns, Math.floor(i / columns));
    if (!ids.has(word)) ids.set(word, ids.size + 1);
    grid[i] = ids.get(word)!;
  }
  const tileCount = ids.size + 1;
  const tiles = new Uint8Array(tileCount * 64);
  for (const [word, id] of ids) composeCell(vram, word, word, reg[7], false, tiles, id * 64);
  const colours = cram.slice();
  colours[0] = 0;
  return encodeArtMap({
    key: String(key),
    cellsX: columns,
    cellsY: rows,
    width: columns * 8,
    height: rows * 8,
    grid,
    tileCount,
    tiles,
    cram: colours,
    shadowHighlight: false,
  });
}

/** The units in the fight, each with its place in the combatant table: "3:128,0:0". Empty without a foe. */
function unitsIn(ram: Uint8Array): string[] {
  const out: string[] = [];
  for (let i = 0; i < 32; i++) {
    const unit = ram[COMBATANT_DATA + i * 16];
    if (unit !== 0xff) out.push(`${i}:${unit}`);
  }
  return out.some((u) => Number(u.split(":")[1]) >= 0x80) ? out : [];
}

/** The standing sprites of the 32 places, side by side, from the chip's own list (places 22 on, 24 dots square). */
function spriteSheet(m: Genesis): Uint8Array<ArrayBufferLike> {
  const { vram, reg, cram } = m.vdp;
  const table = (reg[5] & 127) << 9;
  const grid = new Uint16Array(96 * 3);
  const tiles = new Uint8Array(64 * (1 + grid.length));
  for (let i = 0; i < 32; i++) {
    const at = table + (22 + i) * 8;
    if (m.ram[COMBATANT_DATA + i * 16] === 0xff || vram[at + 2] !== 10) continue;
    const word = u16(vram, at + 4);
    for (let n = 0; n < 9; n++) {
      const [cx, cy] = [Math.floor(n / 3), n % 3];
      const cell = cy * 96 + i * 3 + (word & 0x800 ? 2 - cx : cx);
      grid[cell] = cell + 1;
      const tile = (word & 0xf800) | ((word + n) & 0x7ff);
      composeCell(vram, tile, tile, 0, false, tiles, (cell + 1) * 64);
    }
  }
  return encodeArtMap({
    key: "units",
    cellsX: 96,
    cellsY: 3,
    width: 768,
    height: 24,
    grid,
    tileCount: 1 + grid.length,
    tiles,
    cram: cram.slice(),
    shadowHighlight: false,
  });
}

/**
 * Sends a battlefield's ground and its units' pictures, once each battle and again when the ground changes or
 * somebody joins, while the field stands still on screen.
 */
export function groundWatch(m: Genesis, feed: WatchFeed, rest: GameWatch): GameWatch {
  let last = "",
    light = -1,
    still = 0;
  let known = new Set<string>();
  const forget = () => {
    last = "";
    still = 0;
    known = new Set();
  };
  return {
    reset() {
      rest.reset();
      forget();
    },
    afterFrame() {
      rest.afterFrame();
      if (m.frame % 6 !== 0 || feed.holding) return;
      const r = m.ram;
      const [w, h] = [u16(r, 0xbc52), u16(r, 0xbc54)];
      const units = r[0x9c00] > 0 && r[0x9c03] < 0x80 && fieldLayout(r) && w > 0 && h > 0 && w * h <= 1024 ? unitsIn(r) : [];
      if (!units.length) {
        if (last) feed.push(BATTLE_GROUND, { key: "" });
        forget();
        return;
      }
      const view = wideRenderer(m)?.map;
      // The chosen squares flash in palette line 1; a fade moves the other lines too.
      const { cram } = m.vdp;
      const brightness = cramBrightnessSum(cram, 32) + cramBrightnessSum(cram.subarray(0, 16));
      still = view instanceof ForceView && view.matched && brightness === light && brightness > 0 ? still + 1 : 0;
      light = brightness;
      if (still < 4) return;
      const columns = w * 3;
      // The ground is all on palette line 0; a walk or a target's squares are painted on line 1 ($AB9C),
      // which for some choices blanks every other square: such a field is not the ground.
      const word = (i: number) => u16(r, 0x5000 + 2 * i);
      const tile = (x: number, y: number) => word(y * columns + x) & 0x9fff;
      let [painted, blank, sum] = [false, false, 0];
      for (let i = 0; i < columns * h * 3; i++) {
        const n = word(i);
        if (!n) blank = true;
        else if (n & 0x6000) painted = true;
        sum = (Math.imul(sum, 31) + (n & 0x9fff)) | 0;
      }
      // The sum: ground that gives way or a door that opens is sent again.
      const key = [r[0x9c00], r[0x9c01], r[0x9c03], w, h, sum].join(".");
      if (key !== last && !(painted && blank)) {
        last = key;
        feed.push(BATTLE_GROUND, { key }, picture(m, { key: areaKey(r), columns, rows: h * 3 }, null, tile));
      }
      if (units.some((u) => !known.has(u))) {
        for (const u of units) known.add(u);
        feed.push(BATTLE_UNITS, {}, spriteSheet(m));
      }
    },
  };
}

export function townWatch(m: Genesis, feed: WatchFeed, style: GameWatch): GameWatch {
  let last = "",
    light = -1,
    still = 0;
  function clear() {
    if (last) feed.push(TOWN_MAP, { key: "" });
    last = "";
    light = -1;
    still = 0;
  }
  return {
    reset() {
      style.reset();
      clear();
    },
    afterFrame() {
      style.afterFrame();
      const view = wideRenderer(m)?.map;
      if (!(view instanceof ForceView) || !view.town || feed.holding) {
        clear();
        return;
      }
      const town = view.town;
      if (town.key !== areaKey(m.ram) || !view.explored.grid(town.key)) {
        clear();
        return;
      }
      const brightness = cramBrightnessSum(m.vdp.cram);
      still = brightness === light ? still + 1 : 0;
      light = brightness;
      // A fade changes the palette while the layout already matches.
      if (still < 5 || m.frame % 6 !== 0) return;
      const stamp = [town.key, town.version, u16(m.ram, 0xf8d2)].join("/");
      if (stamp === last) return;
      last = stamp;
      feed.push(
        TOWN_MAP,
        { key: String(town.key) },
        picture(m, town, view.explored.grid(town.key)!.cells, (x, y) => view.tile(1, x, y)),
      );
    },
  };
}

// The whole table as one picture for the second screen: the game's own map with everything that stands still on it, and
// beside it one look of each kind of thing that moves, so that the page can put those where they are now. It is made a
// few rows a frame, and again when something on the table changed.
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import { ART_MAP_EVENT, composeCell, encodeArtMap } from "../shared/artmap.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { AWAY, ball, entry, HEIGHT, kindRecord, pieces, sameCode, type Thing, things, tableStamp, WIDTH } from "./table.ts";

/** A look of a moving thing: a square with the thing's own middle in it. They stand in a column right of the table. */
export const LOOK = 48;
const LOOKS = Math.floor(HEIGHT / LOOK);
export const ACROSS = WIDTH + LOOK;
/** Nothing there: a colour number no sprite uses for a pixel of its own. */
const EMPTY = 0;

/** Kinds that are one and the same creature in its turns and poses; the first names them. The ball is the first of all. */
const FAMILIES = [
  [0x01, 0x02, 0x03, 0x18, 0x19],
  [0x0e, 0x0f, 0x10, 0x11, 0x13, 0x14, 0x15, 0x1a],
  [0x4b, 0x4c],
  [0x5a, 0x5b, 0x5c, 0x5d, 0x5e, 0x5f, 0x60, 0x61, 0x62],
  [0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x6b],
  [0x16, 0x17, 0x6c, 0x6d, 0x6e, 0x6f, 0x70],
  [0x7c],
  [0x79, 0x7a, 0x7b],
  [0x8c, 0x8d, 0x8e, 0x8f],
  [0x90, 0x91, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0x9b, 0x9c],
  [0x45],
  [0xac],
];
const FAMILY = new Map(FAMILIES.flatMap((kinds) => kinds.map((kind) => [kind, kinds[0]] as const)));
/** Which creature a moving thing is, or undefined for what stands still. */
export const family = (kind: number): number | undefined => FAMILY.get(kind);

/** Flippers are drawn at rest: left ones, right ones. */
const REST = new Map([
  [0x05, 0x24],
  [0x25, 0x24],
  [0x29, 0x24],
  [0x12, 0x26],
  [0x27, 0x26],
  [0x2a, 0x26],
]);
/** Sparks, puffs and the small lights that come and go: left out. */
const PASSING = new Set([0x3a, 0x50, 0x57, 0x58, 0x7d, 0xa0, 0xa1]);

const ROWS_A_FRAME = 5;
/** Frames between two looks at the table, and between two pictures. */
const LOOK_EVERY = 20;
const REST_FRAMES = 60;

/** The table is on the console's screen, lit. */
function up({ ram, vdp }: Genesis): boolean {
  if (ram[AWAY] !== 0 || vdp.reg[2] !== 0x30 || vdp.reg[4] !== 7 || vdp.reg[18] !== 0x99 || ball(ram) === null) return false;
  return (vdp.reg[1] & 0x40) !== 0 && vdp.cram.some((colour) => colour !== 0);
}

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  if (!sameCode(machine.rom)) return { afterFrame() {}, reset() {} };
  const session = Math.floor(Math.random() * 0x7fffffff).toString(36);
  let serial = 0;
  let made = "";
  let frames = 0;
  let since = REST_FRAMES;
  let row = -1;
  let next = "";
  const px = new Uint8Array(ACROSS * HEIGHT);
  const cell = new Uint8Array(64);

  /** What the picture shows, in short: the map, what stands still, and which creatures there are. */
  const now = (): string => {
    const { ram } = machine;
    const still: number[] = [];
    const moving = new Set<number>();
    for (const t of things(ram)) {
      const kin = FAMILY.get(t.kind);
      if (kin !== undefined) moving.add(kin);
      else if (!PASSING.has(t.kind)) still.push(REST.get(t.kind) ?? t.kind, t.x, t.y);
    }
    return [tableStamp(ram), u16(ram, 0xb496), ...still, "m", ...[...moving].sort((a, b) => a - b)].join();
  };

  const sprite = (put: (x: number, y: number, colour: number) => void, thing: Thing, x: number, y: number): void => {
    const { ram, rom, vdp } = machine;
    const rest = REST.get(thing.kind);
    const list: [number, number, number, number][] = [];
    pieces(
      rom,
      ram,
      rest === undefined ? u32(ram, thing.at) : kindRecord(rom, rest),
      rest === undefined ? u16(ram, thing.at + 0x42) : 0,
      x,
      y,
      (...p) => list.push(p),
    );
    // The first piece is in front.
    for (const [left, top, size, attr] of list.reverse()) {
      const wide = (size >> 2) + 1;
      const high = (size & 3) + 1;
      for (let j = 0; j < high * 8; j++)
        for (let i = 0; i < wide * 8; i++) {
          const fx = attr & 0x800 ? wide * 8 - 1 - i : i;
          const fy = attr & 0x1000 ? high * 8 - 1 - j : j;
          const tile = ((attr & 0x7ff) + (fx >> 3) * high + (fy >> 3)) & 0x7ff;
          const two = vdp.vram[tile * 32 + (fy & 7) * 4 + ((fx & 7) >> 1)];
          const colour = fx & 1 ? two & 15 : two >> 4;
          if (colour) put(left + i, top + j, ((attr >> 9) & 0x30) | colour);
        }
    }
  };

  /** Draws what stands still on the table, and one look of each creature beside it. */
  const furnish = (): void => {
    looks = [];
    const { ram } = machine;
    for (const thing of things(ram).reverse()) {
      const kin = FAMILY.get(thing.kind);
      if (kin === undefined) {
        if (PASSING.has(thing.kind)) continue;
        sprite(
          (x, y, colour) => {
            if (x >= 0 && y >= 0 && x < WIDTH && y < HEIGHT) px[y * ACROSS + x] = colour;
          },
          thing,
          thing.x,
          thing.y,
        );
      } else if (!looks.includes(kin) && looks.length < LOOKS) {
        const top = looks.push(kin) * LOOK - LOOK;
        sprite(
          (x, y, colour) => {
            if (x >= 0 && y >= 0 && x < LOOK && y < LOOK) px[(top + y) * ACROSS + WIDTH + x] = colour;
          },
          thing,
          LOOK / 2,
          LOOK / 2,
        );
      }
    }
  };

  const cellsX = ACROSS / 8;
  const cellsY = HEIGHT / 8;
  const seen = new Map<string, number>();
  const grid = new Uint16Array(cellsX * cellsY);
  const tiles = new Uint8Array(cellsX * cellsY * 64);
  let looks: number[] = [];

  /** One row of cells of the finished picture: each different cell is kept once. */
  const pack = (y: number): void => {
    for (let x = 0; x < cellsX; x++) {
      for (let j = 0; j < 8; j++) cell.set(px.subarray((y * 8 + j) * ACROSS + x * 8, (y * 8 + j) * ACROSS + x * 8 + 8), j * 8);
      const name = String.fromCharCode(...cell);
      let n = seen.get(name);
      if (n === undefined) {
        n = seen.size;
        seen.set(name, n);
        tiles.set(cell, n * 64);
      }
      grid[y * cellsX + x] = n;
    }
  };

  const send = (): void => {
    const key = `crue-${session}-${++serial}`;
    const cram = Uint16Array.from(machine.vdp.cram);
    const data = encodeArtMap({
      key,
      width: ACROSS,
      height: HEIGHT,
      cellsX,
      cellsY,
      cram,
      tiles,
      tileCount: seen.size,
      grid,
      shadowHighlight: false,
    });
    sink.push(ART_MAP_EVENT, { key, width: String(ACROSS), height: String(HEIGHT), looks: looks.join() }, data);
  };

  return {
    afterFrame() {
      frames++;
      since++;
      if (!up(machine)) {
        row = -1;
        return;
      }
      if (row < 0) {
        if (since < REST_FRAMES || frames % LOOK_EVERY !== 0) return;
        next = now();
        if (next === made) return;
        row = 0;
        px.fill(EMPTY);
      }
      // First the rows of the map, then what stands on it, then the rows once more to pack them.
      if (row >= cellsY) {
        for (const end = Math.min(2 * cellsY, row + ROWS_A_FRAME); row < end; row++) pack(row - cellsY);
        if (row < 2 * cellsY) return;
        send();
        made = next;
        row = -1;
        since = 0;
        return;
      }
      const { ram, vdp } = machine;
      for (const end = row + ROWS_A_FRAME; row < end; row++)
        for (let x = 0; x < WIDTH / 8; x++) {
          composeCell(vdp.vram, entry(ram, 0, x, row), entry(ram, 1, x, row), vdp.reg[7], false, cell, 0);
          for (let j = 0; j < 8; j++) px.set(cell.subarray(j * 8, j * 8 + 8), (row * 8 + j) * ACROSS + x * 8);
        }
      if (row < cellsY) return;
      furnish();
      seen.clear();
    },
    reset() {
      made = "";
      row = -1;
      since = REST_FRAMES;
    },
  };
}

/** The creatures whose looks an event of this file brings, in the order they stand in its picture. */
export const looksOf = (event: HookEvent): number[] => (event.fields.looks ? event.fields.looks.split(",").map(Number) : []);

// US cartridge. The counters started from public cheat codes, then were read in the code that draws
// the status window ($A5BC to $A6EC); the player pointer is the long at $FF5EC2 ($A8CA). This
// panel follows play, including the cartridge's demos.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { ART_MAP_EVENT, artMapWatch, cramBrightnessSum, decodeArtMap, encodeArtMap, rememberArtPicture } from "../shared/artmap.ts";
import { u16, u32, s16 } from "../shared/bytes.ts";
import { type Area, CAMERA_X, CAMERA_Y, CRATE, DOOR, entry, fixtures, leads, maze, room, sameCode, sceneNumber, wayOut } from "./level.ts";
import { FIXTURES_OUT } from "./sprites.ts";

/** The game's copy of the window's height: 3 in play, more while paused. */
export const WINDOW_ROWS = 0x66;
export function status(ram: Uint8Array) {
  const round = ram[0x37a6] + 1,
    health = ram[0x37e9],
    max = ram[0x37e8];
  if ((ram[WINDOW_ROWS] !== 3 && ram[WINDOW_ROWS] !== 12) || !max || health > max || round > 7 || ram[0x37e0] > 9) return null;
  return { round, health, max, lives: ram[0x37e0], stars: ram[1] & 128 ? 999 : u16(ram, 0x37e2), magic: ram[0x37e6] };
}

export type Point = { x: number; y: number; hit: boolean };
export type View = {
  stats: ReturnType<typeof status>;
  trail: Point[];
  camera: { x: number; y: number } | null;
};

// Recent movement. Local coordinates reset at checkpoints, so never connect two scenes or the
// sides of a time jump.
export function follow() {
  let points: Point[] = [],
    previous = -1,
    lastHealth = 0,
    scene = -1,
    lives = -1;
  return (ram: Uint8Array, frame: number): View => {
    const stats = status(ram),
      ptr = u32(ram, 0x5ec2),
      now = sceneNumber(ram);
    if (!stats || now < 0 || ptr !== 0xff412e) {
      points = [];
      previous = -1;
      return { stats, trail: [], camera: null };
    }
    const x = s16(ram, (ptr & 65535) + 32),
      y = s16(ram, (ptr & 65535) + 36);
    const camera = { x: s16(ram, CAMERA_X), y: s16(ram, CAMERA_Y) };
    const last = points.at(-1);
    if (
      previous < 0 ||
      frame < previous ||
      frame - previous > 60 ||
      now !== scene ||
      lives !== stats.lives ||
      (last && (Math.abs(last.x - x) > 320 || Math.abs(last.y - y) > 224))
    )
      points = [];
    const hit = points.length > 0 && stats.health < lastHealth;
    if (hit || !points.length || last?.x !== x || last.y !== y) points = [...points.slice(-255), { x, y, hit }];
    scene = now;
    previous = frame;
    lastHealth = stats.health;
    lives = stats.lives;
    return { stats, trail: points, camera };
  };
}

/** What a map of the scene marks. Places are pixels of its picture. */
export interface Ground {
  scene: number;
  round: number;
  /** The part of the round, or the room of the maze, from 1. */
  part: number;
  area: Area;
  /** Crates not yet broken, and what each holds, 0 to 7. */
  crates: { x: number; y: number; holds: number }[];
  /** Doors of the maze: the room each comes out in, from 1, or 0 for the guardian. */
  doors: { x: number; y: number; to: number; way: boolean }[];
}

export function ground(rom: Uint8Array, ram: Uint8Array): Ground | null {
  const area = sameCode(rom) ? room(ram) : null;
  if (!area) return null;
  const scene = sceneNumber(ram);
  const out = u32(ram, FIXTURES_OUT);
  // A crate in the picture is marked as started, like a broken one: the one that stands has its thing.
  const standing = new Set<number>();
  for (let p = 0x5eda, n = 0; u16(ram, p) === 0xff && n < 40; n++) {
    const at = u16(ram, p + 2);
    standing.add(u16(ram, at + 0x2a));
    p = at + 0x50;
  }
  const way = wayOut(rom, scene);
  const crates: Ground["crates"] = [];
  const doors: Ground["doors"] = [];
  for (const f of fixtures(rom, scene)) {
    const x = f.x - area.left;
    const y = f.y - area.top;
    if (x < 0 || y < 0 || x >= area.width || y > area.height) continue;
    if (f.kind === CRATE && (!((out >>> f.number) & 1) || standing.has(f.number))) crates.push({ x, y: y - 12, holds: f.detail & 7 });
    if (f.kind === DOOR && maze(scene)) doors.push({ x, y: y - 24, to: leads(f) + 1, way: f.number === way });
  }
  return { scene, round: (scene >> 6) + 1, part: partOf(scene), area, crates, doors };
}

/** The parts of a round are counted through its sections. In the maze a room keeps its number. */
const BEFORE: readonly (readonly number[])[] = [
  [0, 3, 6],
  [0, 1, 4],
  [0, 3, 4],
  [0, 1, 4],
  [0, 4, 8],
  [0, 0, 8],
  [0, 4, 8],
];
const partOf = (scene: number): number => BEFORE[scene >> 6][(scene >> 3) & 7] + (scene & 7) + 1;

/** The colour of the open air on the map, as the chip keeps colours: the ground in many scenes is black. */
const AIR = 0x0842;

/** The scene's ground as a picture, made when the scene lights up and again when the ground has changed after a black screen. */
export function groundWatch(machine: Genesis, feed: WatchFeed): GameWatch {
  let at: Area | null = null;
  const bare = machine.vdp.reg.slice();
  const vdp = Object.create(machine.vdp, { reg: { value: bare } }) as Genesis["vdp"];
  // The same machine, but the colour behind everything is the first of the palette, which no tile can have.
  const plain = Object.create(machine, { vdp: { value: vdp } }) as Genesis;
  const sink: WatchFeed = {
    get holding() {
      return feed.holding;
    },
    push(kind, fields, data) {
      const picture = kind === ART_MAP_EVENT && data ? decodeArtMap(Uint8Array.from(data)) : null;
      if (!picture) return feed.push(kind, fields, data);
      picture.cram[0] = AIR;
      const bytes = encodeArtMap(picture);
      rememberArtPicture(picture.key, bytes);
      feed.push(kind, fields, bytes);
    },
  };
  const watch = artMapWatch({
    areaSize: (_rom, ram) => {
      at = room(ram);
      return at && [at.width, at.height & ~7];
    },
    areaKey: (_rom, ram) => "scene " + sceneNumber(ram),
    inPlay: (m) => sameCode(m.rom) && (m.vdp.reg[1] & 0x40) !== 0 && room(m.ram) !== null,
    // Water, lamps and lava go round in the other palettes all the time.
    settleSum: (cram) => cramBrightnessSum(cram) - cramBrightnessSum(cram, 16),
    // The ground alone: what is behind it moves at a speed of its own. Asked for both planes, one entry for both.
    cell: (rom, ram, _layer, x, y) => (at ? entry(rom, ram, x + at.left / 8, y + at.top / 8) : 0),
  })(plain, sink);
  return {
    reset: () => watch.reset?.(),
    afterFrame() {
      bare.set(machine.vdp.reg);
      bare[7] = 0;
      watch.afterFrame();
    },
  };
}

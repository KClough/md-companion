// Whole figures past the console's picture, for the three Streets of Rage games, against what each
// game draws by itself. A twin of the plain console plays the same buttons, but whenever the game is
// about to build its sprite list the camera is moved 96 pixels to one side, and put back once the
// list is built. So the game itself draws, within its own picture, the figures that stand past its
// edge. The wide picture must show the same pixels, 96 further out, and no others.
// (The twin is changed by the test alone. The wide machine is not.)

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { versionRegister } from "../../../machine/src/game.ts";
import type { GameModule } from "../../../machine/src/game.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { drawWide } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16, u32 } from "../../shared/bytes.ts";

const WIDTH = 480;
const HEIGHT = 270;
const SIDE = (WIDTH - 320) / 2;
const TOP = (HEIGHT - 224) >> 1;
/** Farther than the margin is wide, so that a piece in it is one the game does not drop. */
const SHIFT = 96;
/** A second twin's, for places where a lamp post or a sign stands in front of the first one's figures. */
const SECOND = 120;
/** The counters' lines, and what hangs under them. */
const FROM_LINE = 48;
/** The wide picture waits 45 frames before it grows. */
export const GROW = 50;

/** Where a game builds its list, and how the test moves the camera for it. */
export type Camera =
  /** The words it takes the camera from; sign 1 when a larger one moves the figures to the left. */
  | { readonly start: number; readonly words: readonly number[]; readonly sign: 1 | -1 }
  /**
   * For a game that keeps each figure's place in the picture and moves the camera by it: the
   * instruction after that place is stored. The place is in d2, the figure at a0; bit 1 of its
   * second byte marks one that does not go with the camera.
   */
  | { readonly placed: number };

export interface Seen {
  /** Pixels of figures the game draws there, in the frames looked at. */
  figures: number;
  /** Of these, the ones the wide picture shows in the same colour. */
  same: number;
  /** Figure pixels in the margins where neither twin shows that colour. */
  stray: number;
  /** Pixels of the console's own part, below the counters, that are not the plain console's. */
  middle: number;
}

/** Draw no sprite at all: the chip's table is emptied as the picture starts. */
function withoutSprites(machine: Genesis): void {
  const r = machine.renderer!;
  const draw = r.renderLine.bind(r);
  r.renderLine = (y) => {
    if (y === 0) {
      const { vdp } = machine;
      const table = (vdp.reg[5] & 0x7e) << 9;
      vdp.vram.fill(0, table, table + 640);
      vdp.sat.fill(0);
    }
    draw(y);
  };
}

/** Build every list with the camera `by` pixels to the right. */
function withCamera(machine: Genesis, camera: Camera, by: number): void {
  if ("placed" in camera) {
    machine.onExec(camera.placed, ({ cpu, ram }) => {
      if (!(ram[(cpu.r[8] + 1) & 0xffff] & 2)) cpu.r[2] = (cpu.r[2] & ~0xffff) | ((cpu.r[2] - by) & 0xffff);
    });
    return;
  }
  const { start, words, sign } = camera;
  let kept: number[] | null = null;
  const back = (g: Genesis) => {
    if (!kept) return;
    words.forEach((at, i) => {
      g.ram[at] = kept![i] >> 8;
      g.ram[at + 1] = kept![i];
    });
    kept = null;
  };
  machine.onExec(start, (g) => {
    if (kept) return;
    const before = words.map((at) => u16(g.ram, at));
    words.forEach((at, i) => {
      const moved = before[i] + by * sign;
      g.ram[at] = moved >> 8;
      g.ram[at + 1] = moved;
    });
    kept = before;
    g.onExec(u32(g.ram, g.cpu.r[15] & 0xffff) & 0xffffff, back);
  });
}

/** Play `frames` frames from a state, GROW of them unseen, and compare the margins with the game's own figures. */
export function margins(
  rom: Uint8Array,
  version: number | undefined,
  game: GameModule,
  camera: Camera,
  state: MachineState,
  buttons: readonly number[],
  frames: number,
): Seen {
  const plain = (by: number) => {
    const g = new Genesis(rom, { sound: true, version, render: true });
    if (by) withCamera(g, camera, by);
    else withoutSprites(g);
    return g;
  };
  const wide = (sprites: boolean) => {
    const g = new Genesis(rom, { sound: true, version, render: drawWide });
    const view = game.wideView!(g)!;
    view.viewWidth = WIDTH;
    view.viewHeight = HEIGHT;
    if (!sprites) withoutSprites(g);
    return { g, view };
  };
  const twins = [plain(-SHIFT), plain(SHIFT)];
  const seconds = [plain(-SECOND), plain(SECOND)];
  const bare = plain(0);
  const lead = new Genesis(rom, { sound: true, version, render: true });
  const [shown, empty] = [wide(true), wide(false)];
  const all = [...twins, ...seconds, bare, lead, shown.g, empty.g];
  for (const g of all) g.restore(state);
  const seen: Seen = { figures: 0, same: 0, stray: 0, middle: 0 };
  let first: { state: MachineState; picture: Uint32Array } | null = null;
  for (let f = 0; f < frames; f++) {
    const before = f === GROW ? shown.g.snapshot() : null;
    shown.view.beforeFrame();
    empty.view.beforeFrame();
    for (const g of all) {
      g.setButtons(0, buttons[f]);
      g.runFrame();
    }
    assert.equal(Buffer.compare(lead.ram, shown.g.ram), 0, `frame ${f}: the memory is the plain game's`);
    if (f < GROW) continue;
    const picture = shown.g.renderer!.pixels;
    if (before) first = { state: before, picture: picture.slice() };
    const scenery = empty.g.renderer!.pixels;
    assert.equal(shown.g.renderer!.outWidth, WIDTH, `frame ${f}: wide`);
    const planes = bare.renderer!.pixels;
    const console320 = lead.renderer!.pixels;
    for (let at = FROM_LINE * 320; at < 224 * 320; at++) {
      const to = (Math.floor(at / 320) + TOP) * WIDTH + SIDE + (at % 320);
      if ((console320[at] ^ picture[to]) & 0xffffff) seen.middle++;
    }
    twins.forEach((twin, side) => {
      const own = twin.renderer!.pixels;
      const other = seconds[side].renderer!.pixels;
      const further = side ? SECOND - SHIFT : SHIFT - SECOND;
      const by = side ? SHIFT : -SHIFT;
      const from = side ? 320 : -SIDE;
      for (let y = FROM_LINE; y < 224; y++)
        for (let x = from; x < from + SIDE; x++) {
          const at = y * 320 + x - by;
          const to = (y + TOP) * WIDTH + SIDE + x;
          const colour = picture[to] & 0xffffff;
          if (own[at] !== planes[at]) {
            seen.figures++;
            if ((own[at] & 0xffffff) === colour) seen.same++;
          } else if (colour !== (scenery[to] & 0xffffff) && colour !== (own[at] & 0xffffff) && colour !== (other[at - further] & 0xffffff))
            seen.stray++;
        }
    });
  }
  // Back to the first frame looked at, as Rewind and a loaded state do: the same picture again.
  assert.ok(first);
  shown.g.restore(first.state);
  shown.view.beforeFrame();
  shown.g.setButtons(0, buttons[GROW]);
  shown.g.runFrame();
  const again = shown.g.renderer!.pixels;
  assert.equal(
    first.picture.findIndex((colour, at) => colour !== again[at]),
    -1,
    "the same picture after going back",
  );
  return seen;
}

/** The game's verified copies, with the console each one is for. */
export function verified(game: GameModule) {
  return findGames()
    .filter((g) => g.known.game.id === game.id)
    .flatMap((g) => g.copies ?? [])
    .filter((c) => c.identity.support === "supported")
    .map((c) => {
      const rom = cartridgeImage(new Uint8Array(readFileSync(c.path)));
      return { name: c.identity.version ?? c.path, rom, version: versionRegister(game.region?.(rom)) };
    });
}

/** The state `frame` frames into a list, from power-on. */
export function stateAt(rom: Uint8Array, version: number | undefined, buttons: readonly number[], frame: number): MachineState {
  const g = new Genesis(rom, { sound: true, version });
  for (let f = 0; f < frame; f++) {
    g.setButtons(0, buttons[f]);
    g.runFrame();
  }
  return g.snapshot();
}

/** What must hold in every frame looked at. */
export function assertWhole(seen: Seen): void {
  assert.ok(seen.figures > 5000, `figures stand past the old edge (${seen.figures} pixels)`);
  assert.equal(seen.same, seen.figures, "every pixel of them is shown");
  assert.equal(seen.stray, 0, "and no figure where the game has none");
  assert.equal(seen.middle, 0, "the console's own part is the console's");
}

/** The buttons of a list, one entry a frame. */
export function frameButtons(log: readonly (readonly [number, string])[]): number[] {
  return log.flatMap(([n, b]) => Array<number>(n).fill(buttonMask(b)));
}

// The wide view through a door, frame by frame. On every frame of a door that stays lit: the
// picture has the size asked for, its middle is the console's own picture (a second machine at
// the console's size is run beside it), and every pixel beside the middle is the old room's or
// the new one's, both layers, by a second drawing that shares no code with the wide view
// (redraw.ts). A door that goes dark is at the console's size while it is dark, and no longer.
// Button presses only, except the last test: a diagnostic that changes a cell of video memory.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { versionRegister } from "../../../machine/src/game.ts";
import { Genesis, type MachineState } from "../../../machine/src/genesis.ts";
import { PLANE_CELLS } from "../../../machine/src/render.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { REWIND_EVERY, RewindHistory } from "../../../player/rewind.ts";
import { drawWide } from "../../../wideview/render.ts";
import { MAIN, localPath } from "../../shared/localdata.ts";
import { GRANDMOTHER_TO_ALTAR_ROAD } from "../bot/wayback.ts";
import { game } from "../module.ts";
import type { MonsterWorld4WideView } from "../wideview.ts";
import { doorTo, goThrough, standsIn } from "./madeup.ts";
import { before, Circle, checkSides, middleDiffers } from "./redraw.ts";

const dir = join(MAIN, "genesis-roms", "Monster World IV");
const copies = existsSync(dir)
  ? readdirSync(dir)
      .filter((name) => /\.(gen|md|bin)$/i.test(name))
      .map((name) => {
        const rom = new Uint8Array(readFileSync(join(dir, name)));
        return { rom, version: game.identify(rom).version };
      })
  : [];
const mini = "Official English (Genesis Mini)";
const RIGHT = 8,
  LEFT = 4,
  UP = 1,
  DOWN = 2;
/** A picture counts as lit at this mean brightness (0 to 255) of the console's picture below its status bar. */
const LIT = 40;

/** Mean brightness of the console's picture below its status bar. */
function brightness(m: Genesis): number {
  const r = m.renderer!;
  let sum = 0;
  for (let y = 32; y < 224; y++)
    for (let x = 0; x < 256; x++) {
      const v = r.pixels[y * r.outWidth + x];
      sum += (v & 255) + ((v >> 8) & 255) + ((v >> 16) & 255);
    }
  return sum / (192 * 256 * 3);
}

/** Work RAM of the room being left, or of several rooms. */
type Rooms = Uint8Array | readonly Uint8Array[];

/** What a stretch of proved frames added up to. */
function tally() {
  return {
    frames: 0,
    /** Frames drawn at the console's size, the first and last of them, and how many pixels of those differ from the console machine's. */
    narrow: 0,
    firstNarrow: -1,
    lastNarrow: -1,
    narrowDiffers: 0,
    /** Frames on which the console's picture was not lit, and the darkest frame's brightness. */
    dark: 0,
    darkest: 255,
    /** Pixels of the wide frames' middles that differ from the console machine's. */
    middle: 0,
    /** Side pixels compared, and those that are neither room's. */
    checked: 0,
    wrong: 0,
    /** Wide frames whose sides showed only the old room where the rooms differ, and both rooms. */
    onlyOld: 0,
    both: 0,
    /** On the last wide frame: side pixels that can only be the old room's, and only the new one's. */
    lastOld: 0,
    lastFresh: 0,
  };
}

/** A wide machine and a console-sized one from the same saved position, given the same buttons. */
function pair(rom: Uint8Array, file: string, width = 400, height = 224) {
  const version = versionRegister(game.region?.(rom));
  const state = () => decodeState(new Uint8Array(readFileSync(file))) as MachineState;
  const m = new Genesis(rom, { sound: false, render: drawWide, version });
  m.restore(state());
  const plain = new Genesis(rom, { sound: false, render: true, version });
  plain.restore(state());
  const wv = game.wideView!(m) as MonsterWorld4WideView;
  wv.viewWidth = width;
  wv.viewHeight = height;
  const rgb = (m.renderer as unknown as { rgb: Uint32Array }).rgb;
  let sum = tally();
  /** The game's own circle, where the two rooms differ in size. */
  let circle: Circle | null = null;
  /** Looks at the frame both machines have just drawn. `now`: the wide machine before that frame. */
  const look = (now: ReturnType<typeof before>, old: Rooms) => {
    const at = sum.frames++;
    const light = brightness(plain);
    if (light < LIT) sum.dark++;
    if (light < sum.darkest) sum.darkest = light;
    const r = m.renderer!;
    if (wv.scene !== "level" || r.outWidth !== width || r.outHeight !== height) {
      sum.narrow++;
      if (sum.firstNarrow < 0) sum.firstNarrow = at;
      sum.lastNarrow = at;
      const p = plain.renderer!;
      if (r.outWidth !== p.outWidth || r.outHeight !== p.outHeight) sum.narrowDiffers += p.outWidth * p.outHeight;
      else for (let i = 0; i < p.outWidth * p.outHeight; i++) if (r.pixels[i] !== p.pixels[i]) sum.narrowDiffers++;
      return;
    }
    sum.middle += middleDiffers(m, plain);
    const c = checkSides(m, now, old, rgb, 8, circle);
    sum.checked += c.checked;
    sum.wrong += c.wrong;
    if (c.old > 0 && c.fresh === 0) sum.onlyOld++;
    if (c.old > 0 && c.fresh > 0) sum.both++;
    sum.lastOld = c.old;
    sum.lastFresh = c.fresh;
  };
  return {
    m,
    plain,
    wv,
    look,
    /** From here on the sides are judged by the game's circle too. `opening`: a door taken with Up. */
    follow(opening: boolean) {
      circle = new Circle(opening);
    },
    /** Holds the buttons on both machines. With `old` (work RAM of the room being left), every frame is looked at. */
    play(buttons: number, frames: number, old?: Rooms, each?: () => void) {
      m.setButtons(0, buttons);
      plain.setButtons(0, buttons);
      for (let i = 0; i < frames; i++) {
        wv.beforeFrame();
        each?.();
        const now = old ? before(m) : null;
        if (now) circle?.next(now.ram);
        m.runFrame();
        plain.runFrame();
        if (old) look(now!, old);
      }
    },
    /** The tally since the last call. */
    take() {
      const done = sum;
      sum = tally();
      return done;
    },
    /** True when the two machines' work RAM is the same. */
    sameRam: () => Buffer.compare(m.ram, plain.ram) === 0,
  };
}

/** What every frame of a lit door must add up to; the counts that say the wipe was seen are checked apart. */
function lit(sum: ReturnType<typeof tally>, frames: number) {
  assert.deepEqual(
    { frames: sum.frames, narrow: sum.narrow, dark: sum.dark, middle: sum.middle, wrong: sum.wrong, lastOld: sum.lastOld },
    { frames, narrow: 0, dark: 0, middle: 0, wrong: 0, lastOld: 0 },
  );
}

for (const [name, version] of [
  ["village-mini", mini],
  ["village-japan", "Japan"],
  ["village-fan", "Fan English 1.02"],
]) {
  const file = localPath(`states/monster-world-4/${name}.state`);
  const copy = copies.find((c) => c.version === version);
  test(`${version}: every frame of the house door is lit, wide, the console's own in the middle and one of the two rooms at the sides`, {
    skip: !copy || !existsSync(file),
  }, () => {
    const p = pair(copy!.rom, file);
    p.play(0, 35);
    p.play(RIGHT, 172);
    p.play(0, 12);
    assert.equal(p.m.ram[0xcbb5], 0, "in the village");
    const village = p.m.ram.slice();
    p.play(UP, 8, village);
    p.play(0, 200, village);
    const door = p.take();
    lit(door, 208);
    assert.ok(door.checked >= 208 * 27000, `only ${door.checked} side pixels were compared`);
    assert.ok(door.onlyOld >= 60, `the sides showed only the old room on ${door.onlyOld} frames`);
    assert.ok(door.both >= 8, `the sides showed both rooms on ${door.both} frames`);
    assert.ok(door.lastFresh > 0, "the sides end on the new room");
    assert.equal(p.m.ram[0xcbb5], 1, "in the house");
    assert.equal(p.plain.ram[0xcbb5], 1, "in the house on the console machine");
    assert.ok(p.sameRam(), "work RAM differs between the wide machine and the console machine");
    // With nothing but the house to compare with: the sides are the house's.
    p.play(0, 30, p.m.ram.slice());
    const after = p.take();
    assert.deepEqual({ narrow: after.narrow, middle: after.middle, wrong: after.wrong }, { narrow: 0, middle: 0, wrong: 0 });
    assert.ok(after.checked >= 30 * 27000);
  });
}

const official = copies.find((c) => c.version === mini);
const grandmother = localPath("states/monster-world-4/grandmother.state");
const village = localPath("states/monster-world-4/village-mini.state");
const ready = !!official && existsSync(grandmother) && existsSync(village);

// Grandmother's left door, out (the new room closes on the door from the picture's corners) and back in (it grows from the door).
for (const [width, height] of [
  [400, 224],
  [480, 270],
  [640, 360],
  [960, 540],
]) {
  test(`both wipes at ${width}x${height}: every frame of the two doors is wide and made of the two rooms only`, { skip: !ready }, () => {
    const p = pair(official!.rom, grandmother, width, height);
    p.play(0, 35);
    p.play(LEFT, 101);
    p.play(0, 12);
    assert.equal(p.m.ram[0xcbb5], 8, "in Grandmother's room");
    const inside = p.m.ram.slice();
    p.play(DOWN, 2, inside);
    p.play(0, 152, inside);
    const out = p.take();
    lit(out, 154);
    assert.ok(out.onlyOld >= 8 && out.both >= 4, `the closing wipe was seen on ${out.onlyOld} and ${out.both} frames`);
    assert.equal(p.m.ram[0xcbb5], 1, "in the crystal room");
    p.play(LEFT, 40);
    p.play(0, 64);
    p.play(RIGHT, 40);
    p.play(0, 64);
    const crystal = p.m.ram.slice();
    p.play(UP, 2, crystal);
    p.play(0, 152, crystal);
    const back = p.take();
    lit(back, 154);
    assert.ok(back.onlyOld >= 8 && back.both >= 4, `the growing wipe was seen on ${back.onlyOld} and ${back.both} frames`);
    assert.equal(p.m.ram[0xcbb5], 8, "back in Grandmother's room");
    assert.ok(out.checked + back.checked >= 308 * 27000);
    assert.ok(p.sameRam());
  });
}

// A made-up case, not play (madeup.ts): the one lit door between rooms of different width. Where one room has ended,
// black is right only by the game's own circle, and past the smaller new room it comes at once when the circle
// reaches the wall.
for (const [name, room, button] of [
  ["into a wider room", 8, DOWN],
  ["into a narrower room", 9, UP],
] as const)
  test(`made-up case: the Royal Palace, ${name}: every side pixel is the right room's, black past its wall`, { skip: !ready }, () => {
    const p = pair(doorTo(official!.rom, 4, room, 64, 160), grandmother);
    p.play(0, 20);
    goThrough(p.m.ram);
    goThrough(p.plain.ram);
    for (let i = 0, steady = 0; steady < 90 && i < 1000; i++) {
      p.play(0, 1);
      steady = p.wv.scene === "level" && standsIn(p.m.ram, 4, room) ? steady + 1 : 0;
    }
    assert.ok(standsIn(p.m.ram, 4, room) && p.wv.scene === "level", "standing at the door, wide");
    const old = p.m.ram.slice();
    p.follow(button === UP);
    p.play(button, 2, old);
    p.play(0, 152, old);
    const door = p.take();
    lit(door, 154);
    assert.equal(p.m.ram[0xcbb5], room === 8 ? 9 : 8, "through the door");
    assert.ok(door.checked >= 154 * 14000, `only ${door.checked} side pixels were compared`);
    assert.ok(p.sameRam());
  });

test("turning back at once: both doors are wide and made of two rooms only, at 536 wide", { skip: !ready }, () => {
  const p = pair(official!.rom, village, 536);
  p.play(0, 35);
  p.play(RIGHT, 172);
  p.play(0, 12);
  const outside = p.m.ram.slice();
  p.play(UP, 8, outside);
  p.play(0, 94, outside);
  const first = p.take();
  assert.deepEqual({ narrow: first.narrow, middle: first.middle, wrong: first.wrong }, { narrow: 0, middle: 0, wrong: 0 });
  assert.equal(p.m.ram[0xcbb5], 1, "in the house");
  assert.ok(first.lastOld > 0, "the first wipe is still crossing the sides");
  // Three frames into free play Asha goes straight back out: the sides may still hold the village from the first door.
  const rooms = [p.m.ram.slice(), outside];
  p.play(DOWN, 2, rooms);
  p.play(0, 160, rooms);
  lit(p.take(), 162);
  assert.equal(p.m.ram[0xcbb5], 0, "back in the village");
});

for (const told of [true, false]) {
  test(`a state loaded in the middle of a wipe (${told ? "the view is told" : "the view sees the frame count jump"}): console size, or the loaded room alone at the sides`, {
    skip: !ready,
  }, () => {
    const p = pair(official!.rom, grandmother);
    p.play(0, 35);
    p.play(LEFT, 101);
    p.play(0, 12);
    p.play(DOWN, 2);
    p.play(0, 40);
    for (const machine of [p.m, p.plain]) machine.restore(decodeState(new Uint8Array(readFileSync(village))) as MachineState);
    if (told) p.wv.stateLoad?.(null);
    p.play(0, 80, p.m.ram.slice());
    const sum = p.take();
    assert.deepEqual({ narrowDiffers: sum.narrowDiffers, middle: sum.middle, wrong: sum.wrong }, { narrowDiffers: 0, middle: 0, wrong: 0 });
    // Told, the picture stays wide; untold, it is at the console's size until half a second of play has been seen.
    assert.equal(sum.narrow, told ? 0 : 31);
    if (!told) assert.equal(sum.lastNarrow, 30, "the console's size came back after the picture had grown");
    assert.ok(sum.checked >= 49 * 15000, `only ${sum.checked} side pixels were compared`);
    assert.equal(p.wv.scene, "level");
  });
}

test("Rewind held through a door, as the player does it: console size or one of the two rooms, and the door is wide again afterwards", {
  skip: !ready,
}, () => {
  const p = pair(official!.rom, village);
  const start = p.m.frame;
  const history = new RewindHistory(600);
  const keep = () => {
    if (p.m.frame % REWIND_EVERY === 0) history.push(p.m.snapshot(), p.m.frame, "");
  };
  p.play(0, 35, undefined, keep);
  p.play(RIGHT, 172, undefined, keep);
  p.play(0, 12, undefined, keep);
  const outside = p.m.ram.slice();
  // Into the door as far as the middle of its wipe.
  p.play(UP, 8, outside, keep);
  p.play(0, 77, outside, keep);
  const forwards = p.take();
  assert.deepEqual({ narrow: forwards.narrow, wrong: forwards.wrong }, { narrow: 0, wrong: 0 });
  assert.ok(forwards.onlyOld > 60, "the old room is still at the sides");
  // Eighty steps back: each puts the machine at an older moment and runs one frame from it, with no buttons.
  let steps = 0;
  for (; steps < 80 && history.stepBack(); steps++) {
    for (const machine of [p.m, p.plain]) machine.restore(history.restore() as MachineState);
    p.wv.forceConsole = false;
    p.wv.beforeFrame();
    const now = before(p.m);
    for (const machine of [p.m, p.plain]) {
      machine.setButtons(0, 0);
      machine.runFrame();
    }
    p.look(now, outside);
  }
  assert.equal(steps, 80);
  const back = p.take();
  assert.deepEqual(
    { narrowDiffers: back.narrowDiffers, middle: back.middle, wrong: back.wrong },
    { narrowDiffers: 0, middle: 0, wrong: 0 },
  );
  assert.equal(back.firstNarrow, 0, "the first step back already leaves the door");
  assert.ok(back.narrow < 80, "half a second of rewound play brings the bigger picture back");
  assert.equal(back.lastNarrow, back.narrow - 1, "one stretch at the console's size");
  assert.equal(p.m.ram[0xcbb5], 0, "back in the village, before the door");
  // Let go: the rest of the walk is pressed again from that moment, and the same door is wide on every frame.
  const done = p.m.frame - start;
  assert.ok(done > 100 && done < 207, `rewound to frame ${done}`);
  p.play(RIGHT, 207 - done);
  p.play(0, 12);
  assert.equal(p.wv.scene, "level");
  const again = p.m.ram.slice();
  p.play(UP, 8, again);
  p.play(0, 200, again);
  lit(p.take(), 208);
  assert.equal(p.m.ram[0xcbb5], 1, "in the house");
});

test("a road's edge, which goes dark: console size for 18 frames, dark among them, wide and right before and after", {
  skip: !official || !existsSync(grandmother),
}, () => {
  const p = pair(official!.rom, grandmother);
  let frame = 0;
  let road = new Uint8Array(0);
  // The route as far as the first change of road, 2,259 frames in; proved from 60 frames before it to 90 after.
  for (const [buttons, frames] of GRANDMOTHER_TO_ALTAR_ROAD) {
    for (let i = 0; i < frames && frame < 2350; i++, frame++) {
      if (frame === 2200) road = p.m.ram.slice();
      p.play(buttons, 1, frame >= 2200 ? road : undefined);
    }
  }
  const sum = p.take();
  assert.equal(sum.frames, 150);
  assert.deepEqual(
    { narrow: sum.narrow, narrowDiffers: sum.narrowDiffers, middle: sum.middle, wrong: sum.wrong },
    { narrow: 18, narrowDiffers: 0, middle: 0, wrong: 0 },
  );
  assert.equal(sum.lastNarrow - sum.firstNarrow, 17, "the 18 frames are one stretch");
  assert.ok(sum.darkest < 1, `the darkest frame's brightness was ${sum.darkest}`);
  assert.equal(sum.lastOld, 0, "none of the last road at the sides");
  assert.equal(p.wv.scene, "level");
  assert.ok(p.sameRam());
});

// A diagnostic, not play: at the places tested every frame of a door passes the check, so the test
// makes one that fails by changing a cell of video memory on the wide machine. It shows what the code does
// then; it says nothing about any door of the game.
test("diagnostic (the test changes one cell of video memory): the door ends at the console's size, and the same door then keeps that size from its start", {
  skip: !ready,
}, () => {
  const p = pair(official!.rom, grandmother);
  p.play(0, 35);
  p.play(LEFT, 101);
  p.play(0, 12);
  const inside = p.m.ram.slice();
  p.play(DOWN, 2, inside);
  p.play(0, 28, inside);
  assert.equal(p.take().narrow, 0);
  // The cell under the middle of the picture's bottom row, on the wide machine only: a tile of neither room.
  const vdp = p.m.vdp;
  const across = PLANE_CELLS[vdp.reg[16] & 3];
  const down = PLANE_CELLS[(vdp.reg[16] >> 4) & 3];
  const table = (vdp.reg[13] & 0x3f) << 10;
  const scroll = (vdp.vram[table + 216 * 4] << 8) | vdp.vram[table + 216 * 4 + 1];
  const column = ((128 - scroll) & (across * 8 - 1)) >> 3;
  const row = ((216 + vdp.vsram[0]) & (down * 8 - 1)) >> 3;
  const cell = ((vdp.reg[2] & 0x38) << 10) + (row * across + column) * 2;
  const was = vdp.vram[cell + 1];
  vdp.vram[cell + 1] = was ^ 0x55;
  p.play(0, 1, inside);
  // Put back, unless the game has drawn that cell itself meanwhile.
  if (vdp.vram[cell + 1] === (was ^ 0x55)) vdp.vram[cell + 1] = was;
  p.play(0, 121, inside);
  const broken = p.take();
  assert.equal(broken.narrow, 93, "console size from the changed frame until half a second after the door");
  assert.equal(broken.firstNarrow, 0);
  assert.equal(p.m.ram[0xcbb5], 1, "in the crystal room");
  // Wide again in play; back through the other side of the same doorway (another door: wide), then out by the first again.
  p.play(0, 40);
  p.play(LEFT, 40);
  p.play(0, 64);
  p.play(RIGHT, 40);
  p.play(0, 64);
  assert.equal(p.wv.scene, "level");
  const crystal = p.m.ram.slice();
  p.play(UP, 2, crystal);
  p.play(0, 152, crystal);
  lit(p.take(), 154);
  const again = p.m.ram.slice();
  p.play(0, 20, again);
  assert.equal(p.take().narrow, 0);
  p.play(DOWN, 2, again);
  p.play(0, 152, again);
  const second = p.take();
  assert.ok(second.narrow >= 90, `console size on ${second.narrow} of the door's 154 frames`);
  assert.equal(second.lastNarrow - second.firstNarrow + 1, second.narrow, "one stretch at the console's size");
  assert.ok(second.firstNarrow <= 2, `the door was wide for its first ${second.firstNarrow} frames`);
  assert.deepEqual({ wrong: broken.wrong + second.wrong, middle: broken.middle + second.middle }, { wrong: 0, middle: 0 });
});

// The wide view through a door that never goes dark: the picture stays wide, and its sides show
// the room Asha is leaving until the game's own wipe has shown the new one. Button presses only.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { versionRegister } from "../../../machine/src/game.ts";
import { Genesis, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { drawWide } from "../../../wideview/render.ts";
import { MAIN, localPath } from "../../shared/localdata.ts";
import { game } from "../module.ts";
import { layerEntry, type MonsterWorld4WideView } from "../wideview.ts";
import { doorTo, goThrough, standsIn } from "./madeup.ts";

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

function wide(rom: Uint8Array, file: string, width = 400) {
  const m = new Genesis(rom, { sound: false, render: drawWide, version: versionRegister(game.region?.(rom)) });
  m.restore(decodeState(new Uint8Array(readFileSync(file))) as MachineState);
  const wv = game.wideView!(m) as MonsterWorld4WideView;
  wv.viewWidth = width;
  wv.viewHeight = 224;
  return {
    m,
    wv,
    /** Holds the buttons for that many frames; returns how many of them were drawn at the console's size. */
    play(buttons: number, frames: number, each?: () => void) {
      let narrow = 0;
      m.setButtons(0, buttons);
      for (let i = 0; i < frames; i++) {
        wv.beforeFrame();
        each?.();
        m.runFrame();
        if (wv.scene !== "level" || m.renderer!.outWidth !== width) narrow++;
      }
      return narrow;
    },
  };
}

for (const [name, version] of [
  ["village-mini", mini],
  ["village-japan", "Japan"],
  ["village-fan", "Fan English 1.02"],
]) {
  const file = localPath(`states/monster-world-4/${name}.state`);
  const copy = copies.find((c) => c.version === version);
  test(`${version}: the picture stays wide through the house door, which never goes dark`, { skip: !copy || !existsSync(file) }, () => {
    const s = wide(copy!.rom, file);
    s.play(0, 35);
    assert.equal(s.play(RIGHT, 172), 0);
    assert.equal(s.play(0, 12), 0);
    const narrow = s.play(UP, 8) + s.play(0, 200);
    assert.equal(narrow, 0, `${narrow} of the door's 208 frames were drawn at the console's size`);
  });
}

const official = copies.find((c) => c.version === mini);

test("a door taken as soon as the last one ends keeps the picture wide", {
  skip: !official || !existsSync(localPath("states/monster-world-4/village-mini.state")),
}, () => {
  const s = wide(official!.rom, localPath("states/monster-world-4/village-mini.state"));
  s.play(0, 35);
  s.play(RIGHT, 172);
  s.play(0, 12);
  let narrow = s.play(UP, 8) + s.play(0, 94);
  assert.equal(s.m.ram[0xcbb5], 1, "in the house");
  // Straight back out, three frames into free play, while the first door's wipe is still crossing the sides.
  narrow += s.play(DOWN, 2) + s.play(0, 160);
  assert.equal(s.m.ram[0xcbb5], 0, "back in the village");
  assert.equal(narrow, 0);
});
const grandmother = localPath("states/monster-world-4/grandmother.state");
const village = localPath("states/monster-world-4/village-mini.state");
const ready = !!official && existsSync(grandmother);

for (const width of [400, 536]) {
  test(`out and back through both doors of Grandmother's room at ${width} wide: never the console's size`, { skip: !ready }, () => {
    const s = wide(official!.rom, grandmother, width);
    s.play(0, 35);
    let narrow = 0;
    for (const [buttons, frames] of [
      [LEFT, 101],
      [0, 12],
      [DOWN, 2],
      [0, 152],
      [LEFT, 40],
      [0, 64],
      [RIGHT, 40],
      [0, 64],
      [UP, 2],
      [0, 152],
      [RIGHT, 54],
      [0, 12],
      [DOWN, 2],
      [0, 152],
    ])
      narrow += s.play(buttons, frames);
    assert.equal(narrow, 0, `${narrow} frames at the console's size`);
  });
}

// A door lets Asha in from eight pixels either side of its middle. The wipe's circle belongs to the door, so at
// the last of those places, where she stands a cell further from its centre, it must be followed all the same.
for (const [name, version, state, walk, presses, middle] of [
  [
    "the house door",
    mini,
    village,
    [
      [RIGHT, 174],
      [0, 12],
      [RIGHT, 1],
      [0, 20],
    ],
    [UP, DOWN],
    368,
  ],
  [
    "the house door",
    "Japan",
    localPath("states/monster-world-4/village-japan.state"),
    [
      [RIGHT, 174],
      [0, 12],
      [RIGHT, 1],
      [0, 20],
    ],
    [UP, DOWN],
    368,
  ],
  [
    "the house door",
    "Fan English 1.02",
    localPath("states/monster-world-4/village-fan.state"),
    [
      [RIGHT, 174],
      [0, 12],
      [RIGHT, 1],
      [0, 20],
    ],
    [UP, DOWN],
    368,
  ],
  [
    "Grandmother's left door",
    mini,
    grandmother,
    [
      [LEFT, 100],
      [0, 20],
    ],
    [DOWN, UP],
    320,
  ],
  [
    "Grandmother's right door",
    mini,
    grandmother,
    [
      [LEFT, 44],
      [0, 20],
    ],
    [DOWN, UP],
    432,
  ],
] as const) {
  const copy = copies.find((c) => c.version === version);
  test(`${version}: ${name} taken from its last pixel stays wide both ways`, { skip: !copy || !existsSync(state) }, () => {
    const s = wide(copy!.rom, state);
    const word = (at: number) => (s.m.ram[at] << 8) | s.m.ram[at + 1];
    s.play(0, 35);
    for (const [buttons, frames] of walk) s.play(buttons, frames);
    assert.equal(word(0xa122) - 0x1000, middle + 8, "Asha at the door's right edge");
    for (const button of presses) {
      const room = word(0xcbb4);
      const narrow = s.play(button, 2) + s.play(0, 160);
      assert.notEqual(word(0xcbb4), room, "through the door");
      assert.equal(narrow, 0, `${narrow} of 162 frames at the console's size`);
    }
  });
}

test("every recognised copy keeps the wipe's centre and radius at the same place", { skip: !copies.length }, () => {
  const known = copies.filter((c) => c.version);
  assert.ok(known.length > 0);
  // The closing wipe sets the centre from the door ($CE0E), the opening one from Asha's place in it ($D4A6);
  // both step the radius word $CC44 by a cell ($CF0E, $CCBA).
  for (const { rom, version } of known)
    for (const [at, code] of [
      [0xce0e, "31f8cd32cc4a"],
      [0xd4a6, "31eca226cc4c31eca122cc4a"],
      [0xcf0e, "5178cc44"],
      [0xccba, "5078cc44"],
    ] as const)
      assert.equal(Buffer.from(rom.subarray(at, at + code.length / 2)).toString("hex"), code, `${version} at ${at.toString(16)}`);
});

// Made-up cases, not play (madeup.ts): rooms the button lists do not reach. From the door on only buttons are
// pressed. They test the view at doors whose rooms are built differently; they say nothing about the way there.
for (const [name, area, room, x, y, button] of [
  ["a town house, the camera on a cell's edge", 1, 1, 160, 288, DOWN],
  ["the Tower of Silence, a far layer that repeats sideways", 13, 2, 352, 480, UP],
  ["the Royal Palace, into a wider room", 4, 8, 64, 160, DOWN],
  ["the Royal Palace, into a narrower room", 4, 9, 64, 160, UP],
] as const)
  test(`made-up case: ${name}: the door is wide on every frame`, { skip: !ready }, () => {
    const s = wide(doorTo(official!.rom, area, room, x, y), grandmother);
    const ram = s.m.ram;
    s.play(0, 20);
    goThrough(ram);
    for (let i = 0, steady = 0; steady < 90 && i < 1000; i++) {
      s.play(0, 1);
      steady = s.wv.scene === "level" && standsIn(ram, area, room) ? steady + 1 : 0;
    }
    assert.deepEqual([ram[0xcbb3], ram[0xcbb5], s.wv.scene], [area, room, "level"], "standing at the door, wide");
    const narrow = s.play(button, 2) + s.play(0, 150);
    assert.notEqual(ram[0xcbb5], room, "through the door");
    assert.equal(narrow, 0, `${narrow} of 152 frames at the console's size`);
  });

/** The room's cells in a 400-wide view, rows below the status bar: those wholly beside the console's picture, and those in it. */
function cells(m: Genesis) {
  const left = (((m.ram[0xc73a] << 8) | m.ram[0xc73b]) - 0x1000) >> 3;
  const top = (((m.ram[0xc746] << 8) | m.ram[0xc747]) - 0x1000) >> 3;
  const sides: [number, number][] = [];
  const middle: [number, number][] = [];
  for (let y = top + 4; y < top + 28; y++)
    for (let x = left - 9; x < left + 41; x++) {
      if (x < left - 1 || x > left + 32) sides.push([x, y]);
      else if (x > left && x < left + 32) middle.push([x, y]);
    }
  return { sides, middle };
}
const sideCells = (m: Genesis) => cells(m).sides;
const inPlayCopy = (ram: Uint8Array) => {
  const copy = ram.slice();
  copy[0xc716] = 0xc0;
  return copy;
};

// A door in the back wall (Up): the new room grows from the door. A door towards the screen (Down): it closes on it.
for (const [name, state, walk, button] of [
  [
    "the house door, a growing wipe",
    village,
    [
      [RIGHT, 172],
      [0, 12],
    ],
    UP,
  ],
  [
    "Grandmother's left door, a closing wipe",
    grandmother,
    [
      [LEFT, 101],
      [0, 12],
    ],
    DOWN,
  ],
] as const) {
  test(`${name}: the sides show the old room, then the new one, never anything else and never ahead of the game`, {
    skip: !official || !existsSync(state),
  }, () => {
    const s = wide(official!.rom, state);
    s.play(0, 35);
    for (const [buttons, frames] of walk) s.play(buttons, frames);
    const old = s.m.ram.slice();
    const { sides, middle } = cells(s.m);
    const count = { narrow: 0, wrong: 0, ahead: 0, heldOld: 0, mixed: 0, backwards: 0 };
    let last = 0;
    const each = () => {
      if (s.wv.scene !== "level") return void count.narrow++;
      const now = inPlayCopy(s.m.ram);
      const tally = (list: [number, number][]) => {
        let fresh = 0,
          stale = 0;
        for (const [x, y] of list) {
          const shown = s.wv.tile(0, x, y) & 0x7fff;
          const was = layerEntry(old, 0, x, y) & 0x7fff;
          const is = layerEntry(now, 0, x, y) & 0x7fff;
          if (shown !== was && shown !== is) count.wrong++;
          else if (was !== is) shown === is ? fresh++ : stale++;
        }
        return { fresh, stale };
      };
      const inside = tally(middle);
      const beside = tally(sides);
      // The game has drawn none of the new room yet: neither may the sides.
      if (inside.fresh === 0 && inside.stale > 0) {
        count.ahead += beside.fresh;
        if (beside.stale > 0) count.heldOld++;
      }
      if (inside.fresh > 0 && inside.stale > 0) count.mixed++;
      if (beside.fresh < last) count.backwards++;
      last = beside.fresh;
    };
    s.play(button, 2, each);
    s.play(0, 152, each);
    assert.deepEqual({ ...count, heldOld: 0, mixed: 0 }, { narrow: 0, wrong: 0, ahead: 0, heldOld: 0, mixed: 0, backwards: 0 });
    assert.ok(count.heldOld >= 8, `the sides held the old room on only ${count.heldOld} frames after memory held the new one`);
    assert.ok(count.mixed >= 20, `the wipe was seen on only ${count.mixed} frames`);
    const now = inPlayCopy(s.m.ram);
    let stillOld = 0;
    for (const [x, y] of sides) if ((s.wv.tile(0, x, y) & 0x7fff) !== (layerEntry(now, 0, x, y) & 0x7fff)) stillOld++;
    assert.equal(stillOld, 0, "side cells not yet the new room's after the door");
  });
}

for (const told of [true, false]) {
  test(`a state loaded in the middle of a door leaves none of the old room at the sides (${told ? "the view is told" : "the view sees the frame count jump"})`, {
    skip: !ready || !existsSync(village),
  }, () => {
    const s = wide(official!.rom, grandmother);
    s.play(0, 35);
    s.play(LEFT, 101);
    s.play(0, 12);
    s.play(DOWN, 2);
    s.play(0, 40);
    s.m.restore(decodeState(new Uint8Array(readFileSync(village))) as MachineState);
    if (told) s.wv.stateLoad?.(null);
    let wrong = 0;
    s.play(0, 80, () => {
      if (s.wv.scene !== "level") return;
      const now = s.m.ram;
      for (const [x, y] of sideCells(s.m)) if ((s.wv.tile(0, x, y) & 0x7fff) !== (layerEntry(now, 0, x, y) & 0x7fff)) wrong++;
    });
    assert.equal(wrong, 0);
    assert.equal(s.wv.scene, "level");
  });
}

// The Jump shadow aid: a mark on the ground straight under Nigel while he is in the air. Scripted
// button presses along the written route (step 3); nothing writes the game's memory.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { drawWide } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { opening } from "../bot/opening.ts";
import { toVillage } from "../bot/village.ts";
import { groundUnder, jumpShadow, roomView } from "../status.ts";
import { wideView } from "../wideview.ts";

const found = findGames().find((g) => g.known.game.id === "landstalker");
const word = (ram: Uint8Array, at: number) => (ram[at] << 8) | ram[at + 1];
/** Nigel's feet on the console's picture, as the game keeps them: he stays in the middle and the room moves. */
const feet = (ram: Uint8Array) => ({ x: word(ram, 0x540e) - 128, y: word(ram, 0x5410) - 128 });

function caveStart(rom: Uint8Array): MachineState {
  let cave: MachineState | null = null;
  opening(rom, (m, name) => {
    if (name === "cave") cave = m.snapshot();
  });
  assert.ok(cave);
  return cave;
}
function wide(rom: Uint8Array, from: MachineState, aid: boolean) {
  const m = new Genesis(rom, { render: drawWide, sound: true });
  m.restore(from);
  const rules = wideView(m);
  rules.viewWidth = 400;
  rules.viewHeight = 256;
  rules.aidOn = aid;
  return { m, rules };
}

test("the jump shadow is a picture aid that starts off", () => {
  const rules = wideView(new Genesis(new Uint8Array(0x200000), {}));
  assert.equal(rules.aid.id, "jump-shadow");
  assert.equal(rules.aidOn, false);
  assert.deepEqual(rules.pointer(), []);
  assert.equal(jumpShadow(new Uint8Array(65536)), null);
});

test("the mark is the ground Nigel comes down on, at every landing of the way to the raft", { skip: !found, timeout: 500000 }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const cave = caveStart(rom);
  const plain = new Genesis(rom, { sound: true });
  plain.restore(cave);
  const { m, rules } = wide(rom, cave, true);
  const off = wide(rom, cave, false);
  let frames = 0;
  let marked = 0;
  let wasMarked = false;
  let takeOff = 0;
  let offPicture = 0;
  const raft = { brightest: 0, hungUnmarked: 0, firstMark: null as { frame: number; colours: number } | null };
  let scenes = 0;
  let before = { ...groundUnder(m.ram), mark: jumpShadow(m.ram), feet: feet(m.ram), scene: word(m.ram, 0x12de) };
  const landings = { level: 0, higher: 0, lower: 0, onSomething: 0 };
  rules.beforeFrame();
  // The route drives `plain`; the two wide machines get the same buttons, frame for frame.
  const run = plain.runFrame.bind(plain);
  const press = plain.setButtons.bind(plain);
  plain.setButtons = (port, mask) => {
    press(port, mask);
    m.setButtons(port, mask);
    off.m.setButtons(port, mask);
  };
  plain.runFrame = () => {
    run();
    m.runFrame();
    if (frames < 1500) {
      off.rules.beforeFrame();
      off.m.runFrame();
    }
  };
  toVillage(plain, () => {
    frames++;
    // Looking, and marking, change nothing: the same memory as a machine with no wide view at all.
    if (frames % 16 === 0 || frames < 1500) assert.deepEqual(m.ram, plain.ram, `frame ${frames}: work RAM`);
    // The picture of this frame was drawn from the frame before, and so was the mark.
    const shown = rules.pointer();
    if (before.mark) {
      const r = m.renderer!;
      const at = { x: before.mark.x + r.left, y: before.mark.y + r.top };
      // Ground that is off the picture gets no mark, and so never an arrow at the edge.
      const onPicture = at.x >= 0 && at.y >= 0 && at.x < r.outWidth && at.y < r.outHeight;
      if (!onPicture) offPicture++;
      assert.deepEqual(shown, onPicture ? [{ ...at, kind: "key" }] : [], `frame ${frames}`);
      assert.equal(before.scene, 0, `frame ${frames}: no mark in a scene the game plays by itself`);
      assert.equal(before.mark.x, before.feet.x);
      assert.equal(
        before.mark.y - before.feet.y,
        before.z - before.under,
        `frame ${frames}: as far below his feet as he is above the ground`,
      );
      assert.ok(before.z > before.under);
      marked++;
    } else assert.deepEqual(shown, [], `frame ${frames}: no mark on the ground`);
    if (frames < 1500) {
      assert.deepEqual(off.rules.pointer(), [], "off, nothing is ever marked");
      assert.deepEqual(m.renderer!.pixels, off.m.renderer!.pixels, `frame ${frames}: the game's picture is the same with the aid on`);
    }
    const now = { ...groundUnder(m.ram), mark: jumpShadow(m.ram), feet: feet(m.ram), scene: word(m.ram, 0x12de) };
    if (now.scene) scenes++;
    // Arriving over the raft (room 163) Nigel hangs in the air while the picture fades in: no mark
    // until the colours are all the way up. The colours are judged by the palette itself, summed.
    if (word(m.ram, 0x1204) === 163) {
      let colours = 0;
      for (const c of m.vdp.cram) colours += (c & 0xe) + ((c >> 4) & 0xe) + ((c >> 8) & 0xe);
      raft.brightest = Math.max(raft.brightest, colours);
      if (now.mark && !raft.firstMark) raft.firstMark = { frame: frames, colours };
      if (!now.mark && now.z > now.under && word(m.ram, 0x540e) !== 0 && !raft.firstMark) raft.hungUnmarked++;
    }
    const inRoom = roomView(m.ram) !== null;
    if (inRoom) assert.ok(now.z >= now.under, `frame ${frames}: never under the ground (${now.z} over ${now.under})`);
    if (now.mark && !wasMarked) takeOff = now.under;
    // A landing: marked a frame ago, not now, in the same room and still on the picture.
    if (wasMarked && !now.mark && inRoom && word(m.ram, 0x540e) !== 0 && !now.scene) {
      assert.equal(now.z, now.under, `frame ${frames}: he rests on the ground that was marked`);
      if (now.under > now.floor) landings.onSomething++;
      else if (now.z === takeOff) landings.level++;
      else if (now.z > takeOff) landings.higher++;
      else landings.lower++;
    }
    wasMarked = now.mark !== null;
    before = now;
    rules.beforeFrame();
  });
  assert.equal(word(m.ram, 0x1204), 593, "the route reached the village");
  assert.ok(raft.firstMark, "over the raft there is a mark once the picture is up");
  assert.equal(raft.firstMark.colours, raft.brightest, "and not before: the palette is at its brightest when the mark first shows");
  assert.deepEqual({ hung: raft.hungUnmarked, first: raft.firstMark.frame }, { hung: 33, first: 3434 });
  // 46 landings where the player steers: on level ground, up a step, down a drop, and on to something (the box, the raft). The game plays 3,678 frames of the way by itself (the leap between two rooms, the raft's ride, the waterfall): no mark there.
  assert.deepEqual(
    { frames, marked, offPicture, scenes, landings },
    { frames: 8589, marked: 776, offPicture: 0, scenes: 3678, landings: { level: 17, higher: 24, lower: 3, onSomething: 2 } },
  );
});

test("in a jump straight up the mark stays on the spot he left, to the pixel", { skip: !found, timeout: 300000 }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const { m, rules } = wide(rom, caveStart(rom), true);
  const frame = (buttons = "") => {
    rules.beforeFrame();
    m.setButtons(0, buttonMask(buttons));
    m.runFrame();
  };
  for (let i = 0; i < 70; i++) frame();
  const r = m.renderer!;
  assert.equal(r.outWidth, 400);
  const rest = new Uint32Array(r.pixels.buffer.slice(0));
  const spot = feet(m.ram);
  // How far the room has moved down the picture: a strip of floor and wall left of Nigel, matched against the rest picture.
  const moved = () => {
    const now = new Uint32Array(r.pixels.buffer);
    for (let d = 0; d <= 34; d++) {
      let same = true;
      for (let y = 56; same && y < 156; y++)
        for (let x = 60; x < 150; x++)
          if (now[(y + d) * 400 + x] !== rest[y * 400 + x]) {
            same = false;
            break;
          }
      if (same) return d;
    }
    return -1;
  };
  let highest = 0;
  let marks = 0;
  for (let i = 0; i < 40; i++) {
    frame("B");
    const [mark] = rules.pointer();
    const shift = moved();
    assert.notEqual(shift, -1, `frame ${i}: the strip was found`);
    highest = Math.max(highest, shift);
    if (!mark) {
      assert.equal(shift, 0, `frame ${i}: on the ground the room is where it was`);
      continue;
    }
    marks++;
    assert.deepEqual([mark.x - r.left, mark.y - r.top], [spot.x, spot.y + shift], `frame ${i}: the mark moved with the room`);
  }
  assert.equal(highest, 28, "a jump is 28 pixels high");
  assert.equal(marks, 23);
});

test("jumping at a wall too high to climb, the mark stays on the near side", { skip: !found, timeout: 300000 }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const { m, rules } = wide(rom, caveStart(rom), true);
  const hold = (n: number, buttons: string, each?: () => void) => {
    for (let i = 0; i < n; i++) {
      rules.beforeFrame();
      m.setButtons(0, buttonMask(buttons));
      m.runFrame();
      each?.();
    }
  };
  // The route's first moves: over the low wall, up to the tall one. Then, instead of its gap, a jump straight at it.
  hold(48, "Up+Left");
  hold(45, "Up+Left+B");
  hold(20, "Up+Left");
  const cell = [m.ram[0x5400], m.ram[0x5401]];
  const floor = groundUnder(m.ram).under;
  let marks = 0;
  let highest = 0;
  hold(45, "Up+Left+B", () => {
    const g = groundUnder(m.ram);
    highest = Math.max(highest, g.z - floor);
    if (jumpShadow(m.ram)) {
      marks++;
      assert.equal(g.under, floor, "the ground under him is still the floor he left");
    }
  });
  assert.equal(highest, 28);
  assert.equal(marks, 23);
  assert.deepEqual([m.ram[0x5400], m.ram[0x5401]], cell, "he came down where he stood");
  assert.equal(groundUnder(m.ram).z, floor);
});

test("Nigel can turn round in the air, and the mark stays under him", { skip: !found, timeout: 300000 }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const { m, rules } = wide(rom, caveStart(rom), true);
  const across = () => word(m.ram, 0x5414); // his middle along the up-left line, 16 to a cell
  const start = across();
  const track: number[] = [];
  let marks = 0;
  const hold = (n: number, buttons: string) => {
    for (let i = 0; i < n; i++) {
      rules.beforeFrame();
      m.setButtons(0, buttonMask(buttons));
      m.runFrame();
      const mark = jumpShadow(m.ram);
      if (!mark) continue;
      marks++;
      track.push(across() - start);
      const g = groundUnder(m.ram);
      assert.deepEqual(mark, { x: feet(m.ram).x, y: feet(m.ram).y + g.z - g.under });
    }
  };
  hold(12, "Up+Left+B");
  hold(14, "Down+Right+B");
  // Twelve frames one way at full speed, then straight back at full speed, all in one jump (he lands
  // short of where he began, clear of the door behind it, where the game takes the pad): where he
  // comes down is the player's choice until the last frame, which is why the mark shows the ground
  // under him now and no forecast of the landing.
  assert.equal(marks, 23);
  assert.deepEqual(track.slice(0, 14), [-2, -4, -6, -8, -10, -12, -14, -16, -18, -20, -22, -24, -22, -20]);
  assert.equal(track[22], -2);
});

test("let go of the pad in any marked frame of the way to the raft, and Nigel comes down on the marked ground", {
  skip: !found,
  timeout: 500000,
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = new Genesis(rom, { sound: true });
  m.restore(caveStart(rom));
  // A second machine takes each marked moment, with no button held, on to where he rests.
  const drop = new Genesis(rom, { sound: true });
  const comesDown = (from: MachineState): number | null => {
    drop.restore(from);
    drop.setButtons(0, 0);
    const room = word(drop.ram, 0x1204);
    let last = -1;
    for (let i = 0; i < 200; i++) {
      drop.runFrame();
      if (word(drop.ram, 0x1204) !== room || !roomView(drop.ram)) return null; // he fell out of the room
      const z = word(drop.ram, 0x5412);
      const inAir = (word(drop.ram, 0x542c) & 0x30) !== 0 || ((drop.ram[0x5420] | drop.ram[0x5421]) & 0x1f) !== 0;
      if (!inAir && z === last) return z;
      last = z;
    }
    return null;
  };
  let frames = 0;
  let compared = 0;
  let leftTheRoom = 0;
  let rising = 0;
  const wrong: string[] = [];
  toVillage(m, () => {
    frames++;
    const mark = jumpShadow(m.ram);
    if (!mark) return;
    const z = word(m.ram, 0x5412);
    const marked = z - (mark.y - feet(m.ram).y);
    const rests = comesDown(m.snapshot());
    if (rests === null) {
      leftTheRoom++;
      return;
    }
    compared++;
    if (m.ram[0x5420] & 0x80) rising++;
    if (rests !== marked)
      wrong.push(`frame ${frames}, room ${word(m.ram, 0x1204)}: at height ${z} the mark is on ${marked}, he comes down on ${rests}`);
  });
  // One frame differs, and rightly. The raft he jumps for is still sinking to its place: the mark is
  // on its top as it is in that frame (82), and it has sunk to 80 by the time he is down. The mark
  // shows where a thing is now, not where a moving thing will be.
  assert.deepEqual(
    wrong.slice(0, 12),
    ["frame 3167, room 159: at height 95 the mark is on 82, he comes down on 80"],
    `${wrong.length} of ${compared} marked frames`,
  );
  assert.ok(rising > 300, `frames on the way up are among them (${rising})`);
  assert.deepEqual({ frames, compared, leftTheRoom }, { frames: 8589, compared: 757, leftTheRoom: 19 });
});

test("ground that is off the picture, a scene the game plays, a fading picture and a ladder get no mark", () => {
  // Invented work RAM, for the reader alone: Nigel in a room, falling, with the floor far below him.
  const m = new Genesis(new Uint8Array(0x200000), { render: drawWide });
  const put = (at: number, v: number) => ((m.ram[at] = v >> 8), (m.ram[at + 1] = v & 255));
  put(0x1204, 149); // a room
  m.ram[0x5400] = 20;
  m.ram[0x5401] = 20;
  put(0x5428, 0xd192 + 2 * (20 * 74 + 20)); // his cell in the floor grid
  put(0x1c00, 0x66b4); // the status strip of play
  put(0x5418, 20 * 16);
  put(0x541a, 20 * 16 + 15);
  put(0x541c, 20 * 16);
  put(0x541e, 20 * 16 + 15);
  put(0x540e, 288); // his feet on the picture, plus 128
  put(0x5410, 232);
  put(0x542c, 0x10); // falling
  put(0x0f50, 0xfe00); // the picture at full brightness
  const rules = wideView(m);
  rules.aidOn = true;
  const markAt = (height: number) => {
    put(0x5412, height);
    rules.beforeFrame();
    return rules.pointer();
  };
  assert.deepEqual(markAt(50), [{ x: 160, y: 154, kind: "key" }]);
  assert.deepEqual(markAt(119), [{ x: 160, y: 223, kind: "key" }], "the picture's last line");
  assert.deepEqual(markAt(120), [], "below the picture: no mark, so no arrow at the edge");
  // A floor 48 high in his cell: under him once he is at least that high, not before.
  m.ram[0xd192 + 2 * (20 * 74 + 20)] = 3;
  assert.deepEqual(markAt(47), [{ x: 160, y: 151, kind: "key" }]);
  assert.deepEqual(markAt(50), [{ x: 160, y: 106, kind: "key" }]);
  put(0x12de, 0x0100);
  assert.deepEqual(markAt(50), [], "the game is playing a scene");
  put(0x12de, 0);
  put(0x0f50, 0x0a00);
  assert.deepEqual(markAt(50), [], "the picture is fading in");
  put(0x0f50, 0xfe00);
  assert.deepEqual(markAt(50), [{ x: 160, y: 106, kind: "key" }]);
  put(0x542c, 0x1010);
  assert.deepEqual(markAt(50), [], "on a ladder");
});

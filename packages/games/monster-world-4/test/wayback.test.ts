// Going through a door and coming back: the Map keeps showing a room during the door, and marks
// the doorway Asha came in by. Every step is button presses from a saved position.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import type { PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import { versionRegister, type WatchFeed } from "../../../machine/src/game.ts";
import { Genesis, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { MAIN, localPath } from "../../shared/localdata.ts";
import type { ArtOverlayContext } from "../../shared/artmappanel.ts";
import { fakeCanvas } from "../../shared/test/fakecanvas.ts";
import { GRANDMOTHER_TO_ALTAR_ROAD, MOTHER_TAPS, houseOutAndBack } from "../bot/wayback.ts";
import { game } from "../module.ts";
import { drawMarks } from "../mappanel.ts";
import { observer, type MapView } from "../panels.ts";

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

function memory(): PanelStore {
  const records = new Map<string, Uint8Array>();
  return {
    async get(k) {
      return records.get(k) ?? null;
    },
    async set(k, v) {
      records.set(k, v);
    },
    async keys(prefix) {
      return [...records.keys()].filter((k) => k.startsWith(prefix));
    },
  };
}

type Door = { x: number; y: number } | null | undefined;
const doorOf = (map: MapView | null): Door => (map as (MapView & { door?: Door }) | null)?.door;

/** A game, its watcher and its Map observer; the observer is given memory once every `every` frames. */
async function session(rom: Uint8Array, file: string, every = 1) {
  const m = new Genesis(rom, { sound: false, version: versionRegister(game.region?.(rom)) });
  m.restore(decodeState(new Uint8Array(readFileSync(file))) as MachineState);
  const waiting: HookEvent[] = [];
  const feed: WatchFeed = {
    push(kind, fields, data) {
      waiting.push({ frame: m.frame, kind, fields, data: new Uint8Array(data ?? []) });
    },
  };
  const watch = game.watch?.(m, feed);
  const o = await observer(memory(), () => 0);
  let frames = 0;
  o.take(0, m.ram, []);
  return {
    m,
    o,
    watch,
    /** Holds the buttons for that many frames; returns the map names the panel showed on the way. */
    play(buttons: number, count: number) {
      const shown: (string | null)[] = [];
      m.setButtons(0, buttons);
      for (let i = 0; i < count; i++) {
        m.runFrame();
        watch?.afterFrame();
        if (++frames % every) continue;
        o.take(frames, m.ram, waiting.splice(0));
        shown.push(o.views().map?.name ?? null);
      }
      return shown;
    },
    /** What the player does when a saved state is loaded or time is rewound. */
    jump() {
      watch?.reset();
      waiting.length = 0;
      o.take(frames, null, [{ frame: m.frame, kind: "jump", fields: {}, data: new Uint8Array(0) }]);
      o.take(frames, m.ram, []);
    },
    map: () => o.views().map,
  };
}

for (const [name, version] of [
  ["village-mini", mini],
  ["village-japan", "Japan"],
  ["village-fan", "Fan English 1.02"],
]) {
  const file = localPath(`states/monster-world-4/${name}.state`);
  const copy = copies.find((c) => c.version === version);
  test(`${version}: the Map marks the house door Asha came in by`, { skip: !copy || !existsSync(file) }, async () => {
    const s = await session(copy!.rom, file);
    assert.equal(doorOf(s.map()), null, "no door is known at a saved position");
    s.play(RIGHT, 172);
    s.play(0, 12);
    s.play(UP, 8);
    s.play(0, 165);
    assert.equal(s.map()?.name, "Asha’s house");
    assert.deepEqual(doorOf(s.map()), { x: 371, y: 128 });
    // She drops down the shaft beside the rope: the mark stays at the door.
    s.play(RIGHT, 30);
    s.play(0, 30);
    assert.equal(s.map()?.y, 256);
    assert.deepEqual(doorOf(s.map()), { x: 371, y: 128 });
  });
}

const official = copies.find((c) => c.version === mini);
const grandmother = localPath("states/monster-world-4/grandmother.state");
const ready = !!official && existsSync(grandmother);

for (const every of [1, 32]) {
  test(`out through a door and back, memory seen every ${every} frame(s): each room shows the door just used`, {
    skip: !ready,
  }, async () => {
    const s = await session(official!.rom, grandmother, every);
    assert.equal(s.map()?.name, "Grandmother’s room");
    assert.equal(doorOf(s.map()), null);
    // The left door, towards the screen: the crystal room, which is part of the house.
    s.play(LEFT, 101);
    s.play(0, 12);
    s.play(DOWN, 2);
    s.play(0, 152);
    assert.equal(s.map()?.name, "Asha’s house");
    assert.deepEqual(doorOf(s.map()), { x: 326, y: 256 });
    // A wrong turn: walk away, then come back to the same door.
    s.play(LEFT, 40);
    s.play(0, 64);
    assert.equal(s.map()?.x, 246);
    assert.deepEqual(doorOf(s.map()), { x: 326, y: 256 });
    s.play(RIGHT, 40);
    s.play(0, 64);
    const before = s.map()!;
    assert.deepEqual([before.name, before.x, before.y], ["Asha’s house", 326, 256]);
    s.play(UP, 2);
    s.play(0, 152);
    const back = s.map()!;
    assert.equal(back.name, "Grandmother’s room");
    // The two rooms share the camera and Asha's place: only the room and its own record differ.
    assert.deepEqual([back.x, back.y, back.left, back.top], [before.x, before.y, before.left, before.top]);
    assert.notEqual(back.key, before.key);
    assert.deepEqual(doorOf(back), { x: 326, y: 256 });
    // The other door of the same room, out to the hall with the rope.
    s.play(RIGHT, 54);
    s.play(0, 12);
    s.play(DOWN, 2);
    s.play(0, 152);
    assert.equal(s.map()?.name, "Asha’s house");
    assert.deepEqual(doorOf(s.map()), { x: 436, y: 256 });
  });
}

test("the Map goes on showing a room while Asha is in a door, and changes when she is through", { skip: !ready }, async () => {
  const s = await session(official!.rom, grandmother);
  s.play(LEFT, 101);
  s.play(0, 12);
  const shown = [...s.play(DOWN, 2), ...s.play(0, 152)];
  assert.ok(!shown.includes(null), `the Map was empty on ${shown.filter((n) => n === null).length} of ${shown.length} frames of the door`);
  const change = shown.indexOf("Asha’s house");
  assert.ok(change > 60, `the room's name changed on frame ${change} of the door, before the room was drawn`);
  assert.deepEqual([...new Set(shown.slice(0, change))], ["Grandmother’s room"]);
  assert.deepEqual([...new Set(shown.slice(change))], ["Asha’s house"]);
});

test("a loaded state or a rewind hides the door mark until the next door", { skip: !ready }, async () => {
  const s = await session(official!.rom, grandmother);
  s.play(LEFT, 101);
  s.play(0, 12);
  s.play(DOWN, 2);
  s.play(0, 152);
  assert.deepEqual(doorOf(s.map()), { x: 326, y: 256 });
  const inside = s.m.snapshot();
  // A rewind runs on from the moment it went back to: the same room, yet how she got in is no longer known.
  s.jump();
  s.play(0, 3);
  assert.equal(s.map()?.name, "Asha’s house");
  assert.equal(doorOf(s.map()), null);
  // A load into the other room while the watcher had seen this one a frame before: no door from that.
  s.play(UP, 2);
  s.play(0, 152);
  assert.deepEqual(doorOf(s.map()), { x: 326, y: 256 });
  s.m.restore(inside);
  s.jump();
  s.play(0, 3);
  assert.equal(s.map()?.name, "Asha’s house");
  assert.equal(doorOf(s.map()), null);
});

test("the title demonstration and its end never make a door mark", { skip: !official }, async () => {
  const rom = official!.rom;
  const m = new Genesis(rom, { sound: false });
  const kinds: string[] = [];
  const watch = game.watch?.(m, { push: (kind) => void kinds.push(kind) });
  assert.ok(watch, "the game has a watcher");
  for (let i = 0; i < 2400; i++) {
    m.runFrame();
    watch.afterFrame();
  }
  assert.deepEqual(
    kinds.filter((kind) => !kind.startsWith("art_")),
    [],
  );
});

test("the door mark is drawn under Asha's ring, as a doorway of two blocks on the floor she stands on", () => {
  const view = {
    name: "Grandmother’s room",
    key: 8,
    width: 128,
    height: 32,
    stride: 128,
    x: 400,
    y: 256,
    left: 272,
    top: 128,
    playing: true,
    cells: " ".repeat(128 * 32),
    door: { x: 326, y: 256 },
    land: false,
    secrets: false,
    art: null,
    ways: [],
    things: [],
    next: null,
  } as MapView;
  // One canvas pixel for a pixel of the room, which lies on the page in one piece.
  const drawn = (v: MapView) => {
    const { canvas, calls } = fakeCanvas();
    const ctx = canvas.getContext("2d");
    const at = (x: number, y: number) => ({ x, y });
    const o = { ctx, dpr: 1, viewW: 2048, viewH: 512, target: at(v.x, v.y), toCanvas: at } as unknown as ArtOverlayContext;
    drawMarks(o, v, { pieces: 1, width: 2048, height: 512, columns: false, gap: 24 }, 40);
    return calls;
  };
  const calls = drawn(view);
  const door = calls.findIndex((c) => c.name === "strokeRect" && JSON.stringify(c.args) === JSON.stringify([314, 240, 24, 32]));
  const ring = calls.findIndex((c) => c.name === "arc");
  assert.ok(
    door >= 0,
    `no doorway at Asha's entry among ${JSON.stringify(calls.filter((c) => c.name === "strokeRect").map((c) => c.args))}`,
  );
  assert.ok(door < ring, "the doorway is drawn before Asha's ring");
  assert.equal(
    drawn({ ...view, door: null }).filter((c) => c.name === "strokeRect").length,
    1,
    "without a door only the screen frame is outlined",
  );
});

/** Plays a button list; returns each room the Map showed in turn, with the entry mark it had when the room first appeared. */
function follow(s: Awaited<ReturnType<typeof session>>, list: readonly (readonly [number, number])[]) {
  const seen: string[] = [];
  let last = s.map()?.name;
  for (const [buttons, frames] of list) {
    for (let i = 0; i < frames; i++) {
      s.play(buttons, 1);
      const map = s.map();
      if (!map || map.name === last) continue;
      last = map.name;
      const door = doorOf(map);
      seen.push(`${map.name} @ ${door ? `${door.x},${door.y}` : "unknown"}`);
    }
  }
  return seen;
}

for (const [name, version] of [
  ["village-mini", mini],
  ["village-japan", "Japan"],
  ["village-fan", "Fan English 1.02"],
]) {
  const file = localPath(`states/monster-world-4/${name}.state`);
  const copy = copies.find((c) => c.version === version);
  test(`${version}: from the village by buttons to Grandmother's room, out by her left door and back`, {
    skip: !copy || !existsSync(file),
  }, async () => {
    const s = await session(copy!.rom, file);
    assert.deepEqual(follow(s, houseOutAndBack(MOTHER_TAPS[version])), [
      "Asha’s house @ 371,128",
      "Grandmother’s room @ 432,256",
      "Asha’s house @ 326,256",
      "Grandmother’s room @ 326,256",
    ]);
    assert.equal(s.m.ram[0xdaa8], 0xff, "the medicine");
  });
}

test("from Grandmother's room by buttons to Altar Road: every room on the way and where Asha came into it", { skip: !ready }, async () => {
  const s = await session(official!.rom, grandmother);
  assert.deepEqual(follow(s, GRANDMOTHER_TO_ALTAR_ROAD), [
    "Asha’s house @ 326,256",
    "Grandmother’s room @ 326,256",
    "Asha’s house @ 436,256",
    "Estafan Village @ 363,128",
    "Estafan Road · West @ 18,144",
    "Estafan Road · Mid @ 18,176",
    "Estafan Road · East @ 18,144",
    "Estafan Road · Save point @ 18,144",
    "Estafan Road · Gate @ 18,144",
    "Altar Road · West @ 18,144",
  ]);
  assert.equal((s.m.ram[0xda76] << 8) | s.m.ram[0xda77], 3, "three hearts left");
});

test("jumping across a road's edge: the doorway is marked on the ground, where walking in marks it", { skip: !ready }, async () => {
  // The route as far as the long walk to the village's right edge, with a jump held over the edge itself.
  const walk = GRANDMOTHER_TO_ALTAR_ROAD.findIndex(([buttons, frames]) => buttons === RIGHT && frames === 844);
  assert.ok(walk > 0);
  for (const before of [20, 30, 40]) {
    const s = await session(official!.rom, grandmother);
    const seen = follow(s, [
      ...GRANDMOTHER_TO_ALTAR_ROAD.slice(0, walk),
      [RIGHT, 844 - before],
      [RIGHT | 32, 18],
      [RIGHT, before - 18 + 30],
      [0, 111],
    ]);
    assert.equal(seen.at(-1), "Estafan Road · West @ 18,144", `the jump began ${before} frames before the edge`);
  }
});

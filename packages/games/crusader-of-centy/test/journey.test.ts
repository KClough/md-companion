import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Genesis, type MachineState } from "../../../machine/src/genesis.ts";
import { versionRegister } from "../../../machine/src/game.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { localPath, MAIN } from "../../shared/localdata.ts";
import { empty, openCompanion, type Views } from "../animals.ts";
import { region } from "../builds.ts";
import { watch } from "../gamestyle.ts";
import { firstStep, tables, things, roomNow } from "../places.ts";
import { story } from "../story.ts";
import { press } from "./visit.ts";

const set = (ram: Uint8Array, ...flags: number[]) => {
  for (const f of flags) ram[0xc500 + (f >> 3)] |= 1 << (f & 7);
};

test("the next step follows the game's flags, and one gone past is not asked for again", () => {
  const ram = new Uint8Array(0x10000);
  assert.equal(story(ram).now?.title, "See the king");
  set(ram, 16, 19, 20, 24);
  assert.equal(story(ram).now?.title, "Find Mac");
  // The race was never run, but the slimes behind it were met.
  set(ram, 68);
  assert.equal(story(ram).now?.title, "Tell the slime mother");
  set(ram, 306, 358, 360, 362, 359);
  assert.match(story(ram).now!.text, /Left: Touch\./);
  set(ram, 361);
  assert.equal(story(ram).now?.title, "The middle door");
  set(ram, 63);
  assert.deepEqual([story(ram).now, story(ram).beside, story(ram).at === story(ram).of], [null, [], true]);
});

const file = join(MAIN, "genesis-roms", "Crusader of Centy", "Crusader of Centy (U) [!].gen");
const state = localPath("states/crusader-of-centy/town-41858F6F.state");
test("in town: unseen land stays out of the page, and secrets and the way wait for a tap", {
  skip: !existsSync(file) || !existsSync(state),
}, () => {
  const rom = new Uint8Array(readFileSync(file));
  const m = new Genesis(rom, { version: versionRegister(region(rom)) });
  m.restore(decodeState(new Uint8Array(readFileSync(state))) as MachineState);
  const logic = openCompanion({ rom, kept: {}, keep() {} });
  const watcher = watch(m, { push: (kind, fields, data) => logic.event!({ kind, fields, frame: 0, data: Uint8Array.from(data ?? []) }) });
  let view: Views = empty;
  for (let i = 0; i < 200; i++) {
    press(m, "");
    watcher.afterFrame();
    if (i % 6 === 0) view = logic.observe(m.ram);
  }
  const map = view.map!;
  assert.equal(map.title, "Soleil Town");
  assert.ok([...map.cells].filter((c) => c !== " ").length < 400);
  assert.deepEqual([map.ways.map((w) => w.name), map.hidden, map.things, map.goal, view.next?.now], [["Home"], 3, [], null, null]);
  // Behind a door the camera stands at the area's corner while the screen is black: that is not land seen.
  const corner = m.ram.slice();
  corner.fill(0, 0xa4f2, 0xa4f8);
  const light = (lit: string) => logic.event!({ kind: "panel_refresh", fields: { animals: "0", lit }, frame: 0, data: new Uint8Array(0) });
  light("0");
  assert.equal(logic.observe(corner).map!.cells, map.cells, "a black screen");
  light("1");
  assert.equal(logic.observe(m.ram).map!.cells, map.cells);
  assert.notEqual(logic.observe(corner).map!.cells[0], " ", "a real visit there");
  logic.act!({ things: true, way: true });
  view = logic.observe(m.ram);
  assert.equal(view.map!.things.length, 3);
  assert.equal(view.next?.now?.title, "See the king");
  assert.ok(view.map!.ways.some((w) => w.go && w.name === "Soleil Castle"));

  // Taken: the bag's own bit and the apple's own flag, on a copy.
  const ram = m.ram.slice();
  const t = tables(rom)!;
  ram[0xfe8a] |= 1;
  set(ram, 365);
  assert.deepEqual(
    things(rom, ram, t, roomNow(ram)!).map((s) => s.name),
    ["Mac"],
  );
  assert.deepEqual([firstStep(rom, t, 24, 29), firstStep(rom, t, 1, 20), firstStep(rom, t, 71, 39)], [25, 0, 60]);
});

// Buck Rogers on the real game file, driven by button lists from power-on (skipped without the file):
// the companion follows only what was really played, and the game cannot tell that it is there.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import { COLUMN, ROW, SCREEN, Screen, begun, inGame, waiting } from "../facts.ts";
import { choices } from "../guide.ts";
import { game } from "../module.ts";
import { ACTOR, aimed, chance, figures } from "../rules.ts";
import type { BuckViews, MapView } from "../companion.ts";
import { Play, buttons, skip } from "./drive.ts";

const walked = (map: MapView | null) =>
  map!.squares
    .filter((s) => s.walked)
    .map((s) => `${s.x},${s.y}`)
    .sort();
/** What must go back and forth with the game: the squares, their walls and the journal. */
const story = (v: BuckViews) => ({ squares: v.map!.squares, journal: v.journal, plans: v.plans });

test("saves: each slot brings back its own map and journal, a power cut too, and a new game starts empty", { skip }, () => {
  const p = new Play();
  const list = buttons("saves");
  const off = list.findIndex((l) => l.held === null);
  const atSave = new Map<string, ReturnType<typeof story>>();
  // Every square the team really stood on, noted apart from the companion.
  let stood = new Set<string>();
  const stoodAt = new Map<string, Set<string>>();
  let seen = 0;
  const each = () => {
    const ram = p.machine.ram;
    if (waiting(ram)) stood.add(`${ram[COLUMN]},${ram[ROW]}`);
    for (; seen < p.events.length; seen++) {
      const { did, save } = p.events[seen].fields;
      if (did === "saved") {
        atSave.set(save[0], story(p.look()));
        stoodAt.set(save[0], new Set(stood));
      } else if (did === "restored") stood = new Set(stoodAt.get(save[0]));
      else if (did === "new") stood = new Set();
    }
    if (p.machine.frame % 4 === 0 && p.views?.map?.party && waiting(ram))
      assert.deepEqual(walked(p.views.map), [...stood].sort(), `frame ${p.machine.frame}`);
  };

  // Slot 2 in front of the fire station, slot 3 after a visit, then back to slot 2, and slot 4.
  let back: ReturnType<typeof story> | null = null;
  p.run(list.slice(0, off), () => {
    each();
    if (!back && waiting(p.machine.ram) && p.events.some((e) => e.fields.did === "restored")) back = story(p.look());
  });
  const second = atSave.get("2")!;
  const third = atSave.get("3")!;
  assert.deepEqual([...atSave.keys()].sort(), ["2", "3", "4"]);
  const station = (v: ReturnType<typeof story>) => v.squares.some((s) => s.x === 10 && s.y === 7);
  assert.deepEqual([station(second), station(third)], [false, true]);
  assert.equal(third.squares.length, second.squares.length + 1);
  assert.deepEqual(back, second);

  // Off and on, and slot 3.
  const battery = p.machine.battery!.slice();
  p.switchOn(battery);
  let titleSeen = false;
  p.run(list.slice(off + 1), () => {
    each();
    // Behind the title the game unpacks every save to check it: none of that is play.
    if (!begun(p.machine.ram) && p.views && p.machine.frame % 4 === 0) {
      titleSeen = true;
      assert.equal(p.views.on, false);
    }
  });
  assert.ok(titleSeen);
  assert.deepEqual(walked(p.look().map), third.squares.map((s) => `${s.x},${s.y}`).sort());
  assert.deepEqual(p.views!.journal, third.journal);
  assert.equal(p.views!.partial, false);

  // A new game on the same cartridge: nothing of the older ones.
  p.switchOn(p.machine.battery!.slice());
  p.run(list, () => {
    each();
    return p.look().map !== null;
  });
  assert.ok(walked(p.views!.map).length <= 1);
  assert.equal(p.views!.plans.length <= 1, true);
  assert.equal(p.views!.journal.flatMap((j) => j.lines).filter((l) => l.startsWith("Won")).length, 0);
  assert.equal(p.views!.partial, false);
});

test("saved states and rewinding: the map and the journal go where the game goes", { skip }, () => {
  const p = new Play();
  const list = buttons("saves");
  const off = list.findIndex((l) => l.held === null);
  const states = new Map<number, { state: ReturnType<Play["saveState"]>; story: ReturnType<typeof story> }>();
  let rounds = 0;
  p.run(list.slice(0, off), () => {
    // A state every so often, once the team walks.
    if (waiting(p.machine.ram) && ++rounds % 150 === 0) states.set(p.machine.frame, { state: p.saveState(), story: story(p.look()) });
  });
  assert.ok(states.size > 10);
  const all = [...states.values()];
  // Back and forth, each time a few frames of play before the next.
  for (const i of [0, all.length - 1, 3, 1, all.length - 2, 5, 5]) {
    p.loadState(all[i].state);
    for (let n = 0; n < 12; n++) p.frame(0);
    assert.deepEqual(story(p.look()), all[i].story, `state ${i}`);
  }
  // The page opened anew with what it had kept.
  p.loadState(all[4].state);
  p.openCompanion();
  p.machine.runFrame();
  p.loadState(all[4].state);
  for (let n = 0; n < 12; n++) p.frame(0);
  assert.deepEqual(story(p.look()), all[4].story);
  // A state of a game this record never saw: nothing is made up.
  p.loadState({ ...all[6].state, tag: "someone-else" });
  for (let n = 0; n < 12; n++) p.frame(0);
  assert.equal(p.look().partial, true);
  assert.equal(walked(p.look().map).length, 1);
  assert.deepEqual(
    p.look().journal.flatMap((j) => j.lines),
    [],
  );
});

test("the first mission and a ladder there and back: a map for each floor, each event once, and settings that change only the view", {
  skip,
}, () => {
  const p = new Play();
  let looked = 0;
  let before = { turn: -1, hit: 0 };
  let agreed = 0;
  const differed: string[] = [];
  p.run(buttons("first-mission"), () => {
    // The Fight page's sums against the chance the game itself works out for the foe under its cursor,
    // when that has just been worked out (the foe's number comes a frame or two before), and nothing stands in the way or shows the foe's side or back.
    const ram = p.machine.ram;
    const [turn, hit] = [ram[ACTOR], ram[0xd511]];
    const plain = ram[0xd518] === 0 && ram[0xd519] === 0 && ram[0xd503] === 0;
    const aim = ram[SCREEN] === Screen.fight && turn === before.turn && hit !== before.hit && plain ? aimed(ram) : null;
    before = { turn, hit };
    if (aim && !(ram[0xc471 + aim.place * 26] & 1)) {
      const f = figures(ram, p.rom, turn);
      const ours = chance(f.attack, figures(ram, p.rom, aim.place).armour, aim.away, f.range);
      if (ours === aim.hit) agreed++;
      else differed.push(`frame ${p.machine.frame}: ${ours} for ${aim.hit}`);
    }
    if (!inGame(p.machine.ram) || p.machine.frame % 1000 !== 0) return;
    // The settings by turns, in the middle of play.
    looked++;
    choices.map = looked % 2 ? "full" : "explored";
    choices.notes = (["off", "seen", "hints", "full"] as const)[looked % 4];
    const kept = JSON.stringify(p.companion.record.save());
    p.look();
    assert.equal(JSON.stringify(p.companion.record.save()), kept);
  });
  choices.map = "explored";
  choices.notes = "off";
  assert.ok(looked > 20);
  assert.ok(agreed > 20, `${agreed} foes under the cursor`);
  assert.deepEqual(differed.slice(0, 5), [], `${differed.length} of ${agreed + differed.length}`);
  const v = p.look();
  const [spaceport, station, deck2, deck1] = ["Chicagorg spaceport", "Salvation III", "Derelict ship, deck 2", "Derelict ship, deck 1"];
  assert.deepEqual(
    v.journal.map((j) => j.title),
    [spaceport, station, deck2, deck1, deck2],
  );
  const lines = v.journal[0].lines;
  assert.equal(new Set(lines).size, lines.length);
  assert.ok(lines.length >= 4);
  const plans = p.companion.record.plans();
  assert.deepEqual(
    plans.map((q) => q.title),
    [spaceport, station, deck2, deck1],
  );
  assert.deepEqual(
    plans.slice(0, 2).map((q) => q.squares.length),
    [29, 12],
  );
  // The way out of the first area is the square the team left it from.
  assert.equal(plans[0].squares.find((s) => s.x === 15 && s.y === 9)?.to, station);
  // Both decks have the game's one map number and the same rows and columns; each keeps its own squares.
  assert.deepEqual(
    plans[3].squares.map((s) => `${s.x},${s.y}`),
    ["7,0", "7,1", "7,2"],
  );
  assert.ok(plans[2].squares.some((s) => s.x === 15 && s.y === 1));
  assert.ok(!plans[2].squares.some((s) => s.x === 7));
  assert.equal(v.map!.title, deck2);
  assert.equal(walked(v.map).length, plans[2].squares.length);
  // A look at the first floor: the team is not on it, and the full layout has nothing to add from afar.
  p.companion.act({ plan: plans[0].key });
  choices.map = "full";
  assert.equal(p.look().map!.party, null);
  assert.equal(p.look().map!.squares.length, 29);
  choices.map = "explored";
});

for (const [name, version] of [
  ["60 Hz", undefined],
  ["50 Hz", 0xe0],
] as const)
  test(`${name}: with the companion or without, the same picture and work RAM on every frame`, { skip }, () => {
    const options = { render: true, ...(version ? { version } : {}) } as const;
    const p = new Play(options);
    const bare = new Genesis(p.rom, { sound: true, cartridge: readCartridge(p.rom, game.cartridge), ...options });
    const same = (a: ArrayBufferView, b: ArrayBufferView) =>
      Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));
    let frames = 0;
    let play = 0;
    for (const { frames: n, held } of buttons("saves")) {
      if (held === null || frames > 7300) break;
      for (let i = 0; i < n; i++) {
        p.frame(held);
        bare.setButtons(0, held);
        bare.runFrame();
        frames++;
        if (inGame(p.machine.ram)) play++;
        assert.ok(same(p.machine.ram, bare.ram), `work RAM, frame ${frames}`);
        assert.ok(same(p.machine.renderer!.pixels, bare.renderer!.pixels), `picture, frame ${frames}`);
      }
    }
    assert.ok(play > 1000, `${play} frames of play`);
  });

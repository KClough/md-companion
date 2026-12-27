// What the second-screen pages say of a round, read from the running game (skips without the cartridge), and what they
// hold back until it is asked for.
import assert from "node:assert/strict";
import { test } from "node:test";
import { inSight, keyOf } from "../companion/pagepanels.ts";
import { readRistarStyle } from "../gamestyle.ts";
import { game } from "../module.ts";
import { guardian, marks, place, prizes, roundMap, secret, self, treasures } from "../round.ts";
import { advance, inPlay, nextRound, power, roundSelect, west } from "./play.ts";

const skip = !west && "no US/Europe cartridge";

test("round 1-1: its map, chests, six hidden finds and handle; 1-3: Riho's strength", { skip }, () => {
  const m = power(west!);
  assert.ok(readRistarStyle(m.rom), "the game's own letters");
  roundSelect(m);
  const select = m.snapshot();
  const start = () => {
    const from = m.frame;
    for (let i = 0; i < 1500 && !inPlay(m); i++) advance(m, 1, (f) => (f < from + 5 ? "Start" : ""));
  };
  start();
  let sent = "";
  const watch = game.watch!(m, { push: (kind, fields) => void (kind === "art_map" && (sent = fields.areaKey!)) });
  for (let i = 0; i < 60; i++) {
    m.runFrame();
    watch.afterFrame();
  }
  const { ram } = m;
  const at = place(ram)!;
  assert.deepEqual([at.title, at.key, sent], ["Flora 1-1", "round 0", "round 0"]);
  assert.deepEqual(self(ram), { health: 4, lives: 4, score: 0, toLife: 30000, continues: 5 });
  assert.deepEqual(treasures(ram, at).finds, 0);
  const map = roundMap(ram, at);
  assert.deepEqual([map.top, map.width, map.height], [0, 6144, 1024]);
  const count = (kind: string) => map.marks.filter((k) => k.kind === kind).length;
  assert.deepEqual([count("chest"), count("find"), count("bonus"), count("handle"), count("end")], [6, 6, 1, 1, 1]);
  assert.ok(!inSight(map.marks, false).some(secret));
  assert.deepEqual(
    keyOf(map, false).map((k) => k.text),
    ["Star handle", "Chest"],
  );
  // A chest is gone once its state says so.
  const without = ram.slice();
  const first = Array.from({ length: 200 }, (_, n) => n).find(
    (n) => (((ram[0x9002 + n * 26]! << 8) | ram[0x9003 + n * 26]!) & 0x7ffc) === 0xb4,
  )!;
  without.fill(0xff, 0xc200 + first * 4, 0xc202 + first * 4);
  assert.equal(marks(without).filter((k) => k.kind === "chest").length, 5);
  assert.equal(guardian(ram), null);
  const all = prizes(m.rom)!;
  assert.deepEqual([all[0]!.life, all[0]!.points, all[11]!.life, all[11]!.points], [8, 3.51, 35, 17.91]);

  m.restore(select);
  nextRound(m);
  nextRound(m);
  start();
  assert.deepEqual([guardian(m.ram)?.name, guardian(m.ram)?.left, guardian(m.ram)?.all], ["Riho", 3, 3]);
});

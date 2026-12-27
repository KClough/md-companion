// The chart of the levels, the signs on the map and the helmets' figures, against the cartridge and the game's own lists.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Genesis } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { u16 } from "../../shared/bytes.ts";
import { opening, play } from "../bot/opening.ts";
import { mapKey } from "../companion/pagepanels.ts";
import { buys, Chart, HELMETS, LAST, marks, NAMES, padsOf } from "../levels.ts";

const found = findGames().find((g) => g.known.game.id === "kid-chameleon");
const rom = found && new Uint8Array(readFileSync(found.path));

test("What diamonds buy: the dear power as soon as it can be paid", () => {
  const [kid, , , , eyeclops] = HELMETS;
  assert.deepEqual(
    [19, 20, 49, 50].map((n) => buys(kid, n)),
    [null, 0, 0, 1],
  );
  assert.deepEqual(
    [1, 2, 99].map((n) => buys(eyeclops, n)),
    [null, 0, 0],
  );
});

test("The helmets' hits are the cartridge's", { skip: !rom }, () => {
  assert.deepEqual(
    HELMETS.map((h) => h.hits),
    [...rom!.subarray(0xbdb6, 0xbdc0)],
  );
});

test("The ways between the levels: flags, teleporters, small rooms and what is left from there", { skip: !rom }, () => {
  const chart = new Chart(rom!);
  const level = (name: string): number => NAMES.indexOf(name);
  // Through a small room to the level the flag leads to as well.
  assert.deepEqual(chart.ways(level("Highwater Pass II")), [
    { by: "flag", over: -1, ends: [{ to: 4, left: 29 }] },
    { by: "pad", over: level("Elsewhere 1"), ends: [{ to: 4, left: 29 }] },
  ]);
  // The flag goes a long way round here.
  assert.deepEqual(chart.ways(level("Hoverboard Beach")), [
    { by: "flag", over: -1, ends: [{ to: level("Pyramids of Peril"), left: 25 }] },
    { by: "pad", over: -1, ends: [{ to: level("Frosty Doom"), left: 13 }] },
  ]);
  assert.deepEqual(chart.ways(LAST), []);
  assert.ok(NAMES.every((_, n) => chart.leftFrom(n) >= 0));
});

test("The signs of the second level are the game's own lists", { skip: !rom }, () => {
  const m = new Genesis(rom!);
  // A made-up start: the level's number is changed while its card is on the screen.
  play(m, opening.woods.slice(0, -1), () => {
    if (u16(m.ram, 0xfbca) !== 8) m.runFrame();
  });
  m.ram[0xfc45] = m.ram[0xfc5b] = 1;
  play(m, [[400], [6, "Start"], [240]]);
  assert.equal(u16(m.ram, 0xfc44), 1);
  const chart = new Chart(rom!);
  const all = marks(m.ram, chart, rom!);
  const [pad] = padsOf(rom!, 1);
  assert.deepEqual(
    all.filter((k) => k.kind === "pad").map((k) => [k.x, k.y, k.sign]),
    [[pad.x * 16 + 16, pad.y * 16 + 8, "a"]],
  );
  assert.ok(all.some((k) => k.kind === "helmet" && k.sign === "R"));
  assert.ok(mapKey(all, chart.ways(1)).some((k) => k.text === "Red Stealth"));
  // A hidden block that has been found is no longer hidden.
  const hidden = all.filter((k) => k.kind === "hidden");
  const at = 0xa652 + ((hidden[0].y >> 4) * u16(m.ram, 0xf89e) + (hidden[0].x >> 4)) * 2;
  m.ram[at] = 0xe5;
  assert.equal(marks(m.ram, chart, rom!).filter((k) => k.kind === "hidden").length, hidden.length - 1);
});

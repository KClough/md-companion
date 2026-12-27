import { installDom } from "../../shining-force-2/test/minidom.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { pagePanels, paint, overview } from "../companion/pagepanels.ts";
import { bearing } from "../journey.ts";
import { LAND_BYTES, LAND_W, readLand, seenFrom } from "../land.ts";
import { hit, price, readTables, variation } from "../figures.ts";
import { QUESTS, stepOf, type Story } from "../quests.ts";
test("an overview fits even the farthest pair of visited squares and their markers", () => {
  for (const span of [1, 25, 1023]) {
    const { cell, centre, zoomed } = overview({ x0: 0, y0: 4, x1: span, y1: span + 4 }, 300, 200);
    assert.ok(cell > 0 && !zoomed);
    assert.equal(centre.x, span / 2);
    assert.equal(centre.y, span / 2 + 4);
    assert.ok(cell * span + 24 <= 200);
  }
});
const found = findGames().find((g) => g.known.game.id === game.id);
test("opening journey, party, checklist and way back after reopening", { skip: !found }, () => {
  const rom = readFileSync(found!.path);
  const m = new Genesis(rom, { sound: true, cartridge: readCartridge(rom, game.cartridge) });
  const kept: Record<string, unknown> = {};
  const open = () =>
    pagePanels.open!({
      rom,
      kept,
      keep(name, value) {
        kept[name] = structuredClone(value);
      },
    });
  const o = open();
  assert.equal(o.observe(m.ram).on, false);
  const run = (n: number, b = "") => {
    m.setButtons(0, b ? buttonMask(b) : 0);
    while (n-- > 0) m.runFrame();
    return o.observe(m.ram);
  };
  run(2200);
  run(6, "Start");
  run(94);
  run(6, "Down");
  run(30);
  run(6, "Start");
  const start = run(3620 - m.frame);
  assert.deepEqual(start.members, [{ slot: 1, xp: 0, health: 20, power: 1000, maxHealth: 20, maxPower: 1000 }]);
  assert.deepEqual(start.party, { x: 111, y: 125 });
  o.act!("pin");
  o.act!(1);
  const after = run(70, "Up");
  assert.ok(after.status!.food < 2000);
  const again = open();
  const v = again.observe(m.ram);
  assert.deepEqual(v, { ...after, pace: null });
  assert.equal(v.done[1], true);
  assert.equal(bearing(v.party!, v.pin!), "2 down");
  assert.equal(bearing(v.pin!, v.pin!), "Here");
  const drawn: number[][] = [];
  const canvas = {
    width: 400,
    height: 300,
    getContext: () => ({
      fillRect: (...a: number[]) => drawn.push(a),
      beginPath() {},
      stroke() {},
      arc: (...a: number[]) => drawn.push(a),
    }),
  };
  paint(canvas as unknown as HTMLCanvasElement, v, 16, v.party!);
  assert.deepEqual(drawn.at(-1)?.slice(0, 2), [200, 150]);
  assert.deepEqual(drawn.at(-2), [195, 177, 10, 10]);
  installDom();
  const contents = [/2 down/, /1000 \/ 1000/, /Ak Thul/, /Rings held/, /Stun/, /In a fight/, /Goods to sell/, /Food/];
  for (const [i, p] of [...pagePanels.panels, pagePanels.margin!].entries()) {
    const root = document.createElement("div");
    p.draw(root, v, { width: i === 7 ? 150 : 1280, height: 960, mm: 4 });
    assert.match(root.textContent!, contents[i]);
    if (i === 0) {
      const buttons = root.querySelectorAll("button");
      buttons[1].onclick!(null as unknown as PointerEvent);
      buttons[0].onclick!(null as unknown as PointerEvent);
      buttons[2].onclick!(null as unknown as PointerEvent);
      buttons[3].onclick!(null as unknown as PointerEvent);
      assert.equal(buttons[3].textContent, "Overview");
    }
  }
  again.act!("clear");
  again.act!(1);
  assert.equal(open().observe(m.ram).pin, null);
  assert.equal(open().observe(m.ram).done[1], false);
});

test("an errand goes on to the step after the last one the game says is done", () => {
  const taken = new Set<number>();
  const story: Story = {
    on: (n) => taken.has(n),
    off: (n) => taken.has(n),
    has: () => false,
    ring: () => false,
    joined: () => false,
    school: 0,
    warn: false,
  };
  const slash = QUESTS.find((q) => q.id === "slash")!;
  assert.equal(stepOf(slash, story), 0);
  // The black priest beaten before Hack was asked.
  taken.add(15);
  assert.equal(stepOf(slash, story), 2);
  taken.add(13);
  assert.equal(stepOf(slash, story), slash.steps.length);
  // The flip stone picked up before the flowers were shown: the flowers still come first.
  const feather = QUESTS.find((q) => q.id === "feather")!;
  taken.add(23);
  assert.equal(stepOf(feather, story), 0);
  taken.add(20);
  assert.equal(stepOf(feather, story), 3);
});
test("the land, the spells, the prices and the harm come out of the cartridge as the game reckons them", { skip: !found }, () => {
  const rom = readFileSync(found!.path);
  const land = readLand(rom)!;
  assert.equal(land.length, LAND_BYTES);
  // Mind's paved square and the sea east of it are not the same ground.
  assert.notEqual(land[112 * LAND_W + 119], land[112 * LAND_W + 131]);
  const seen = seenFrom([117, 113]);
  assert.equal(seen[113 * LAND_W + 123], 1);
  assert.equal(seen[113 * LAND_W + 124], 0);
  const tables = readTables(rom)!;
  const slay = tables.spells[4].find((s) => s.name === "Slay")!;
  assert.ok(slay.sold.includes("Thieves Haven"));
  assert.equal(variation(rom).length, 3);
  const ram = new Uint8Array(65536);
  const put = (a: number, v: number) => {
    ram[a] = v >> 8;
    ram[a + 1] = v;
  };
  // Seen in the game: a priest who likes you well heals for 97; Slay at the second mood takes 17; a priest of level 5 takes 10.
  const [priests, necromancer, priest] = [4, 5, 6].map((i) => 0x2b4 + 0x34 * i);
  put(0x2a0, 4);
  put(priests + 0x20, 10);
  put(priests + 0x22, 100);
  assert.equal(price(rom, ram, 16, 2), 97);
  put(necromancer + 0x18, 0x44);
  put(necromancer + 0x2c, 0x100);
  put(priest + 0x18, 0x48);
  put(priest + 0x2c, 0x100);
  assert.equal(hit(ram, necromancer, priest, slay.base), 17);
  assert.equal(hit(ram, priest, necromancer, 0), 10);
});

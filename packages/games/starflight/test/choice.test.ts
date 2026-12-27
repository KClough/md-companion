// The starport's choices (choice.ts): the sums on an invented price list; the page that shows them
// (companion/screen/choice.ts); and, with local game files (skipped without them), real purchases, sales,
// lessons and posts by button presses, each against what the table said before the press.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { REV01 } from "../addresses.ts";
import {
  ChoiceReader,
  compareClass,
  compareLesson,
  compareLoad,
  comparePod,
  comparePost,
  compareRace,
  compareRepair,
  compareSale,
  compareWeapon,
  compareWeaponSale,
  lessons,
  mostToBuy,
  perFuel,
  perSecond,
  portFacts,
  rangeOf,
} from "../choice.ts";
import type { Choice, Comparison, PortFacts, PortNow, Weapon } from "../choice.ts";
import { choiceHtml as deskChoice } from "../companion/html/ship.ts";
import { choiceHtml, lookedAt, openRows } from "../companion/screen/choice.ts";
import { SCREEN_STYLE } from "../companion/screen/look.ts";
import { shipPage, shipPanelHtml } from "../companion/screen/ship.ts";
import type { Scene } from "../companion/screen/engine.ts";
import { noteScene, st } from "../companion/screen/state.ts";
import { taps } from "../companion/screen/taps.ts";
import { decodeGameState } from "../core/ram/decode.ts";
import { game } from "../module.ts";
import { Pilot } from "../pilot.ts";
import { PageShelf } from "../../../companion-kit/src/pagelog.ts";
import { StarflightSession } from "../session.ts";
import { ownRom00, ownRomFile } from "./ownfiles.ts";

const ladder = (first: number) => [1, 2, 3, 4, 5].map((n) => ({ buy: first * n, sell: first * n - 100 }));
/** Invented prices and people. */
const F: PortFacts = {
  engines: ladder(1000),
  shields: ladder(2000),
  armor: ladder(3000),
  weapons: [
    { name: "Popgun", buy: 1000, sell: 500, low: 2, high: 2, fuel: 1, reload: 10, charge: 0, far: 1 },
    { name: "Big Gun", buy: 9000, sell: 4000, low: 8, high: 8, fuel: 4, reload: 80, charge: 0, far: 1 },
    { name: "Slow Burner", buy: 20000, sell: 9000, low: 2, high: 28, fuel: 3, reload: 14, charge: 56, far: 1 },
    { name: "Hose", buy: 30000, sell: 9000, low: 4, high: 4, fuel: 4, reload: 10, charge: 0, far: 0 },
    { name: "Bees", buy: 9000, sell: 4000, low: 6, high: 6, fuel: 6, reload: 6, charge: 0, far: 0.25 },
  ],
  kit: [],
  repair: [500, 80, 100, 100, 120, 500],
  races: [
    { name: "Human", rate: 9, start: [50, 30, 30, 30, 30], limit: [250, 200, 200, 200, 200] },
    { name: "Velox", rate: 6, start: [30, 50, 50, 0, 0], limit: [200, 250, 250, 100, 100] },
    { name: "Android", rate: 0, start: [50, 150, 100, 0, 20], limit: [0, 0, 0, 3, 132] },
  ],
  items: [],
  shieldsMend: true,
};
const NOW: PortNow = {
  mu: 10000,
  fuel: 200,
  used: 200,
  pods: 2,
  engines: 1,
  shields: 1,
  armor: 0,
  weapons: 1,
  kit: 0,
  shieldPoints: 40,
  armorPoints: 0,
  systems: [100, 100, 100, 100, 50, 100],
  items: new Array(17).fill(0),
  fuelPrice: 1000,
};
const NO = { engines: 0, shields: 0, armor: 0 };
const line = (o: Comparison, name: string) => {
  const r = o.rows.find((x) => x.name.startsWith(name))!;
  assert.ok(r, `${name} in ${o.rows.map((x) => x.name)}`);
  return [r.now, r.after, r.better];
};

test("engines: the range on this fuel, the price after the old one's, and the class sold is still what a new one is held against", () => {
  const up = compareClass(F, NOW, "engines", 2, NO);
  assert.deepEqual(line(up, "Range"), [String(rangeOf(1, 200)), String(rangeOf(2, 200)), 1]);
  assert.equal(up.price, "1,100 MU after selling yours");
  assert.equal(up.purse, "8,900 left");
  assert.equal(up.say, "33% more range on the same fuel");
  assert.match(up.more, /Sell class 1 first: 900 MU back/);
  const sold = compareClass(F, { ...NOW, engines: 0 }, "engines", 1, { ...NO, engines: 2 });
  assert.deepEqual(sold.heads, ["Sold: class 2", "Class 1"]);
  assert.equal(sold.price, "1,000 MU");
  assert.equal(sold.say, "25% less range on the same fuel");
  assert.equal(line(sold, "Range")[2], -1);
  // Never had any: nothing is made up to compare with.
  assert.equal(compareClass(F, { ...NOW, engines: 0 }, "engines", 1, NO).heads[0], "None");
  // The found thing that halves what engines take counts for both sides.
  assert.ok(rangeOf(1, 200, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]) > 1.9 * rangeOf(1, 200));
});

test("shields and armor: points now, worn or not, against a new one's; too dear says how much is missing", () => {
  const s = compareClass(F, { ...NOW, shieldPoints: 40 }, "shields", 5, NO);
  assert.deepEqual(line(s, "Shield points"), ["40", "400", 1]);
  assert.equal(s.short, false);
  assert.equal(s.say, "Takes 360 more damage before the armor does");
  const a = compareClass(F, NOW, "armor", 4, NO);
  assert.deepEqual([a.purse, a.short, a.heads[0]], ["2,000 short", true, "None"]);
  assert.deepEqual(line(a, "Armor points"), ["0", "320", 1]);
});

test("a worn ship: armor by the hull at the purchase, repaired later or not; shields by the revision", () => {
  const worn = { ...NOW, mu: 90000, systems: [70, 100, 100, 100, 50, 100] };
  const a = compareClass(F, worn, "armor", 3, NO);
  assert.deepEqual(line(a, "Armor points"), ["0", "168", 1]);
  assert.equal(a.say, "Repair the hull first: 240 points then, 168 if you buy now");
  assert.match(a.more, /^The hull is at 70%: its repair costs 15,000 MU\./);
  // Revision 01 mends the shields with a purchase; revision 00 leaves them worn, and a repair at any time puts it right.
  assert.deepEqual(line(compareClass(F, { ...worn, shields: 0 }, "shields", 2, NO), "Shield points"), ["0", "160", 1]);
  const s = compareClass({ ...F, shieldsMend: false }, { ...worn, shields: 0 }, "shields", 2, NO);
  assert.deepEqual(line(s, "Shield points"), ["0", "80", 1]);
  assert.equal(s.say, "80 points now, 160 once the shields are repaired");
  // The same class again is worth something where the old one is shot away.
  assert.equal(compareClass(F, { ...NOW, armor: 2, armorPoints: 40 }, "armor", 2, NO).say, "The class you have, but new: 120 points more");
  assert.equal(compareClass(F, { ...NOW, armor: 2, armorPoints: 160 }, "armor", 2, NO).say, "This is the class you have");
  // What was sold is held at the points it had left, not at a new one's.
  const shot = compareClass(F, NOW, "armor", 1, { ...NO, armor: 1, armorPoints: 24 });
  assert.deepEqual([line(shot, "Armor points")[0], shot.say], ["24", "The class you sold, but new: 56 points more"]);
  // The hull's repair promises nothing to armor already fitted.
  const h = compareRepair(F, { ...worn, armor: 3, armorPoints: 168 }, 0);
  assert.equal(h.rows.length, 1);
  assert.equal(h.more, "Armor already fitted stays at 168 points. Buy armor after this repair, not before.");
});

test("a lower class than the one fitted says what the change brings, not a price below nothing", () => {
  const o = compareClass(F, { ...NOW, engines: 5 }, "engines", 1, NO);
  assert.equal(o.price, "Brings 3,900 MU after selling yours");
  assert.equal(o.purse, "13,900 left");
});

test("a weapon is held against the best aboard by damage a second from a distance, and the sentence names the catch", () => {
  const w = compareWeapon(F, NOW, 1);
  assert.deepEqual(w.heads, ["Popgun", "This one"]);
  assert.deepEqual(line(w, "From a distance"), ["12", "6", -1]);
  assert.deepEqual(line(w, "A second close up"), ["12", "6", -1]);
  assert.deepEqual(line(w, "For 1 fuel"), ["20", "20", 0]);
  assert.equal(w.say, "Half the damage a second, but less fuel, slow to fire");
  assert.match(w.more, /^0\.8 shots a second, 400 MU of fuel each\./);
  // One that charges counts by full shots, and burns fuel all the while it charges.
  const slow = compareWeapon(F, NOW, 2);
  assert.deepEqual(line(slow, "A second close up"), ["12", "30", 1]);
  assert.deepEqual(line(slow, "For 1 fuel"), ["20", "23", 1]);
  assert.match(slow.more, /Hold Fire/);
  // Strong only close up: the figure from a distance decides, at every text size, and close up is the catch.
  const bees = compareWeapon(F, NOW, 4);
  assert.deepEqual(
    [line(bees, "From a distance"), line(bees, "A second close up")],
    [
      ["12", "15", 1],
      ["12", "60", 1],
    ],
  );
  assert.equal(bees.rows.find((r) => r.name === "From a distance")!.drop, undefined);
  assert.equal(bees.say, "25% more damage a second, but more fuel; 4 times that close up");
  assert.equal(
    compareWeapon({ ...F, weapons: [{ ...F.weapons[0], high: 20, low: 20 }, ...F.weapons.slice(1)] }, NOW, 4).say,
    "An eighth of the damage a second and more fuel",
  );
  const hose = compareWeapon(F, NOW, 3);
  assert.deepEqual(line(hose, "From a distance"), ["12", "0", -1]);
  assert.equal(hose.say, "No damage from a distance; 24 a second close up");
  assert.equal(compareWeapon(F, { ...NOW, weapons: 8 }, 0).say, "12 damage a second from a distance, yours none");
  // The best left is the one that does most from a distance, not the one with the hardest hit.
  assert.equal(compareWeaponSale(F, { ...NOW, weapons: 3 }, 1).say, "The Popgun is still your best");
  assert.equal(compareWeaponSale(F, { ...NOW, weapons: 3 }, 0).say, "The Big Gun is then your best: half the damage a second");
  assert.equal(compareWeaponSale(F, { ...NOW, weapons: 9 }, 0).say, "The Hose is then your best, but only close up");
  assert.equal(compareWeaponSale(F, NOW, 0).say, "Leaves the ship unarmed");
  assert.equal(compareWeapon(F, { ...NOW, weapons: 0 }, 0).say, "Your first weapon: 12 damage a second");
  assert.equal(compareWeapon(F, { ...NOW, weapons: 0 }, 4).say, "Your first weapon: 15 damage a second; 4 times that close up");
});

test("pods, sales and repairs say when they cannot be done, and what is lost", () => {
  assert.deepEqual(line(comparePod(NOW), "Room left"), ["80.0", "130.0", 1]);
  const full = comparePod({ ...NOW, pods: 16 });
  assert.match(full.say, /No ship takes more than 16/);
  assert.deepEqual([full.price, full.purse], ["No more to buy", ""]);
  assert.equal(compareSale(F, { ...NOW, used: 600 }, "pods")!.price, "Not for sale now");
  assert.equal(compareSale(F, { ...NOW, pods: 1, used: 0 }, "pods")!.say, "The last pod stays");
  assert.match(compareSale(F, NOW, "engines")!.more, /costs 1,000: 100 lost/);
  assert.equal(compareSale(F, NOW, "armor"), null);
  const r = compareRepair(F, NOW, 4);
  assert.deepEqual([r.price, line(r, "Shield points"), r.say], ["6,000 MU", ["40", "80", 1], "50% to mend at 120 MU each"]);
});

test("lessons: how many to the limit, the short last one free; races by their limits; a post by its skill", () => {
  assert.deepEqual(lessons(50, 9, 250), { count: 23, cost: 6600 });
  assert.deepEqual(lessons(241, 9, 250), { count: 1, cost: 300 });
  assert.deepEqual(lessons(250, 9, 250), { count: 0, cost: 0 });
  const t = compareLesson(F, 1000, 0, [248, 30, 30, 30, 30], 0);
  assert.deepEqual([t.price, t.purse, t.say], ["Free for 2 points", "1,000 left", "1 lesson fills it: free"]);
  assert.equal(
    t.rows.findIndex((r) => r.on),
    0,
  );
  assert.deepEqual(
    t.rows.map((r) => r.better),
    [1, 0, 0, 0, 0],
    "a lesson raises the marked skill alone",
  );
  assert.deepEqual(
    [line(t, "Science"), line(t, "Navigation")],
    [
      ["248", "250/250", 1],
      ["30", "30/200", 0],
    ],
  );
  const done = compareLesson(F, 1000, 0, [250, 30, 30, 30, 30], 0);
  assert.deepEqual([done.price, done.purse, done.say], ["No more lessons", "", "A Human learns no more of this"]);
  assert.match(compareRace(F, 1).say, /Navigation and Engineering/);
  assert.match(compareRace(F, 2).say, /never learns more/);
  assert.deepEqual(line(compareRace(F, 2), "Navigation"), ["150", "150", 0]);
  const crew = [
    { name: "Ann", race: "Human", health: 100, skills: [50, 30, 30, 30, 30] },
    { name: "Bo", race: "Velox", health: 40, skills: [30, 50, 50, 0, 0] },
  ];
  const p = comparePost(crew, [1, 1, 0, 0, 0], 1, 1);
  assert.deepEqual([p.heads, p.say], [["Ann", "Bo"], "20 better at navigation"]);
  assert.deepEqual(line(p, "Health"), ["100%", "40%", -1]);
  assert.equal(comparePost(crew, [1, 1, 0, 0, 0], 1, 0).say, "Holds this post now");
  assert.equal(comparePost(crew, [1, 1, 0, 0, 0], 2, 0).heads[0], "Nobody");
  assert.deepEqual(line(comparePost(crew, [1, 1, 0, 0, 0], 2, 0), "Engineering"), ["-", "30", 0]);
});

test("the Trade Depot: a load by the amount asked, the fuel by the range it leaves, a found thing by its half price", () => {
  const lead = { name: "Lead", held: 0, price: 40, element: 0, item: null, size: 10 };
  assert.equal(mostToBuy(NOW, 40), 800); // the hold's room
  assert.equal(mostToBuy(NOW, 2000), 50); // the purse
  const load = compareLoad(NOW, lead, false, 125);
  assert.deepEqual([load.price, load.purse, load.say], ["40 MU a cubic metre", "9,500 left", "12.5 cubic metres cost 500 MU"]);
  assert.equal(compareLoad(NOW, { ...lead, held: 10 }, true, null).say, "1.0 cubic metre brings 40 MU, all of it");
  const fuel = { ...lead, name: "Endurium", held: 200, price: 1000, element: 21 };
  const all = compareLoad(NOW, fuel, true, null);
  assert.deepEqual([line(all, "Range")[1], line(all, "Range")[2]], ["0", -1]);
  assert.match(all.more, /keep enough to fly/);
  assert.equal(compareLoad(NOW, fuel, false, 10).more, "This is the ship's fuel. It goes up to 1,500 MU on day 20 of month 2.");
  const thing = compareLoad(NOW, { ...lead, name: "Thing", price: 8750, item: 10, element: null, held: 1 }, true, null);
  assert.equal(thing.price, "Brings 4,375 MU");
  assert.match(thing.say, /Buying it back costs 8,750/);
  assert.match(thing.more, /twice as far/);
});

// ---- the page

const scene = (choice: Choice | null, screen = "starport.shipConstruction"): Scene =>
  ({
    v: { state: { location: { class: "starport", screen }, ship: { weapons: [] }, choice }, status: { jumps: 0 }, campaign: {} },
    size: { width: 400, height: 300 },
    dpr: 1,
    art: null,
  }) as never;
const engines = (pick: number): Choice => ({
  room: "yard",
  id: "buy:engines",
  options: F.engines.map((_, i) => compareClass(F, NOW, "engines", i + 1, NO)),
  pick,
});

test("the page: the choice comes by itself, a class can be looked at, and the game's own highlight takes it back", () => {
  noteScene(scene(null).v);
  assert.equal(shipPage(scene(null)), "ship");
  const c = engines(1),
    s = scene(c);
  noteScene(s.v);
  assert.equal(shipPage(s), "choice");
  const h = shipPanelHtml(s);
  assert.match(h, /Engines: class 2/);
  assert.match(h, /class="mark up" role="img" aria-label="better"/);
  assert.equal((h.match(/data-do="lookAt"/g) ?? []).length, 5);
  // The answer stands under the price, over the figures.
  const at = ['class="card row wrap offer"', 'class="card verdict"', 'class="cmp label"', "Range"].map((x) => h.indexOf(x));
  assert.deepEqual(
    at,
    [...at].sort((a, b) => a - b),
  );
  assert.ok(at[0] >= 0);
  taps.lookAt({ key: "buy:engines|1", at: "4" } as never, null as never, null as never);
  assert.equal(lookedAt(c), 4);
  assert.match(choiceHtml(c), /Engines: class 5/);
  assert.equal(lookedAt(engines(2)), 2, "the highlight moved");
  // The ship's own page is one tap away, and back.
  taps.shipPage({ page: "hold" } as never, null as never, null as never);
  assert.equal(shipPage(s), "hold");
  taps.shipPage({ page: "choice" } as never, null as never, null as never);
  assert.equal(shipPage(s), "choice");
  // The list is closed: the room's page again, whatever was tapped.
  noteScene(scene(null).v);
  assert.equal(st.ship, null);
  assert.equal(st.look, null);
  assert.equal(shipPage(scene(null)), "ship");
  assert.match(deskChoice(s.v), /33% more range on the same fuel\. Sell class 1 first: 900 MU back\./);
  assert.equal(deskChoice(scene(null).v), "");
});

test("the page at larger text: the least useful rows go first, and a pad can walk the rows of a list that still scrolls", () => {
  const h = choiceHtml(engines(1));
  assert.match(h, /class="cmp least"[^>]*><span>Sells back for/);
  assert.match(SCREEN_STYLE, /\.ts-large \.cmp\.less[^{]*\{ display: none/);
  // A short place gives the strip over the panel to the answer.
  assert.match(SCREEN_STYLE, /\.sfx\.short \.head:has\(\+ \[data-key="cmp"\]\) \{ display: none/);
  assert.match(SCREEN_STYLE, /\.sfx\.short\.ts-large \.verdict \{ order: -1/);
  // A figure never breaks inside itself, and no word stands on the two arrows.
  assert.match(SCREEN_STYLE, /\.cmp > b \{[^}]*white-space: nowrap/);
  assert.match(
    choiceHtml({ room: "yard", id: "weapons", options: F.weapons.map((_, i) => compareWeapon(F, NOW, i)), pick: 0 }),
    /aria-label="Previous"/,
  );
  // The rows are buttons the pad skips until the list is taller than its room.
  const rows = [{ disabled: true }, { disabled: true }];
  const page = (tall: number) =>
    ({
      querySelector: () => ({
        scrollHeight: tall,
        clientHeight: 100,
        classList: { toggle() {}, remove() {} },
        querySelectorAll: () => rows,
      }),
    }) as never;
  openRows(page(150));
  assert.ok(rows.every((r) => !r.disabled));
  openRows(page(100));
  assert.ok(rows.every((r) => r.disabled));
  assert.match(h, /<button type="button" class="cmp[^"]*" disabled>/);
});

test("a ROM that is not Starflight has no shops, so no choice is ever read", () => {
  assert.equal(portFacts(new Uint8Array(0x100000)), null);
  assert.equal(new ChoiceReader(new Uint8Array(0x100000)).read(new Uint8Array(0x10000), true), null);
});

// ---- the running game

const file = ownRomFile();
const rom = file ? cartridgeImage(file) : null;
const rom00 = ownRom00();
const position = (name: string) => localPath(`runtime/dev/starflight_${name}.state`);
const depot = localPath("states/starflight/trade_depot.state");
const need = (path: string) => (!rom ? "needs a ROM in the library" : existsSync(path) ? false : "needs a saved position");

class Play {
  m: Genesis;
  reader = new ChoiceReader(rom!);
  constructor(path: string) {
    this.m = new Genesis(rom!, { cartridge: readCartridge(rom!, game.cartridge), battery: true });
    this.m.restore(decodeState(new Uint8Array(readFileSync(path))) as MachineState);
    this.wait(10);
  }
  wait(n: number): void {
    this.m.setButtons(0, 0);
    for (let i = 0; i < n; i++) this.m.runFrame();
  }
  press(...names: Parameters<typeof buttonMask>[0][]): void {
    for (const b of names) {
      this.m.setButtons(0, buttonMask(b));
      for (let i = 0; i < 4; i++) this.m.runFrame();
      this.wait(30);
    }
  }
  door(id: string): void {
    const p = new Pilot(true, REV01);
    p.ask({ on: "pilot", do: "door", id } as never);
    for (let i = 0; i < 1500 && (i < 5 || p.state === "working"); i++) {
      this.m.setButtons(0, p.pad(this.m.ram, { buttons: 0, any: false }));
      this.m.runFrame();
    }
    this.wait(60);
  }
  /** To one of a room's buttons by the D-pad, and A. */
  button(want: number): void {
    const at = () => (this.m.ram[REV01.ram.BUTTON_INDEX] << 8) | this.m.ram[REV01.ram.BUTTON_INDEX + 1];
    for (let i = 0, r = 7; i < 90 && at() !== want; i++) {
      r = (r * 1103515245 + 12345) & 0x7fffffff;
      this.press((["Down", "Right", "Up", "Left"] as const)[(r >> 16) & 3]);
    }
    assert.equal(at(), want);
    this.press("A");
  }
  look(): Choice | null {
    return this.reader.read(this.m.ram, true);
  }
  get offer(): Comparison {
    const c = this.look();
    assert.ok(c, "a choice is on show");
    return c.options[c.pick];
  }
  get ship() {
    return decodeGameState(this.m.ram, rom!).ship!;
  }
  /** What the offer says will be left is what the game leaves. */
  take(): Comparison {
    const o = this.offer;
    this.press("A");
    assert.equal(`${this.ship.balance.toLocaleString("en-US")} left`, o.purse, o.title);
    return o;
  }
}

test("both revisions hold the same shop tables, but for the price of repairs", { skip: rom && rom00 ? false : "needs both ROMs" }, () => {
  const f = portFacts(rom!)!;
  assert.ok(f);
  // Revision 01 changed one thing here: what a repair costs.
  const first = portFacts(rom00!)!;
  assert.deepEqual({ ...first, repair: f.repair, shieldsMend: true }, f);
  assert.deepEqual([first.shieldsMend, f.shieldsMend], [false, true]);
  assert.notDeepEqual(first.repair, f.repair);
  assert.equal(f.weapons.length, 8);
  assert.ok(f.weapons.every((w) => w.low <= w.high && w.fuel > 0 && w.sell < w.buy));
  assert.deepEqual(
    f.weapons.map((w) => w.reload),
    [10, 6, 6, 14, 40, 14, 14, 8],
  );
  assert.deepEqual(
    f.weapons.map((w) => w.charge),
    [0, 0, 0, 55, 0, 0, 0, 0],
  );
});

test("Ship Configuration by presses: every purchase and sale leaves what the table said", {
  skip: need(position("corridor_ship_built")),
}, () => {
  const p = new Play(position("corridor_ship_built"));
  assert.equal(p.reader.read(p.m.ram, false), null, "nothing in the corridor");
  p.door("shipyard");
  assert.equal(p.look(), null, "nothing at the room's buttons");
  assert.equal(p.ship.cargoPods, 2, "the pods, not the byte before them, which this room fills");
  assert.equal(p.ship.holdRoom, 100);
  p.press("A");
  assert.equal(p.look()?.id, "buy:pods");
  p.take();
  assert.equal(p.ship.holdRoom, 150);
  p.press("Down");
  assert.deepEqual([p.look()?.id, p.look()?.pick, p.look()?.options.length], ["buy:engines", 1, 5]);
  p.press("Down", "Down", "Down", "A");
  assert.equal(p.look()?.id, "weapons");
  const gun = p.take();
  assert.equal(p.ship.weapons.length, 2);
  assert.ok(p.ship.weapons.includes(gun.title));
  p.press("B", "B");
  assert.equal(p.look(), null, "the list is closed");
  // Sell the engines (A, then A at the question), and look at a new class beside the one sold.
  p.press("Down", "A", "Down");
  assert.equal(p.look()?.id, "sell:engines");
  const sale = p.offer;
  p.press("A");
  assert.deepEqual(p.offer, sale, "the question is about the same sale");
  p.press("A");
  assert.equal(`${p.ship.balance.toLocaleString("en-US")} left`, sale.purse);
  assert.equal(p.look(), null, "nothing more to sell there");
  p.press("Down", "A", "A", "Down", "A", "A", "B", "Up", "A", "Down", "A", "Down");
  assert.equal(p.look()?.id, "class:engines");
  assert.deepEqual(p.offer.heads, ["Sold: class 1", "Class 2"]);
  p.take();
  p.press("Down", "A", "Down");
  const shield = p.take();
  assert.equal(String(p.ship.shieldPoints), shield.rows[0].after);
  p.press("Down", "A", "Down", "Down");
  const armor = p.take();
  assert.equal(String(p.ship.armorPoints), armor.rows[0].after);
  assert.deepEqual([p.ship.engineClass, p.ship.shieldClass, p.ship.armorClass], [2, 2, 3]);
  // A state loaded or a rewind: what was sold before is not remembered.
  p.reader.forget();
  assert.equal(p.reader.read(p.m.ram, false), null);
});

// MADE-UP CASE: money and wear written into memory, which no play did; the purchases are button presses.
test("a worn ship by presses (made-up wear and money): the armor told is the armor given, and a repair helps only before the purchase", {
  skip: need(position("corridor_ship_built")),
}, () => {
  const p = new Play(position("corridor_ship_built"));
  p.door("shipyard");
  p.m.ram.set([0, 0x1e, 0x84, 0x80], 0x9978); // 2,000,000 MU
  p.m.ram[0xba4d] = 70; // the hull
  p.m.ram[0xba51] = 50; // the shield system
  // Sell shields and armor, then buy shields 2 and armor 3 with the hull worn.
  p.button(1);
  p.press("Down", "Down", "A", "A", "Down", "A", "A", "B");
  p.button(0);
  p.press("Down", "Down", "A", "Down");
  const shield = p.take();
  assert.deepEqual([shield.title, shield.rows[0].after], ["Shields: class 2", "160"]);
  assert.equal(p.ship.shieldPoints, 160);
  p.press("Down", "A", "Down", "Down");
  const armor = p.take();
  assert.equal(armor.say, "Repair the hull first: 240 points then, 168 if you buy now");
  assert.equal(p.ship.armorPoints, 168);
  p.press("B", "B");
  p.button(2); // Repair: the hull is the first row
  assert.equal(p.look()?.id, "repair");
  assert.match(p.take().more, /stays at 168 points/);
  assert.equal(p.m.ram[0xba4d], 100);
  assert.equal(p.ship.armorPoints, 168, "the repair does nothing for armor already fitted");
  // Sold and bought again on the whole hull, the same class gives its 240.
  p.press("B");
  p.button(1);
  p.press("Down", "Down", "Down", "A", "A", "B");
  p.button(0);
  p.press("Down", "Down", "Down", "A", "Down", "Down");
  const again = p.take();
  assert.equal(again.rows[0].after, "240");
  assert.equal(p.ship.armorPoints, 240);
});

// MADE-UP CASE: weapons fitted by hand, an enemy of 30,000 points held in the line of fire, our heading held.
test("in a made-up fight, close and at the distance fights are fought, every weapon does the damage a second the table says", {
  skip: need(localPath("states/starflight/fight_shields_hit.state")),
}, () => {
  const p = new Play(localPath("states/starflight/fight_shields_hit.state")),
    m = p.m,
    start = m.snapshot(),
    f = portFacts(rom!)!;
  const w = (a: number) => (m.ram[a] << 8) | m.ram[a + 1];
  const put = (a: number, v: number) => m.ram.set([(v >> 8) & 255, v & 255], a);
  const fight = (i: number, x: Weapon, right: number, down: number) => {
    m.restore(start);
    m.ram[0x999b] = 1 << i; // fitted
    const word = (0x20000000 | (1 << (i + 15)) | (w(0x9a1e) & 0x7c00)) >>> 0;
    put(0x9a1c, word >>> 16);
    put(0x9a1e, word & 0xffff);
    put(0xb47e, i + 1); // chosen, with the gap the game would set at $11F62
    put(0xb482, x.reload);
    put(0x9572, 9000);
    put(0xb7c6, 9000);
    put(0xb4a8, 30000);
    for (let n = 0; n < 600; n++) {
      put(0x85c6, 40); // facing right
      put(0xb48c, w(0x85b8) + right * 64);
      put(0xb48e, w(0x85ba) + down * 64);
      m.setButtons(0, !x.charge || n % 50 < 46 ? buttonMask("A") : 0);
      m.runFrame();
    }
    return { damage: 30000 - w(0xb4a8), fuel: (9000 - w(0x9572)) / 10 };
  };
  for (const [i, x] of f.weapons.entries()) {
    // Ten seconds of each; 24 pixels off, then 48, which is where the nearest ship stands half the time.
    const near = fight(i, x, 24, 4),
      // Of two lines of fire the better: the shots do not all leave from the middle of the ship.
      far = Math.max(fight(i, x, 48, 12).damage, fight(i, x, 48, 16).damage),
      told = 10 * perSecond(x),
      worth = perFuel(x);
    assert.ok(Math.abs(near.damage - told) <= told * 0.1, `${x.name}: ${near.damage} in ten seconds close up, told ${told}`);
    assert.ok(Math.abs(near.damage / near.fuel - worth) <= worth * 0.12, `${x.name}: ${near.damage / near.fuel} for 1 fuel, told ${worth}`);
    assert.ok(Math.abs(far - told * x.far) <= told * x.far * 0.1, `${x.name}: ${far} at a distance, told ${told * x.far}`);
  }
});

test("the Trade Depot by presses: the amount asked is the amount in the table, and the most is the game's own", {
  skip: need(depot),
}, () => {
  const p = new Play(depot);
  assert.equal(p.look(), null);
  p.press("A", "Down");
  const most = p.offer;
  p.press("A");
  assert.equal(p.offer.rows[0].after, most.rows[0].after, "the entry starts at the most there can be");
  p.press("Down");
  assert.notEqual(p.offer.rows[0].after, most.rows[0].after);
  p.press("Up");
  const said = p.offer;
  p.press("A");
  assert.equal(`${p.ship.balance.toLocaleString("en-US")} left`, said.purse);
});

test("the session: a state loaded inside a room names the room by its buttons, and the choice comes and goes with the list", {
  skip: need(depot),
}, async () => {
  const p = new Play(depot);
  const nothing = { get: async () => null, set: async () => {}, keys: async () => [], delete: async () => {} };
  const session = new StarflightSession(rom!, await PageShelf.load(nothing as never, { later: null }), { objectives: null });
  const seen = () => {
    session.snapshot(p.m.frame, p.m.ram);
    return session.state!;
  };
  assert.equal(seen().location.screen, "starport.tradeDepot");
  assert.equal(session.state!.choice, null);
  p.press("A");
  assert.equal(seen().choice?.id, "buy:0");
  assert.equal(seen().location.screen, "starport.tradeDepot");
  p.press("B");
  assert.equal(seen().choice, null);
});

test("Personnel by presses: a lesson's points and price, and who suits a post", {
  skip: need(position("corridor_personnel_5crew")),
}, () => {
  const p = new Play(position("corridor_personnel_5crew"));
  p.door("personnel");
  p.button(5);
  assert.equal(p.look()?.id, "train");
  const before = p.offer;
  p.take();
  assert.equal(p.offer.rows[0].now, before.rows[0].after.split("/")[0]);
  p.press("C");
  assert.equal(p.look(), null);
  p.button(2);
  assert.equal(p.look()?.id, "post:0");
  p.press("A", "Down");
  assert.deepEqual([p.look()?.id, p.look()?.pick], ["post:0", 1]);
  const chosen = p.offer.heads[1];
  p.press("A");
  const crew = decodeGameState(p.m.ram, rom!).crew;
  assert.equal(crew.find((c) => c.station === "scienceOfficer")?.name, chosen.toUpperCase());
  assert.equal(p.look()?.id, "post:1", "the game goes on to the next post");
});

// The before-and-after card against the game itself: shops reached by button presses from power-on,
// a real purchase, a real sale offered, a real find. Skipped without the game.
import assert from "node:assert/strict";
import { test } from "node:test";
import { intoArmourShop, intoWeaponShop, kingAndLaboratory, tap, toHall, toShopPassage, toWeaponCounter } from "../bot/castle.ts";
import { BAG, HANDS, foundCard, kits, members, shopCard } from "../compare.ts";
import type { Card, Kit } from "../compare.ts";
import { cardBlocks } from "../companion/comparecard.ts";
import { kitLines } from "../companion/pagepanels.ts";
import { rules } from "../rules.ts";
import { Live, found } from "./live.ts";

const skip = found ? false : "the game is not here";
type Shown = { card?: Card | null; kit?: Kit[] };
const card = (g: Live) => (g.look(), (g.views as unknown as Shown).card ?? null);
const row = (c: Card, name: string) => c.rows.find((r) => r.name === name)!;
const figures = (c: Card, name: string) =>
  row(c, name)
    .figures.map((f) => `${f.label} ${f.now} > ${f.after} ${f.better}`)
    .join("; ");
/** The words on the game's own screen: the menus' letters are tiles $591 + ASCII on the plane at $C000. */
function screen(g: Live): string {
  const v = g.machine.vdp.vram;
  let out = "";
  for (let y = 0; y < 28; y++) {
    for (let x = 0; x < 40; x++) {
      const c = (((v[0xc000 + (y * 64 + x) * 2] << 8) | v[0xc001 + (y * 64 + x) * 2]) & 0x7ff) - 0x591;
      out += c > 0x20 && c <= 0x5a ? String.fromCharCode(c) : " ";
    }
    out = out.trimEnd() + "\n";
  }
  return out.replace(/ +/g, " ");
}

test("no card while walking, in camp or on the shop's own menu", { skip }, () => {
  const g = new Live({ render: true });
  g.play(toHall);
  assert.equal(card(g), null);
  g.play(tap("Start", 60));
  assert.equal(card(g), null, "camp");
  g.play(tap("Start", 60));
  g.play(toShopPassage);
  assert.equal(card(g), null, "the passage");
});

test("the weapon shop: the card follows the hand, and says what the game's own rules give", { skip }, () => {
  const g = new Live({ render: true });
  g.play([...toHall, ...toShopPassage, ...intoWeaponShop]);
  const r = rules(g.rom);
  const seen: string[] = [];
  for (let i = 0; i < 4; i++) {
    const c = card(g)!;
    assert.ok(c, `a card on square ${i}`);
    assert.equal(c.kind, "buy");
    // The game writes the name and the price of the thing under the hand itself.
    assert.match(screen(g), new RegExp(` ${c.item}\\n AMOUNT: ${c.price}\\n`), `the game shows ${c.item} at ${c.price}`);
    assert.match(screen(g), new RegExp(`${c.place}`));
    assert.equal(c.gold, 410);
    seen.push(`${c.item} ${c.price}`);
    g.play(tap("Right", 24));
  }
  assert.equal(seen.length, new Set(seen).size, "four different things");
  // Back on the first; two to the right is the third of the stock.
  g.play([...tap("Right", 24), ...tap("Right", 24)]);
  const spear = card(g)!;
  const stock = r.shopList(1, 0).filter((s) => s.level <= 1);
  assert.equal(spear.item, r.item(stock[2].id).name);
  assert.equal(row(spear, "ANTHONY").note, `Same as ${r.item(members(g.machine.ram)[0].hands[0]).name}`);
  assert.equal(row(spear, "CASSANDRA").note, "Cannot use it");
  assert.equal(row(spear, "ASHLI").note, "Cannot use it");
  assert.equal(figures(spear, "CHRISTOPHER"), "Damage 2-5 > 2-7 true");
  assert.match(spear.lines[0], /^Best for CHRISTOPHER: damage 2-5 to 2-7\. It costs 3 of your 410 gold\.$/);
  assert.match(spear.lines[1], /^When someone reaches level 2, this shop adds .+ 5 and .+ 10\.$/);

  // Bought for the thief by presses (C moves the buyer on): the record then holds what the card foretold.
  g.play([...tap("C", 24), ...tap("C", 24), ...tap("C", 24), ...tap("A", 60), ...tap("A", 60)]);
  assert.match(screen(g), /AMOUNT: 407/);
  const thief = members(g.machine.ram)[3];
  assert.ok(thief.bag.includes(stock[2].id));
  assert.deepEqual(r.attack(thief.strength, stock[2].id), { add: 1, least: 2, most: 7 });
  // Out of the grid, on the shop's own menu: no card.
  assert.equal(card(g), null);
});

test("the armour shop: armour class foretold, bought, and shown by the game's own page", { skip }, () => {
  const g = new Live({ render: true });
  g.play([...toHall, ...toShopPassage, ...intoArmourShop]);
  const c = card(g)!;
  assert.ok(c);
  assert.equal(c.price, 20);
  assert.equal(figures(c, "ANTHONY"), "AC 6 > 4 true");
  assert.equal(figures(c, "CASSANDRA"), "AC 8 > 6 true");
  assert.equal(row(c, "ASHLI").note, "Cannot use it");
  assert.equal(figures(c, "CHRISTOPHER"), "AC 6 > 4 true");
  assert.match(c.lines[0], /^ANTHONY, CASSANDRA and CHRISTOPHER gain alike\. It costs 20 of your 410 gold\.$/);
  assert.equal(c.lines[1], "A lower AC is harder to hit.");
  assert.match(c.lines[2], /^When someone reaches level 3, this shop adds .+ 40 and .+ 10\.$/);
  // For the cleric: C once, A buys, A again takes the message away; Start leaves the grid and the shop.
  g.play([...tap("C", 50), ...tap("A", 60), ...tap("A", 60)]);
  assert.equal(card(g), null, "no card on the shop's menu after buying");
  g.play([...tap("Start", 120)]);
  assert.equal(card(g), null, "no card after leaving");
  const kit = (g.views as unknown as Shown).kit!;
  assert.equal(kit[1].ac, 6, "the Party panel's armour class at once");
  // The game's own page for the cleric (camp, inventory: it opens on the last buyer).
  g.play([...tap("Start", 120), ...tap("A", 90)]);
  assert.match(screen(g), /NAME: CASSANDRA/);
  assert.match(screen(g), /AC :6\n/);
  assert.equal(card(g), null, "no card on the inventory page");
});

test("selling: the row of the one who carries the thing, and what the shop pays, as the game shows it", { skip }, () => {
  const g = new Live({ render: true });
  g.play([...toHall, ...toShopPassage, ...intoWeaponShop, ...tap("Start", 40), ...tap("Right", 30), ...tap("A", 50)]);
  const c = card(g)!;
  assert.equal(c.kind, "sell");
  assert.match(screen(g), new RegExp(` ${c.item}\\n AMOUNT: ${c.price}\\n`));
  assert.equal(c.rows.length, 1);
  assert.equal(c.rows[0].name, "ANTHONY");
  assert.equal(c.rows[0].note, "In hand now");
  // What the hand does now, and nothing after it is sold.
  assert.match(figures(c, "ANTHONY"), /^To hit \+\d > - false; Damage \d+-\d+ > - false$/);
  assert.equal(c.lines[0], "ANTHONY gets 7 gold for it. ANTHONY is left with no weapon in hand.");
  g.play(tap("Right", 30));
  const shield = card(g)!;
  assert.match(screen(g), new RegExp(` ${shield.item}\\n AMOUNT: 0\\n`));
  assert.equal(figures(shield, "ANTHONY"), "AC 6 > 7 false");
  assert.equal(shield.lines[0], "This shop does not buy it.");
});

test("a find: the card comes when the game hands the thing over, and goes again", { skip }, () => {
  const g = new Live({ render: true });
  g.play(toHall);
  let first: Card | null = null;
  for (const [frames, button] of kingAndLaboratory) {
    g.press(frames, button);
    first ??= card(g);
  }
  assert.ok(first, "a card on the way through the laboratory");
  assert.equal(first.kind, "found");
  assert.equal(first.price, null);
  const ashli = members(g.machine.ram)[2];
  assert.ok(ashli.bag.map((id) => rules(g.rom).item(id).name).includes(first.item), "the thing is in the bag of the one who picked it up");
  assert.match(first.lines[0], /ASHLI carries it\.$/);
  g.press(1000);
  assert.equal(card(g), null, "gone after a quarter of a minute");
});

test("a saved state taken at the counter brings its card back, and one from before a find takes the find's card away", { skip }, () => {
  const g = new Live({ render: true });
  g.play(toHall);
  const hall = g.save();
  g.play([...toShopPassage, ...intoWeaponShop, ...tap("Right", 24)]);
  const before = card(g)!;
  assert.ok(before);
  const counter = g.save();
  // Leave: the shop's menu, then its third choice.
  g.play([...tap("Start", 40), ...tap("Right", 30), ...tap("Right", 30), ...tap("A", 120)]);
  assert.equal(card(g), null, "none after leaving");
  g.press(600);
  assert.equal(card(g), null, "none a while later, though the stock still lies in memory");
  g.restore(counter);
  g.press(2);
  assert.deepEqual(card(g), before);
  g.restore(hall);
  let shown: Card | null = null;
  for (const [frames, button] of kingAndLaboratory) {
    g.press(frames, button);
    if ((shown = card(g))) break;
  }
  assert.equal(shown?.kind, "found");
  g.restore(hall);
  g.press(2);
  assert.equal(card(g), null, "the find's card does not follow into an earlier moment");
});

test("the Party panel's lines: weapon, armour class and spells from the start", { skip }, () => {
  const g = new Live();
  g.play(toHall);
  const kit = kits(g.rom, g.machine.ram);
  assert.deepEqual(
    kit.map((k) => [k.name, k.ac, k.toHit, k.damage, k.prepared.length, k.holds, k.nextSpells]),
    [
      ["ANTHONY", 6, "+3", "4-9", 0, 0, 0],
      ["CASSANDRA", 8, "+1", "2-7", 0, 0, 1],
      ["ASHLI", 8, "+1", "2-5", 1, 1, 1],
      ["CHRISTOPHER", 6, "+1", "2-5", 0, 0, 0],
    ],
  );
  // The game's own page gives the same armour class for the first of them.
  const again = new Live({ render: true });
  again.play([...toHall, ...tap("Start", 60), ...tap("A", 60)]);
  assert.match(screen(again), /AC :6\n/);
  assert.match(kitLines(kit[2]).more, /^Spells 1 of 1: /);
  assert.equal(shopCard(g.rom, g.machine.ram), null);
});

test("made up: memory that only looks like a counter gives no card", { skip }, () => {
  const g = new Live();
  g.play(toHall);
  const ram = g.machine.ram.slice();
  // The hand's flags as at a counter, but no shop's stock behind them.
  ram[0x8f44] = 0xff;
  ram[0x8f45] = 0;
  ram.set([0x05, 0x00], 0xa3ae);
  ram.set([0x00, 0x90], 0xa3b4);
  ram.set([0x00, 0xe8], 0xa3b6);
  ram[0xa91c] = 0;
  assert.equal(shopCard(g.rom, ram), null, "whatever lies at the stock's place");
  ram.fill(0, 0x1000, 0x1060);
  ram.set([0x51, 0x68], 0x1000);
  ram.set([0, 10, 0, 20], 0x1020);
  assert.equal(shopCard(g.rom, ram), null, "a sword and an armour are in no one shop's list");
});

// ---- what an independent look found ----

const SELL = [...tap("Right", 30), ...tap("A", 50)];
/** The party's records start here, $96 bytes each. */
const record = (i: number) => 0x912c + i * 0x96;
/** Made up: a copy of memory with one member's bag set, from the first slot on. */
function withBag(ram: Uint8Array, i: number, bag: number[]): Uint8Array {
  const out = ram.slice();
  out.fill(0, record(i) + BAG, record(i) + BAG + 8);
  out.set(bag, record(i) + BAG);
  return out;
}

test("selling first: the card comes without Buy ever opened, and after another shop's Buy too", { skip }, () => {
  const g = new Live({ render: true });
  g.play([...toHall, ...toShopPassage, ...toWeaponCounter, ...SELL]);
  const c = card(g)!;
  assert.ok(c, "a card on the selling grid, Buy never opened");
  assert.equal(c.kind, "sell");
  assert.match(screen(g), new RegExp(` ${c.item}\\n AMOUNT: ${c.price}\\n`));
  assert.match(screen(g), new RegExp(c.place));
  assert.equal(c.lines[0], "ANTHONY gets 7 gold for it. ANTHONY is left with no weapon in hand.");

  // The armour shop's Buy first, out again (Start, then Leave), and then the weapon shop's Sell.
  const h = new Live({ render: true });
  h.play([...toHall, ...toShopPassage, ...intoArmourShop, ...tap("Start", 40), ...tap("Right", 30), ...tap("Right", 30), ...tap("A", 120)]);
  h.play([...[...Array(9)].map(() => [12, "Up"] as const), ...[...Array(4)].map(() => [12, "Right"] as const)]);
  let tries = 0;
  // Up the passage and round into the weapon shop's door: held until somebody speaks.
  for (const b of ["Up", "Left", "Up", "Left", "Up", "Left"])
    for (let i = 0; i < 12 && h.machine.ram[0x8f44] !== 0xff; i++, tries++) h.press(12, b);
  assert.equal(h.machine.ram[0x8f44], 0xff, `a counter reached after ${tries} steps`);
  h.press(90);
  h.play(SELL);
  const other = card(h)!;
  assert.ok(other, "a card with another shop's stock still in memory");
  assert.match(screen(h), new RegExp(other.place), "named as the shop the game names");
  assert.match(screen(h), new RegExp(` ${other.item}\\n AMOUNT: ${other.price}\\n`));
});

test("a sling hits from a distance, and the card says so", { skip }, () => {
  const g = new Live({ render: true });
  g.play([...toHall, ...toShopPassage, ...intoWeaponShop, ...tap("Right", 24), ...tap("Right", 24), ...tap("Right", 24)]);
  const c = card(g)!;
  assert.match(screen(g), new RegExp(` ${c.item}\\n AMOUNT: 2\\n`));
  assert.doesNotMatch(c.lines.join(" "), /Nobody gains/);
  assert.match(c.lines[0], /^It hits from a distance\. /);
  for (const r of c.rows) {
    assert.equal(r.note, "Hits from a distance", r.name);
    assert.ok(
      r.figures.every((f) => f.better === null),
      "no better or worse against a weapon for the hand",
    );
  }
});

test("made up: two equal suits, a ring and a cloak on the Party panel", { skip }, () => {
  const g = new Live();
  g.play(toHall);
  const two = kits(g.rom, withBag(g.machine.ram, 1, [0x4b, 0x68, 0x68]));
  assert.equal(two[1].ac, 6);
  assert.deepEqual(two[1].spare, ["LEATHER ARMOR"], "only the extra suit adds nothing");
  const shields = kits(g.rom, withBag(g.machine.ram, 0, [0x51, 0x74, 0x74]));
  assert.equal(shields[0].spare.length, 1);
  // Worn things count from the bag as the game's own page counts them: the ring 1 off the armour class and 1 on to hit and damage, the cloak 2 off.
  const ring = kits(g.rom, withBag(g.machine.ram, 0, [0x51, 0x74, 0x79]))[0];
  assert.deepEqual([ring.ac, ring.toHit, ring.damage], [5, "+4", "5-10"]);
  const rings = kits(g.rom, withBag(g.machine.ram, 0, [0x51, 0x74, 0x79, 0x79]))[0];
  assert.equal(rings.ac, 5, "a second ring of protection counts for nothing");
  assert.deepEqual(rings.spare, ["RING OF PROTECTION +1"]);
  assert.equal(kits(g.rom, withBag(g.machine.ram, 0, [0x51, 0x74, 0x7f]))[0].ac, 4);
  const weak = kits(g.rom, withBag(g.machine.ram, 0, [0x51, 0x74, 0x7d]))[0];
  assert.deepEqual([weak.ac, weak.toHit, weak.damage], [6, "+2", "3-8"]);
  // A find of such a thing is measured, not only "can use it".
  const found = foundCard(g.rom, withBag(g.machine.ram, 0, [0x51, 0x74, 0x79]), 0x79, 0)!;
  assert.equal(figures(found, "CASSANDRA"), "AC 8 > 7 true; To hit +1 > +2 true; Damage 2-7 > 3-8 true");
  const harm = foundCard(g.rom, withBag(g.machine.ram, 0, [0x51, 0x74, 0x7d]), 0x7d, 0)!;
  assert.equal(figures(harm, "CASSANDRA"), "To hit +1 > +0 false; Damage 2-7 > 1-6 false");
  assert.match(harm.lines[0], /^It harms whoever carries it\./);
});

test("made up: a held dagger is in hand when there are two; with a member down the card warns of what the game takes", { skip }, () => {
  const g = new Live({ render: true });
  g.play([...toHall, ...toShopPassage, ...toWeaponCounter, ...SELL]);
  // The thief's bag holds two daggers; the selling grid shows the bags of the living, so it is set to match.
  const set = (ram: Uint8Array) => {
    const living = members(ram).filter((m) => m.alive);
    const pays = rules(g.rom).shopList(1, 0);
    ram.fill(0, 0x1060, 0x10c0);
    for (const [i, m] of living.entries())
      for (const [k, id] of m.bag.entries()) {
        const price = pays.find((s) => s.id === id)?.sell ?? 0;
        ram[0x1060 + 8 * i + k] = id;
        ram.set([price >> 8, price & 255], 0x1080 + 2 * (8 * i + k));
      }
    return ram;
  };
  const hand = (ram: Uint8Array, at: number) => {
    const y = 0xe8 + 24 * (at >> 3);
    ram.set([0, 0x90 + 24 * (at & 7)], 0xa3b4);
    ram.set([y >> 8, y & 255], 0xa3b6);
    return ram;
  };
  const two = hand(set(withBag(g.machine.ram, 3, [0x48, 0x48])), 24);
  assert.equal(two[record(3) + HANDS], 0x48);
  assert.equal(shopCard(g.rom, two)!.rows[0].note, "In hand now");
  // The cleric down: the grid closes up, but the game takes from the bag of the member who stands at that place in the party.
  const down = two.slice();
  down[record(1) + 0x27] = 0;
  const c = shopCard(g.rom, hand(set(down), 8))!;
  assert.equal(c.rows[0].name, "ASHLI");
  assert.equal(c.item, "STAFF");
  assert.match(c.lines.join(" "), /With a member down the game does not always take the thing it shows\./);
});

test("made up: the Party page takes words away in turn, never a figure", () => {
  const k = {
    name: "ASHLI",
    ac: 6,
    weapon: "MACE",
    toHit: "+1",
    damage: "2-7",
    prepared: ["BLESS"],
    holds: 2,
    nextSpells: 1,
    spare: ["SHIELD"],
  };
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((less) => kitLines(k, less).more),
    [
      "Spells 1 of 2: BLESS · Next level: 1 more spell · No use in the bag: SHIELD",
      "Spells 1 of 2: BLESS · No use in the bag: SHIELD",
      "Spells 1 of 2: BLESS · No use in the bag: 1",
      "Spells 1 of 2: BLESS",
      "Spells 1 of 2",
    ],
  );
  assert.equal(kitLines(k, 4).figures, "Hit +1 · Damage 2-7");
});

test("made up: what a level brings in spells, the sword of flames, a find another already carries, a thief of level 10", { skip }, () => {
  const g = new Live();
  g.play(toHall);
  const r = rules(g.rom);
  // Level 6 to 7: the cleric's table gives one more of the first circle and one more of the third.
  const six = g.machine.ram.slice();
  six[record(1) + 0x26] = (six[record(1) + 0x26] & 0xf0) | 6;
  const k = kits(g.rom, six)[1];
  assert.equal(k.nextSpells, r.slots(1, 7).reduce((n, v) => n + v, 0) - r.slots(1, 6).reduce((n, v) => n + v, 0));
  assert.equal(k.nextSpells, 2);
  assert.match(kitLines(k).more, /Next level: 2 more spells$/);
  assert.match(kitLines(kits(g.rom, g.machine.ram)[1]).more, /Next level: 1 more spell$/);
  // +1 Sword, Flames adds nothing to the roll in the game's routine.
  assert.equal(r.attack(9, 0x58).add, 0);
  assert.equal(r.attack(9, 0x56).add, 1);
  // The cleric finds a suit the fighter already carries.
  let ram = withBag(withBag(g.machine.ram, 0, [0x51, 0x74, 0x68]), 1, [0x4b, 0x68]);
  const found = foundCard(g.rom, ram, 0x68, 1)!;
  assert.equal(row(found, "ANTHONY").note, "No change");
  assert.equal(figures(found, "CASSANDRA"), "AC 8 > 6 true");
  assert.match(found.lines.join(" "), /CASSANDRA carries it\./);
  // A thief of level 10 at the magic shop: the game sells without its warning, and the card still says what the rules say.
  const m = new Live({ render: true });
  m.play([...toHall, ...kingAndLaboratory.slice(0, 21), ...tap("A", 50)]);
  const magic = card(m)!;
  assert.ok(magic, "the magic shop's card");
  assert.equal(row(magic, "CHRISTOPHER").note, "Cannot use it");
  ram = m.machine.ram.slice();
  ram[record(3) + 0x26] = (ram[record(3) + 0x26] & 0xf0) | 10;
  const tenth = shopCard(m.rom, ram)!;
  assert.equal(row(tenth, "CHRISTOPHER").note, "Cannot use it", "nobody has seen him use it, so the card does not say he can");
  assert.doesNotMatch(tenth.lines[0], /CHRISTOPHER/);
});

test("the card: lower armour class is explained once, and the answer stands above the rows", { skip }, () => {
  const g = new Live({ render: true });
  g.play([...toHall, ...toShopPassage, ...intoArmourShop]);
  const c = card(g)!;
  assert.equal(c.lines.filter((l) => /lower AC is harder to hit/i.test(l)).length, 1);
  const kinds = cardBlocks(c).map((b) => b.kind);
  assert.ok(kinds.indexOf("answer") < kinds.indexOf("rows"), kinds.join(" "));
  assert.equal(cardBlocks(c).find((b) => b.kind === "answer")!.text, c.lines[0]);
});

test("made up: an ordinary weaker weapon harms nobody; only a worn thing that does harm is said to", { skip }, () => {
  const g = new Live({ render: true });
  g.play([...toHall, ...toShopPassage, ...intoWeaponShop]);
  const stock = card(g)!;
  assert.ok(stock, "the weapon shop's card");
  // The hand set on each of the shop's weapons in turn.
  const answers: string[] = [];
  for (let at = 0; at < 32 && g.machine.ram[0x1000 + at]; at++) {
    const ram = g.machine.ram.slice();
    const y = 0xe8 + 24 * (at >> 3);
    ram.set([0, 0x90 + 24 * (at & 7)], 0xa3b4);
    ram.set([y >> 8, y & 255], 0xa3b6);
    answers.push(shopCard(g.rom, ram)!.lines[0]);
  }
  assert.ok(answers.length >= 4, `the shop's weapons (${answers.length})`);
  for (const a of answers) assert.doesNotMatch(a, /harms/, a);
  assert.ok(
    answers.some((a) => a.startsWith("Nobody gains from it.")),
    answers.join(" | "),
  );
  // The Ring of Weakness found: that one does harm.
  const ring = g.machine.ram.slice();
  ring[0x912c + 0x2c + 7] = 0x7d;
  assert.match(foundCard(g.rom, ring, 0x7d, 0)!.lines[0], /^It harms whoever carries it\./);
});

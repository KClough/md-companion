// What a purchase, a piece worn, a spell mixed or a thing used changes (compare.ts), against the
// cartridges' own tables and against the game itself: shops, the menu's pages and fights by presses.
// Where gold, a bag or a room was put there by hand the test says "made up".

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Genesis } from "../../../machine/src/genesis.ts";
import { inCapitals, layout } from "../../shared/comparetable.ts";
import { u16, u32 } from "../../shared/bytes.ts";
import { openCompanion } from "../companion.ts";
import { GOBLIN, blows, compareView, goods, harm, readCompareFacts } from "../compare.ts";
import type { LcCompare } from "../compare.ts";
import { SHA1_EU, SHA1_JP, SHA1_KR, SHA1_US } from "../module.ts";
import { shownNames } from "../names.ts";
import { ATTACK, DEFENCE, GOLD, HERO_HP } from "../panels.ts";
import { give, hasState, jumpTo, press, roms, start } from "./visit.ts";

const US = roms.get(SHA1_US)!;
const FOUR = [SHA1_US, SHA1_EU, SHA1_JP, SHA1_KR];
const allFour = FOUR.every((s) => roms.has(s)) ? false : "a ROM is missing";
const need = (...states: string[]) => (US && states.every(hasState) ? false : "ROM or saved state missing");

const watch = (m: Genesis) => {
  const logic = openCompanion({ rom: m.rom, kept: {}, keep() {} });
  return {
    logic,
    look: () => ((logic.observe(m.ram, m.frame) as { compare?: LcCompare | null }).compare ?? null) as LcCompare | null,
  };
};
const cell = (v: LcCompare | null, label: string) => {
  const row = v?.rows.find((r) => r.label === label);
  assert.ok(row, `a line "${label}" in ${JSON.stringify(v)}`);
  return row.cells[0]!;
};
const after = (v: LcCompare | null, label: string) => Number(cell(v, label).after.replace(/[^0-9]/g, ""));

/** In the weapon shop from the saved position: the last words put away, back on the counter's right half. */
const COUNTER = "C*4 -*40 Up+Left*30 -*20 Up+Right*6 -*4 C*4 -*50 Up+Left*40 -*60";

test("the four shops, the gear's figures and the menu's pages are found on all four releases", { skip: allFour }, () => {
  for (const sha of FOUR) {
    const rom = roms.get(sha)!;
    const facts = readCompareFacts(rom)!;
    assert.deepEqual(facts.attack, [24, 26, 28, 30, 32, 26, 30, 35]);
    assert.deepEqual(facts.armour.slice(0, 5), [6, 8, 9, 10, 11]);
    assert.deepEqual(facts.gloves.slice(0, 5), [4, 5, 6, 7, 7]);
    const prices = (room: number) => [...facts.shops.find((s) => s.room === room)!.prices];
    assert.deepEqual(prices(0x16), [
      [5, 35],
      [6, 210],
      [0x44, 1500],
      [0x4a, 2000],
      [0x53, 1000],
      [0x1c, 1100],
      [0x21, 4000],
      [0x1b, 200],
    ]);
    assert.deepEqual(prices(0x17), [
      [6, 210],
      [5, 35],
      [0x10, 80],
      [0x18, 30],
      [1, 50],
      [2, 50],
      [3, 50],
      [4, 50],
    ]);
    assert.deepEqual(prices(0x12), [
      [0xb, 100],
      [0x12, 20],
      [0x1a, 30],
    ]);
    assert.deepEqual(prices(0x418), [
      [5, 25],
      [6, 150],
      [7, 3000],
      [8, 4000],
      [9, 200],
      [0x1c, 1000],
    ]);
    assert.equal(facts.traders.length, 2);
    assert.equal(new Set(Object.values(facts.pages)).size, 4);
  }
  assert.equal(readCompareFacts(null), null);
  assert.equal(readCompareFacts(new Uint8Array(0x200000)), null);
});

test("what goods give and sell for is the cartridge's own table", { skip: allFour }, () => {
  for (const sha of FOUR) {
    const rom = roms.get(sha)!;
    // The amounts of life, five bytes before the cure's code; the sale prices, a word a kind, before the kinds' code.
    const find = (hex: string) => {
      const at = Buffer.from(rom).indexOf(Buffer.from(hex, "hex"));
      assert.ok(at > 0, hex);
      return at;
    };
    const life = find("000a1e3c64ff4eba");
    const sold = find("0000000a00140028003200140 7d000fa".replace(" ", ""));
    // Eight bytes a thing: its kind is the sixth.
    const alike = (at: number, picture: number) => rom[at] === picture && rom[at + 1] === 1 && u32(rom, at + 4) === 0;
    let things = 0x6000;
    while (![1, 1, 2, 3, 4].every((picture, i) => alike(things + i * 8, picture))) things += 2;
    for (let id = 5; id <= 0x22; id++) {
      const kind = rom[things + id * 8 + 5]!;
      const known = goods(id);
      const pays = kind < 0x17 ? u16(rom, sold + kind * 2) : 0;
      if (kind >= 1 && kind <= 4) assert.equal(known?.life, rom[life + kind], `life of ${id.toString(16)}`);
      else assert.equal(known?.life ?? 0, 0, `no life in ${id.toString(16)}`);
      assert.equal(known?.cures ?? false, kind === 5, `cure in ${id.toString(16)}`);
      if (known) assert.equal(known.pays, pays, `price of ${id.toString(16)}`);
    }
  }
});

test("a blow takes strength less defence, and five less from the front", () => {
  assert.deepEqual([harm(24, GOBLIN.defence, true), harm(24, GOBLIN.defence, false)], [7, 12]);
  assert.deepEqual([harm(GOBLIN.attack, 10, true), harm(GOBLIN.attack, 10, false)], [13, 18]);
  assert.equal(harm(12, 12, false), 0);
  assert.deepEqual([blows(100, 7), blows(100, 12), blows(100, 0)], [15, 9, 0]);
});

test("the goblin of the table is the cartridge's", { skip: allFour }, () => {
  for (const sha of FOUR) {
    const rom = roms.get(sha)!;
    const at = Buffer.from(rom).indexOf(Buffer.from([0x18, 0x1a, 0x1c, 0x1e, 0x20, 0x1a, 0x1e, 0x23])) + 24;
    assert.deepEqual([rom[at]! * 10, rom[at + 6], rom[at + 7]], [GOBLIN.life, GOBLIN.attack, GOBLIN.defence]);
  }
});

test("at the counter: the piece beside David, then the Yes or No, too dear and bought", { skip: need("us-shop") }, () => {
  const m = start(US, "us-shop");
  const w = watch(m);
  const seen: string[] = [];
  press(m, COUNTER, () => {
    const v = w.look();
    if (v && seen.at(-1) !== v.title) seen.push(v.title);
  });
  assert.ok(seen.includes("Red Potion") && seen.includes("Pendant"), seen.join());
  // 165 GP, and the pendant touched: 1100 asked.
  press(m, "C*4 -*70");
  const poor = w.look()!;
  assert.deepEqual([poor.kind, poor.title, poor.price, poor.short, poor.purse], ["buy", "Pendant", "1100 GP", true, "935 GP short"]);
});

test("a pendant bought by presses (made-up gold): the gold left is as said, and the offer goes with the purchase", {
  skip: need("us-shop"),
}, () => {
  const m = start(US, "us-shop");
  give(m, { gold: 5000 });
  const w = watch(m);
  press(m, `${COUNTER} C*4 -*70`);
  const offer = w.look()!;
  assert.deepEqual([offer.kind, offer.title, offer.purse, offer.short], ["buy", "Pendant", "3900 GP left", false]);
  assert.match(offer.verdict, /full life/);
  press(m, "C*4 -*150");
  assert.equal(u16(m.ram, GOLD), 3900);
  assert.notEqual(w.look()?.title, "Pendant");
});

test("a full bag (made up) is told before the price is paid, and the shop does refuse", { skip: need("us-shop") }, () => {
  const m = start(US, "us-shop");
  give(m, { gold: 5000, bag: new Array(48).fill(0x11) });
  const w = watch(m);
  press(m, `${COUNTER} C*4 -*70`);
  const v = w.look()!;
  assert.deepEqual([v.title, v.purse, v.short], ["Pendant", "Bag full", true]);
  press(m, "C*4 -*150");
  assert.equal(u16(m.ram, GOLD), 5000);
});

test("an element at 99 uses (made up, and David put beside it) is told as full", { skip: need("us-shop") }, () => {
  const m = start(US, "us-shop");
  jumpTo(m, 0x17);
  give(m, { gold: 5000 });
  const w = watch(m);
  let at = 0;
  for (let p = 0xd000, n = 0; u16(m.ram, p) && n < 100; p += u16(m.ram, p) & 0x1fff, n++)
    if (u16(m.ram, p) & 0x8000 && m.ram[p + 0x38] === 0x20 && m.ram[p + 0x39] === 2) at = p;
  assert.ok(at, "Fire on the counter");
  m.ram.set(m.ram.subarray(at + 10, at + 16), 0xd02a);
  m.ram.fill(99, 0xf130, 0xf134);
  assert.deepEqual([w.look()?.title, w.look()?.purse], ["Fire", "Full: 99 uses"]);
  m.ram.fill(10, 0xf130, 0xf134);
  assert.notEqual(w.look()?.purse, "Full: 99 uses");
});

test("gear on the shelves: what each would change, worn or not", { skip: need("us-shop") }, () => {
  const m = start(US, "us-shop");
  give(m, { gold: 1700 });
  const w = watch(m);
  // Made up: back at the door. Then along the front of the counter to the sword at its near end.
  jumpTo(m, 0x16);
  give(m, { gold: 1700 });
  assert.equal(w.look()?.kind, "shelf");
  assert.match(w.look()!.verdict, /afford the Relayer: attack 24 to 32/);
  press(m, "Up+Right*20 Up+Left*50 -*4");
  const v = w.look();
  assert.equal(v?.title, "Relayer");
  assert.deepEqual([cell(v, "Attack").now, cell(v, "Attack").after, cell(v, "Attack").dir], ["24", "32", 1]);
  assert.deepEqual([cell(v, "Harm, front").now, cell(v, "Harm, front").after], ["7", "15"]);
  assert.deepEqual([cell(v, "Harm, back").now, cell(v, "Harm, back").after], ["12", "20"]);
  assert.deepEqual([cell(v, "Blows to win").now, cell(v, "Blows to win").after], ["15", "7"]);
  assert.deepEqual([v.price, v.purse], ["1500 GP", "200 GP left"]);
});

/** Presses that open the menu and go to a page. */
const EQUIP = "-*4 Start*6 -*90 Down*6 -*20 C*6 -*40";
const BAG = "-*4 Start*6 -*90 C*6 -*40";
const MAGIC = "-*4 Start*6 -*90 Right*6 -*20 C*6 -*40";

test("the Equip page (made-up gear, real presses): the figures the game then has, for every piece", { skip: need("us-throne") }, () => {
  const m = start(US, "us-throne");
  give(m, { owned: [0xff, 0x1f, 0x1f] });
  const w = watch(m);
  press(m, EQUIP);
  let worn = 0;
  for (const [row, many] of [8, 5, 5].entries()) {
    for (let i = 0; i < many; i++) {
      if (i) press(m, "Right*6 -*20");
      const v = w.look()!;
      const label = row ? "Defence" : "Attack";
      if (v.rows.length) {
        const said = after(v, label);
        press(m, "C*6 -*30");
        assert.equal(m.ram[row ? DEFENCE : ATTACK], said, `${v.title}`);
        worn++;
      } else assert.match(v.verdict, /wear|same/i);
    }
    press(m, "Left*6 -*20 ".repeat(many - 1) + "Down*6 -*20");
  }
  assert.ok(worn >= 14, String(worn));
  press(m, "B*6 -*40");
  assert.equal(w.look(), null, "back on the menu's first page nothing is compared");
});

test("a square with nothing in it lists what is owned of that kind", { skip: need("us-throne") }, () => {
  const m = start(US, "us-throne");
  give(m, { owned: [0x15, 1, 1] });
  const w = watch(m);
  press(m, `${EQUIP} Right*6 -*20`);
  const v = w.look()!;
  assert.deepEqual(
    v.rows.map((r) => [r.label, r.cells[0]!.after]),
    [
      ["Long Sword", "24"],
      ["Thunder", "28"],
      ["Relayer", "32"],
    ],
  );
});

test("the swords that do more than strike: a better figure is not always the better sword", { skip: need("us-throne") }, () => {
  const m = start(US, "us-throne");
  give(m, { owned: [0xff, 1, 1] });
  m.ram.set([3], 0xf0e0);
  const w = watch(m);
  press(m, `${EQUIP} ${"Right*6 -*20 ".repeat(5)}`);
  const crystal = w.look()!;
  assert.equal(crystal.title, "Crystal");
  assert.ok(crystal.tone < 0);
  assert.ok(crystal.notes.some((n) => /1 blow in 4 .*freezes/.test(n)));
  press(m, "Right*6 -*20");
  const holy = w.look()!;
  assert.equal(holy.title, "Holy Sword");
  // The same attack as the Lightning worn, but one blow in four does nothing to the living.
  assert.equal(cell(holy, "Attack").dir, 0);
  assert.equal(cell(holy, "Blows to win").dir, -1);
  assert.ok(holy.notes.some((n) => /ghosts and skeletons/.test(n)));
});

test("in a fight the harm is what the table says (made-up swords, real blows)", { skip: need("us-b1-fight") }, () => {
  // The slimes of the first room: 40 life, defence 4, strength 18 ($0400 + 27 in the cartridge's list).
  for (const sword of [0, 4, 7]) {
    const m = start(US, "us-b1-fight");
    press(m, "-*30");
    m.ram[0xf0e0] = sword;
    m.ram[ATTACK] = [24, 26, 28, 30, 32, 26, 30, 35][sword]!;
    const life = new Map<number, number>();
    const lost = new Set<number>();
    const mine = new Set<number>();
    let hp = u16(m.ram, HERO_HP);
    const slimes = () => {
      const out: number[] = [];
      for (let p = 0xd000, n = 0; u16(m.ram, p) && n < 100; p += u16(m.ram, p) & 0x1fff, n++) {
        const rec = u32(m.ram, p + 2) & 0xffffff;
        if (u16(m.ram, p) & 0x8000 && m.rom[rec] === 4 && m.rom[rec + 14] === 0x1b) out.push(p);
      }
      return out;
    };
    let pad = "-";
    for (let f = 0; f < 2600; f++) {
      if (f % 20 === 0) {
        const far = (p: number) => [u16(m.ram, p + 10) - u16(m.ram, 0xd02a), u16(m.ram, p + 14) - u16(m.ram, 0xd02e)] as const;
        const near = slimes().sort((a, b) => Math.hypot(...far(a)) - Math.hypot(...far(b)))[0];
        const [x, y] = near ? far(near) : [0, 0];
        pad = Math.abs(x) > Math.abs(y) ? (x > 0 ? "Down+Right" : "Up+Left") : y > 0 ? "Down+Left" : "Up+Right";
      }
      press(m, f % 20 < 11 ? `${pad}*1` : f % 20 === 14 ? "B*1" : "-*1");
      for (const p of slimes()) {
        const now = u16(m.ram, p + 0x38);
        const was = life.get(p) ?? now;
        if (now < was) lost.add(was - now);
        // Made up: never beaten, so that every blow is counted whole.
        m.ram.set([0, 200], p + 0x38);
        life.set(p, 200);
      }
      const h = u16(m.ram, HERO_HP);
      if (h < hp) mine.add(hp - h);
      if (h < 50) give(m, { life: 100 });
      hp = u16(m.ram, HERO_HP);
    }
    const attack = m.ram[ATTACK]!;
    const fair = [5, 4, 2, 0].map((n) => attack - 4 - n);
    // The slimes hit one another too: 18 less 4, and less where they face.
    const theirs = [5, 4, 2, 0].map((n) => 18 - 4 - n);
    assert.ok(
      [...lost].some((n) => fair.includes(n)),
      `sword ${sword}: ${[...lost]}`,
    );
    for (const n of lost) assert.ok(fair.includes(n) || theirs.includes(n), `sword ${sword} took ${n}`);
    for (const n of mine) assert.ok([5, 4, 2, 0].map((x) => 18 - 10 - x).includes(n), `David lost ${n}`);
  }
});

test("things in the bag: life now and after, as the game then has it", { skip: need("us-throne") }, () => {
  // Made up: the bag and the life; used by presses. 4 is the switch for eating by itself, put off here.
  for (const [id, life] of [
    [0x10, 20],
    [0x11, 95],
    [6, 30],
    [0xa, 60],
    [0x16, 50],
    [0xb, 100],
    [5, 40],
    [7, 40],
  ] as const) {
    const m = start(US, "us-throne");
    give(m, { bag: [id], life });
    m.ram[0xf004]! &= ~4;
    const w = watch(m);
    press(m, BAG);
    const v = w.look()!;
    const row = v.rows.find((r) => r.label === "Life");
    const uses = v.rows.find((r) => r.label === "Uses of Air");
    press(m, "C*6 -*60");
    if (row) assert.equal(u16(m.ram, HERO_HP), after(v, "Life"), v.title);
    else assert.equal(u16(m.ram, HERO_HP), life, v.title);
    if (uses) assert.equal(m.ram[0xf130], after(v, "Uses of Air"));
    if (id === 0xb || id === 5) {
      assert.equal(m.ram[0xf100], id, `${v.title} is kept when it would do nothing`);
      assert.equal(v.tone, 0);
    }
  }
});

test("poison: the pad turned round, food worth half, and the cure (made-up bag, real presses)", { skip: need("us-throne") }, () => {
  const m = start(US, "us-throne");
  give(m, { bag: [9, 0x10, 5], life: 20 });
  m.ram[0xf004]! &= ~4;
  const w = watch(m);
  press(m, BAG);
  assert.ok(w.look()!.tone < 0 && /round/.test(w.look()!.verdict));
  press(m, "C*6 -*40 B*6 -*40 Start*6 -*110");
  const y = u16(m.ram, 0xd02e);
  press(m, "Down+Left*20 -*4");
  assert.ok(u16(m.ram, 0xd02e) < y, "Down and left walks up and right");
  press(m, `${BAG} Right*6 -*20`);
  const tomato = w.look()!;
  assert.equal(after(tomato, "Life"), 50);
  assert.equal(tomato.verdict, "30 life: poison halves what food gives");
  assert.deepEqual(tomato.notes, []);
  press(m, "C*6 -*40");
  assert.equal(u16(m.ram, HERO_HP), 50);
  press(m, "Right*6 -*20");
  assert.ok(w.look()!.tone > 0);
  press(m, "C*6 -*40");
  assert.equal(m.ram[0xd027]! & 4, 0);
});

test("Cure, cast by a press (made-up poison and elements), ends the poison for one use of each", { skip: need("us-b1-fight") }, () => {
  const m = start(US, "us-b1-fight");
  m.ram[0xd027]! |= 4;
  m.ram.set([10, 10, 10, 10], 0xf130);
  m.ram.set([0, 0x0a], 0xf022);
  press(m, "-*5 A*6 -*190");
  assert.equal(m.ram[0xd027]! & 4, 0);
  assert.deepEqual([...m.ram.slice(0xf130, 0xf134)], [10, 9, 10, 9]);
});

test("the Magic page: each element put in or taken out, and the casts left", { skip: need("us-throne") }, () => {
  const m = start(US, "us-b1-fight");
  // Made up: the elements held.
  m.ram.set([10, 5, 3, 99], 0xf130);
  const w = watch(m);
  press(m, MAGIC);
  const air = w.look()!;
  assert.deepEqual([air.kind, air.title, air.rows.at(-1)!.label, air.rows.at(-1)!.cells[0]!.after], ["magic", "Wind", "Casts left", "10"]);
  press(m, "C*6 -*30 Right*6 -*20");
  const mix = w.look()!;
  assert.equal(mix.title, "Fire Wind");
  assert.deepEqual([cell(mix, "Strength").now, cell(mix, "Strength").after, cell(mix, "Casts left").after], ["26", "28", "5"]);
  press(m, "C*6 -*30");
  assert.equal(u16(m.ram, 0xf022), 3);
  press(m, "C*6 -*30 Left*6 -*20 Down*6 -*20");
  assert.equal(w.look()?.title, "Wind", "on the way out: the spell as it stands");
});

test("a trader of the dungeon (made-up walk and bag): what each thing brings, and it does", { skip: need("us-throne") }, () => {
  const m = start(US, "us-throne");
  jumpTo(m, 0x309);
  give(m, { bag: [5, 0x1b, 9], gold: 200 });
  const w = watch(m);
  press(m, "Down+Left*30 Up+Left*10 Down+Left*8 -*5");
  for (let i = 0; i < 12 && !w.look(); i++) press(m, `Down+Left*3 -*4 B*4 -*80 C*4 -*80 ${i % 3 === 2 ? "Up+Left*6" : ""}`);
  const potion = w.look()!;
  assert.deepEqual([potion.kind, potion.title, potion.price], ["sell", "Blue Potion", "+20 GP"]);
  press(m, "Right*6 -*20");
  const gem = w.look()!;
  assert.deepEqual([gem.title, gem.price, gem.purse, gem.tone], ["Gem", "+250 GP", "450 GP after", 1]);
  press(m, "C*4 -*80");
  assert.equal(w.look()!.title, "Gem");
  press(m, "C*4 -*80");
  assert.equal(u16(m.ram, GOLD), 450);
});

test("gear found (made up: the bit set as a chest does) shows for a while, then the map is back", { skip: need("us-throne") }, () => {
  const m = start(US, "us-throne");
  const w = watch(m);
  press(m, "-*4", w.look);
  m.ram[0xf134] = 3;
  press(m, "-*2", w.look);
  const v = w.look()!;
  assert.deepEqual([v.kind, v.title, v.price], ["found", "Rapier", ""]);
  assert.ok(v.notes.some((n) => /Start, Equip/.test(n)));
  let shown = 0;
  press(m, "-*700", () => (shown += w.look() ? 1 : 0));
  assert.ok(shown > 400 && shown < 560, String(shown));
  assert.equal(w.look(), null);
  // A position loaded, or a rewind: nothing was found by it.
  w.logic.event!({ kind: "jump" } as never);
  m.ram[0xf134] = 0x7f;
  press(m, "-*2", w.look);
  assert.equal(w.look(), null);
});

test("out by the door, and back to a moment before: no offer is left standing", { skip: need("us-shop") }, () => {
  const m = start(US, "us-shop");
  const w = watch(m);
  press(m, "C*4 -*40 -*10", w.look);
  const inside = m.snapshot();
  assert.deepEqual([w.look()?.kind, w.look()?.title], ["near", "Pendant"]);
  press(m, "Down+Left*80 -*60", w.look);
  assert.notEqual(u16(m.ram, 0xf016), 0x16, "outside, by presses");
  assert.equal(w.look(), null);
  m.restore(inside);
  w.logic.event!({ kind: "jump" } as never);
  assert.deepEqual([w.look()?.kind, w.look()?.title], ["near", "Pendant"]);
  press(m, "Up+Left*30 -*20 Up+Right*6 -*4 C*4 -*50 Up+Left*40 -*60 C*4 -*70", w.look);
  assert.equal(w.look()?.kind, "buy");
  m.restore(inside);
  w.logic.event!({ kind: "jump" } as never);
  assert.deepEqual([w.look()?.kind, w.look()?.title], ["near", "Pendant"]);
});

test("the European copy: the same prices and the same pages (made-up walk and gold)", {
  skip: roms.has(SHA1_EU) && hasState("eu-throne") ? false : "ROM or saved state missing",
}, () => {
  const m = start(roms.get(SHA1_EU)!, "eu-throne");
  const w = watch(m);
  jumpTo(m, 0x16);
  give(m, { gold: 1700, owned: [1, 1, 1] });
  assert.equal(w.look()?.kind, "shelf");
  press(m, "Up+Right*20 Up+Left*50 -*4", w.look);
  // From the counter's front by a jump, as a player does, until the thing is touched.
  for (let i = 0; i < 8 && w.look()?.kind !== "buy"; i++) press(m, "C*4 -*50 C+Up+Left*20 -*20 Down+Left*4 -*4", w.look);
  const v = w.look()!;
  assert.deepEqual([v.kind, v.title, v.price, v.purse], ["buy", "Relayer", "1500 GP", "200 GP left"]);
  press(m, "C*4 -*150", w.look);
  assert.deepEqual([u16(m.ram, GOLD), m.ram[0xf134]], [200, 0x11]);
  // Bought is not found: outside, nothing covers the map.
  jumpTo(m, 0);
  assert.equal(w.look(), null);
});

test("random presses in the weapon shop: never an offer the game does not make", { skip: need("us-shop") }, () => {
  const m = start(US, "us-shop");
  give(m, { gold: 3000 });
  const w = watch(m);
  let seed = 11;
  let offers = 0;
  for (let i = 0; i < 260; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const key = ["Up+Left", "Up+Right", "Down+Left", "Down+Right", "C", "B", "Up", "Left", "-"][(seed >> 8) % 9]!;
    press(m, `${key}*${4 + ((seed >> 16) % 20)} -*6`);
    const v = w.look();
    if (u16(m.ram, 0xf016) !== 0x16) {
      assert.ok(!v || !["buy", "near", "shelf"].includes(v.kind));
      break;
    }
    if (v?.kind === "buy") offers++;
    if (v && ["buy", "near"].includes(v.kind)) {
      const id = v.id!;
      let there = false;
      for (let p = 0xd000, n = 0; u16(m.ram, p) && n < 100; p += u16(m.ram, p) & 0x1fff, n++)
        there ||= !!(u16(m.ram, p) & 0x8000) && u16(m.ram, p + 0x38) === 0x2000 + id && u16(m.ram, p + 0x3a) !== p;
      assert.ok(there, `${v.title} lies on the counter`);
    }
  }
  assert.ok(offers > 0);
});

// The Duo's lower screen for the panel (1280 x 960 less the tab row and the frame), and a column beside
// the game on a PC. The game's letters take 8 or 9 dots of a 10 dot em.
const measure = (text: string, px: number) => text.length * px * 0.86;
const DUO = { width: 1180, height: 780, scales: { small: 3, body: 4, head: 5 } };
const COLUMN = { width: 432, height: 940, scales: { small: 2, body: 3, head: 3 } };

test("every table fits the Duo's lower screen with every note, and a PC's column with its letters' size", {
  skip: need("us-throne"),
}, () => {
  const m = start(US, "us-throne");
  const facts = readCompareFacts(US)!;
  const names = shownNames(US, m.ram)!;
  const seen: LcCompare[] = [];
  const add = () => {
    const v = compareView(m.ram, facts, names);
    if (v) seen.push(v);
  };
  // Made up: each shop with David put beside each thing, poor and rich, with a short and a long name worn.
  for (const room of [0x12, 0x16, 0x17, 0x418]) {
    jumpTo(m, room);
    const things: [number, number][] = [];
    for (let p = 0xd000, n = 0; u16(m.ram, p) && n < 100; p += u16(m.ram, p) & 0x1fff, n++)
      if (u16(m.ram, p) & 0x8000 && m.ram[p + 0x38] === 0x20 && u16(m.ram, p + 0x3a) !== p) things.push([p, m.ram[p + 0x39]!]);
    const here = m.ram.slice(0xd02a, 0xd030);
    for (const gold of [0, 9999])
      for (const on of [0, 6]) {
        give(m, { gold, bag: gold ? [] : new Array(48).fill(0x11) });
        m.ram[0xf0e0] = on;
        m.ram.set(here, 0xd02a);
        add();
        for (const [p] of things) {
          m.ram.set(m.ram.subarray(p + 10, p + 16), 0xd02a);
          add();
        }
      }
    m.ram.set(here, 0xd02a);
    const kinds = new Set(seen.map((v) => v.kind));
    assert.ok(kinds.has("shelf") && kinds.has("near"), room.toString(16));
  }
  // Made up: every piece and thing under the cursor, well and poisoned.
  m.ram.set([0, 0x1a], 0xea06);
  m.ram.set([0, 12], 0xec12);
  const page = (at: number) => m.ram.set([0x20, at >> 16, (at >> 8) & 255, at & 255], 0xec14 + 12);
  const cursor = (at: number) => m.ram.set([0, at], 0xec1a + 12);
  page(facts.pages.equip);
  for (const mask of [0xff, 0x15])
    for (let on = 0; on < 8; on++) {
      give(m, { owned: [mask, 0x1f & mask, 0x1f & mask] });
      m.ram.set([on, on % 5, on % 5], 0xf0e0);
      for (let at = 0; at < 24; at++) if ((at & 7) < (at < 8 ? 8 : 5)) cursor(at), add();
    }
  page(facts.pages.bag);
  for (const poison of [0, 4])
    for (let id = 5; id < 0x40; id++) {
      m.ram[0xd027] = poison;
      give(m, { bag: [id], life: 35 });
      cursor(0);
      add();
    }
  page(facts.pages.magic);
  m.ram.set([99, 10, 5, 99], 0xf130);
  for (let spell = 0; spell < 16; spell++)
    for (let at = 0; at < 5; at++) {
      m.ram.set([0, spell], 0xf022);
      cursor(at);
      add();
    }
  assert.ok(seen.length > 400, String(seen.length));
  for (const v of seen) {
    const capital = inCapitals(v);
    const duo = layout(capital, DUO.width, DUO.height, DUO.scales, measure);
    assert.equal(duo.notes, v.notes.length, `Duo: ${v.title}`);
    assert.ok(duo.scales.small >= 3, `Duo: ${v.title}`);
    const column = layout(capital, COLUMN.width, COLUMN.height, COLUMN.scales, measure);
    assert.equal(column.notes, v.notes.length, `column: ${v.title}`);
    // The goods shop's eight lines, a word of two under each, take the small print a step down.
    assert.ok(column.scales.small >= (v.kind === "shelf" ? 1 : 2), `column: ${v.title}`);
    for (const line of [v.title, v.verdict, ...v.notes, ...v.rows.map((r) => r.label)])
      assert.doesNotMatch(line, /undefined|NaN|\bnull\b|This piece/, JSON.stringify(v));
  }
});

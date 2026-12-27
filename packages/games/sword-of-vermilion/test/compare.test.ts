// The comparison panel: each forecast is held against what the game itself then does, reached by button
// presses from saved positions (skipped where there are none). Cases built by hand (another town, a bag or
// a purse filled in memory) are named "made up": they test the code, not play.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { decodeState, encodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16 } from "../../shared/bytes.ts";
import { layout } from "../../shared/comparetable.ts";
import type { Measure } from "../../shared/comparetable.ts";
import { readGameStyle, styleGlyphs } from "../../shared/gamestyle.ts";
import { localPath } from "../../shared/localdata.ts";
import { FREE_FRAMES, GainWatch, compareView, foundView, tablesOf } from "../compare.ts";
import type { SovCompare } from "../compare.ts";
import { openCompanion } from "../companion.ts";
import { helperLines } from "../companion/helper.ts";
import { pagePanels, tapOf } from "../companion/pagepanels.ts";
import { SOV_STYLE } from "../gamestyle.ts";
import { game } from "../module.ts";

const found = findGames().find((g) => g.known.game === game);
const rom = found && existsSync(found.path) ? cartridgeImage(new Uint8Array(readFileSync(found.path))) : null;
const NO_ROM = rom ? false : "no cartridge";

function at(state: string): Genesis | null {
  const path = localPath(`states/sword-of-vermilion/${state}.state`);
  if (!rom || !existsSync(path)) return null;
  const m = new Genesis(rom, { render: false, sound: false, battery: true, cartridge: readCartridge(rom, game.cartridge) });
  m.restore(decodeState(new Uint8Array(readFileSync(path))) as never);
  return m;
}
const BUTTONS: Record<string, string> = { U: "Up", D: "Down", L: "Left", R: "Right", A: "A", B: "B", C: "C" };
/** "D2 C w60": two taps down, a tap of C, 60 frames of nothing; "U:16" holds Up for 16 frames. */
function play(m: Genesis, keys: string, each?: () => void): void {
  const run = (n: number, mask: number) => {
    for (let i = 0; i < n; i++) {
      m.setButtons(0, mask);
      m.runFrame();
      each?.();
    }
  };
  for (const key of keys.split(" ").filter(Boolean)) {
    if (key[0] === "w") run(Number(key.slice(1)), 0);
    else if (key[1] === ":") {
      run(Number(key.slice(2)), buttonMask(BUTTONS[key[0]!] as never));
      run(16, 0);
    } else
      for (let i = 0; i < Number(key.slice(1) || 1); i++) {
        run(4, buttonMask(BUTTONS[key[0]!] as never));
        run(40, 0);
      }
  }
}
/** From a counter to its Buy, Sell or Stop, and on into the lists. */
const TALK = "C C w220";
const BUY = `${TALK} C w120`;
const SELL = `${TALK} D C w120`;

const view = (m: Genesis): SovCompare => {
  const v = compareView(m.ram, rom);
  assert.ok(v, "a comparison shows");
  return v;
};
const cells = (v: SovCompare, label: string) => {
  const c = v.rows.find((r) => r.label === label)?.cells[0];
  return c ? [c.now, c.after, c.dir] : null;
};
const kims = (m: Genesis) => Number([0, 1, 2, 3].map((i) => m.ram[0xc620 + i]!.toString(16).padStart(2, "0")).join(""));
const [STR, AC] = [0xc634, 0xc636];
const put = (ram: Uint8Array, a: number, ...words: number[]) =>
  ram.set(
    words.flatMap((w) => [w >> 8, w & 255]),
    a,
  );
const purse = (ram: Uint8Array, n: number) => ram.set(Buffer.from(String(n).padStart(8, "0"), "hex"), 0xc620);
const list = (ram: Uint8Array, a: number, ...words: number[]) => put(ram, a, words.length, ...words);
const [ITEMS, BOOKS, KIT] = [0xc442, 0xc462, 0xc482];
const wornIsNone = (ram: Uint8Array) => (u16(ram, 0xc4d0) & 0x8000) !== 0;

test("equipment shop: every piece under the cursor, then a sword and a shield bought and worn, as forecast", (t) => {
  const m = at("equipment-shop");
  if (!m) return t.skip("no cartridge or saved position");
  assert.equal(compareView(m.ram, rom), null, "nothing before the counter is asked");
  play(m, TALK);
  assert.deepEqual([view(m).kind, view(m).price], ["idle", "200 kims"]);
  assert.deepEqual(
    view(m).rows.map((r) => [r.label, r.cells[0]!.now, r.cells[0]!.after]),
    [
      ["Bronze Sword", "none", "32"],
      ["Small Shield", "1", "2"],
      ["Bronze Armor", "1", "4"],
    ],
    "the best of each kind here",
  );
  play(m, "C w120");
  const sword = view(m);
  assert.deepEqual(
    [sword.kind, sword.title, sword.sub, sword.price, sword.purse, sword.short],
    ["buy", "Bronze Sword", "Sword", "100 kims", "100 left", false],
  );
  assert.deepEqual(sword.heads, ["None", "Bronze Sword"]);
  assert.deepEqual(cells(sword, "Damage"), ["none", "32", 1]);
  assert.match(sword.verdict, /32 damage a hit/);
  assert.ok(
    sword.notes.some((n) => /Equip/.test(n)),
    "bought is not worn",
  );
  play(m, "D2");
  const small = view(m);
  assert.deepEqual([small.title, cells(small, "AC"), cells(small, "Blocks")], ["Small Shield", ["8", "21", 1], ["1", "2", 1]]);
  assert.equal(small.verdict, "Blocks 1 HP more of each hit");
  play(m, "D2");
  assert.deepEqual([view(m).title, view(m).purse, view(m).short], ["Bronze Armor", "200 short", true]);
  play(m, "U4 C w120");
  assert.deepEqual([view(m).kind, view(m).title], ["buy", "Bronze Sword"], "at Yes or No too");
  play(m, "C w20");
  assert.equal(kims(m), 100, "bought");
  assert.equal(view(m).kind, "idle", "nothing on offer once it is bought");
  play(m, "w200 C w160 C w120 D2 C w100 C w200");
  assert.equal(kims(m), 20, "the Small Shield too");
  play(m, "B w60 B w60 B w60");
  assert.equal(compareView(m.ram, rom), null, "gone with the counter");
  // Put on: the main menu's second column, then Weapon and Shield.
  play(m, "C w20 R D C w60 C w60 C w200");
  const wear = view(m);
  assert.deepEqual([wear.kind, wear.title, cells(wear, "Damage")], ["equip", "Bronze Sword", ["none", "32", 1]]);
  play(m, "C w60");
  assert.equal(u16(m.ram, STR), 32);
});

test("Sell chosen first: the shop is known, the price is right and so is what is lost", (t) => {
  const m = at("equipment-shop");
  if (!m) return t.skip("no cartridge or saved position");
  list(m.ram, KIT, 0x8400, 0x0814);
  put(m.ram, 0xc4d0, 0x0400);
  put(m.ram, STR, 32);
  play(m, SELL);
  const worn = view(m);
  assert.deepEqual(
    [worn.kind, worn.title, worn.price, worn.purse],
    ["sell", "Bronze Sword", "+30 kims", "230 then"],
    "made up: a sword worn",
  );
  assert.equal(worn.tone, -1);
  assert.deepEqual(cells(worn, "Damage"), ["32", "none", -1]);
  play(m, "D");
  const spare = view(m);
  assert.deepEqual([spare.title, spare.price], ["Leather Shield", "+20 kims"]);
  assert.match(spare.verdict, /better than what you wear/);
  play(m, "U C w120");
  assert.equal(view(m).title, "Bronze Sword", "at Yes or No");
  play(m, "C w60");
  assert.deepEqual([kims(m), u16(m.ram, STR), view(m).kind], [230, 4, "idle"]);
});

test("item shop: what goods do in plain words, bought and used as said", (t) => {
  const m = at("item-shop");
  if (!m) return t.skip("no cartridge or saved position");
  play(m, BUY);
  const herbs = view(m);
  assert.deepEqual([herbs.title, herbs.price, herbs.verdict], ["Herbs", "20 kims", "Gives back 40 HP when used"]);
  assert.deepEqual(cells(herbs, "In the bag"), ["0", "1", 0]);
  play(m, "D");
  assert.match(view(m).verdict, /cave/);
  play(m, "U C w120 C w200");
  assert.equal(kims(m), 180);
  play(m, "B w60 B w60 B w60");
  put(m.ram, 0xc62c, 5);
  play(m, "C w20 D C w60 C w120");
  const use = view(m);
  assert.deepEqual([use.kind, use.title, cells(use, "HP")], ["use", "Herbs", ["5", "33", 1]], "made up: 5 HP left");
  assert.equal(use.verdict, "Gives back 28 HP");
  play(m, "C w300 C w200");
  assert.equal(u16(m.ram, 0xc62c), 33);
  assert.equal(u16(m.ram, ITEMS), 0);
});

test("made up: herbs at full HP, a candle in the light: said to be wasted, and so they are", (t) => {
  for (const [item, words] of [
    [0x00, /full HP.*wasted/],
    [0x01, /wasted/],
    [0x02, /wasted/],
  ] as const) {
    const m = at("item-shop");
    if (!m) return t.skip("no cartridge or saved position");
    list(m.ram, ITEMS, item);
    play(m, "C w20 D C w60 C w120");
    assert.match(view(m).verdict, words);
    assert.equal(view(m).tone, -1);
    play(m, "C w300 C w200");
    assert.equal(u16(m.ram, ITEMS), 0, "used up for nothing");
  }
});

test("made up: every piece in every town's shop, foretold, bought and worn: STR, AC and kims are the game's", (t) => {
  let checked = 0;
  for (const town of [0, 1, 2, 4, 8, 10]) {
    const m = at("equipment-shop");
    if (!m) return t.skip("no cartridge or saved position");
    put(m.ram, 0xc40c, town);
    purse(m.ram, 100000);
    list(m.ram, KIT, 0x8400, 0x8814, 0x9028);
    put(m.ram, 0xc4d0, 0x0400, 0x0814, 0x1028);
    put(m.ram, STR, 32, 27);
    play(m, BUY);
    const counter = encodeState(m.snapshot());
    for (let i = 0; i < u16(m.ram, 0xc4a2); i++) {
      m.restore(decodeState(counter) as never);
      play(m, i ? `D${i}` : "");
      const v = view(m);
      play(m, "C w100 C w20");
      const paid: number = 100000 - kims(m);
      assert.equal(v.price, `${paid.toLocaleString("en")} kims`);
      const word = u16(m.ram, KIT + 2 + 6);
      const row = { 4: 0, 8: 1, 16: 2 }[(word >> 8) & 0x1c]!;
      play(m, `w220 B w60 B w60 B w60 C w20 R D C w60 C w60 ${row ? `D${row}` : ""} C w220 D C w60`);
      const [stat, label] = row ? [AC, "AC"] : [STR, "STR"];
      assert.equal(cells(v, label)?.[1], String(u16(m.ram, stat)), `${town} ${v.title}`);
      checked++;
    }
  }
  assert.ok(checked >= 30, `${checked} pieces`);
});

test("made up: a sword hits for STR, eight points of AC block one HP, whatever sword it is", (t) => {
  const run = (sword: number, ac: number) => {
    const m = at("fight-last-blow");
    if (!m) return null;
    const { ram } = m;
    const foes: number[] = [];
    for (let i = 0, a = u16(ram, 0xcc16); i < 8; i++) {
      foes.push(a);
      for (let k = 0; k < 3; k++) a = (a + ram[a + 1]!) & 0xffff;
    }
    const mod = u16(rom!, 0x251c8 + sword * 2);
    for (const a of foes) if (ram[a]! & 0x80) put(ram, a + 0x28, 30000);
    put(ram, STR, 4 + mod, ac);
    put(ram, 0xc4d0, 0x0400 | sword);
    put(ram, 0xc62c, 9000, 9000);
    const [dealt, taken, frames]: number[][] = [[], [], []];
    for (let f = 0; f < 300; f++) {
      const before = foes.map((a) => u16(ram, a + 0x28));
      const hp = u16(ram, 0xc62c);
      m.setButtons(0, (f % 12 < 4 ? buttonMask("C") : 0) | buttonMask(f % 200 < 100 ? "Left" : "Right"));
      m.runFrame();
      foes.forEach((a, i) => {
        const d = before[i]! - u16(ram, a + 0x28);
        if (d > 0) {
          dealt!.push(d);
          frames!.push(f);
        }
      });
      if (u16(ram, 0xc62c) < hp) taken!.push(hp - u16(ram, 0xc62c));
    }
    return { dealt: new Set(dealt), taken: new Set(taken), frames };
  };
  const bronze = run(0, 8);
  if (!bronze) return t.skip("no cartridge or saved position");
  const death = run(15, 24)!;
  assert.deepEqual([[...bronze.dealt], [...bronze.taken]], [[32], [4]]);
  assert.deepEqual([[...death.dealt], [...death.taken]], [[344], [2]]);
  assert.deepEqual(death.frames, bronze.frames, "the same reach and rhythm");
});

test("made up, magic shop: MP, casts, damage beside the sword's, a book already held, a full shelf", (t) => {
  const m = at("item-shop");
  if (!m) return t.skip("no cartridge or saved position");
  const shop = (change: (ram: Uint8Array) => void, keys: string) => {
    const n = at("item-shop")!;
    n.ram[0xc126] = 0x04;
    put(n.ram, 0xc4d0, 0x0400);
    put(n.ram, STR, 32);
    put(n.ram, 0xc630, 17, 17);
    put(n.ram, 0xc638, 100);
    change(n.ram);
    play(n, `${BUY} ${keys}`);
    return n;
  };
  const ferros = view(shop(() => {}, ""));
  assert.deepEqual([ferros.title, ferros.sub, ferros.price, ferros.purse], ["Ferros", "Battle magic", "500 kims", "300 short"]);
  assert.deepEqual(cells(ferros, "Damage"), ["", "618", 0]);
  assert.deepEqual(cells(ferros, "MP"), ["", "1", 0]);
  assert.deepEqual(cells(ferros, "Casts"), ["", "17", 0]);
  assert.match(ferros.verdict, /19 hits of your sword/);
  const beside = view(
    shop((ram) => {
      put(ram, 0xc40c, 8);
      put(ram, 0xc4d6, 0x201);
      put(ram, 0xc630, 96, 96);
    }, "D2"),
  );
  assert.deepEqual([beside.heads, beside.tone], [["Aerios", "Mercurios"], -1]);
  assert.deepEqual(
    [cells(beside, "Damage"), cells(beside, "Casts")],
    [
      ["1,706", "444", -1],
      ["10", "13", 1],
    ],
  );
  assert.equal(beside.verdict, "1,262 less damage a bolt than Aerios");
  const sangua = view(shop((ram) => purse(ram, 900), "D"));
  assert.deepEqual([sangua.title, sangua.sub, sangua.verdict], ["Sangua", "Healing magic", "Gives back 62 HP for 6 MP"]);
  assert.equal(view(shop((ram) => list(ram, BOOKS, 0x0012), "D")).verdict, "You have this book: a second adds nothing");
  const full = shop((ram) => {
    purse(ram, 900);
    list(ram, BOOKS, 0x200, 0x201, 0x202, 0x203, 0x204, 0x206, 0x207, 0x208);
  }, "");
  assert.match(view(full).verdict, /no more fit/);
  play(full, "C w120 C w200");
  assert.equal(kims(full), 900, "the shop refuses, as said");
  const dear = view(shop((ram) => put(ram, 0xc40c, 12), "D"));
  assert.deepEqual([dear.title, dear.tone], ["Voltios", 1]);
  const none = view(shop((ram) => put(ram, 0xc40c, 12), "D3"));
  assert.equal(none.title, "Terrafissi");
  assert.match(none.verdict, /25 MP.*17/);
  assert.equal(none.tone, -1);
});

test("made up: spells do in a real fight what the panel says", (t) => {
  const want: Record<number, number> = { 0: 1206, 1: 1706, 2: 861, 3: 50, 4: 3876, 5: 618, 6: 80, 7: 444, 8: 30, 9: 160, 13: 80 };
  for (const [id, damage] of Object.entries(want).map(([k, v]) => [Number(k), v] as const)) {
    const m = at("fight-last-blow");
    if (!m) return t.skip("no cartridge or saved position");
    const { ram } = m;
    put(ram, 0xc638, 100);
    list(ram, BOOKS, 0x8200 | id);
    put(ram, 0xc4d6, 0x200 | id);
    put(ram, 0xc630, 200, 200);
    put(ram, 0xc62c, 9000, 9000);
    const spell = tablesOf(rom)!.books[id]!;
    const foes: number[] = [];
    for (let i = 0, a = u16(ram, 0xcc16); i < 8; i++) {
      foes.push(a);
      for (let k = 0; k < 3; k++) a = (a + ram[a + 1]!) & 0xffff;
    }
    // Resistance is a bit for each element: none here, so that the plain figure shows.
    for (const a of foes) {
      ram[a + 0x25] = 0;
      put(ram, a + 0x28, 30000);
    }
    const seen = new Set<number>();
    const last = foes[7]!;
    for (let f = 0; f < 200; f++) {
      const before = foes.map((a) => u16(ram, a + 0x28));
      m.setButtons(0, f > 5 && f < 10 ? buttonMask("A") : 0);
      m.runFrame();
      foes.forEach((a, i) => {
        const d = before[i]! - u16(ram, a + 0x28);
        if (d > 0 && before[i]! < 30001) seen.add(d);
      });
    }
    assert.equal(200 - u16(ram, 0xc632), spell.mp, spell.name);
    assert.ok(seen.has(damage), `${spell.name}: ${[...seen].join()}`);
    // The quake is told whole: what it took from an enemy the sword did not reach.
    const told = id === 13 ? 30000 - u16(ram, last + 0x28) : damage;
    assert.equal(foundView(ram, rom, 2, 0x200 | id).rows[0]!.cells[0]!.after, told.toLocaleString("en"), spell.name);
  }
});

test("made up: a cursed sword: said before it is worn, shown at the church, lifted as foretold", (t) => {
  for (const whole of [false, true]) {
    const m = at("church");
    if (!m) return t.skip("no cartridge or saved position");
    const { ram } = m;
    list(ram, KIT, 0x860f, ...(whole ? [0x8814, 0x9028] : []));
    put(ram, 0xc4d0, 0x060f, ...(whole ? [0x0814, 0x1028] : []));
    put(ram, STR, 344, whole ? 27 : 8);
    play(m, TALK);
    play(m, "w100");
    const v = view(m);
    assert.deepEqual([v.kind, v.title, v.price], ["church", "Lift the curse", "100 kims"]);
    play(m, "C w300");
    assert.deepEqual(cells(view(m), "STR"), cells(v, "STR"), "at Yes or No too");
    play(m, "C w200");
    assert.equal(cells(v, "STR")![1], String(u16(ram, STR)), whole ? "all three worn" : "an empty place each adds 256");
    assert.equal(u16(ram, STR), whole ? 4 : 516);
    assert.equal(kims(m), 100);
    // The sword that comes off leaves none: that is said first, and the figures alone are not praised.
    assert.match(v.verdict, /^Death Sword comes off: you cannot strike until you wear a sword/);
    assert.ok(v.tone <= 0);
    assert.deepEqual(cells(v, "Damage"), ["344", "none", -1]);
    assert.ok((cells(v, "STR")![2] as number) <= 0, "no green arrow");
    assert.ok(v.notes.some((note) => /spells work again/.test(note)));
    assert.doesNotMatch([v.verdict, ...v.notes].join(), /256|for good|cartridge|empty|nothing worn/);
    assert.ok(wornIsNone(ram), "none worn, as said");
    assert.equal(u16(ram, 0xc484) & 0x82ff, 0x020f, "and it is in the bag still cursed, as said");
  }
});

test("made up: a cursed armour lifted takes no sword away", (t) => {
  const m = at("church");
  if (!m) return t.skip("no cartridge or saved position");
  list(m.ram, KIT, 0x8400, 0x8814, 0x9238);
  put(m.ram, 0xc4d0, 0x0400, 0x0814, 0x1238);
  put(m.ram, AC, 400);
  play(m, `${TALK} w100`);
  const v = view(m);
  assert.equal(v.verdict, "Old Nick Armor comes off and your spells work again");
  assert.equal(cells(v, "Damage"), null);
  assert.equal(v.tone, 1);
});

test("made up: Equip, only a cursed piece in the bag: neither the best you have nor what you wear", (t) => {
  for (const [held, worn, says] of [
    [[0x060f], 0xffff, "Only a cursed one in your bag"],
    [[0x8400, 0x060f], 0x0400, "You wear the best without a curse"],
    [[0x8400], 0x0400, "You wear the best you have"],
    [[], 0xffff, "You have none"],
  ] as const) {
    const m = at("equipment-shop");
    if (!m) return t.skip("no cartridge or saved position");
    list(m.ram, KIT, ...held);
    put(m.ram, 0xc4d0, worn);
    // Equip, Put on, with the sword's place under the cursor.
    put(m.ram, 0xc416, 5, 5);
    put(m.ram, 0xc426, 2);
    put(m.ram, 0xc4e4, 0);
    assert.equal(view(m).verdict, says);
  }
});

test("made up: the best here, against the kims held", (t) => {
  // Parma's counter: Sharp Sword 800, Silver Shield 500, Scale Armor 1,100.
  for (const [held, says, tone] of [
    [200, "The best here, but you cannot pay for any yet", 0],
    [600, "The best here: you can pay for Silver Shield", 1],
    [900, "The best here: you can pay for Sharp Sword or Silver Shield", 1],
    [2000, "The best here for you, but you cannot pay for all", 1],
    [2400, "The best here for you", 1],
  ] as const) {
    const m = at("equipment-shop");
    if (!m) return t.skip("no cartridge or saved position");
    put(m.ram, 0xc40c, 1);
    list(m.ram, KIT, 0x8400, 0x8814, 0x9028);
    put(m.ram, 0xc4d0, 0x0400, 0x0814, 0x1028);
    purse(m.ram, held);
    play(m, TALK);
    const v = view(m);
    assert.deepEqual(
      v.rows.map((row) => [row.label, row.what]),
      [
        ["Sharp Sword", "800 kims"],
        ["Silver Shield", "500 kims"],
        ["Scale Armor", "1,100 kims"],
      ],
    );
    assert.deepEqual([v.verdict, v.tone], [says, tone]);
    if (held !== 200) continue;
    // A cursed sword in the bag, not worn, is no reason to leave the shop's out.
    list(m.ram, KIT, 0x8400, 0x8814, 0x9028, 0x060f);
    assert.equal(view(m).rows[0]!.label, "Sharp Sword");
  }
});

test("made up: cursed pieces at the counter and on the Equip page", (t) => {
  const m = at("equipment-shop");
  if (!m) return t.skip("no cartridge or saved position");
  list(m.ram, KIT, 0x860f, 0x1238, 0x0400);
  put(m.ram, 0xc4d0, 0x060f);
  put(m.ram, STR, 344);
  play(m, SELL);
  assert.match(view(m).verdict, /will not take/);
  play(m, "C w200");
  assert.equal(kims(m), 200, "refused");
  play(m, "C w160 C w160 C w120 D");
  assert.deepEqual([view(m).title, view(m).price], ["Old Nick Armor", "+30,000 kims"], "not worn: the shop pays");
  play(m, "C w120 C w60");
  assert.equal(kims(m), 30200);
  play(m, "w200 B w60 B w60 B w60 C w20 R D C w60 C w60 C w220 D");
  const v = view(m);
  assert.deepEqual([v.kind, v.title, v.tone], ["equip", "Bronze Sword", -1]);
  assert.match(v.verdict, /cursed and stays on/);
  play(m, "C w100");
  assert.equal(u16(m.ram, STR), 344, "so it does");
});

test("made up: in a fight a cursed sword hits as hard as its figure says, and no spell works", (t) => {
  for (const [sword, cast] of [
    [0x0400, 1],
    [0x060f, 0],
  ] as const) {
    const m = at("fight-last-blow");
    if (!m) return t.skip("no cartridge or saved position");
    put(m.ram, 0xc4d0, sword);
    list(m.ram, BOOKS, 0x8205);
    put(m.ram, 0xc4d6, 0x205);
    put(m.ram, 0xc630, 17, 17);
    play(m, "w4 A");
    assert.equal(17 - u16(m.ram, 0xc632), cast);
  }
  const m = at("equipment-shop")!;
  const v = foundView(m.ram, rom, 1, 0x060f);
  assert.match(v.verdict, /344 damage a hit, but cursed: no spell will work/);
  assert.ok(v.notes.some((n) => /stays on.*in a fight/.test(n)));
  const lines = () => helperLines(foundView(m.ram, rom, 1, 0x060f)).map((l) => l.text);
  assert.deepEqual(lines(), ["STR", "Cursed: no spells"], "the small box names the curse");
  list(m.ram, KIT, 0x060f);
  assert.deepEqual(lines(), ["You have one in the bag: a second adds nothing"], "and no gain where there is none");
});

test("made up: the two pieces with a gift: Crimson Armor heals on the way, the Poison Shield keeps poison off", (t) => {
  const m = at("outside-wyclif");
  if (!m) return t.skip("no cartridge or saved position");
  assert.ok(foundView(m.ram, rom, 1, 0x1037).notes.some((n) => /5 HP back/.test(n)));
  assert.ok(foundView(m.ram, rom, 1, 0x0823).notes.some((n) => /poison/.test(n)));
  list(m.ram, KIT, 0x9037);
  put(m.ram, 0xc4d4, 0x1037);
  put(m.ram, 0xc62c, 10);
  play(m, "U");
  assert.equal(u16(m.ram, 0xc62c), 15);
  for (const [shield, poisoned] of [
    [0x0814, true],
    [0x0823, false],
  ] as const) {
    const fight = at("fight-last-blow")!;
    const { ram } = fight;
    put(ram, 0xc4d2, shield);
    put(ram, 0xc62c, 9000, 9000);
    put(ram, 0xc63c, 0);
    // Every enemy made a poisonous one.
    for (let i = 0, a = u16(ram, 0xcc16); i < 8; i++) {
      ram[a + 0x24] = 0xff;
      for (let k = 0; k < 3; k++) a = (a + ram[a + 1]!) & 0xffff;
    }
    play(fight, "w300");
    assert.ok(u16(ram, 0xc62c) < 9000, "he was hit");
    assert.equal(u16(ram, 0xc642) !== 0, poisoned);
  }
});

test("made up: Banshee Powder on the road: he wakes in the church with all his kims, as said", (t) => {
  const m = at("outside-wyclif");
  if (!m) return t.skip("no cartridge or saved position");
  list(m.ram, ITEMS, 0x21);
  play(m, "w60 C w60 D w10 C w90 C w260");
  assert.match(view(m).verdict, /church, all your kims kept/);
  const before = kims(m);
  play(m, "C w200 C w200 C w200 C w300");
  assert.deepEqual([u16(m.ram, 0xc62c), kims(m), m.ram[0xc540]], [33, before, 0]);
});

test("the inn: what a night gives, and nothing when rested", (t) => {
  const m = at("inn");
  if (!m) return t.skip("no cartridge or saved position");
  play(m, `${TALK} w100 C w100`);
  assert.deepEqual([view(m).kind, view(m).price], ["rest", "10 kims"]);
  assert.match(view(m).verdict, /rested/);
  put(m.ram, 0xc62c, 7);
  assert.deepEqual(cells(view(m), "HP"), ["7", "33", 1], "made up: 7 HP left");
  play(m, "C w1200");
  assert.deepEqual([u16(m.ram, 0xc62c), kims(m)], [33, 190]);
});

test("made up (a sword put in the chest): shown once it is open, kept when taken, gone with a step", (t) => {
  const m = at("peak-chest-open");
  if (!m) return t.skip("no cartridge or saved position");
  put(m.ram, 0xc570, 1, 0x0411);
  const watch = new GainWatch();
  const look = () => {
    const gain = watch.look(m.frame, m.ram, rom);
    return compareView(m.ram, rom) ?? gain;
  };
  assert.deepEqual([look()?.kind, look()?.title], ["found", "Critical Sword"]);
  assert.match(look()!.verdict, /252 more damage a hit/);
  let last: SovCompare | null = null;
  play(m, "C D3 R C w200", () => (last = look()));
  assert.equal(u16(m.ram, KIT), 2, "taken");
  assert.equal((last as SovCompare | null)?.title, "Critical Sword");
  play(m, "C w60 R w60", () => (last = look()));
  assert.equal(last, null, "gone with a turn");
});

/** Made up: 88 experience, so that the blow about to land makes the level; the hero cannot fall. */
function levelled(look: (m: Genesis) => SovCompare | null | undefined, str?: number) {
  const m = at("fight-last-blow");
  if (!m) return null;
  m.ram.set([0, 0, 0, 0x88], 0xc624);
  if (str) put(m.ram, STR, str);
  const figures = () => [0xc62e, 0xc630, STR, AC, 0xc638, 0xc63a, 0xc63c].map((a) => u16(m.ram, a));
  const before = figures();
  for (let f = 0; f < 2400; f++) {
    if (u16(m.ram, 0xc412) === 0x10) put(m.ram, 0xc62c, 33);
    m.setButtons(0, u16(m.ram, 0xc412) === 0x10 && f > 60 ? buttonMask("Right") : 0);
    m.runFrame();
    const v = look(m);
    if (v) return { m, v, before, after: figures() };
  }
  assert.fail("no level shows");
}

test("a level gained: before and after as the game writes them, then gone", (t) => {
  const watch = new GainWatch();
  const got = levelled((m) => watch.look(m.frame, m.ram, rom));
  if (!got) return t.skip("no cartridge or saved position");
  const { m, v, before, after } = got;
  assert.deepEqual([v.kind, v.sub], ["level", "Level 1 to 2"]);
  assert.deepEqual(
    v.rows.map((r) => [r.cells[0]!.now, r.cells[0]!.after]),
    before.map((n, i) => [String(n), String(after[i])]),
  );
  assert.equal(v.verdict, "7 more damage a hit, 28 more HP");
  let last: SovCompare | null = v;
  play(m, `w${FREE_FRAMES + 1200}`, () => (last = watch.look(m.frame, m.ram, rom)));
  assert.equal(last, null);
});

test("made up: a level gained above 1,500 STR takes some away, and is told so", (t) => {
  const watch = new GainWatch();
  const got = levelled((m) => watch.look(m.frame, m.ram, rom), 1756);
  if (!got) return t.skip("no cartridge or saved position");
  assert.equal(got.after[2], 1500, "the game's own limit");
  assert.equal(got.v.verdict, "256 less damage a hit, 28 more HP");
  assert.equal(got.v.tone, 0);
});

test("a level gained goes when the menu opens, and at a tap", (t) => {
  for (const way of ["menu", "tap"]) {
    const logic = openCompanion({ rom: rom!, kept: {}, keep() {} });
    const got = levelled((m) => logic.observe(m.ram, m.frame).compare);
    if (!got) return t.skip("no cartridge or saved position");
    const { m, v } = got;
    const shown = () => logic.observe(m.ram, m.frame).compare;
    if (way === "tap") {
      logic.act?.(tapOf({ ...v, kind: "buy" }));
      assert.equal(shown()?.kind, "level", "a tap on another table asks nothing");
      logic.act?.(tapOf(v));
      assert.equal(shown(), undefined);
      play(m, "w10");
      assert.equal(shown(), undefined, "and it stays away");
      continue;
    }
    // Past the fight's words, back on the road.
    for (let i = 0; i < 40 && u16(m.ram, 0xc412) !== 0x13; i++) {
      play(m, u16(m.ram, 0xc412) === 0x1c ? "C w20" : "w20");
      shown();
    }
    assert.equal(shown()?.kind, "level", "still up on the road");
    for (let i = 0; i < 40 && !u16(m.ram, 0xc416); i++) {
      play(m, "C w10");
      shown();
    }
    assert.ok(u16(m.ram, 0xc416), "the menu is open");
    assert.equal(shown(), undefined);
  }
});

test("the sentence is the difference of the table's figures, for every piece against every piece", { skip: NO_ROM }, (t) => {
  const m = at("equipment-shop");
  if (!m) return t.skip("no saved position");
  const kit = tablesOf(rom)!.kit;
  let sums = 0;
  for (const old of [null, ...kit])
    for (const item of kit) {
      if (!item.value || (old && (old.slot !== item.slot || !old.value))) continue;
      put(m.ram, 0xc4d0, 0xffff, 0xffff, 0xffff);
      if (old) {
        list(m.ram, KIT, 0x8000 | old.word);
        put(m.ram, 0xc4d0 + old.slot * 2, old.word);
      } else list(m.ram, KIT);
      put(m.ram, STR, 40 + (old?.slot === 0 ? old.value : 0), 40 + (old && old.slot ? old.value : 0));
      const v = foundView(m.ram, rom, 1, item.word);
      const more = v.verdict.match(/^(\d+) (more|less) damage a hit/) ?? v.verdict.match(/^Blocks (\d+) HP (more|less) of each hit/);
      if (!more) continue;
      const c = cells(v, item.slot ? "Blocks" : "STR")!;
      assert.equal((Number(c[1]) - Number(c[0])) * (more[2] === "more" ? 1 : -1), Number(more[1]), `${old?.name} to ${item.name}`);
      assert.equal(v.tone, item.cursed ? -1 : more[2] === "more" ? 1 : -1);
      sums++;
    }
  assert.ok(sums > 700, String(sums));
});

test("every table fits the Duo's lower screen and a PC column, no word cut and no note lost", { skip: NO_ROM }, (t) => {
  const m = at("equipment-shop");
  if (!m) return t.skip("no saved position");
  // The letters' own widths, from a menu of the running game; the figures all as wide as the widest.
  play(m, "C w20");
  const wide = new Map<string, number>();
  for (const { char, rows } of styleGlyphs(SOV_STYLE, readGameStyle(SOV_STYLE, m.vdp)!)) {
    const bits = Array.from(rows).reduce((all, row) => all | row, 0);
    // From the first column drawn to the last, and one dot of space.
    if (bits) wide.set(String.fromCharCode(char), Math.clz32(bits & -bits) - Math.clz32(bits) + 2);
  }
  const letter = (c: string) => (c === " " ? 4 : (wide.get(/\d/.test(c) ? "0" : c) ?? 8));
  const measure: Measure = (text, px) => ([...text].reduce((sum, c) => sum + letter(c), 0) * px) / 10;
  const tables = tablesOf(rom)!;
  put(m.ram, STR, 1240, 1240);
  put(m.ram, 0xc62c, 1, 999, 600, 0, 500, 2000, 700);
  put(m.ram, 0xc4d6, 0x204);
  const words = [
    ...tables.kit.map((k) => [1, k.word]),
    ...tables.goods.map((g) => [0, g.id]),
    ...tables.books.map((b) => [2, b.word]),
  ] as const;
  const boxes = [
    { width: 1200, height: 800, scales: { small: 3, body: 4, head: 5 }, least: 3 },
    // A quarter of a 1920 by 1080 screen, letters Small as a PC column starts with.
    { width: 432, height: 940, scales: { small: 2, body: 3, head: 3 }, least: 2 },
    // The same with letters Normal.
    { width: 400, height: 920, scales: { small: 3, body: 4, head: 5 }, least: 3 },
  ];
  for (const worn of [
    [0x040d, 0x0819, 0x1033],
    [0x060f, 0x0821, 0x1238],
    [0xffff, 0xffff, 0xffff],
  ])
    for (const held of [0, 8]) {
      put(m.ram, 0xc4d0, ...worn);
      for (const at of [ITEMS, BOOKS, KIT]) put(m.ram, at, held);
      for (const [kind, word] of words) {
        const found = foundView(m.ram, rom, kind!, word!);
        const v: SovCompare = { ...found, price: "50,000 kims", purse: "49,800 short", short: true };
        for (const box of boxes) {
          const got = layout(v, box.width, box.height, box.scales, measure);
          assert.ok(Math.min(got.scales.small, got.scales.body) >= box.least, `${v.title}: Size ${got.scales.small} at ${box.width}`);
          assert.equal(got.notes, v.notes.length, `${v.title}: every note shows`);
          for (const o of got.ops)
            if (o.op === "text") assert.ok(o.x >= 0 && o.x + measure(o.text, o.px) <= box.width + 1, `${v.title}: ${o.text}`);
        }
      }
    }
});

test("random presses at the counters and in the menus: an offer only where one stands", (t) => {
  let seed = 7;
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  let shown = 0;
  for (const place of ["equipment-shop", "item-shop", "church", "inn"]) {
    const m = at(place);
    if (!m) return t.skip("no cartridge or saved position");
    purse(m.ram, 3000);
    list(m.ram, ITEMS, 0, 1, 3);
    list(m.ram, BOOKS, 0x205, 0x0012);
    const start = encodeState(m.snapshot());
    for (let i = 0; i < 150; i++) {
      if (i % 25 === 0) m.restore(decodeState(start) as never);
      play(m, `${"CCCCDDURLB"[next(10)]} w${next(4) * 30}`);
      const v = compareView(m.ram, rom);
      if (!v) continue;
      shown++;
      assert.equal(u16(m.ram, 0xc416), 5, "a menu is open");
      if (v.kind === "buy") assert.ok([0x0c, 0x0d].includes(u16(m.ram, 0xc41e)));
    }
  }
  assert.ok(shown > 80, String(shown));
});

test("another cartridge, an empty memory and the title give nothing", () => {
  assert.equal(tablesOf(new Uint8Array(0xa0000)), null);
  assert.equal(compareView(new Uint8Array(0x10000), rom), null);
  assert.equal(new GainWatch().look(1, new Uint8Array(0x10000), rom), null);
});

test("the panels: the comparison comes forward by itself, and a jump in time forgets a gain", (t) => {
  const m = at("equipment-shop");
  if (!m) return t.skip("no cartridge or saved position");
  const logic = openCompanion({ rom: rom!, kept: {}, keep() {} });
  assert.equal(pagePanels.temporary?.(logic.observe(m.ram, m.frame)) ?? null, null);
  play(m, BUY);
  const views = logic.observe(m.ram, m.frame);
  const panel = pagePanels.temporary?.(views);
  assert.equal(panel?.id, "compare");
  assert.equal(panel?.tabLabel?.(views), "Shop");
  assert.ok(pagePanels.beside, "a small box on one screen");
  assert.ok(views.compare?.place);
  list(m.ram, KIT, 0x0401);
  logic.event?.({ kind: "jump", frame: m.frame, fields: {}, data: new Uint8Array(0) });
  play(m, "B w60 B w60 B w60");
  assert.equal(logic.observe(m.ram, m.frame).compare, undefined);
});

// The comparison panel: each forecast is held against what the game itself then writes, reached by
// button presses from saved positions (skipped where there are none). Cases built by hand (a ring or a
// dose given in memory) are named "made up": they test the rules and the code, not play.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16, u32 } from "../../shared/bytes.ts";
import { layout } from "../../shared/comparetable.ts";
import type { Measure } from "../../shared/comparetable.ts";
import { MAIN, localPath } from "../../shared/localdata.ts";
import { GAIN_FRAMES, GainWatch, cartridge, compareView, offer } from "../compare.ts";
import type { YsCompare } from "../compare.ts";
import { openCompanion } from "../companion.ts";
import { pagePanels } from "../status.ts";

const FILES = {
  us: "Ys III - Wanderers from Ys (U) [!].gen",
  re: "Ys III (USA) [T-En by Plombo v1.1] [Retranslated].md",
};
type Copy = keyof typeof FILES;
const COPIES = Object.keys(FILES) as Copy[];
const roms = Object.fromEntries(
  COPIES.map((k) => {
    const path = resolve(MAIN, "genesis-roms", FILES[k]);
    return [k, existsSync(path) ? cartridgeImage(new Uint8Array(readFileSync(path))) : null];
  }),
) as Record<Copy, Uint8Array | null>;

function at(state: string): Genesis | null {
  const rom = roms[state.slice(0, 2) as Copy];
  const path = localPath(`states/ys-3/compare/${state}.state`);
  if (!rom || !existsSync(path)) return null;
  const m = new Genesis(rom.slice(), { battery: true });
  m.restore(decodeState(new Uint8Array(readFileSync(path))) as MachineState);
  return m;
}
const BUTTONS: Record<string, string> = { U: "Up", D: "Down", L: "Left", R: "Right", A: "A", B: "B", C: "C", S: "Start" };
/** "R2 B w60": two steps right, a tap of B, 60 frames of nothing. */
function play(m: Genesis, keys: string, each?: () => void): void {
  for (const key of keys.split(" ")) {
    const button = BUTTONS[key[0]!];
    const mask = button ? buttonMask(button as never) : 0;
    const n = Number(key.slice(1) || 1) * (button ? 24 : 1);
    for (let i = 0; i < n; i++) {
      m.setButtons(0, i % 24 < 5 ? mask : 0);
      m.runFrame();
      each?.();
    }
  }
}
const look = (m: Genesis) => compareView(m.ram, m.rom);
const view = (m: Genesis): YsCompare => {
  const v = look(m);
  assert.ok(v, "a comparison shows");
  return v;
};
const row = (v: YsCompare, label: string) => {
  const c = v.rows.find((r) => r.label === label)?.cells[0];
  return c ? [c.now, c.after, c.dir] : null;
};
const gold = (m: Genesis) => u16(m.ram, 0xe2aa);
const STRENGTH = 0xe29e;
const DEFENCE = 0xe2a0;
const poke = (m: Genesis, a: number, v: number) => {
  m.ram[a] = v >> 8;
  m.ram[a + 1] = v & 255;
};
/** The Equip page from play, its cursor on the first line. */
const EQUIP = "S w20 B w80 U5";

for (const k of COPIES) {
  test(`${k}: every piece of the weapon shop, in its list and at the question, at the price the shop then asks`, (t) => {
    const start = at(`${k}-counter`);
    if (!start) return t.skip("no saved position");
    const snap = start.snapshot();
    // [lists down, piece down, name, price, row, now, after]
    const wood = k === "us" ? "Wood Shield" : "Wooden Shield";
    const goods: [number, number, string, number, string, string, string][] = [
      [1, 1, "Short Sword", 400, "Strength", "10", "20"],
      [1, 2, "Broad Sword", 8000, "Strength", "10", "70"],
      [2, 1, "Leather Armor", 300, "Defence", "10", "20"],
      [2, 2, "Chain Mail", 1500, "Defence", "10", "40"],
      [2, 3, "Banded Armor", 12000, "Defence", "10", "80"],
      [3, 1, wood, 200, "Defence", "10", "15"],
      [3, 2, "Large Shield", 6000, "Defence", "10", "25"],
      [3, 3, "Banded Shield", 10000, "Defence", "10", "35"],
    ];
    for (const [list, piece, name, price, figure, now, after] of goods) {
      start.restore(snap);
      play(start, "w1");
      assert.equal(look(start), null, "nothing under the first list");
      play(start, `D${list} B w40`);
      assert.equal(look(start), null, "nothing on the first line, which buys nothing");
      play(start, `D${piece}`);
      const listed = view(start);
      assert.deepEqual([listed.kind, listed.title, listed.price], ["buy", name, `${price} gold`]);
      assert.deepEqual(row(listed, figure), [now, after, 1]);
      assert.equal(listed.short, price > 1000);
      assert.equal(listed.purse, price > 1000 ? `${price - 1000} gold short` : `${1000 - price} left`);
      play(start, "B w45");
      const asked = view(start);
      assert.deepEqual({ ...asked, place: null }, { ...listed, place: null });
      play(start, "D B w100");
      assert.equal(gold(start), price > 1000 ? 1000 : 1000 - price);
    }
  });

  test(`${k}: bought, put on and left: strength and defence are the game's own afterwards`, (t) => {
    const m = at(`${k}-bought`);
    if (!m) return t.skip("no saved position");
    play(m, EQUIP);
    assert.match(view(m).verdict, /^No sword on/);
    play(m, "R");
    let v = view(m);
    assert.deepEqual([v.kind, v.title, row(v, "Strength")], ["equip", "Short Sword", ["10", "20", 1]]);
    assert.match(v.verdict, /10 HP more/);
    play(m, "D R");
    v = view(m);
    assert.deepEqual([v.title, row(v, "Defence"), row(v, "Defence stops")], ["Leather Armor", ["10", "20", 1], ["5 HP", "10 HP", 1]]);
    play(m, "D R");
    v = view(m);
    assert.deepEqual(row(v, "Defence"), ["10", "25", 1]);
    assert.match(v.verdict, /up to 7 HP less/, "half of 25, rounded down, less half of 10");
    play(m, "S");
    play(m, "w90");
    assert.equal(look(m), null);
    assert.deepEqual([u16(m.ram, STRENGTH), u16(m.ram, DEFENCE)], [20, 25]);
  });

  test(`${k}: a square with nothing in it takes the sword off, and the panel says so first`, (t) => {
    const m = at(`${k}-dressed`);
    if (!m) return t.skip("no saved position");
    play(m, EQUIP);
    assert.equal(view(m).verdict, "Worn now");
    play(m, "R");
    const v = view(m);
    assert.equal(v.title, "Empty square");
    assert.deepEqual(row(v, "Strength"), ["20", "10", -1]);
    assert.match(v.verdict, /leave now and no sword is on/i);
    assert.equal(v.tone, -1);
    play(m, "S w90");
    assert.equal(u16(m.ram, STRENGTH), 10);
  });

  test(`${k}: the other shop: ring power, herb and the rest, what is bought does as forecast`, (t) => {
    const m = at(`${k}-harb`);
    if (!m) return t.skip("no saved position");
    const snap = m.snapshot();
    play(m, "w1");
    assert.equal(look(m), null);
    play(m, "D");
    let v = view(m);
    assert.deepEqual([v.title, v.price, v.purse, row(v, "Ring power")], ["Ring power", "100 gold", "0 left", ["0", "255", 1]]);
    assert.match(v.verdict, /no ring/i);
    play(m, "B w90");
    assert.equal(view(m).title, "Ring power");
    play(m, "D B w400");
    assert.deepEqual([u16(m.ram, 0xe29a), gold(m)], [255, 0]);
    m.restore(snap);
    play(m, "D2 B w45");
    assert.equal(look(m), null);
    play(m, "D");
    v = view(m);
    assert.deepEqual([v.title, v.price], ["Herb", "100 gold"]);
    play(m, "B w45 D B w100");
    assert.equal(m.ram[0xe2ca], 0x80);
    m.restore(snap);
    play(m, "D3 B w45 D");
    const names = [view(m)];
    play(m, "D");
    names.push(view(m));
    play(m, "D");
    names.push(view(m));
    assert.deepEqual(
      names.map((n) => [n.title, n.price, n.short]),
      k === "us"
        ? [
            ["Mirror", "500 gold", true],
            ["Amulet", "1000 gold", true],
            ["Necklace", "50000 gold", true],
          ]
        : [
            ["Illusion Mirror", "500 gold", true],
            ["Amulet", "1000 gold", true],
            ["Spirit Necklace", "50000 gold", true],
          ],
    );
  });
}

test("in the mine the panel counts blows and hits by the foes in the room", (t) => {
  const m = at("us-lev-before");
  if (!m) return t.skip("no saved position");
  play(m, EQUIP);
  play(m, "L");
  const v = view(m);
  // Foes of 12 HP and defence 8, 10 HP and defence 7: a strength of 20 fells the first in one blow,
  // bare hands (10) in six; the strongest strikes with 20, less half of 25.
  assert.deepEqual(row(v, "Blows to beat"), ["1", "6", -1]);
  play(m, "D L");
  assert.deepEqual(row(view(m), "A hit costs"), ["8 HP", "13 HP", -1]);
});

test("a level gained: the figures before and after are the game's, once, and go by themselves", (t) => {
  const m = at("us-lev-before");
  if (!m) return t.skip("no saved position");
  const watch = new GainWatch();
  let seen: YsCompare | null = null;
  let shown = 0;
  const before = [u16(m.ram, 0xe298), u16(m.ram, STRENGTH), u16(m.ram, DEFENCE)];
  // The blow that brings the level: swings on the spot.
  for (let i = 0; i < 1500 && !(seen && shown > GAIN_FRAMES + 60); i++) {
    m.setButtons(0, seen ? 0 : i % 8 < 4 ? buttonMask("B") : 0);
    m.runFrame();
    const v = watch.look(m.frame, m.ram, m.rom);
    if (v) seen ??= v;
    if (seen) shown++;
    if (seen && shown > GAIN_FRAMES + 10) assert.equal(v, null, "gone after its time");
  }
  assert.ok(seen, "a level came");
  assert.equal(seen.kind, "level");
  assert.equal(seen.title, "Level 2");
  assert.deepEqual(seen.heads, ["Before", "Now"], "Adol has the new figures already");
  assert.deepEqual(row(seen, "Most HP"), [String(before[0]), "40", 1]);
  assert.deepEqual(row(seen, "Strength"), [String(before[1]), "30", 1]);
  assert.deepEqual(row(seen, "Defence"), [String(before[2]), "35", 1]);
  assert.deepEqual([u16(m.ram, STRENGTH), u16(m.ram, DEFENCE)], [30, 35]);
  assert.match(seen.notes.join(" "), /700 experience to level 3/);
});

test("made up: a sword found in the mine is held against the one worn; an earlier save loaded is no find", (t) => {
  const m = at("us-lev-before");
  if (!m) return t.skip("no saved position");
  const watch = new GainWatch();
  assert.equal(watch.look(m.frame, m.ram, m.rom), null);
  m.ram[0xe2b7] = 0x80;
  let v = watch.look(m.frame + 6, m.ram, m.rom);
  assert.ok(v);
  assert.deepEqual([v.kind, v.title, row(v, "Strength")], ["found", "Long Sword", ["20", "40", 1]]);
  assert.match(v.verdict, /20 HP more/);
  // Put on: the choice is made.
  m.ram[0xe2b6] = 0x80;
  m.ram[0xe2b7] = 0xc0;
  assert.equal(watch.look(m.frame + 12, m.ram, m.rom), null);
  // Several things at once, or the clock run back, are a loaded position.
  m.ram[0xe2b8] = 0x80;
  m.ram[0xe2bd] = 0x80;
  assert.equal(watch.look(m.frame + 18, m.ram, m.rom), null);
  m.ram[0xe2b9] = 0x80;
  assert.equal(watch.look(m.frame - 500, m.ram, m.rom), null);
  m.ram[0xe2c5] = 0x80;
  v = watch.look(m.frame - 494, m.ram, m.rom);
  assert.equal(v?.title, "Power Ring");
});

test("made up: a weaker find says so, and a better piece carried is named at the counter", (t) => {
  const m = at("us-counter");
  if (!m) return t.skip("no saved position");
  m.ram[0xe2b9] = 0xc0; // Banded Slayer worn
  const worse = offer(m.ram, m.rom, 2, "buy", 8000)!;
  assert.deepEqual([worse.tone, row(worse, "Strength")], [-1, ["100", "70", -1]]);
  assert.match(worse.verdict, /30 HP less/);
  m.ram[0xe2b9] = 0x80; // carried, not worn
  const carried = offer(m.ram, m.rom, 2, "buy", 8000)!;
  assert.match(carried.verdict, /already carry the Banded Slayer/);
  assert.equal(carried.tone, -1);
  m.ram[0xe2b8] = 0x80;
  const owned = offer(m.ram, m.rom, 2, "buy", 8000)!;
  assert.match(owned.verdict, /^You have this already/);
  assert.equal(owned.short, false);
});

test("made up: what each ring does in play is what the panel says", (t) => {
  if (!at("us-lev-before")) return t.skip("no saved position");
  const rings = ["Power Ring", "Shield Ring", "Time Ring", "Heal Ring", "Protect Ring"];
  for (const [i, name] of rings.entries()) {
    const m = at("us-lev-before")!;
    m.ram[0xe2c5 + i] = 0x80;
    poke(m, 0xe29a, 60);
    poke(m, 0xe296, 10);
    play(m, EQUIP);
    play(m, "D3");
    assert.match(view(m).verdict, /^No ring on/);
    play(m, `R${i + 1}`);
    const v = view(m);
    assert.equal(v.title, name);
    if (i === 3) {
      assert.deepEqual(row(v, "HP"), ["10", "20", 1]);
      assert.deepEqual(row(v, "Ring power"), ["60", "50", 0]);
      play(m, "S");
      let top = 0;
      let power = 0;
      for (let f = 0; f < 120; f++) {
        m.setButtons(0, 0);
        m.runFrame();
        if (u16(m.ram, 0xe296) > top) [top, power] = [u16(m.ram, 0xe296), u16(m.ram, 0xe29a)];
      }
      assert.deepEqual([top, power <= 50 && power >= 48], [20, true]);
      continue;
    }
    const lasts = row(v, "Power lasts about")!;
    // 60 points: one every 32 turns of the game's clock, one every 8 with the Protect Ring. With many
    // foes about, the clock misses a frame here and there.
    assert.equal(lasts[1], i === 4 ? "0:08" : "0:32");
    play(m, "S");
    while (!(m.ram[0xe2e3]! & (1 << i))) play(m, "w1");
    const p0 = u16(m.ram, 0xe29a);
    for (let f = 0; f < 320; f++) {
      poke(m, 0xe296, 20);
      m.runFrame();
    }
    assert.ok(Math.abs(p0 - u16(m.ram, 0xe29a) - (i === 4 ? 38 : 10)) <= 2, `${name}: ${p0} to ${u16(m.ram, 0xe29a)}`);
  }
});

test("made up: one ring for another: what is given up is said, and one line tells the harm taken", (t) => {
  const m = at("us-lev-before");
  if (!m) return t.skip("no saved position");
  poke(m, 0xe29a, 100);
  m.ram[0xe2c5] = 0xc0;
  const protect = offer(m.ram, m.rom, 19, "found")!;
  assert.equal(protect.verdict, "Foes' blows take no HP, but your blows do half the harm of now");
  assert.equal(protect.tone, 0);
  assert.deepEqual(row(protect, "Harm of a blow"), ["twice", "once", -1]);
  m.ram[0xe2c5] = 0x80;
  m.ram[0xe2c6] = 0xc0;
  const better = offer(m.ram, m.rom, 19, "found")!;
  assert.deepEqual([better.verdict, better.tone], ["Foes' blows take no HP", 1]);
  assert.deepEqual(
    better.rows.filter((r) => r.label === "Harm you take").map((r) => r.cells[0]),
    [{ now: "half", after: "none", dir: 1 }],
  );
  assert.deepEqual(row(better, "A hit costs"), ["4 HP", "0 HP", 1]);
});

test("made up: with the Power or the Shield Ring on, the sentence gives the harm the ring leaves", (t) => {
  const m = at("us-counter");
  if (!m) return t.skip("no saved position");
  poke(m, 0xe29a, 100);
  m.ram[0xe2c5] = 0xc0;
  const sword = offer(m.ram, m.rom, 0, "found")!;
  assert.deepEqual(row(sword, "Blow at most"), ["20 HP", "40 HP", 1]);
  assert.equal(sword.verdict, "An ordinary blow takes up to 20 HP more, doubled by your ring");
  m.ram[0xe2c5] = 0x80;
  m.ram[0xe2c6] = 0xc0;
  // Off each hit 5, then 10: of what is saved the ring would have taken half, 3 at most.
  assert.equal(offer(m.ram, m.rom, 5, "found")!.verdict, "A foe's hit costs up to 3 HP less, halved by your ring");
  poke(m, 0xe29a, 0);
  assert.equal(offer(m.ram, m.rom, 5, "found")!.verdict, "A foe's hit costs up to 5 HP less", "no ring power, no ring");
});

test("made up: a rewind or a loaded position is no gain, and a tap puts a gain away", (t) => {
  const m = at("us-lev-before");
  if (!m) return t.skip("no saved position");
  const logic = openCompanion({ rom: m.rom, kept: {}, keep() {} });
  logic.observe(m.ram, m.frame);
  logic.event!({ kind: "jump", frame: 0, fields: {}, data: new Uint8Array(0) });
  m.ram[0xe2b7] = 0x80;
  assert.equal(logic.observe(m.ram, m.frame + 6).compare, undefined);
  m.ram[0xe2b8] = 0x80;
  const found = logic.observe(m.ram, m.frame + 12);
  assert.equal(found.compare?.title, "Broad Sword");
  assert.equal(pagePanels.temporary!(found)?.tabLabel?.(found), "Found");
  logic.act!({ seen: true });
  assert.equal(logic.observe(m.ram, m.frame + 18).compare, undefined);
});

test("made up: with no ring power a ring comes off as the page closes, and the panel says so", (t) => {
  const m = at("us-lev-before");
  if (!m) return t.skip("no saved position");
  m.ram[0xe2c5] = 0x80;
  poke(m, 0xe29a, 0);
  play(m, EQUIP);
  play(m, "D3 R");
  const v = view(m);
  assert.match(v.verdict, /No ring power/);
  assert.equal(v.tone, -1);
  play(m, "S w60");
  assert.equal(m.ram[0xe2c5], 0x80);
});

test("made up: doses and life savers do in play what the panel says", (t) => {
  if (!at("us-lev-before")) return t.skip("no saved position");
  const use = (item: number, set: (m: Genesis) => void) => {
    const m = at("us-lev-before")!;
    m.ram[0xe2ca + item] = 0xc0;
    m.ram.fill(3, 0xe2e4, 0xe2e7);
    set(m);
    const said = offer(m.ram, m.rom, 20 + item, "equip")!;
    m.setButtons(0, 1 << u16(m.ram, 0xe272));
    for (let f = 0; f < 5; f++) m.runFrame();
    return { m, said };
  };
  // Herb: all HP back, and it is gone.
  let { m, said } = use(0, (g) => poke(g, 0xe296, 5));
  assert.deepEqual(row(said, "HP"), ["5", "20", 1]);
  let most = 0;
  for (let f = 0; f < 60; f++) {
    play(m, "w1");
    most = Math.max(most, u16(m.ram, 0xe296));
  }
  assert.deepEqual([most, m.ram[0xe2ca]], [20, 0]);
  // Serum: 32 a dose, three doses.
  ({ m, said } = use(1, (g) => poke(g, 0xe29a, 50)));
  assert.deepEqual(row(said, "Ring power"), ["50", "82", 1]);
  play(m, "w90");
  assert.deepEqual([u16(m.ram, 0xe29a), m.ram[0xe2e4]], [82, 2]);
  // Mirror: ten seconds.
  ({ m, said } = use(2, () => {}));
  assert.equal(row(said, "Foes stand still")![1], "10 s");
  const left = u16(m.ram, 0xe2f6);
  assert.ok(left > 590 && left <= 600);
  // Amulet: it stops at the foe whose defeat brings a level.
  assert.match(offer(m.ram, m.rom, 23, "buy", 1000)!.notes.join(" "), /stops early if a foe brings you a level/);
  // Necklace: one more life.
  m = at("us-lev-before")!;
  m.ram[0xe2d9] = 0x80;
  assert.match(offer(m.ram, m.rom, 35, "buy", 50000)!.verdict, /./);
  poke(m, 0xe296, 0);
  play(m, "B w100 B w100 B w100 B w60");
  assert.equal(m.ram[0xe2d9], 0);
  assert.ok(u16(m.ram, 0xe296) > 0);
});

test("random presses: a purchase shows only while the shop asks about it, never a stale one", (t) => {
  const m = at("us-counter");
  if (!m) return t.skip("no saved position");
  const logic = openCompanion({ rom: m.rom, kept: {}, keep() {} });
  let seed = 7;
  let shown = 0;
  for (let n = 0; n < 260; n++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    play(m, "DDBBBUUARLS"[(seed >> 8) % 11]!, () => {
      if (m.frame % 6) return;
      const v = logic.observe(m.ram, m.frame);
      if (!v.compare) return;
      shown++;
      const talk = u32(m.ram, 0xffdc);
      assert.ok(v.compare.kind === "buy" ? talk === 0x110e : talk === 0x1122, `${v.compare.kind} at ${talk.toString(16)}`);
    });
  }
  assert.ok(shown > 50, `${shown} looks with an offer`);
});

/** The figures in a sentence are the difference of the table's: a reader who does the sum gets the same. */
test("made up: every piece against every piece: table, sentence and arrows agree", (t) => {
  const m = at("us-counter");
  if (!m) return t.skip("no saved position");
  const n = (s: string) => Number(s.replace(/[^\d]/g, ""));
  for (let line = 0; line < 3; line++)
    for (let worn = -1; worn < 5; worn++)
      for (let piece = 0; piece < 5; piece++) {
        if (piece === worn) continue;
        m.ram.fill(0, 0xe2b6, 0xe2c5);
        if (worn >= 0) m.ram[0xe2b6 + line * 5 + worn] = 0xc0;
        const v: YsCompare = offer(m.ram, m.rom, line * 5 + piece, "found")!;
        const [now, after, dir]: (string | number)[] = row(v, line ? "Defence stops" : "Strength")!;
        const by: number = n(String(after)) - n(String(now));
        assert.equal(dir, Math.sign(by));
        assert.ok(v.verdict.includes(`${Math.abs(by)} HP ${by > 0 === !line ? "more" : "less"}`), `${v.verdict}: ${now} ${after}`);
        assert.equal(v.tone, Math.sign(by));
      }
});

/** A foe's record as the cartridge keeps it ($E96E reads the same), put in a slot by hand. */
function spawn(m: Genesis, slot: number, record: number, change: (a: number) => void = () => {}): number {
  const a = 0xe300 + 94 * slot;
  m.ram.fill(0, a, a + 94);
  const word = (at: number, from: number) => poke(m, a + at, u16(m.rom, record + from));
  word(0, 0);
  word(2, 2);
  word(4, 4);
  word(0x1e, 14);
  word(0x20, 14);
  word(0x22, 18);
  word(0x24, 20);
  word(0x26, 22);
  change(a);
  return a;
}
const GUARDIANS = "Four of the guardians hit just as hard whatever you wear to meet them.";

test("made up: four guardians take their attack from the defence they are met with, and the panel says so", (t) => {
  const m = at("us-lev-before");
  if (!m) return t.skip("no saved position");
  const snap = m.snapshot();
  // The cartridge's own routines, each called once as its guardian appears: type, routine, record.
  const met = [
    [29, 0x10e72, 0x20586],
    [68, 0x12334, 0x1e0b2],
    [99, 0x140a8, 0x22972],
    [101, 0x14690, 0x2299a],
  ] as const;
  for (const [type, routine, record] of met) {
    assert.equal(u16(m.rom, record + 4), type);
    const costs: number[] = [30, 80, 150].map((defence): number => {
      m.restore(snap);
      const a = spawn(m, 0, record);
      poke(m, DEFENCE, defence);
      m.cpu.r[8] = 0xff0000 + a;
      m.cpu.r[15] = 0xfffe00;
      m.ram.set([0, 0, 0x0e, 0x6a], 0xfe00);
      m.cpu.pc = routine;
      for (let n = 0; n < 60 && m.cpu.pc !== 0xe6a; n++) m.cpu.step();
      return u16(m.ram, a + 0x24) - (defence >> 1);
    });
    assert.deepEqual(costs, [costs[0], costs[0], costs[0]], `type ${type}`);
  }
  m.restore(snap);
  for (const kind of ["buy", "found"] as const)
    for (const thing of [6, 11]) assert.ok(offer(m.ram, m.rom, thing, kind, 100)!.notes.includes(GUARDIANS), `${kind} ${thing}`);
  assert.ok(!offer(m.ram, m.rom, 2, "buy", 100)!.notes.includes(GUARDIANS), "a sword is another matter");
  assert.ok(row(offer(m.ram, m.rom, 6, "found")!, "A hit costs"));
  for (const [, , record] of met) {
    m.restore(snap);
    spawn(m, 0, record);
    assert.equal(row(offer(m.ram, m.rom, 6, "found")!, "A hit costs"), null, "no figure beside a guardian the note is about");
  }
});

test("made up: a foe's thrown shot counts whether or not one is in the air", (t) => {
  const m = at("us-lev-before");
  if (!m) return t.skip("no saved position");
  poke(m, 0xe294, 11);
  poke(m, DEFENCE, 255);
  m.ram.fill(0, 0xe300, 0xe300 + 16 * 94);
  m.ram[0xe2be] = 0xc0;
  m.ram[0xe2c3] = 0xc0;
  const figures = () => {
    const armor = offer(m.ram, m.rom, 7, "found")!;
    m.ram[0xe2c5] = 0x80;
    poke(m, 0xe29a, 100);
    const ring = offer(m.ram, m.rom, 16, "found")!;
    return [row(armor, "A hit costs"), row(ring, "A hit costs"), row(offer(m.ram, m.rom, 4, "found")!, "Blows to beat")];
  };
  // The last castle's foes by the cartridge's records: 134, 135 and 139, whose shot strikes with 165.
  const foes = 0x24b22 + 10;
  for (let i = 0; i < 9; i++) spawn(m, i, foes + 30 * i);
  assert.equal(u16(m.ram, 0xe300 + 6 * 94 + 4), 139);
  const still = figures();
  spawn(m, 12, 0x24eca, (a) => poke(m, a + 0x24, 0xa5));
  assert.deepEqual(figures(), still, "a shot in the air changes nothing");
  // 165 less half of 120 + 95 + 25; the shield ring halves it.
  assert.equal(still[1]![0], `${165 - (255 >> 1)} HP`);
  // The caster of type 97: its shot costs 2 HP whatever the defence.
  m.ram.fill(0, 0xe300, 0xe300 + 16 * 94);
  spawn(m, 0, 0x22814 + 10 + 30);
  assert.equal(u16(m.ram, 0xe300 + 4), 97);
  const alone = figures();
  spawn(m, 1, 0x229f4, (a) => poke(m, a + 0x24, (255 >> 1) + 2));
  assert.deepEqual(figures(), alone);
  assert.equal(alone[1]![0], "2 HP");
});

/** Letters as wide as the widest of the game's: a capital, a figure; small letters a dot narrower. */
export const wide: Measure = (text, px) => [...text].reduce((w, c) => w + ((c === " " ? 4 : /[a-z.,:']/.test(c) ? 7.4 : 9) * px) / 10, 0);

test("made up: every panel on the Duo's lower screen: nothing cut, no note lost, no letter under Size 3", (t) => {
  for (const k of COPIES) {
    const rom = roms[k];
    if (!rom) return t.skip("no cartridge");
    assert.ok(cartridge(rom));
    for (const v of everyView(rom)) {
      const got = layout(v, 1280 - 80, 960 - 170, { small: 3, body: 4, head: 5 }, wide);
      assert.equal(got.notes, v.notes.length, `${k} ${v.kind} ${v.title}`);
      assert.ok(got.scales.small >= 3);
    }
  }
});

test("made up: every panel in a column beside the game, 1920, 1366 and 1280 wide, and with larger letters: whole, and readable", (t) => {
  if (!roms.us) return t.skip("no cartridge");
  const asked = { small: 2, body: 3, head: 3 };
  for (const [width, height, scales] of [
    [472, 950, asked],
    [334, 640, asked],
    [310, 620, asked],
    [472, 950, { small: 3, body: 4, head: 5 }],
  ] as [number, number, typeof asked][])
    for (const v of everyView(roms.us) as YsCompare[]) {
      const got = layout(v, width, height, scales, wide);
      const where: string = `${v.title}, ${v.kind}, ${width} wide, Size ${got.scales.small}`;
      assert.ok(got.scales.small >= scales.small, where);
      assert.ok(got.notes >= Math.min(1, v.notes.length), `${where}: ${got.notes} of ${v.notes.length} notes`);
      for (const o of got.ops) {
        if (o.op !== "text") continue;
        assert.ok(o.x >= 0 && o.x + wide(o.text, o.px) <= width + 1, `${where}: "${o.text}" is cut`);
        assert.ok(o.y + o.px <= height, `${where}: "${o.text}" is under the edge`);
      }
    }
});

/** Every offer with little on and with much on, rich and poor, HP and ring power low. */
function everyView(rom: Uint8Array): YsCompare[] {
  const out: YsCompare[] = [];
  for (const rich of [false, true]) {
    const ram = new Uint8Array(0x10000);
    const set = (a: number, v: number) => {
      ram[a] = v >> 8;
      ram[a + 1] = v & 255;
    };
    set(0xe294, rich ? 10 : 0);
    set(0xe298, rich ? 220 : 20);
    set(0xe296, 7);
    set(0xe29a, rich ? 200 : 0);
    set(0xe2aa, rich ? 65535 : 40);
    set(0xe29e, 200);
    set(0xe2a0, 235);
    if (rich) {
      ram[0xe2b9] = 0xc0;
      ram[0xe2be] = 0xc0;
      ram[0xe2c3] = 0xc0;
      ram[0xe2c5] = 0xc0;
      ram[0xe2e3] = 1;
    }
    for (let foe = 0; foe < 3; foe++) {
      const a = 0xe300 + foe * 94;
      ram[a] = 0x80;
      set(a + 0x1e, 150);
      set(a + 0x20, 150);
      set(a + 0x22, 105);
      set(a + 0x24, 95);
      set(a + 0x26, 70);
    }
    for (let item = 0; item < 25; item++)
      for (const how of ["buy", "found", "equip"] as const) out.push(offer(ram, rom, item, how, 50000)!);
    out.push(offer(ram, rom, 35, "buy", 50000)!);
  }
  assert.ok(out.every(Boolean));
  return out;
}

test("another cartridge, a blank memory or the title gives nothing", () => {
  assert.equal(compareView(new Uint8Array(0x10000), new Uint8Array(0x100000)), null);
  assert.equal(cartridge(new Uint8Array(0x200)), null);
  if (roms.us) assert.equal(compareView(new Uint8Array(0x10000), roms.us), null);
});

test("the comparison is a panel of the moment: there with an offer, gone without", (t) => {
  const m = at("us-counter");
  if (!m) return t.skip("no saved position");
  const logic = openCompanion({ rom: m.rom, kept: {}, keep() {} });
  play(m, "w1");
  assert.equal(pagePanels.temporary!(logic.observe(m.ram, m.frame)), null);
  play(m, "D B w40 D");
  const views = logic.observe(m.ram, m.frame);
  assert.equal(pagePanels.temporary!(views)?.id, "compare");
  assert.equal(pagePanels.temporary!(views)?.tabLabel?.(views), "Shop");
  // The shop types its question for most of a second: the offer stays; a rewind takes it away.
  play(m, "B");
  assert.ok(logic.observe(m.ram, m.frame).compare);
  logic.event!({ kind: "jump", frame: 0, fields: {}, data: new Uint8Array(0) });
  const street = at("us-bought")!;
  assert.equal(logic.observe(street.ram, street.frame).compare, undefined);
});

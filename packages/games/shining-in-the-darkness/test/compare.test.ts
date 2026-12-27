// The comparison panel: each forecast is held against what the game itself then writes, reached by
// button presses from saved positions (skipped where there are none). Cases built by hand (a party of
// three, a bag filled in memory) are named "made up": they test the code, not play.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16, u32 } from "../../shared/bytes.ts";
import { inCapitals, layout, wrap } from "../../shared/comparetable.ts";
import type { Measure } from "../../shared/comparetable.ts";
import { localPath } from "../../shared/localdata.ts";
import { FREE_FRAMES, GainWatch, cartridgeTables, compareView, count, itemOf, offer } from "../compare.ts";
import type { SitdCompare } from "../compare.ts";
import { compareHelper } from "../companion/helper.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { openCompanion } from "../companion.ts";

const found = findGames().find((g) => g.known.game.id === "shining-in-the-darkness");
const rom = found && existsSync(found.path) ? cartridgeImage(new Uint8Array(readFileSync(found.path))) : null;
const NO_ROM = rom ? false : "no cartridge";

function at(state: string): Genesis | null {
  const path = localPath(`states/shining-in-the-darkness/${state}.state`);
  if (!rom || !existsSync(path)) return null;
  const m = new Genesis(rom.slice(), { battery: true });
  m.restore(decodeState(new Uint8Array(readFileSync(path))) as MachineState);
  return m;
}
const BUTTONS: Record<string, string> = { U: "Up", D: "Down", L: "Left", R: "Right", A: "A", B: "B", C: "C" };
/** "R2 C w60": two steps right, a tap of C, 60 frames of nothing. */
function play(m: Genesis, keys: string, each?: () => void): void {
  for (const key of keys.split(" ")) {
    const button = BUTTONS[key[0]!];
    const mask = button ? buttonMask(button as never) : 0;
    const n = Number(key.slice(1) || 1) * (button ? 40 : 1);
    for (let i = 0; i < n; i++) {
      m.setButtons(0, i % 40 < 14 ? mask : 0);
      m.runFrame();
      if (each && m.frame % 10 === 0) each();
    }
  }
}
const view = (m: Genesis): SitdCompare => {
  const v = compareView(m.ram, m.rom);
  assert.ok(v, "a comparison shows");
  return v;
};
const cells = (v: SitdCompare, label: string) => {
  const c = v.rows.find((r) => r.label === label)?.cells[0];
  return c ? [c.now, c.after, c.dir] : null;
};
/** The two figures the game keeps for the hero with everything worn: weapon and armour factor. */
const factors = (m: Genesis) => [u16(m.ram, 0x1506), u16(m.ram, 0x150c)];

test("weapon shop: the piece under the cursor, its price, and the sword then bought and put on is as forecast", (t) => {
  const m = at("weapon-shop-list");
  if (!m) return t.skip("no cartridge or saved position");
  assert.deepEqual([view(m).title, view(m).verdict, view(m).tone], ["BRONZE KNIFE", "The same as the one worn", 0]);
  play(m, "R2");
  const v = view(m);
  assert.deepEqual([v.kind, v.title, v.sub, v.price, v.purse, v.short], ["buy", "SHORT SWORD", "Weapon", "200 gold", "0 left", false]);
  assert.deepEqual(v.heads, ["BRONZE KNIFE", "SHORT SWORD"]);
  assert.deepEqual(cells(v, "Wpn factor"), ["23", "28", 1]);
  assert.deepEqual(cells(v, "Damage"), ["11", "14", 1]);
  assert.equal(cells(v, "Amr factor"), null, "a sword leaves the armour as it is");
  assert.equal(v.verdict, "3 more damage a blow");
  assert.ok(v.notes.includes("BRONZE KNIFE comes off: a shop pays 75 for it"), v.notes.join("|"));
  play(m, "C w140");
  assert.deepEqual([view(m).title, view(m).price], ["SHORT SWORD", "200 gold"], "at Yes or No too");
  play(m, "C w160");
  assert.equal(u32(m.ram, 0x16a4), 0, "bought");
  assert.deepEqual([view(m).kind, view(m).rows.length], ["idle", 0], "nothing on offer once it is bought");
});

test("too dear: what is short, and when the piece worn would pay for it", (t) => {
  const m = at("weapon-shop-list");
  if (!m) return t.skip("no cartridge or saved position");
  play(m, "R3");
  assert.deepEqual([view(m).title, view(m).purse, view(m).short], ["BRONZE SABER", "100 short", true]);
  assert.equal(view(m).verdict, "5 more damage a blow");
  assert.ok(!view(m).notes.some((n) => n.startsWith("Sold first")), "75 does not cover 100");
  const ram = m.ram.slice();
  ram[0x16a7] = 225;
  const made = compareView(ram, m.rom)!;
  assert.equal(made.purse, "75 short", "made up: 225 gold");
  assert.ok(made.notes.some((n) => n.startsWith("Sold first")));
});

test("selling: the price at the counter and what is lost", (t) => {
  const m = at("weapon-shop-ring");
  if (!m) return t.skip("no cartridge or saved position");
  play(m, "L w40 R w40 C w200");
  assert.equal(view(m).kind, "idle", "whose?");
  play(m, "C w100 R w30");
  const v = view(m);
  assert.deepEqual([v.kind, v.title, v.price, v.purse], ["sell", "WOVEN ROBE", "+150 gold", "350 then"]);
  assert.deepEqual(cells(v, "Amr factor"), ["12", "4", -1]);
  assert.equal(v.verdict, "Blocks 4 less a blow");
  play(m, "C w140");
  assert.deepEqual([view(m).kind, view(m).title], ["sell", "WOVEN ROBE"], "at Yes or No");
  play(m, "C w160 C w100");
  assert.equal(u32(m.ram, 0x16a4), 350);
  assert.deepEqual(factors(m), [23, 4]);
  assert.equal(view(m).kind, "idle");
});

test("Equip page: the figures are the page's own, step by step, and the panel goes with the page", (t) => {
  const m = at("equip-page");
  if (!m) return t.skip("no cartridge or saved position");
  assert.equal(view(m).verdict, "Worn now");
  play(m, "D w30");
  const v = view(m);
  assert.deepEqual([v.kind, v.title, v.price, cells(v, "Wpn factor")], ["equip", "SHORT SWORD", "HIRO", ["23", "28", 1]]);
  play(m, "L w30");
  assert.deepEqual([view(m).title, view(m).verdict], ["Nothing", "2 less damage a blow"]);
  assert.deepEqual(cells(view(m), "Wpn factor"), ["23", "18", -1]);
  play(m, "R w30");
  assert.equal(view(m).title, "SHORT SWORD", "back in the bag");
  play(m, "C w80");
  assert.deepEqual(factors(m), [28, 12]);
  assert.equal(view(m).title, "WOVEN ROBE", "the next step");
  play(m, "C w80");
  assert.equal(view(m).verdict, "No shield to put on");
  play(m, "C w80");
  assert.equal(view(m).verdict, "No helm to put on");
  play(m, "C w200");
  assert.equal(compareView(m.ram, m.rom), null, "gone with the page");
});

test("a chest: the piece found is compared until the party moves on, and never after a jump in time", (t) => {
  const m = at("chest-knife-closed");
  if (!m) return t.skip("no cartridge or saved position");
  const watch = new GainWatch();
  let last: SitdCompare | null = null;
  const look = () => {
    last = watch.look(m.frame, m.ram, m.rom);
  };
  look();
  assert.equal(last, null);
  play(m, "C w60 C w60", look);
  const v = last as SitdCompare | null;
  assert.ok(v);
  assert.deepEqual([v.kind, v.title, v.verdict, v.tone], ["found", "BRONZE KNIFE", "3 less damage a blow", -1]);
  const kept = m.snapshot();
  play(m, "C w60", look);
  play(m, "R w60", look);
  assert.equal(last, null, "a turn: the map is back");
  m.restore(kept);
  watch.clear();
  look();
  assert.equal(last, null, "the knife was there before");
});

test("a level gained: before and after as the status page has them, then gone", (t) => {
  const m = at("level-2-next");
  if (!m) return t.skip("no cartridge or saved position");
  const watch = new GainWatch();
  let last: SitdCompare | null = null;
  const look = () => {
    last = watch.look(m.frame, m.ram, m.rom);
  };
  look();
  play(m, "C w60", look);
  const v = last as SitdCompare | null;
  assert.ok(v);
  assert.deepEqual([v.kind, v.title, v.sub], ["level", "HIRO", "Level 1 to 2"]);
  assert.deepEqual(
    v.rows.map((r) => [r.label, r.cells[0]!.now, r.cells[0]!.after]),
    [
      ["Hit points", "24", "33"],
      ["Attack", "18", "22"],
      ["Defense", "4", "5"],
      ["Speed", "8", "11"],
      ["Luck", "6", "8"],
      ["IQ", "8", "11"],
    ],
  );
  for (let i = 0; i < 40 && u32(m.ram, 0xffe4) !== 0x2efc; i++) play(m, "C w20", look);
  assert.deepEqual(v.notes, ["As on the Status page"]);
  assert.ok(last, "still there when the party stands in the labyrinth again");
  play(m, `w${FREE_FRAMES + 60}`, look);
  assert.equal(last, null);
});

/** Runs the cartridge's own recount of one member's figures ($17E6), called by hand. */
function cartridgeCount(m: Genesis, slot: number): number[] {
  const s = m.snapshot();
  const spin =
    0x200 + Array.from({ length: 0x20000 }, (_, i) => i).find((i) => i % 2 === 0 && rom![0x200 + i] === 0x60 && rom![0x201 + i] === 0xfe)!;
  s.cpu.r[0] = slot;
  s.cpu.r[15] = 0xffff8000;
  s.cpu.pc = 0x17e6;
  m.restore(s);
  for (const [i, b] of [0, spin >> 16, (spin >> 8) & 255, spin & 255].entries()) m.ram[0x8000 + i] = b;
  for (let i = 0; i < 3; i++) m.runFrame();
  const at = (a: number) => u16(m.ram, a + slot * 2);
  return [
    at(0x1506),
    at(0x150c),
    at(0x1512),
    at(0x1518),
    at(0x151e),
    at(0x1524),
    ...m.ram.subarray(0x152a + slot * 12, 0x152a + slot * 12 + 12),
  ];
}

test("made up (bags filled by hand): the figures are what the cartridge's own recount gives, every piece on every member", (t) => {
  const m = at("equip-page");
  if (!m) return t.skip("no cartridge or saved position");
  m.ram[0x1600] = 3; // Milo and Pyra beside the hero: a member who has not joined is not counted
  const start = m.snapshot();
  let checked = 0;
  for (let slot = 0; slot < 3; slot++)
    for (let id = 0; id < 0x7f; id++) {
      m.restore(start);
      // The piece worn, beside a cursed blade, a bronze armour and a ring that works from the bag.
      const bag = [0x80 | id, id % 3 ? 0x88 : 0xff, id % 2 ? 0xbe : 0x3e, id % 5 ? 0x67 : 0xff, 0xff, 0xff, 0xff, 0xff];
      bag.forEach((b, i) => {
        m.ram[0x16ea + slot * 16 + i * 2] = 0;
        m.ram[0x16ea + slot * 16 + i * 2 + 1] = b;
      });
      const c = count(m.ram, m.rom, slot, bag);
      const mine = [c.attack, c.defense, c.speed, c.luck, c.critical, c.blows, ...c.harm];
      assert.deepEqual(mine, cartridgeCount(m, slot), `${itemOf(m.rom, id)!.name} on member ${slot}`);
      checked++;
    }
  assert.equal(checked, 381);
});

/** The made-up party: Milo and Pyra beside the hero at the counter. */
function three(m: Genesis): void {
  m.ram[0x1600] = 3;
}

test("made up (a party of three): the members' table, who gains most, and who cannot use it", (t) => {
  const m = at("weapon-shop-list");
  if (!m) return t.skip("no cartridge or saved position");
  three(m);
  play(m, "R1");
  const club = view(m);
  assert.equal(club.title, "WOODEN CLUB");
  assert.deepEqual([club.layout, club.rows.map((r) => r.label)], ["many", ["HIRO", "MILO"]]);
  assert.deepEqual(club.heads, ["Wpn factor", "Damage"]);
  assert.ok(club.notes.includes("Not for PYRA"));
  // A piece one member can use gets that member's own table.
  const axe = offer(m.ram, m.rom, 0x10, "buy");
  assert.deepEqual([axe.layout, axe.sub], ["one", "Weapon for MILO"]);
  assert.ok(axe.notes.includes("Not for HIRO and PYRA"));
});

test("made up: two blows, a whole group, halved attack and a curse are said as they are", { skip: NO_ROM }, () => {
  const m = at("weapon-shop-list");
  if (!m) return;
  three(m);
  const wear = (slot: number, ...ids: number[]) => {
    for (let i = 0; i < 8; i++) m.ram[0x16ea + slot * 16 + i * 2 + 1] = ids[i] === undefined ? 0xff : 0x80 | ids[i]!;
  };
  // Milo's attack is 13: a morningstar gives 31, a flail 25 but strikes twice.
  wear(1, 0x17);
  const flail = offer(m.ram, m.rom, 0x16, "buy");
  // Armour is taken off each blow: at 18 defence the two do the same, above it the flail does less.
  assert.deepEqual(cells(flail, "Damage"), ["15", "2 x 12", 0]);
  assert.deepEqual([flail.verdict, flail.tone], ["2 blows of 12, not 1 of 15", 0]);
  assert.ok(flail.notes.includes("Armor is taken off each blow: weaker against strong foes"), flail.notes.join("|"));
  // With nothing in hand each of its blows is the harder one too: plainly better.
  wear(1);
  const first = offer(m.ram, m.rom, 0x16, "buy");
  assert.deepEqual([cells(first, "Damage")![2], first.tone], [1, 1], first.verdict);
  // Pyra's whip reaches a whole group.
  wear(2, 0x15);
  const whip = offer(m.ram, m.rom, 0x25, "buy");
  assert.deepEqual(cells(whip, "Hits"), ["One foe", "A group", 1]);
  assert.equal(whip.verdict, "Hits the whole group, 3 less damage a blow");
  // The dark shield blocks a lot and halves the attack.
  m.ram[0x1600] = 0;
  const dark = offer(m.ram, m.rom, 0x48, "buy");
  assert.equal(dark.tone, 0);
  assert.equal(dark.verdict, "Blocks 30 more a blow, but 5 less damage a blow, and cursed");
  assert.ok(dark.notes[0]!.startsWith("Cursed:"), dark.notes.join("|"));
  const blade = offer(m.ram, m.rom, 0x08, "buy");
  assert.deepEqual([blade.verdict, blade.tone], ["78 more damage a blow, but cursed", 0]);
  m.ram[0x1600] = 3;
  const all = offer(m.ram, m.rom, 0x48, "buy");
  assert.deepEqual(all.heads, ["Amr factor", "Blocks", "Damage"]);
  assert.equal(all.verdict, "Everyone: blocks 30 more a blow, but less damage a blow, and cursed");
  m.ram[0x1600] = 0;
  // A cursed blade in hand never makes way.
  wear(0, 0x08);
  const stuck = offer(m.ram, m.rom, 0x09, "buy");
  assert.deepEqual([stuck.rows.length, stuck.tone], [0, -1]);
  assert.equal(stuck.verdict, "The DARKBLADE worn is cursed and stays on");
});

test("made up: rare goods, resistances, goods that work from the bag, and a full bag", { skip: NO_ROM }, () => {
  const m = at("weapon-shop-list");
  if (!m) return;
  // The shop keeps what it was sold that no list holds: a count of up to 15 a piece.
  m.ram[0x1664 + (0x41 >> 1)] = 0x02;
  const rare = offer(m.ram, m.rom, 0x41, "deal");
  assert.equal(rare.sub, "Armor, a rare piece");
  assert.ok(rare.notes.includes("Only 2 of these here"), rare.notes.join("|"));
  assert.deepEqual(cells(rare, "Luck"), ["6", "7", 1]);
  assert.deepEqual(cells(offer(m.ram, m.rom, 0x30, "buy"), "Blaze damage"), ["100%", "66%", 1]);
  const ring = offer(m.ram, m.rom, 0x67, "buy");
  assert.deepEqual(
    [cells(ring, "Amr factor"), cells(ring, "Spell damage")],
    [
      ["12", "15", 1],
      ["100%", "80%", 1],
    ],
  );
  assert.ok(ring.notes.some((n) => n.startsWith("Works unworn")));
  const herb = offer(m.ram, m.rom, 0x5b, "buy");
  assert.deepEqual([herb.rows.length, herb.verdict], [0, "You hold none"]);
  for (let i = 0; i < 8; i++) m.ram[0x16eb + i * 2] = i ? 0x5b : 0x80;
  assert.equal(offer(m.ram, m.rom, 0x5b, "buy").verdict, "You hold 7");
  assert.ok(offer(m.ram, m.rom, 0x01, "buy").notes.includes("The bag is full: 8 of 8"));
});

test("the table and the sentence agree for a reader who does the sum, for every piece and party", { skip: NO_ROM }, () => {
  const m = at("weapon-shop-list");
  if (!m) return;
  for (const flags of [0, 1, 2, 3]) {
    m.ram[0x1600] = flags;
    for (let id = 0; id < 0x7f; id++) {
      const v = offer(m.ram, m.rom, id, "buy");
      const sum = (label: string, words: RegExp) => {
        const said = v.verdict.match(words);
        const c = cells(v, label);
        if (v.layout !== "one" || !said || !c || /x/.test(`${c[0]}${c[1]}`)) return;
        assert.equal(Number(said[1]) * (said[2] === "more" ? 1 : -1), Number(c[1]) - Number(c[0]), `${v.title}: ${v.verdict}`);
      };
      sum("Damage", /(\d+) (more|less) damage/);
      sum("Blocks", /locks (\d+) (more|less)/);
      const [price, purse] = [Number(v.price.split(" ")[0]), Number(v.purse.split(" ")[0])];
      assert.equal(v.short ? price - purse : price + purse, 200, v.title);
    }
  }
});

// The window font as read from the running game: most letters take eight dots, a dot is a tenth of the em.
const dots: Record<string, number> = {
  " ": 4,
  "1": 8,
  I: 5,
  J: 7,
  T: 7,
  U: 7,
  V: 7,
  Z: 7,
  A: 9,
  K: 9,
  "/": 9,
  "'": 3,
  ",": 3,
  "!": 4,
  ":": 3,
};
const measure: Measure = (text, px) => ([...text].reduce((n, c) => n + (dots[c] ?? 8), 0) * px) / 10;

test("made up: every piece for one, two and three members fits the Duo's lower screen with nothing cut", { skip: NO_ROM }, () => {
  const m = at("weapon-shop-list");
  if (!m) return;
  const scales = { small: 3, body: 4, head: 5 };
  for (const flags of [0, 1, 3]) {
    m.ram[0x1600] = flags;
    for (const kind of ["buy", "deal", "found"] as const)
      for (let id = 0; id < 0x7f; id++) {
        const v = offer(m.ram, m.rom, id, kind);
        assert.ok(!/[.;]/.test(JSON.stringify([v.verdict, v.notes, v.rows])), "a mark the game's font lacks");
        const got = layout(inCapitals(v), 1200, 800, scales, measure);
        assert.equal(got.notes, v.notes.length, `${v.title}: a note went missing`);
        assert.ok(got.scales.small === 3 && got.scales.body === 4, `${v.title}: letters under their Size`);
        for (const o of got.ops)
          if (o.op === "text") {
            assert.ok(o.x >= 0 && o.x + measure(o.text, o.px) <= 1200.5, `${v.title}: "${o.text}" is cut`);
            assert.ok(o.y + o.px <= 800, `${v.title}: "${o.text}" is under the edge`);
          }
      }
  }
});

/** Everything the panel can say at a counter for one, two and three members, made up. */
function everyOffer(m: Genesis): SitdCompare[] {
  return [0, 1, 3].flatMap((flags) => {
    m.ram[0x1600] = flags;
    return (["buy", "deal", "order", "found"] as const).flatMap((kind) =>
      Array.from({ length: 0x7f }, (_, id) => offer(m.ram, m.rom, id, kind, kind === "order" ? 0 : undefined)),
    );
  });
}

test("made up: beside the game on a PC and a Deck every piece keeps its notes in letters that read", { skip: NO_ROM }, () => {
  const m = at("weapon-shop-list");
  if (!m) return;
  const views = everyOffer(m);
  const asked = { small: 2, body: 3, head: 3 };
  // The room inside the column beside the game: 1920 x 1080, a screen 1366 wide, the Deck's 1280; then larger letters.
  // At 1920 every note is there; in the others only a full column drops one, from the last, and never what a curse does.
  for (const [width, height, scales, least] of [
    [472, 950, asked, 2],
    [334, 640, asked, 2],
    [310, 620, asked, 2],
    [472, 950, { small: 3, body: 4, head: 5 }, 3],
  ] as const)
    for (const v of views) {
      const got = layout(inCapitals(v), width, height, scales, measure);
      const where = `${v.title}, ${v.kind}, ${v.rows.length} rows, ${width} wide`;
      // The one piece that changes three figures of three members: nine lines, too many for a narrow column or larger letters.
      const crowded = (width < 472 || scales !== asked) && v.rows.length * v.heads.length === 9;
      if (got.notes < v.notes.length) {
        const next = wrap(v.notes[got.notes]!.toUpperCase(), got.scales.small * 10, width - got.scales.body * 10, measure).length;
        const foot = Math.max(...got.ops.map((o) => (o.op === "text" ? o.y + o.px : 0)));
        assert.ok(width < 472 || scales !== asked, `${where}: a note went missing`);
        assert.ok(foot + next * got.scales.small * 11.5 > height - 10, `${where}: a note went missing with room for it`);
        assert.ok(got.notes >= 1 || crowded, `${where}: no notes`);
      }
      assert.ok(crowded || (got.scales.small >= least && got.scales.body >= least), `${where}: Size ${got.scales.small}`);
      const texts = got.ops.filter((o) => o.op === "text");
      for (const [i, o] of texts.entries()) {
        assert.ok(o.x >= 0 && o.x + measure(o.text, o.px) <= width + 1, `${where}: "${o.text}" is cut`);
        assert.ok(o.y + o.px <= height, `${where}: "${o.text}" is under the edge`);
        for (const p of texts.slice(i + 1)) {
          const apart = o.x + measure(o.text, o.px) <= p.x + 1 || p.x + measure(p.text, p.px) <= o.x + 1;
          assert.ok(apart || o.y + o.px * 0.7 <= p.y || p.y + p.px * 0.7 <= o.y, `${where}: "${o.text}" over "${p.text}"`);
        }
      }
      const all = texts.map((o) => o.text).join(" ");
      for (const word of [
        ...v.title.split(" "),
        ...v.rows.map((row) => row.label),
        ...v.verdict.split(" "),
        ...v.heads.flatMap((h) => h.split(" ")),
      ])
        if (v.layout === "one") assert.ok(all.includes(word.toUpperCase()), `${where}: "${word}" is gone`);
    }
});

test("made up: a cursed piece says what it does to its wearer in a fight, and is bad news", { skip: NO_ROM }, () => {
  const m = at("weapon-shop-list");
  if (!m) return;
  for (const [id, slot, words] of [
    [0x2d, 0, "In battle its wearer loses every turn"],
    [0x56, 0, "Most of its wearer's blows fail"],
    [0x0f, 0, "About half of its blows fail"],
    [0x09, 0, "In battle its wearer acts alone and takes no orders"],
    [0x64, 0, "In battle its wearer acts alone and takes no orders"],
    [0x1b, 2, "Each hit hurts its wielder too, a fifth as much"],
    [0x1c, 1, "Each hit hurts one of your party too, a fifth as much"],
    [0x28, 2, "Some hits tangle up the one who wields it"],
    [0x4f, 2, "Some of its wearer's spells fail"],
  ] as const) {
    m.ram[0x1600] = 3;
    for (const v of [offer(m.ram, m.rom, id, "deal", slot), offer(m.ram, m.rom, id, "found"), offer(m.ram, m.rom, id, "order", slot)]) {
      assert.equal(v.notes[0], words, v.title);
      assert.equal(v.tone, -1, v.title);
      assert.ok(v.notes[1]!.startsWith("Cursed: once worn it stays on"), v.notes.join("|"));
      for (const member of v.brief) assert.deepEqual(member.notes.at(-1), { text: "cursed", dir: -1, word: true }, v.title);
    }
  }
  const robe = offer(m.ram, m.rom, 0x3a, "deal", 1);
  assert.equal(robe.notes[0], "At times it takes its wearer's turn to strike a weak foe");
  assert.deepEqual([robe.tone, robe.brief[0]!.notes.at(-1)!.text], [0, "cursed"]);
});

test("made up: the orders counter warns what a DARK BLOCK makes before it is handed over", { skip: NO_ROM }, () => {
  const m = at("weapon-shop-list");
  if (!m) return;
  // Every piece the block is made into is cursed; none of the ore's is.
  const made = (at: number) => [...rom!.subarray(at, at + 12)].map((id) => itemOf(rom, id)!);
  assert.ok(made(0x20058).every((i) => i.cursed && i.price >= 15000 && i.price <= 28000));
  assert.ok(made(0x2004c).every((i) => !i.cursed));
  const ram = m.ram.slice();
  const long = (a: number, v: number) => {
    for (let i = 0; i < 4; i++) ram[a + i] = (v >>> (24 - i * 8)) & 255;
  };
  // At the orders counter with nothing picked: a shop's record of the fourth kind.
  long(0x3c00, rom!.indexOf(3));
  long(0xffd8, 0);
  long(0xffd4, 0);
  assert.deepEqual([compareView(ram, rom)!.title, compareView(ram, rom)!.verdict], ["Orders", "Pick a piece to compare it"]);
  ram[0x16eb + 6] = 0x69;
  const v = compareView(ram, rom)!;
  assert.deepEqual([v.verdict, v.tone], ["A DARK BLOCK makes only cursed pieces", -1]);
  assert.equal(v.notes[0], "They cost 15000 to 28000 gold");
  const order = offer(m.ram, m.rom, 0x2d, "order", 0);
  assert.ok(order.notes.includes("A DARK BLOCK makes only cursed pieces, for 15000 to 28000 gold"), order.notes.join("|"));
  assert.ok(order.notes.includes("It is ready on a later visit"));
  assert.ok(!order.notes.some((n) => n.startsWith("It goes in the bag")));
  assert.ok(!offer(m.ram, m.rom, 0x41, "order", 0).notes.some((n) => n.includes("DARK BLOCK")));
});

test("made up: where a rare piece sold is offered again, a piece that may crack, and the small box's words", { skip: NO_ROM }, () => {
  const m = at("weapon-shop-ring");
  if (!m) return;
  const fire = offer(m.ram, m.rom, 0x05, "deal");
  assert.ok(fire.notes.includes("Used in a battle it casts Blaze 3 for no MP, and it may crack"), fire.notes.join("|"));
  const dark = offer(m.ram, m.rom, 0x08, "deal").notes;
  assert.ok(dark.includes("Used in a battle it casts Blaze 4 for no MP, hits your own party too, and may crack"), dark.join("|"));
  assert.deepEqual(offer(m.ram, m.rom, 0x68, "buy").brief[0]!.notes, [{ text: "spells hurt less", dir: 1, word: true }]);
  // An armour sold at the weapon shop is not on offer there.
  play(m, "L w40 R w40 C w200 C w100 R w30");
  m.ram[0x16ed] = 0x41;
  const armour = view(m);
  assert.deepEqual([armour.kind, armour.title], ["sell", "MITHRIL ARMOR"]);
  assert.deepEqual(armour.notes, ["Rare: the Armorer then has it under Deals, for 18000"]);
  m.ram[0x16ed] = 0x14;
  assert.deepEqual(view(m).notes, [`Rare: the weapon shop then has it under Deals, for ${itemOf(rom, 0x14)!.price}`]);
});

test("a cartridge that is not this one, an empty memory and a title screen give no comparison", (t) => {
  assert.equal(cartridgeTables(new Uint8Array(0x100000)), null);
  assert.equal(compareView(new Uint8Array(0x10000), new Uint8Array(0x100000)), null);
  assert.equal(compareView(new Uint8Array(0x10000), null), null);
  for (const state of ["town", "labyrinth-1-corridor", "labyrinth-1-door"]) {
    const m = at(state);
    if (!m) return t.skip("no cartridge or saved position");
    assert.equal(compareView(m.ram, m.rom), null, state);
  }
});

test("the panels: the comparison comes forward by itself and the small box sits beside the list", (t) => {
  const m = at("weapon-shop-list");
  if (!m) return t.skip("no cartridge or saved position");
  const logic = openCompanion({ rom: m.rom, kept: {}, keep() {} });
  const shop = logic.observe(m.ram, m.frame);
  assert.equal(pagePanels.temporary!(shop)?.id, "compare");
  play(m, "R2");
  assert.ok(shop.compare?.place && shop.compare.brief.length);
  assert.ok(compareHelper);
  assert.equal(shop.compare.place.row.x < logic.observe(m.ram, m.frame).compare!.place!.row.x, true, "the box follows the cursor");
  const town = at("town")!;
  const away = logic.observe(town.ram, town.frame);
  assert.equal(away.compare, undefined);
  assert.equal(pagePanels.temporary!(away), null);
});

// The comparison panel: each forecast is held against what the game itself then writes, reached by
// button presses from saved positions (skipped where there are none). Cases built by hand (a party of
// five, a few points short of a level) are named "made up": they test the code, not play.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { versionRegister } from "../../../machine/src/game.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { u16, u32 } from "../../shared/bytes.ts";
import { localPath } from "../../shared/localdata.ts";
import { compareView, LEVEL_FRAMES, LevelWatch, pieceOf, tablesOf } from "../compare.ts";
import type { CompareView } from "../compare.ts";
import { comparePanel, layout, wrap } from "../companion/compare.ts";
import type { Measure } from "../companion/compare.ts";
import { observeCompanion, openCompanion, pagePanels } from "../companion/pagepanels.ts";
import { briefText, HELPER_CSS } from "../companion/helper.ts";
import { PS3_PANEL_TEXT } from "../companion/panelstyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { edgesAreLines } from "../gamestyle.ts";
import { FACTS, game } from "../module.ts";
import { bytesToBase64 } from "../../shared/artmap.ts";

const found = findGames().find((g) => g.known.game === game);
const us = found?.path && existsSync(found.path) ? new Uint8Array(readFileSync(found.path)) : null;
const japanPath = found?.copies?.find((c) => c.extras && c.identity.version === "Japan" && c.identity.size === FACTS.romSize)?.path;
const japan = japanPath ? new Uint8Array(readFileSync(japanPath)) : null;

function at(rom: Uint8Array | null, state: string): { m: Genesis; skip: false } | { m: null; skip: string } {
  const path = localPath(`states/phantasy-star-3/${state}.state`);
  if (!rom || !existsSync(path)) return { m: null, skip: `no cartridge or no saved position ${state}` };
  const m = new Genesis(rom.slice(), { battery: true, ...(rom === japan ? { version: versionRegister("japan") } : {}) });
  m.restore(decodeState(new Uint8Array(readFileSync(path))) as MachineState);
  return { m, skip: false };
}
const BUTTONS: Record<string, string> = { U: "Up", D: "Down", L: "Left", R: "Right", A: "A", B: "B", C: "C", c: "C" };
/** "U4 C w60": four steps up, a tap of C, 60 frames of nothing; "c" is a tap with little time after it. */
function play(m: Genesis, keys: string): void {
  for (const key of keys.split(" ")) {
    const n = Number(key.slice(1) || 1);
    const button = BUTTONS[key[0]!];
    const mask = button ? buttonMask(button as never) : 0;
    const each = button ? (key[0] === "c" ? 12 : "UDLR".includes(key[0]!) ? 16 : 40) : 1;
    for (let i = 0; i < n * each; i++) {
      m.setButtons(0, i % each < 2 ? mask : 0);
      m.runFrame();
    }
  }
}
const view = (m: Genesis): CompareView => {
  const v = compareView(m.ram, m.rom);
  assert.ok(v, "a comparison shows");
  return v;
};
const after = (v: CompareView, label: string) => v.rows.find((r) => r.label === label)?.cells[0]?.after;
const TO_WEAPONS = "D14 L7 D21 R7 U2 w300 U4 R6 U1 A w120";
const figures = (m: Genesis) => [u16(m.ram, 0xc0b6), u16(m.ram, 0xc0b8), m.ram[0xc0a4]!].map(String);

test("weapon shop: the forecast at the counter is what the equip page then gives, for each step to it", (t) => {
  const { m, skip } = at(us, "town-people-in-margins");
  if (!m) return t.skip(skip);
  assert.equal(compareView(m.ram, m.rom), null, "nothing in the street");
  play(m, TO_WEAPONS);
  assert.equal(view(m).kind, "idle", "the shop's greeting offers nothing yet");
  play(m, "C w60");
  assert.equal(view(m).title, "Knife");
  play(m, "D");
  const offer = view(m);
  assert.deepEqual([offer.kind, offer.title, offer.price, offer.purse], ["buy", "Short Swd", "260 meseta", "40 left"]);
  assert.equal(offer.sub, "Weapon, both hands");
  assert.ok(offer.place);
  const forecast = ["Damage", "Defence", "Speed"].map((label) => after(offer, label));
  assert.deepEqual(forecast, ["28", "28", "8"]);
  assert.equal(offer.verdict, "Gives Rhys a weapon, hurt 26% less by blows");
  // "Who's going to carry it?": the same piece.
  play(m, "C w60");
  assert.equal(view(m).title, "Short Swd");
  play(m, "C w100");
  assert.equal(u32(m.ram, 0xc040), 40, "bought");
  assert.equal(view(m).kind, "idle", "the piece bought is no longer on offer");
  play(m, "B w60 B w60 B w120");
  assert.equal(compareView(m.ram, m.rom), null, "gone with the counter");
  // The menu's Equip page, down to the sword.
  play(m, "C w120 D w10 D w10 D w10 C w60");
  assert.equal(view(m).kind, "idle", "whose?");
  play(m, "C w60 D D D");
  assert.equal(view(m).title, "Monitor");
  play(m, "D");
  const page = view(m);
  assert.deepEqual([page.kind, page.title, page.price], ["equip", "Short Swd", "Rhys"]);
  assert.deepEqual(
    ["Damage", "Defence", "Speed"].map((label) => after(page, label)),
    forecast,
  );
  // While the page counts up, the panel says where it is going.
  play(m, "c");
  assert.notDeepEqual(figures(m), forecast);
  assert.equal(view(m).rows.find((r) => r.label === "Damage")!.cells[0]!.now, "28");
  play(m, "w60");
  assert.deepEqual(figures(m), forecast, "the record is what was forecast");
  const off = view(m);
  assert.deepEqual([after(off, "Damage"), after(off, "Defence")], ["8", "13"], "chosen again it comes off");
  assert.equal(off.tone, -1);
});

test("two one-handed weapons: the hand asked about is the one compared, and two blows count as two", (t) => {
  const { m, skip } = at(us, "town-people-in-margins");
  if (!m) return t.skip(skip);
  play(m, `${TO_WEAPONS} C w60 C w60 C w100 B w60 B w60 B w120 C w120 D w10 D w10 D w10 C w60 C w60 D D`);
  assert.equal(view(m).title, "Knife");
  play(m, "C w30 C w60");
  assert.deepEqual(figures(m), ["16", "13", "8"]);
  play(m, "D D");
  assert.equal(view(m).verdict, "Hits twice as hard", "a free hand takes it");
  assert.equal(view(m).heads[0], "Now: a free hand");
  play(m, "C w30");
  assert.equal(view(m).verdict, "Rhys wears one already", "the right hand holds a knife");
  play(m, "D w10");
  assert.equal(after(view(m), "Damage"), "24");
  play(m, "C w60");
  assert.deepEqual(figures(m), ["24", "13", "8"]);
});

test("selling: the money and the loss are what the shop then does", (t) => {
  const { m, skip } = at(us, "town-people-in-margins");
  if (!m) return t.skip(skip);
  play(m, `${TO_WEAPONS} D C w60 C w60 D`);
  const offer = view(m);
  assert.deepEqual([offer.kind, offer.title, offer.price], ["sell", "Garment", "+7"]);
  assert.deepEqual(
    ["Meseta", "Damage", "Defence", "Speed"].map((label) => after(offer, label)),
    ["307", "8", "10", "8"],
  );
  assert.equal(offer.verdict, "Hurt 8% more by blows");
  play(m, "D D");
  assert.equal(view(m).verdict, "The shop will not take it", "the Monitor has no price");
  play(m, "U U C w60");
  assert.equal(view(m).title, "Garment", "at Yes or No too");
  play(m, "C w60");
  assert.equal(u32(m.ram, 0xc040), 307);
  assert.deepEqual(figures(m), ["8", "10", "8"]);
  assert.equal(view(m).kind, "idle");
});

test("too dear: the shop's refusal still shows what is short", (t) => {
  const { m, skip } = at(us, "town-people-in-margins");
  if (!m) return t.skip(skip);
  play(m, `${TO_WEAPONS} C w60 C w60 C w100 C w60 C w60 D C w60`);
  const v = view(m);
  assert.deepEqual([v.title, v.purse, v.short], ["Short Swd", "60 short", true]);
});

for (const [name, rom, state, title, knife] of [
  ["US", us, "castle-cell-chests", "Knife", "L13 U10 L1 A w70"],
  ["Japan", japan, "japan-castle-cell-chests", "ナイフ", "L13 U10 L1 A w70"],
] as const) {
  test(`${name}: a chest's piece is compared while its message is up, and never after`, (t) => {
    const { m, skip } = at(rom, state);
    if (!m) return t.skip(skip);
    play(m, knife);
    const v = view(m);
    assert.deepEqual([v.kind, v.title, after(v, "Damage")], ["found", title, "16"]);
    play(m, "C w60");
    assert.equal(compareView(m.ram, m.rom), null);
  });
}

test("Japan: the counter reads the same, with the cartridge's own names, and the sword bought is as forecast", (t) => {
  const { m, skip } = at(japan, "japan-weapon-shop-room");
  if (!m) return t.skip(skip);
  play(m, "U4 R6 U1 A w140 C w60 D");
  const v = view(m);
  assert.deepEqual([v.title, v.price, v.heads[0]], ["へいしのけん", "260 meseta", "Now: ナイフ"]);
  assert.equal(v.verdict, "Hits 2.5 times as hard, hurt 26% less by blows");
  assert.deepEqual(v.notes, [
    "A blow grows with the weapon: 8 to 20. Damage adds ケイン's own 8. A blow taken goes by defence plus 30: 43 to 58.",
    "ナイフ comes off; a shop gives 50 for it.",
  ]);
  play(m, "C w60 C w100 B w60 B w60 B w140 C w140 D w10 D w10 D w10 C w60 C w60 D D D D");
  assert.equal(view(m).title, "へいしのけん");
  play(m, "C w60");
  assert.deepEqual(figures(m), ["28", "28", "8"]);
});

test("made up (a party of five): the members' table, who cannot wear it, and the member who is to carry it", (t) => {
  const { m, skip } = at(us, "town-people-in-margins");
  if (!m) return t.skip(skip);
  play(m, "D14 L7 D21 R7 U2 w300");
  m.ram[0xd027] = 4;
  play(m, "U4 R6 U1 A w120 C w60 D");
  const v = view(m);
  assert.equal(v.layout, "many");
  assert.deepEqual(
    v.rows.map((r) => [r.label, ...r.cells.map((c) => c.after)]),
    [
      ["Rhys", "28", "28"],
      ["Lyle", "61", "65"],
    ],
  );
  assert.deepEqual(v.notes, [
    "For Rhys: Damage adds Rhys's own 8. A blow taken goes by defence plus 30: 43 to 58.",
    "Not for Mieu, Wren and Lena.",
  ]);
  play(m, "D D");
  assert.equal(view(m).title, "Claw");
  assert.equal(view(m).sub.endsWith("for Mieu"), true, "one member can wear it: that member's table");
  play(m, "C w60");
  assert.equal(view(m).verdict, "Rhys cannot wear it");
  play(m, "D");
  assert.equal(after(view(m), "Damage"), "35");
});

test("made up (a party of five): the cross's forecast is what the game keeps, and going back keeps nothing", (t) => {
  const { m, skip } = at(us, "town-people-in-margins");
  if (!m) return t.skip(skip);
  play(m, "U3 w300");
  m.ram[0xd027] = 4;
  play(m, "R6 U9 A w120 C w60 D");
  assert.equal(view(m).kind, "idle");
  const strengths = () => [0, 1, 2, 3].map((i) => m.ram[0xdf48 + i * 2]! + m.ram[0xdf49 + i * 2]! - 1);
  play(m, "C w60 C w60");
  assert.deepEqual([view(m).title, view(m).verdict], ["Mieu: Healing", "Each press makes two stronger, two weaker"]);
  assert.deepEqual(strengths(), [3, 3, 3, 3]);
  play(m, "D");
  const v = view(m);
  // The two other groups, by the cross's own pointer: what is added is said as it is added.
  for (const [group, rows, note] of [
    [2, ["Ner to speed +3 +4", "Rimit to get away +4% +5%"], "Rimit, Shiza and Deban do not work on bosses."],
    [3, ["Fanbi to each weapon +3 +4", "Forsa to kill one 54% 55%"], "Forsa does not work on bosses."],
  ] as const) {
    const other: Uint8Array = m.ram.slice();
    other[0xc980 + 0x3b] = 0x40 + group * 8;
    other.fill(2, 0xdf40 + group * 8, 0xdf48 + group * 8);
    other.set([3, 2, 3, 2, 2, 1, 2, 1], 0xc9b0);
    const seen: CompareView = compareView(other, m.rom)!;
    assert.deepEqual(
      seen.rows.slice(0, 2).map((r) => `${r.label} ${r.what} ${r.cells[0]!.now} ${r.cells[0]!.after}`),
      rows,
    );
    assert.equal(seen.notes.at(-1), note);
  }
  assert.deepEqual(
    v.rows.map((r) => [r.label, r.cells[0]!.now, r.cells[0]!.after]),
    [
      ["Res", "15 HP", "20 HP"],
      ["Gires", "6 HP", "8 HP"],
      ["Rever", "34%", "33%"],
      ["Anti", "54%", "52%"],
    ],
  );
  assert.equal(v.verdict, "Res and Gires up, Rever and Anti down");
  assert.deepEqual(strengths(), [3, 3, 3, 3], "the member's own are not touched yet");
  play(m, "C w60");
  assert.deepEqual(strengths(), [4, 4, 2, 2]);
  assert.equal(u32(m.ram, 0xc040), 290);
  assert.notEqual(compareView(m.ram, m.rom)?.kind, "technique", "accepted: nothing more to weigh");
});

test("made up (one point short of a level): before and after a level, and it goes with time or a jump", (t) => {
  const { m, skip } = at(us, "battle-knife-held");
  if (!m) return t.skip(skip);
  m.ram[0xc0bd] = 14;
  const before = figures(m);
  const watch = new LevelWatch();
  let shown: CompareView | null = null;
  const press = () => {
    const cursor = u16(m.ram, 0xd284) === 0x24 && m.ram[0xd28c] === 0;
    m.setButtons(0, m.frame % 30 < 3 ? buttonMask(cursor ? "Down" : "C") : 0);
    m.runFrame();
  };
  for (let i = 0; i < 6000 && !shown; i++) {
    press();
    if (i % 10 === 0) shown = watch.look(m.frame, m.ram, m.rom);
  }
  assert.ok(shown, "a level was gained");
  assert.deepEqual([shown.title, shown.sub], ["Rhys", "Level 1 to 2"]);
  assert.deepEqual(
    ["Damage", "Defence", "Speed"].map((label) => shown!.rows.find((r) => r.label === label)!.cells[0]!.now),
    before,
  );
  assert.deepEqual(
    ["Damage", "Defence", "Speed"].map((label) => after(shown!, label)),
    figures(m),
  );
  assert.equal(
    shown.rows.some((r) => r.label === "TP"),
    false,
    "Rhys casts nothing",
  );
  const end = m.frame;
  assert.ok(watch.look(end + 60, m.ram, m.rom));
  // Back on the field: a while longer, then gone.
  const field = m.ram.slice();
  field[0xd022] = field[0xd023] = 0;
  assert.ok(watch.look(end + 120, field, m.rom));
  assert.equal(watch.look(end + 61 + LEVEL_FRAMES, field, m.rom), null);
  watch.clear();
  assert.equal(watch.look(end + 130, m.ram, m.rom), null, "after a jump in time nothing is claimed");
});

test("the table bears the sentence out: the weapon's own figure, and the sum a blow taken goes by", (t) => {
  const { m, skip } = at(us, "town-people-in-margins");
  if (!m) return t.skip(skip);
  // A knife bought and worn; then the sword on offer.
  play(m, `${TO_WEAPONS} C w60 C w60 C w100 B w60 B w60 B w120 C w120 D w10 D w10 D w10 C w60 C w60 D D C w30 C w60 B w60 B w60 B w120`);
  assert.deepEqual(figures(m), ["16", "13", "8"]);
  m.ram[0xc042] = 1; // made up: money enough for the sword too
  play(m, "U1 A w140 C w60 D");
  const v = view(m);
  assert.deepEqual(
    v.rows.map((r) => [r.label, r.cells[0]!.now, r.cells[0]!.after]),
    [
      ["Weapon", "8", "20"],
      ["Damage", "16", "28"],
      ["Defence", "13", "28"],
      ["Speed", "8", "8"],
      ["Hits", "One in front", "One in front"],
    ],
  );
  assert.equal(v.verdict, "Hits 2.5 times as hard, hurt 26% less by blows");
  assert.equal(20 / 8, 2.5);
  assert.equal(Math.round((1 - 43 / 58) * 100), 26);
  assert.equal(
    v.notes[0],
    "A blow grows with the weapon: 8 to 20. Damage adds Rhys's own 8. A blow taken goes by defence plus 30: 43 to 58.",
  );
});

test("a full bag: the panel says the shop will refuse before anything else, and the game does", (t) => {
  const { m, skip } = at(japan, "japan-full-bag-supplies");
  if (!m) return t.skip(skip);
  play(m, "w60 A w60 C w60");
  const money = u32(m.ram, 0xc040);
  const v = view(m);
  assert.deepEqual([v.title, v.purse, v.short, v.tone], ["モノメイト", "Bag full", true, -1]);
  assert.equal(v.verdict, "ケイン's bag is full: 15 things");
  assert.deepEqual(v.notes, ["Heals one member by up to 30 HP."]);
  assert.deepEqual(v.brief, [{ name: "ケイン", notes: [{ text: "bag full", dir: -1 }] }]);
  play(m, "C w60 C w60");
  assert.equal(view(m).verdict, "ケイン's bag is full: 15 things");
  assert.deepEqual([u16(m.ram, 0xde80), u32(m.ram, 0xc040)], [30, money], "refused");
});

test("made up: some bags full, or all, over a piece to wear", { skip: !us && "no cartridge" }, () => {
  const fifteen = Array(15).fill(0);
  const some = compareView(counter(us!, [1, 1], 0x80, [fifteen, []]), us)!;
  assert.deepEqual([some.purse === "Bag full", some.notes[0]], [false, "Wren's bag is full: 15 things."]);
  const all = compareView(counter(us!, [1, 1], 0x80, [fifteen, fifteen]), us)!;
  assert.deepEqual([all.verdict, all.tone], ["Every bag is full: 15 things", -1]);
  assert.match(all.notes[0]!, /^Best for /);
});

test("made up (one point short of a level): the table goes with a step, a menu, or a tap", async (t) => {
  const { m, skip } = at(us, "battle-knife-held");
  if (!m) return t.skip(skip);
  m.ram[0xc0bd] = 14;
  const watched = await observeCompanion({
    rom: m.rom,
    store: { get: async () => null, set: async () => {}, delete: async () => {}, list: async () => [] } as never,
    now: () => 0,
  } as never);
  const look = () => {
    watched.take(m.frame, m.ram.slice(), []);
    return watched.views() as { compare?: CompareView };
  };
  let views = look();
  const inBattle = () => u16(m.ram, 0xd022) === 562;
  for (let i = 0; i < 6000 && inBattle(); i++) {
    const cursor = u16(m.ram, 0xd284) === 0x24 && m.ram[0xd28c] === 0;
    m.setButtons(0, m.frame % 30 < 3 ? buttonMask(cursor ? "Down" : "C") : 0);
    m.runFrame();
    if (i % 10 === 0) views = look();
  }
  const run = (keys: string, frames: number) => {
    for (let i = 0; i < frames; i += 10) {
      play(m, i ? "w10" : keys);
      views = look();
    }
  };
  // The field comes back a while after the battle's scene goes.
  run("w10", 150);
  assert.equal(views.compare?.kind, "level", "still there on the field");
  const field = m.snapshot() as MachineState;
  // Each on its own: a fresh watch would know nothing, so a tap comes last.
  const copy = () => {
    const w = new LevelWatch();
    const before = m.ram.slice();
    before[0xd022] = 2;
    before[0xd023] = 0x32;
    before[0xc0ac] = 0;
    before[0xc0ad] = 1;
    w.look(0, before, m.rom);
    before[0xc0ad] = 2;
    assert.ok(w.look(1, before, m.rom));
    assert.ok(w.look(2, m.ram, m.rom), "standing still");
    return w;
  };
  let w = copy();
  play(m, "L");
  assert.equal(w.look(20, m.ram, m.rom), null, "a step");
  m.restore(field);
  w = copy();
  play(m, "C w90");
  assert.equal(u16(m.ram, 0xd022), 0x202, "the menu is open");
  assert.equal(w.look(100, m.ram, m.rom), null, "a menu");
  m.restore(field);
  views = look();
  watched.act!({ levelSeen: true });
  assert.equal((watched.views() as { compare?: CompareView }).compare, undefined, "a tap, at once");
  run("w10", 30);
  assert.equal(views.compare, undefined);
});

for (const [name, rom, state, keys] of [
  ["US", us, "town-people-in-margins", TO_WEAPONS],
  ["Japan", japan, "japan-weapon-shop-room", "U4 R6 U1 A w140"],
] as const) {
  test(`${name}: at the counter the panels wear the shop's own windows, and away from it the look from before`, async (t) => {
    const { m, skip } = at(rom, state);
    if (!m) return t.skip(skip);
    const events: HookEvent[] = [];
    const watched = await observeCompanion({
      rom: m.rom,
      store: { get: async () => null, set: async () => {}, delete: async () => {}, list: async () => [] } as never,
      now: () => 0,
    } as never);
    const watch = game.watch!(m, {
      holding: false,
      push: (kind: string, fields: Record<string, string>, data?: Uint8Array) =>
        events.push({ kind, fields, data: data ?? new Uint8Array(0), frame: m.frame }),
    } as never);
    type Looks = { gameStyle: { back: string } | null; passingStyle: { back: string; text: string } | null };
    const go = (tokens: string): Looks => {
      for (const key of tokens.split(" ")) {
        const frame = m.runFrame;
        m.runFrame = function (this: Genesis) {
          frame.call(this);
          watch.afterFrame!();
        };
        play(m, key);
        m.runFrame = frame;
      }
      watched.take(m.frame, m.ram.slice(), events.splice(0));
      return watched.views() as unknown as Looks;
    };
    go("C w240"); // the field menu: grey
    const grey = go("B w140");
    assert.equal(grey.gameStyle?.back, "#444444");
    assert.equal(grey.passingStyle, null);
    const counterLook = go(`${keys} w90`);
    assert.deepEqual([counterLook.passingStyle?.back, counterLook.passingStyle?.text], ["#224444", "#eeeecc"]);
    assert.equal(counterLook.gameStyle?.back, "#444444", "the look to go back to is kept");
    assert.equal(lookFits(counterLook.passingStyle as never, PS3_PANEL_TEXT), true);
    const away = go("B w140");
    assert.equal(away.passingStyle, null);
    assert.equal(away.gameStyle?.back, "#444444");
  });
}

test("the small box beside a list: a member's figures go on to another line, and each fits one", { skip: !us && "no cartridge" }, () => {
  assert.match(HELPER_CSS, /\.ps3-helper \{[^}]*white-space: normal/);
  assert.match(HELPER_CSS, /\.ps3-helper \.note \{[^}]*inline-block/);
  let long = 0;
  for (let item = 0; item <= 0xac0; item += 16)
    for (const member of compareView(counter(us!, [1, 4, 8, 0x40, 0x80], item, [[], [], [], [], []]), us)?.brief ?? []) {
      const parts = [member.name, ...member.notes.map(briefText)];
      // The box is 198 dots wide, 8 of them its frame on each side.
      for (const part of parts) assert.ok(part.length * 6.4 <= 198 - 16, part);
      if (parts.join(" ").length * 6.4 > 198 - 16) long++;
    }
  assert.ok(long > 0, "some need the second line");
});

test("the page's logic gives the comparison and its tab only while there is a choice", (t) => {
  const { m, skip } = at(us, "town-people-in-margins");
  if (!m) return t.skip(skip);
  const logic = openCompanion({ kept: {}, keep() {}, rom: m.rom }, () => 0);
  const look = () => {
    logic.frame(m.frame);
    return logic.observe(m.ram);
  };
  assert.equal(pagePanels.temporary!(look()), null);
  play(m, `${TO_WEAPONS} C w60`);
  const views = look();
  assert.equal(pagePanels.temporary!(views)?.id, "compare");
  assert.equal(comparePanel.tabLabel!(views), "Shop");
  play(m, "B w60 B w60 B w140");
  assert.equal(pagePanels.temporary!(look()), null);
});

/** A stand-in for the letters: as wide as the widest of the game's own (seven dots and one between). */
const measure: Measure = (text, px) => (text.length * 6.4 * px) / 10;
/** The room inside the frame on the Duo's lower screen, in its pixels, and the Sizes the look is worn at there. */
/** The same with kana from the device's own font, as wide as they are high. */
const kana: Measure = (text, px) => [...text].reduce((n, c) => n + (c > "\u2fff" ? px : 0.64 * px), 0);
const DUO = { width: 1200, height: 790, scales: { small: 3, body: 4, head: 5 } };

function checkFits(v: CompareView, box = DUO, measure: Measure = kana) {
  const got = layout(v, box.width, box.height, box.scales, measure);
  const texts = got.ops.filter((o) => o.op === "text");
  for (const o of texts) {
    assert.ok(o.x >= 0 && o.x + measure(o.text, o.px) <= box.width + 1, `inside the box: ${o.text}`);
    assert.ok(o.y >= 0 && o.y + o.px <= box.height + 1, `above the foot: ${o.text}`);
  }
  // No two words over each other.
  texts.forEach((a, i) => {
    for (const b of texts.slice(i + 1)) {
      const apart = a.x + measure(a.text, a.px) <= b.x + 1 || b.x + measure(b.text, b.px) <= a.x + 1;
      assert.ok(apart || a.y + a.px * 0.7 <= b.y || b.y + b.px * 0.7 <= a.y, `"${a.text}" and "${b.text}"`);
    }
  });
  // Every word is there, whole.
  const all = texts.map((o) => o.text).join(" ");
  for (const word of [v.title, v.price, v.purse, ...v.rows.map((r) => r.label), ...v.verdict.split(" ")])
    assert.ok(all.includes(word), word);
  return got;
}

/** Made up: work RAM with these five members at a counter, the stock's one row the item. */
function counter(rom: Uint8Array, members: number[], item: number, worn: number[][]): Uint8Array {
  const ram = new Uint8Array(0x10000);
  const word = (a: number, v: number) => {
    ram[a] = v >> 8;
    ram[a + 1] = v & 255;
  };
  const t = tablesOf(rom)!;
  word(0xd022, 0x224);
  ram[0xd02a] = 1;
  word(0xd284, 0x3c);
  word(0xd026, members.length - 1);
  word(0xd066, 1);
  word(0xd068, item);
  members.forEach((id, i) => {
    const base = 0xc080 + i * 0x80;
    [..."Wren"].forEach((c, k) => {
      ram[base + 0x27 + k] = c.charCodeAt(0);
    });
    ram[base + 0x2b] = 0xfc;
    ram[base + 0x3e] = id;
    word(0xde80 + i * 32, worn[i]!.length * 2);
    let [damage, defence] = [180, 140];
    worn[i]!.forEach((w, k) => {
      const p = pieceOf(rom, t, w);
      damage += p.attack;
      defence += p.defence;
      word(0xde82 + i * 32 + k * 2, w);
    });
    word(base + 0x36, damage);
    word(base + 0x38, defence);
    ram[base + 0x24] = 100 + i;
  });
  return ram;
}

for (const [name, rom] of [
  ["US", us],
  ["Japan", japan],
] as const) {
  test(`${name}, made up: every piece for every member fits the Duo's lower screen, nothing cut, no Size under 3`, {
    skip: !rom && "no cartridge",
  }, () => {
    const t = tablesOf(rom)!;
    let seen = 0;
    // One hand and both, a shield, the longest names; five members, each with an ID bit of its own.
    const worn = [
      [0x8102 | 0x30, 0x8904],
      [0x8180 | 0xc, 0x8656],
      [0x8332, 0x8314],
      [0x846c, 0x86c6],
      [0x8172, 0x8174],
    ];
    for (const members of [[1, 1, 2, 2, 1], [4, 4, 4, 4, 4], [8, 8, 8, 8, 8], [1, 4, 8, 0x40, 0x80], [1]])
      for (let item = 0; item <= 0xac0; item += 16) {
        const v = compareView(counter(rom!, members, item, worn), rom);
        assert.ok(v && v.kind !== "idle", item.toString(16));
        assert.notEqual(v.title, "This", "its name reads");
        assert.ok(pieceOf(rom!, t, item).place === undefined || v.verdict);
        const got = checkFits(v);
        assert.ok(got.scales.small >= 3 && got.scales.body >= 3, `${v.title}: Size ${got.scales.body}`);
        assert.equal(got.notes, v.notes.length, `${v.title}: every note`);
        // The column beside the game on a PC: narrower and tall.
        checkFits(v, { width: 560, height: 1000, scales: { small: 2, body: 3, head: 3 } });
        seen++;
      }
    assert.equal(seen, 5 * 0xad);
  });
}

test("made up: a Monomate's 30 HP stops at each member's greatest, and does nothing for the poisoned", {
  skip: !us && "no cartridge",
}, () => {
  const ram = counter(us!, [1, 4, 8], 0, [[], [], []]);
  [
    [5, 0],
    [80, 0],
    [40, 0x40],
  ].forEach(([hp, condition], i) => {
    const base = 0xc080 + i * 0x80;
    ram[base + 1] = condition!;
    ram[base + 0x2f] = 90;
    ram[base + 0x33] = hp!;
  });
  const v = compareView(ram, us)!;
  assert.deepEqual([v.kind, v.title, v.price], ["use", "Monomate", "10 meseta"]);
  assert.deepEqual(
    v.rows.map((r) => r.cells[0]!.after),
    ["35", "90", "40"],
  );
  assert.deepEqual(v.notes, ["It does nothing for the fallen or the poisoned."]);
});

test("the two cartridges hold the same rules for every item", { skip: (!us || !japan) && "both cartridges needed" }, () => {
  const [a, b] = [tablesOf(us)!, tablesOf(japan)!];
  for (let item = 0; item <= 0xac0; item += 16) {
    const [{ name: _a, cast: _c, ...one }, { name: _b, cast: _d, ...two }] = [pieceOf(us!, a, item), pieceOf(japan!, b, item)];
    assert.deepEqual(one, two);
  }
});

test("made up: names and figures longer than the game's keep their sizes on the Duo's lower screen", () => {
  const cell = (now: number, then: number) => ({ now: String(now), after: String(then), dir: Math.sign(then - now) });
  const v: CompareView = {
    kind: "buy",
    title: "PlanarSlr",
    sub: "Weapon, one hand, you have 12",
    price: "32,900 meseta",
    purse: "32,895 short",
    short: true,
    layout: "many",
    heads: ["Damage", "Defence", "Speed"],
    rows: ["Searren", "Alair", "Mieu", "Wren", "Laya"].map((label) => ({ label, cells: [cell(221, 344), cell(190, 155), cell(100, 100)] })),
    verdict: "Best for Searren: hits 2.4 times as hard, hurt 19% more by blows",
    tone: 0,
    notes: ["The enemy's defence does not soften its shots.", "Not for Alair, Mieu, Wren and Laya."],
    brief: [],
  };
  assert.deepEqual(checkFits(v).scales, DUO.scales);
  // A column too narrow for three figures side by side: a line for each that changes.
  const narrow = checkFits(v, { width: 420, height: 1000, scales: { small: 2, body: 3, head: 3 } });
  assert.ok(narrow.scales.body >= 2);
  assert.ok(!narrow.ops.some((o) => o.op === "text" && o.text === "100"), "what stays the same is left out there");
});

test("a copy whose code is not where it should be gets no comparison", () => {
  assert.equal(tablesOf(null), null);
  assert.equal(tablesOf(new Uint8Array(0xc0000)), null);
  assert.equal(compareView(new Uint8Array(0x10000), new Uint8Array(0xc0000)), null);
});

test("words wrap whole, and a window with a letter in its edge is not taken for the game's look", () => {
  assert.deepEqual(wrap("one two three", 10, 50, measure), ["one two", "three"]);
  const frame = new Uint8Array(24 * 24).fill(2);
  const look = () => ({ frame: bytesToBase64(frame), glyphs: "", palette: "", back: "", text: "" });
  assert.equal(edgesAreLines(look()), true);
  frame[3 * 24 + 11] = 1;
  assert.equal(edgesAreLines(look()), false, "the equip page writes over its boxes' top edge");
});

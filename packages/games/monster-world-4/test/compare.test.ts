// The comparison at a trader's stands and at a heart machine: each forecast is held
// against what the game itself then writes. Asha is put in the shop's room by a made-up door
// (madeup.ts) with made-up gold; from there on it is button presses. Fights with a pinned enemy and
// attacks set by hand are named "made up": they prove the cartridge's rules, not play.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import { versionRegister } from "../../../machine/src/game.ts";
import { Genesis, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState, encodeState } from "../../../machine/src/state.ts";
import { u16, u32 } from "../../shared/bytes.ts";
import { layout, plainScales, type Measure } from "../../shared/comparetable.ts";
import { MAIN, localPath } from "../../shared/localdata.ts";
import { helperBox } from "../../shared/rowhelper.ts";
import { GOALS } from "../goals.ts";
import { compareView, gear, offer, type Mw4Compare, type Worn } from "../compare.ts";
import { CORNER_SHARE, compareHelper } from "../helper.ts";
import { game } from "../module.ts";
import { itemName } from "../names.ts";
import { pagePanels } from "../pagepanels.ts";
import { observer } from "../panels.ts";
import { TRADERS, doorTo, goThrough, setFlag, setGold, standsIn } from "./madeup.ts";

const dir = join(MAIN, "genesis-roms", "Monster World IV");
const copies = existsSync(dir)
  ? readdirSync(dir)
      .filter((name) => /\.(gen|md|bin)$/i.test(name))
      .map((name) => {
        const rom = new Uint8Array(readFileSync(join(dir, name)));
        return { rom, version: game.identify(rom).version! };
      })
      .filter((c) => c.version)
  : [];
const MINI = "Official English (Genesis Mini)",
  JAPAN = "Japan",
  FAN = "Fan English 1.02";
const START: Record<string, string> = { [MINI]: "grandmother", [JAPAN]: "village-japan", [FAN]: "village-fan" };
const UP = 1,
  DOWN = 2,
  LEFT = 4,
  RIGHT = 8,
  B = 16,
  C = 32;
const romOf = (version: string) => copies.find((c) => c.version === version)?.rom ?? null;
const stateOf = (version: string) => localPath(`states/monster-world-4/${START[version]}.state`);
const lacks = (version: string) => (romOf(version) && existsSync(stateOf(version)) ? false : `no ${version} cartridge or position`);
const anyRom = copies[0]?.rom ?? null;
const NO_ROM = anyRom ? false : "no cartridge";

function play(m: Genesis, buttons: number, frames: number, each?: () => void): void {
  for (let i = 0; i < frames; i++) {
    m.setButtons(0, buttons);
    m.runFrame();
    each?.();
  }
}
const tap = (m: Genesis, button: number, wait = 60, each?: () => void) => {
  play(m, button, 3, each);
  play(m, 0, wait, each);
};

const kept = new Map<string, Uint8Array>();
/** Asha in that room by the made-up door, with that gold and those story flags. */
function placed(version: string, area: number, room: number, x: number, y: number, gold: number, flags: readonly number[] = []): Genesis {
  const rom = doorTo(romOf(version)!, area, room, x, y);
  const m = new Genesis(rom, { sound: false, battery: true, version: versionRegister(game.region?.(rom)) });
  m.restore(decodeState(new Uint8Array(readFileSync(stateOf(version)))) as MachineState);
  if (version !== MINI) {
    // Into the first house: the made-up door is not taken outdoors at the village's entrance.
    play(m, RIGHT, 172);
    play(m, 0, 12);
    play(m, UP, 8);
    play(m, 0, 165);
  }
  play(m, 0, 20);
  setGold(m.ram, gold);
  for (const f of flags) setFlag(m.ram, f);
  goThrough(m.ram);
  for (let i = 0; i < 900 && !standsIn(m.ram, area, room); i++) play(m, 0, 1);
  assert.ok(standsIn(m.ram, area, room), "in the room");
  play(m, 0, 60);
  return m;
}
/** At a trader's stands: spoken to with Up, the talk stepped through with C. */
function atStands(version: string, trader: keyof typeof TRADERS, gold = 99999): Genesis {
  const key = `${version} ${trader} ${gold}`;
  const t = TRADERS[trader];
  if (!kept.has(key)) {
    const m = placed(version, 1, t.room, t.x, 272, gold, t.flags);
    tap(m, UP, 130);
    for (let i = 0; i < 30 && !compareView(m.ram, m.rom); i++) tap(m, C, 130);
    play(m, 0, 90);
    kept.set(key, encodeState(m.snapshot()));
  }
  const rom = doorTo(romOf(version)!, 1, t.room, t.x, 272);
  const m = new Genesis(rom, { sound: false, battery: true, version: versionRegister(game.region?.(rom)) });
  m.restore(decodeState(kept.get(key)!) as MachineState);
  assert.ok(compareView(m.ram, m.rom), `the ${trader} stands are open`);
  return m;
}
const view = (m: Genesis): Mw4Compare => {
  const v = compareView(m.ram, m.rom);
  assert.ok(v, "a comparison shows");
  return v;
};
const row = (v: Mw4Compare, label: string) => {
  const c = v.rows.find((r) => r.label === label)?.cells[0];
  return c ? [c.now, c.after, c.dir] : null;
};
/** What the game holds of the worn pieces: stroke, special stroke, its turn; what the shield stops, its turn; hearts, room. */
const held = (ram: Uint8Array) => ({
  stroke: ram[0xde0e]!,
  special: ram[0xde0f]!,
  every: u16(ram, 0xde12),
  stops: ram[0xde10]!,
  fends: u16(ram, 0xde14),
  hearts: u16(ram, 0xda76),
  room: u16(ram, 0xda74),
  gold: u32(ram, 0xda7e),
});
/** Buys what the arrow is at: choose it, wait for the question, say yes. */
const buy = (m: Genesis) => {
  tap(m, C, 60);
  tap(m, C, 70);
};

const START_WORN: Worn = {
  sword: 0,
  shield: 8,
  armour: 16,
  foes: 0,
  hearts: 3,
  blue: 0,
  medicine: false,
  nurse: true,
  owned: [1, 1, 1],
  gold: 99999,
};

test("the cartridge's tables are the same on every recognised copy", { skip: NO_ROM }, () => {
  for (const { rom, version } of copies) {
    assert.deepEqual(gear(rom), gear(anyRom!), version);
    assert.deepEqual(Buffer.from(rom.subarray(0x1b122, 0x1b15c)), Buffer.from(anyRom!.subarray(0x1b122, 0x1b15c)), version);
  }
  const g = gear(anyRom!)!;
  assert.deepEqual(
    g.swords.map((s) => [s.stroke, s.special, s.every]),
    [
      [1, 1, 0],
      [1, 2, 5],
      [2, 2, 0],
      [2, 4, 5],
      [4, 4, 0],
      [4, 8, 5],
      [1, 8, 5],
      [8, 8, 0],
    ],
  );
  assert.deepEqual(g.armours.slice(0, 5), [3, 5, 7, 10, 15]);
});

for (const version of [MINI, JAPAN, FAN])
  test(`${version}: the sword under the arrow, then bought by presses, is as forecast`, { skip: lacks(version) }, () => {
    const [first, second, third] = [0, 1, 2].map((id) => itemName(romOf(version), id));
    const m = atStands(version, "swords");
    const before = held(m.ram);
    let v = view(m);
    assert.deepEqual([v.kind, v.title, v.price, v.purse, v.short], ["buy", second, "700 gold", "99299 left", false]);
    assert.deepEqual(row(v, "Harm of a stroke"), ["1", "1", 0]);
    assert.deepEqual(row(v, "Special stroke"), ["none", "2", 1]);
    assert.deepEqual(row(v, "It comes"), ["never", "every 5th", 1]);
    assert.deepEqual(row(v, "Average stroke"), ["1", "1.2", 1]);
    assert.deepEqual(v.brief, [{ text: "20% more harm", dir: 1 }]);
    tap(m, RIGHT);
    v = view(m);
    assert.deepEqual([v.kind, v.title], ["worn", first]);
    tap(m, RIGHT);
    v = view(m);
    assert.deepEqual([v.title, v.price, v.purse], [third, "1800 gold", "98199 left"]);
    assert.deepEqual(row(v, "Harm of a stroke"), ["1", "2", 1]);
    tap(m, DOWN);
    v = view(m);
    assert.deepEqual([v.kind, v.rows.map((r) => r.label)], ["look", [second, third]]);
    tap(m, UP);
    for (let i = 0; i < 3 && view(m).title !== third; i++) tap(m, RIGHT);
    assert.equal(view(m).title, third);
    tap(m, C, 60);
    assert.equal(view(m).title, third, "it stays through the question");
    tap(m, C, 70);
    const after = held(m.ram);
    assert.deepEqual([before.stroke, after.stroke, after.every, after.gold], [1, 2, 0, 98199]);
    assert.equal(compareView(m.ram, m.rom)?.kind ?? "worn", "worn", "nothing is offered once it is hers");
    play(m, 0, 130);
    assert.equal(compareView(m.ram, m.rom), null, "gone with the stands, while the trader still talks");
    tap(m, C, 200);
    tap(m, C, 200);
    assert.equal(compareView(m.ram, m.rom), null);
    // Back at once: the first sword was hers before, and costs a hundred.
    for (let i = 0; i < 20 && !compareView(m.ram, m.rom); i++) tap(m, i ? C : UP, 130);
    tap(m, RIGHT);
    v = view(m);
    assert.deepEqual([v.title, v.price], [first, "100 gold"]);
    assert.equal(v.tone, -1);
    assert.deepEqual(row(v, "Harm of a stroke"), ["2", "1", -1]);
    assert.ok(v.notes.some((n) => /hers before/.test(n)));
  });

test("the shield bought by presses stops what was said", { skip: lacks(MINI) }, () => {
  const m = atStands(MINI, "shields");
  const v = view(m);
  assert.deepEqual([v.title, v.price], ["Flame Shield", "450 gold"]);
  assert.deepEqual(row(v, "Fire"), ["never", "every 3rd", 1]);
  assert.deepEqual(row(v, "Thunder"), ["never", "never", 0]);
  buy(m);
  const h = held(m.ram);
  assert.deepEqual([h.stops, h.fends, h.gold], [4, 3, 99549]);
});

test("armour bought by presses gives room, not hearts", { skip: lacks(MINI) }, () => {
  const m = atStands(MINI, "armour");
  const v = view(m);
  assert.deepEqual([v.title, v.price], ["Knight's Armor", "3600 gold"]);
  assert.deepEqual(row(v, "Room for hearts"), ["3", "7", 1]);
  assert.deepEqual(row(v, "Hearts she has"), ["3", "3", 0]);
  assert.match(v.verdict, /4 more/);
  assert.ok([v.verdict, ...v.notes].some((n) => /empty/.test(n)));
  buy(m);
  const h = held(m.ram);
  assert.deepEqual([h.room, h.hearts], [7, 3]);
});

test("three armours on the stands: a longer purse line, and too dear says how much is missing", { skip: lacks(MINI) }, () => {
  const m = atStands(MINI, "armourLater", 10000);
  const seen: string[] = [];
  for (let i = 0; i < 3; i++) {
    const v = view(m);
    seen.push(`${v.title} ${v.price} ${v.purse} ${v.short}`);
    tap(m, RIGHT);
  }
  assert.deepEqual(seen, [
    "Knight's Armor 3600 gold 6400 left false",
    "Legendary Armor 24500 gold 14500 short true",
    "Hero's Armor 9800 gold 200 left false",
  ]);
});

test("medicine: only one is carried, and the stand of one she has is empty", { skip: lacks(MINI) }, () => {
  const m = atStands(MINI, "medicine");
  // She was given one in the first house: the first stand is empty and the arrow starts at the second.
  assert.equal(view(m).title, "Caliph's Sword");
  tap(m, LEFT);
  assert.deepEqual([view(m).kind, view(m).title], ["worn", "Healing Medicine"]);
  const o = offer(anyRom!, START_WORN, 0x1c, 3000)!;
  assert.deepEqual(row(o, "Medicine"), ["none", "1", 1]);
  assert.match(o.verdict, /all 3 hearts/);
  const alone = offer(anyRom!, { ...START_WORN, nurse: false }, 0x1c, 3000)!;
  assert.match(alone.verdict, /No use just now/);
  assert.doesNotMatch(JSON.stringify(alone), /for good|game over/i);
  assert.equal(alone.tone, 0);
});

test("made up, the last heart lost: medicine helps with a small Pepelogoo only", { skip: lacks(MINI) }, () => {
  const m = placed(MINI, 5, 4, 304, 208, 0);
  const from = encodeState(m.snapshot());
  for (const [stage, hearts] of [
    [0, 3],
    [2, 3],
    [3, 0],
    [0xff, 0],
  ] as const) {
    m.restore(decodeState(from) as MachineState);
    m.ram[0xde2a] = stage;
    m.ram[0xda77] = 1;
    m.ram[0xcc70]! |= 4;
    play(m, 0, 1000);
    assert.equal(held(m.ram).hearts, hearts, `stage ${stage}`);
    assert.equal(!!m.ram[0xdaa8], hearts === 0, "used up only when it helped");
  }
});

test("leaving, and talk that never opens the stands, shows nothing", { skip: lacks(MINI) }, () => {
  const m = atStands(MINI, "swords");
  tap(m, DOWN);
  tap(m, C, 30);
  let shown = 0;
  play(m, 0, 400, () => {
    if (compareView(m.ram, m.rom)) shown++;
  });
  assert.equal(shown, 0);
  // Made up: every piece hers already, so that the script goes past its stands and leaves its marks behind.
  const n = atStands(MINI, "swords");
  for (let i = 0; i < 3; i++) n.ram[0xdaf8 + 4 * i] = n.ram[0xdaf9 + 4 * i] = 0xff;
  assert.equal(compareView(n.ram, n.rom), null);
  // Made up: the same marks with the talk over.
  const o = atStands(MINI, "swords");
  o.ram[0xcc92] = 0;
  assert.equal(compareView(o.ram, o.rom), null);
});

test("a heart machine: what counts of a jar, the cheapest that fills her, and the jar then bought", { skip: lacks(MINI) }, () => {
  const m = placed(MINI, 14, 7, 960, 112, 250);
  m.ram[0xda77] = 1; // made up: two hearts lost
  assert.equal(compareView(m.ram, m.rom), null);
  tap(m, UP, 200);
  let v = view(m);
  assert.deepEqual([v.kind, v.title, v.price, v.purse], ["jar", "3 hearts", "100 gold", "150 left"]);
  assert.deepEqual(row(v, "Hearts"), ["1", "3", 1]);
  assert.deepEqual(row(v, "Hearts wasted"), ["", "1", 0]);
  tap(m, RIGHT);
  tap(m, RIGHT);
  v = view(m);
  assert.deepEqual([v.title, v.price, v.purse, v.short], ["10 hearts", "300 gold", "50 short", true]);
  assert.match([v.verdict, ...v.notes].join(" "), /100 gold/);
  tap(m, LEFT);
  tap(m, LEFT);
  tap(m, C, 40);
  assert.deepEqual([held(m.ram).hearts, held(m.ram).gold], [3, 150]);
  play(m, 0, 120);
  assert.equal(compareView(m.ram, m.rom), null, "gone with the machine");
  // Made up: on the way to another machine the last one's jars are still in memory.
  const on = m.ram.slice();
  on[0xcc92] = 15;
  assert.ok(compareView(on, m.rom));
  on[0xda73] = (on[0xda73]! + 4) & 255;
  assert.equal(compareView(on, m.rom), null);
  // Full: the machine takes nothing.
  tap(m, UP, 200);
  assert.equal(view(m).title, "Empty jar");
  tap(m, RIGHT);
  v = view(m);
  assert.match(v.verdict, /full/);
  tap(m, C, 60);
  assert.equal(held(m.ram).gold, 150);
});

/** A place on the road with nothing else about, and one enemy pinned beside Asha (made up). */
function duel(): { m: Genesis; strike: (id: number, count: number, full?: boolean) => number[] } {
  const m = placed(MINI, 5, 4, 304, 208, 0);
  const ram = m.ram;
  const e = 0x34;
  assert.ok(ram[0xb468 + e], "an enemy is here");
  play(m, RIGHT, 4);
  ram[0xda75] = ram[0xda77] = 30;
  const fresh = ram.slice();
  return {
    m,
    strike(id, count, full = false) {
      const s = gear(m.rom)!.swords[id]!;
      ram[0xde24] = id;
      ram[0xde0e] = s.stroke;
      ram[0xde0f] = s.special;
      ram[0xde13] = full && s.every ? 3 : s.every;
      ram[0xd2ee] = ram[0xd2ef] = 0;
      const harm: number[] = [];
      for (let n = 0; n < count; n++) {
        for (const q of [0x9f1a, 0xa42e, 0xb466, 0xb468, 0xb260, 0xa534]) for (let z = 0; z < 4; z++) ram[q + e + z] = fresh[q + e + z]!;
        ram[0xb468 + e] = 100;
        for (let f = 0; f < 40; f++) {
          const x = u16(ram, 0xa122) + 26;
          ram[0xa122 + e] = x >> 8;
          ram[0xa123 + e] = x & 255;
          ram[0xa226 + e] = ram[0xa226]!;
          ram[0xa227 + e] = ram[0xa227]!;
          ram[0xda77] = 30;
          play(m, f < 2 ? B : 0, 1);
        }
        harm.push(100 - ram[0xb468 + e]!);
      }
      return harm;
    },
  };
}

test("made up, an enemy pinned beside her: fifteen strokes do the average the table gives", { skip: lacks(MINI) }, () => {
  const { strike } = duel();
  for (const [id, full] of [
    [0, false],
    [1, false],
    [1, true],
    [3, false],
    [6, false],
    [6, true],
    [7, false],
  ] as const) {
    const harm = strike(id, 15, full);
    const v = offer(anyRom!, { ...START_WORN, sword: id, foes: full ? 100 : 0 }, 2, 100)!;
    assert.equal(
      String(Math.round((harm.reduce((a, b) => a + b, 0) / 15) * 100) / 100),
      row(v, "Average stroke")![0],
      `sword ${id}${full ? ", 100 foes" : ""}: ${harm.join(" ")}`,
    );
  }
});

test("made up, attacks set by hand: a shield stops each kind as often as said, every other hit costs a heart", {
  skip: lacks(MINI),
}, () => {
  const m = placed(MINI, 5, 4, 304, 208, 0);
  for (let i = 4; i < 0x100; i += 4) if (m.ram[0x9f1a + i]! & 0xe0) m.ram[0x9f1a + i] = 0;
  play(m, 0, 60);
  const from = encodeState(m.snapshot());
  const kinds = { Ordinary: 2, Fire: 4, Thunder: 8, Ice: 16 };
  for (const id of [8, 9, 12, 13, 15])
    for (const [label, bit] of Object.entries(kinds)) {
      if (id === 13 && bit > 4) continue;
      m.restore(decodeState(from) as MachineState);
      const ram = m.ram;
      const s = gear(m.rom)!.shields[id - 8]!;
      ram[0xde25] = id;
      ram[0xde10] = s.stops;
      ram[0xde15] = s.every;
      ram[0xda75] = ram[0xda77] = 30;
      const stopped: number[] = [];
      for (let n = 1; n <= 6; n++) {
        const had = ram[0xda77]!;
        ram[0xcc70]! |= bit;
        play(m, 0, 2);
        if (had === ram[0xda77]) stopped.push(n);
        else assert.equal(had - ram[0xda77]!, 1);
        play(m, 0, 200);
      }
      const says = row(offer(anyRom!, START_WORN, id, 100) ?? offer(anyRom!, { ...START_WORN, shield: 9 }, id, 100)!, label)![1];
      const every = Number(/\d+/.exec(String(says))?.[0] ?? 0);
      assert.deepEqual(stopped, every ? [1, 2, 3, 4, 5, 6].filter((n) => n % every === 0) : [], `shield ${id}, ${label}: ${says}`);
    }
});

test("made up, attacks set by hand: with the shield held up its own turn never comes, and the panel says so", { skip: lacks(MINI) }, () => {
  const m = placed(MINI, 5, 4, 304, 208, 0);
  const ram = m.ram;
  for (let i = 4; i < 0x100; i += 4) if (ram[0x9f1a + i]! & 0xe0) ram[0x9f1a + i] = 0;
  ram[0xde25] = 15;
  ram[0xde10] = 0x1e;
  ram[0xde15] = 2;
  ram[0xda75] = ram[0xda77] = 30;
  for (const [held, lost] of [
    [0, 3],
    [DOWN, 6],
  ] as const) {
    const had = ram[0xda77]!;
    for (let n = 0; n < 6; n++) {
      play(m, held, 200);
      ram[0xcc70]! |= 4;
      play(m, held, 2);
    }
    assert.equal(had - ram[0xda77]!, lost, held ? "held up" : "standing");
    play(m, 0, 200);
  }
  const notes = offer(anyRom!, START_WORN, 9, 450)!.notes.join(" ");
  assert.match(notes, /while she strikes or holds it up/);
});

test("fire is met before the volcano: a flame on Altar Road hits with it", { skip: lacks(MINI) }, () => {
  const m = placed(MINI, 5, 4, 304, 208, 0);
  m.ram[0xda75] = m.ram[0xda77] = 30;
  play(m, RIGHT, 20);
  let kinds = 0;
  play(m, 0, 900, () => {
    kinds |= m.ram[0xcc70]!;
  });
  assert.ok(kinds & 4, "a fire attack");
  assert.match(offer(anyRom!, START_WORN, 9, 450)!.notes.join(" "), /Fire is met from Altar Road on/);
});

test("the names are the copy's own; a copy in other letters gets the official English ones", { skip: NO_ROM }, () => {
  const said = (version: string) => {
    const rom = romOf(version);
    return rom ? [0, 1, 6, 8, 9, 0x12, 0x1c, 0x2a].map((id) => itemName(rom, id)) : null;
  };
  const official = [
    "Asha's Sword",
    "Khan's Sword",
    "Sword of Babel",
    "Plain Shield",
    "Flame Shield",
    "Knight's Armor",
    "Healing Medicine",
    "Map",
  ];
  const fan = ["Asha's Sword", "Hyzer Sword", "Babel Sword", "Wooden Shield", "Heat Shield", "Knight Armor", "Elixir", "Map"];
  for (const { version } of copies) {
    if (/^Official/.test(version)) assert.deepEqual(said(version), official, version);
    else if (/^Fan English/.test(version)) assert.deepEqual(said(version), fan, version);
    else if (version === "Fan French") assert.deepEqual(said(version)!.slice(0, 3), ["Epée d'Asha", "Epée Hyzer", "Epée Babel"]);
    else assert.deepEqual(said(version)!.slice(3, 6), ["Plain Shield", "Flame Shield", "Knight's Armor"], version);
  }
  assert.equal(itemName(null, 9), "Flame Shield");
});

test("no hint of the Goals sends her for medicine that Pepelogoo may no longer be able to give", () => {
  assert.doesNotMatch(GOALS.find((g) => g.id === "enter_fort")!.hint, /medicine/i);
});

/** Every sensible state of Asha against every piece on sale. */
function* offers(rom = anyRom!): Generator<{ worn: Worn; item: number; v: Mw4Compare }> {
  for (const foes of [0, 57, 100])
    for (let item = 0; item < 0x1d; item++) {
      if ((item & 0x18) === 0x18 && item !== 0x1c) continue;
      if (item > 0x14 && item < 0x1c) continue;
      const kind = item >> 3;
      for (let on = 0; on < (item === 0x1c ? 1 : kind === 2 ? 5 : 8); on++)
        for (const [hearts, blue, gold] of [
          [1, 0, 0],
          [3, 15, 999999],
        ] as const) {
          const worn: Worn = {
            ...START_WORN,
            foes,
            blue,
            gold,
            hearts,
            sword: on,
            shield: 8 + on,
            armour: 16 + Math.min(on, 4),
            owned: [255, 1, 1],
          };
          const v = offer(rom, worn, item, item === 0 ? 100 : 24500);
          if (v) yield { worn, item, v };
        }
    }
}

test("the sentence and the table agree for every piece against every piece", { skip: NO_ROM }, () => {
  let seen = 0;
  for (const { item, v } of offers()) {
    seen++;
    const dirs = v.rows.map((r) => r.cells[0]!.dir);
    const [up, down] = [dirs.some((d) => d > 0), dirs.some((d) => d < 0)];
    if (item < 8) {
      const [now, after] = row(v, "Average stroke")!.map(Number);
      assert.equal(v.tone, Math.sign(after! - now!), v.verdict);
      const share = /^(\d+)% (more|less)/.exec(v.verdict);
      const times = /^([\d.]+) times/.exec(v.verdict);
      if (times) assert.ok(Math.abs(after! / now! - Number(times[1])) < 0.1, `${now} to ${after}: ${v.verdict}`);
      if (share) assert.ok(Math.abs(Math.abs(after! / now! - 1) * 100 - Number(share[1])) < 1.01, `${now} to ${after}: ${v.verdict}`);
    } else assert.equal(v.tone, up && down ? 0 : up ? 1 : down ? -1 : 0, `${v.title}: ${v.verdict}`);
    for (const r of v.rows) {
      const c = r.cells[0]!;
      if (/^\d+$/.test(c.now) && /^\d+$/.test(c.after))
        assert.equal(c.dir, Math.sign(Number(c.after) - Number(c.now)), `${v.title} ${r.label}`);
      if (c.now === c.after) assert.equal(c.dir, 0);
    }
    // A reader who works out the strokes named finds the average.
    for (const n of v.notes) {
      const parts = /of (\d+) strokes (\d+) do (\d+) and one does (\d+)/.exec(n);
      if (parts)
        assert.equal((Number(parts[2]) * Number(parts[3]) + Number(parts[4])) / Number(parts[1]), Number(row(v, "Average stroke")![1]));
    }
    assert.doesNotMatch(JSON.stringify(v), /undefined|NaN/);
  }
  assert.ok(seen > 300, `${seen} offers`);
});

function store(): PanelStore {
  return { get: async () => null, set: async () => {}, keys: async () => [] };
}

test("the panel comes forward at the stands and goes with them, on a rewind too", { skip: lacks(MINI) }, async () => {
  const m = atStands(MINI, "swords");
  const o = await observer(store(), () => 0, m.rom);
  o.take(0, m.ram, []);
  const views = o.views();
  assert.equal(pagePanels.temporary!(views)?.id, "compare");
  assert.equal(pagePanels.temporary!(views)?.tabLabel?.(views), "Shop");
  const before = placed(MINI, 1, 12, 816, 272, 0);
  o.take(4, before.ram, [{ frame: 4, kind: "jump", fields: {}, data: new Uint8Array(0) }]);
  assert.equal(pagePanels.temporary!(o.views()), null);
  // Bought, and the talk over: the map is back.
  buy(m);
  o.take(8, m.ram, []);
  play(m, 0, 400);
  o.take(12, m.ram, []);
  assert.equal(o.views().compare ?? null, null);
});

/** Letters as wide as the widest of a system font's digits and small letters, near enough: 0.56 of the size. */
const measure: Measure = (text, px) => text.length * px * 0.56;

/** The longest names of each language the copies come in. */
const languages = [MINI, FAN, "Fan French"].flatMap((v) => romOf(v) ?? []);

test("every offer fits the handheld's lower screen whole, notes and all, at Size 3 or more", { skip: NO_ROM }, () => {
  for (const { v } of languages.flatMap((rom) => [...offers(rom)])) {
    const got = layout(v, 1228, 831, plainScales(8.13), measure);
    assert.equal(got.notes, v.notes.length, `${v.title}: ${v.notes.length} notes`);
    assert.ok(got.scales.small >= 3, v.title);
  }
});

test("beside the game on a PC and a Deck every offer reads at Size 2 or more, nothing cut; at 1920 every note is there", {
  skip: NO_ROM,
}, () => {
  // The room inside the window in the column beside the game: 1920 x 1080, a screen 1366 wide, the Deck's 1280.
  for (const [width, height] of [
    [460, 938],
    [322, 628],
    [298, 608],
  ] as const) {
    const dropped = new Set<string>();
    for (const { v } of languages.flatMap((rom) => [...offers(rom)])) {
      const got = layout(v, width, height, plainScales(3.6), measure);
      const where = `${v.title} at ${width}`;
      if (got.notes < v.notes.length) dropped.add(v.notes[got.notes]!);
      assert.ok(got.scales.small >= 2, `${where}: Size ${got.scales.small}`);
      const texts = got.ops.filter((o) => o.op === "text");
      for (const o of texts) {
        assert.ok(o.x >= 0 && o.x + measure(o.text, o.px) <= width + 1, `${where}: "${o.text}" is cut`);
        assert.ok(o.y + o.px <= height, `${where}: "${o.text}" is under the edge`);
      }
      const all = texts.map((o) => o.text).join(" ");
      for (const word of `${v.title} ${v.verdict}`.split(" ")) assert.ok(all.includes(word), `${where}: "${word}" is missing`);
    }
    if (width === 460) assert.deepEqual([...dropped], []);
  }
});

test("one screen: a box beside the stand, with the change in a few words", { skip: lacks(MINI) }, () => {
  const m = atStands(MINI, "swords");
  const v = view(m);
  assert.ok(compareHelper.label);
  assert.ok(v.place && v.brief.length);
  assert.equal(v.brief[0]!.dir, 1);
  tap(m, RIGHT);
  assert.equal(view(m).place, undefined, "nothing beside an empty stand");
});

test("one screen, 4:3: the box stays in the corner left of Exit, clear of the stands, the arrow and the question", {
  skip: lacks(MINI),
}, () => {
  const m = atStands(MINI, "armourLater");
  const places = [0, 1, 2].map(() => {
    const at = view(m).place!;
    tap(m, RIGHT);
    return at;
  });
  // The longest words any piece against any other gives, a letter 0.56 of its size wide, lines 1.15 high.
  const boxTexts = [...offers()].map(({ v }) => v.brief.map((b) => `${b.dir ? "▲ " : ""}${b.text}`).join("  "));
  for (const [width, height] of [
    [640, 480],
    [1024, 768],
    [1280, 960],
    [1920, 1440],
  ] as const) {
    const gamePx = height / 224;
    const picture = { left: (width - 256 * gamePx) / 2, top: 0, width: 256 * gamePx, height, gamePx };
    for (const place of places) {
      const first = helperBox({ picture, place, screen: { width, height }, dpr: 1 })!;
      assert.equal(first.form, "wide");
      const letter = 10 * first.size + 1;
      const pad = 2 * 0.3 * letter + 4;
      const room = first.width * CORNER_SHARE - pad;
      let lines = 1;
      for (const text of boxTexts) {
        let [at, used] = [1, 0];
        for (const word of text.split(" ")) {
          const w = (word.length + 1) * 0.56 * letter;
          assert.ok(w <= room, `"${word}" is wider than the box`);
          if (used + w > room) [at, used] = [at + 1, 0];
          used += w;
        }
        lines = Math.max(lines, at);
      }
      const drawn = lines * 1.15 * letter + pad;
      const box = helperBox({ picture, place, screen: { width, height }, dpr: 1, height: drawn })!;
      // On the console's picture the arrow ends at line 172 and Exit begins at dot 107.
      const [top, right] = [box.top / gamePx, (box.left + box.width * CORNER_SHARE - picture.left) / gamePx];
      assert.ok(top >= 173 && right <= 106, `${width}: from line ${top.toFixed(1)}, to dot ${right.toFixed(1)}, ${lines} lines`);
    }
  }
});

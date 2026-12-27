// Interstel's answer to a planet (colony.ts) and its card on the Planet page: the words on invented
// answers; then, with local game files (skipped without them), the running game: planets logged by its
// own command, and its own pay desk. Where a climate or a list of logged planets is written into memory
// the test says so: a made-up case, the judging is the game's.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { colonyRule, readColony, readEnough, sayColony } from "../colony.ts";
import type { Colony } from "../colony.ts";
import { goalLine, orePlanets } from "../companion/screen/facts.ts";
import { colonyHtml, mapHtml } from "../companion/screen/map.ts";
import { systemsHtml } from "../companion/html/systems.ts";
import { ui } from "../companion/panelstate.ts";
import { watch } from "../companion.ts";
import { CompanionFeed } from "../../../companion-kit/src/feed.ts";
import type { PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { game } from "../module.ts";
import { openPageCompanion } from "../pagecompanion.ts";
import { perilsOf } from "../perils.ts";
import { bridgeOf, planetsOutward } from "../pilot-read.ts";
import { Pilot } from "../pilot.ts";
import { ownRom00, ownRomFile } from "./ownfiles.ts";

function memoryStore(map = new Map<string, Uint8Array>()): PanelStore & { map: Map<string, Uint8Array> } {
  return {
    map,
    get: async (k) => map.get(k) ?? null,
    set: async (k, b) => void map.set(k, b.slice()),
    keys: async (p) => [...map.keys()].filter((k) => k.startsWith(p)).sort(),
  };
}

const yes: Colony = { index: 2, against: [], pays: 35000, fine: 0, nextFine: 100, logged: false, full: false };
const no: Colony = { ...yes, against: ["no oxygen", "no water"], pays: 0, fine: 100, nextFine: 20000 };

test("the words: what it pays, or the fine and why; a planet logged already and a full log say only that", () => {
  assert.deepEqual(sayColony(yes), { good: true, head: "Interstel would take it", lines: ["Pays 35,000 MU when you dock."] });
  assert.deepEqual(sayColony(no), {
    good: false,
    head: "Interstel would fine you",
    lines: ["No oxygen, no water.", "100 MU as a warning; the next one costs 20,000."],
  });
  assert.deepEqual(sayColony({ ...no, fine: 60000, nextFine: 60000 }).lines, ["No oxygen, no water.", "60,000 MU."]);
  assert.deepEqual(sayColony({ ...yes, logged: true }), { good: null, head: "Logged already", lines: [] });
  assert.deepEqual(sayColony({ ...yes, full: true }).lines, [
    "Pays 35,000 MU when you dock.",
    "The log is full: dock before you log more.",
  ]);
});

/** Two scanned planets of one system: the first crushes the ship, the second is safe; the ship is in orbit. */
function orbit(now: 1 | 2 | null, last: 1 | 2, more: object = {}) {
  const at = (index: number) => ({ key: `10,20:p${index}`, system: { x: 10, y: 20 }, x: 1000 * index, y: 0, index });
  const log = (index: number, ore: string, elements: number[], analysed = true) => ({
    ...at(index),
    number: index,
    state: "scanned",
    readouts: { ATMOSPHERE: ["X"], HYDROSPHERE: ["Y"], LITHOSPHERE: [ore], ...(analysed ? { TEMPERATURE: ["Z"], GRAVITY: ["1.0G"] } : {}) },
    minerals: { place: index, elements },
    landings: 0,
    lastLanding: null,
  });
  // Silver (16) on the deadly one, Tin (7) on the safe one, Gold (17) on one not analysed; Lead (0) the game never named.
  const planets = [log(1, "SILVER", [16, 0]), log(2, "TIN", [7, 0]), log(3, "GOLD", [17, 0], false)];
  const prices = Array.from({ length: 22 }, (_, e) => 100 + 20 * e);
  const v = {
    state: {
      location: { class: "system", inOrbit: true, galaxy: { x: 10, y: 20 }, systemObjects: [] },
      planet: now && at(now),
      lastPlanet: at(last),
      ship: { fuel: 20 },
      colony: { ...no, index: now ?? 1 },
      trade: { hold: new Array(22).fill(0), prices },
    },
    campaign: { travel: { systems: [{ key: "10,20", x: 10, y: 20, planets }] }, plan: null },
    pilot: { known: true, commands: ["scan", "analyse", "logplanet", "land"].map((id) => ({ id, label: id, off: "" })) },
    perils: { crush: [1], melts: -1 },
    goal: { id: "weapons:1", name: "Big Gun", cost: 3000, mu: 1000, room: 800, sells: false, done: false },
    stars: [],
    ...more,
  };
  return { v, size: { width: 400, height: 300, mm: 3 }, dpr: 1, art: null } as never;
}

test("a planet that crushes the ship, or whose gravity is not known, is never where the ore is; its page says so and Land stays dark", () => {
  const s = orbit(1, 1) as { v: never };
  assert.equal(goalLine(s.v, null), "Big Gun: 2,000 MU short. 8.4 cubic metres of Tin would pay the rest: 10,20 planet 2, in this system.");
  assert.deepEqual(
    orePlanets(s.v, null).map((o) => [o.planet.number, o.elements.map((e) => e.name)]),
    [[2, ["Tin"]]],
  );
  const land = /class="b grow go"[^>]*data-id="land"/;
  assert.match(mapHtml(s as never), /Landing here crushes the ship.*Interstel would fine you/);
  assert.doesNotMatch(mapHtml(s as never), land);
  assert.match(mapHtml(orbit(2, 2)), land);
  // A cartridge that cannot say makes no planet safe.
  assert.equal(orePlanets((orbit(2, 2, { perils: null }) as { v: never }).v, null).length, 0);
});

test("arriving at the next planet: neither the answer nor the last one's readings until it is known which planet it is", () => {
  const h = mapHtml(orbit(null, 2));
  assert.match(h, /Coming into orbit/);
  assert.doesNotMatch(h, /Interstel|Tin|crushes/);
  // An answer about another planet is not shown on this one's page.
  const s = orbit(2, 2) as { v: { state: { colony: Colony } } };
  assert.match(mapHtml(s as never), /Interstel would fine you/);
  s.v.state.colony.index = 1;
  assert.doesNotMatch(mapHtml(s as never), /Interstel/);
});

test("the card waits for the player's own readings, and is gone out of orbit", () => {
  assert.equal(readEnough(undefined), false);
  assert.equal(readEnough({ ATMOSPHERE: ["X"], HYDROSPHERE: ["Y"] }), false);
  assert.equal(readEnough({ ATMOSPHERE: ["X"], HYDROSPHERE: ["Y"], TEMPERATURE: ["Z"] }), true);
  assert.match(colonyHtml(yes, true), /would take it/);
  assert.equal(colonyHtml(yes, false), "");
  assert.equal(colonyHtml(null, true), "");
});

const file = ownRomFile();
const rom = file ? cartridgeImage(file) : null;
const rom00 = ownRom00();
const position = (name: string) => localPath(`runtime/dev/starflight_${name}.state`);
const have = (name: string) => (!rom ? "needs a ROM in the library" : existsSync(position(name)) ? false : "needs a saved position");

test("both revisions judge by the same rule, read from their own code; a ROM without it gives none", {
  skip: rom && rom00 ? false : "needs both ROMs",
}, () => {
  const rule = colonyRule(rom!);
  assert.deepEqual(rule, {
    hottest: 3,
    coldest: 2,
    light: 69,
    heavy: 131,
    crushing: 200,
    calm: 3,
    still: 2,
    storms: 2,
    air: [2, 15, 16, 21],
    water: [5, 21],
    minerals: 25,
    pay: 5000,
    warning: 100,
    fine: 10000,
    most: 6,
    room: 5,
  });
  assert.deepEqual(colonyRule(rom00!), rule);
  // And the planets that crush a ship.
  assert.deepEqual([perilsOf(rom!)!.crush.length, perilsOf(rom!)!.melts >= 0], [154, true]);
  const other = rom!.slice();
  other.fill(0, 0x1bb00, 0x1bd00);
  assert.equal(colonyRule(other), null);
});

const word = (m: Genesis, a: number) => (m.ram[a] << 8) | m.ram[a + 1];
const long = (m: Genesis, a: number) => word(m, a) * 65536 + word(m, a + 2);
function boot(name: string): Genesis {
  const m = new Genesis(rom!, { cartridge: readCartridge(rom!, game.cartridge), battery: true });
  m.restore(decodeState(new Uint8Array(readFileSync(position(name)))) as MachineState);
  for (let i = 0; i < 10; i++) m.runFrame();
  return m;
}
function order(m: Genesis, what: object, frames: number): void {
  const pilot = new Pilot(true);
  pilot.ask({ on: "pilot", ...what } as never);
  for (let f = 0; f < frames; f++) {
    m.setButtons(0, pilot.pad(m.ram, { buttons: 0, any: false }));
    m.runFrame();
    if (pilot.state !== "working") break;
  }
  m.setButtons(0, 0);
  for (let f = 0; f < 60; f++) m.runFrame();
}
/** Logs the planet with the game's own command: the reasons against it and its worth as the game wrote them. */
function logged(m: Genesis): { reasons: number; worth: number } | null {
  const n = m.ram[0xbc90];
  order(m, { do: "command", id: "logplanet" }, 900);
  return m.ram[0xbc90] === n + 1 ? { reasons: m.ram[0xbc7b + n], worth: m.ram[0xbc76 + n] } : null;
}
const REASONS = ["extreme heat", "extreme cold", "crushing gravity", "violent storms", "no oxygen", "no water"];

test("on the game, nothing written: the planets of one system, one taken and three refused, the same as its own log says; the starport is not judged", {
  skip: have("space_free"),
}, () => {
  const m = boot("space_free"),
    start = m.snapshot(),
    answers: string[] = [];
  for (const p of planetsOutward(m.ram)) {
    m.restore(start);
    order(m, { do: "planet", index: p.index }, 6000);
    const told = readColony(rom!, m.ram),
      done = logged(m);
    if (!done) {
      assert.equal(told, null, `planet ${p.number}`);
      continue;
    }
    assert.deepEqual(
      told!.against,
      REASONS.filter((_, i) => done.reasons & (1 << i)),
    );
    assert.equal(told!.pays, done.reasons ? 0 : 5000 * done.worth);
    assert.equal(readColony(rom!, m.ram)!.logged, true);
    answers.push(`${p.number} ${told!.against.length ? "refused" : told!.pays}`);
  }
  assert.deepEqual(answers, ["1 refused", "3 35000", "4 refused", "5 refused"]);
});

test("made-up climates, each limit and one past it, every air and every water: the same as the game's own log", {
  skip: have("orbit_planet_c"),
}, () => {
  const m = boot("orbit_planet_c"),
    start = m.snapshot(),
    at = word(m, 0xbc72);
  const cases: [number, number][] = [
    [0x16, 0x0203],
    [0x16, 0x0304],
    [0x16, 0x0302],
    ...[69, 70, 130, 131, 200, 201, 900].map((n): [number, number] => [0x12, n]),
    ...[0, 1, 2, 3, 5].map((n): [number, number] => [0x18, n]),
    ...Array.from({ length: 22 }, (_, n): [number, number] => [0x1a, n]),
    ...Array.from({ length: 22 }, (_, n): [number, number] => [0x1c, n]),
    [0x0e, 0],
    ...[0, 24, 25, 127].map((n): [number, number] => [0x0c, n]),
  ];
  let taken = 0;
  for (const [offset, value] of cases) {
    m.restore(start);
    m.ram.set([value >> 8, value & 255], at + offset);
    const told = readColony(rom!, m.ram)!,
      done = logged(m)!;
    assert.deepEqual(
      [told.against, told.pays],
      [REASONS.filter((_, i) => done.reasons & (1 << i)), done.reasons ? 0 : 5000 * done.worth],
      `${offset.toString(16)}: ${value}`,
    );
    if (!done.reasons) taken++;
  }
  assert.ok(taken > 10 && taken < cases.length - 10);
});

test("made-up lists of logged planets: the pay desk gives and takes what was told, whoever was refused before", {
  skip: have("orbit_planet_c"),
}, () => {
  /** Docks with these planets logged (reasons against each) by the distress call, whose price is left out. */
  const desk = (list: number[], before: number): number => {
    const m = boot("orbit_planet_c");
    for (const [i, reasons] of list.entries()) {
      m.ram[0xbc76 + i] = 7;
      m.ram[0xbc7b + i] = reasons;
    }
    m.ram[0xbc90] = list.length;
    m.ram[0xbc91] = before;
    const had = long(m, 0x9978);
    for (let n = 0; n < 40 && m.ram[0xc4a1] !== 1; n++) {
      const here = bridgeOf(m.ram),
        want = here.where === "crew" ? 3 : 1;
      const key = here.where === "flight" ? "C" : "row" in here && here.row < want ? "Down" : "A";
      for (let f = 0; f < 90; f++) {
        m.setButtons(0, f < 5 ? buttonMask(key) : 0);
        m.runFrame();
      }
    }
    assert.equal(m.ram[0xc4a1], 1, "in the starport");
    return (long(m, 0x9a28) - had + word(m, 0xbc6e)) | 0;
  };
  assert.equal(desk([], 0), 0);
  assert.equal(desk([0], 0), 35000);
  // What the card would say of a refused planet with these before it.
  const m = boot("orbit_planet_c");
  m.ram[word(m, 0xbc72) + 0x1b] = 0; // no air
  const told = (waiting: number[], before: number) => {
    for (const [i, reasons] of waiting.entries()) m.ram[0xbc7b + i] = reasons;
    m.ram[0xbc90] = waiting.length;
    m.ram[0xbc91] = before;
    return readColony(rom!, m.ram)!.fine;
  };
  for (const [waiting, before] of [
    [[], 0],
    [[], 1],
    [[], 8],
    [[0], 0],
    [[16, 0], 0],
    [[16, 32], 1],
  ] as [number[], number][])
    assert.equal(desk(waiting, before) - desk([...waiting, 16], before), told(waiting, before), `${waiting} after ${before}`);
});

test("the whole way by button presses: nothing of it before Analyse, then the answer, and once logged only that", {
  skip: have("orbit_planet_c"),
}, async () => {
  const m = boot("orbit_planet_c"),
    feed = new CompanionFeed(m, () => "fresh", game.atTitle!),
    w = watch(m, feed);
  w.reset();
  feed.loaded("alpha");
  const page = await openPageCompanion(
    { rom: file!, store: memoryStore(), now: () => Date.parse("2026-12-05T10:00:00Z") },
    { later: null },
  );
  let pending: HookEvent[] = [];
  const play = (id: string | null) => {
    const pilot = new Pilot(true);
    if (id) pilot.ask({ on: "pilot", do: "command", id } as never);
    for (let f = 0; f < 1500; f++) {
      const working = !!id && (!f || pilot.state === "working");
      // The command's own window is closed with C.
      m.setButtons(
        0,
        working
          ? pilot.pad(m.ram, { buttons: 0, any: false })
          : id && f > 1100 && f % 60 < 5 && bridgeOf(m.ram).where !== "flight"
            ? buttonMask("C")
            : 0,
      );
      m.runFrame();
      w.afterFrame();
      pending.push(...feed.afterFrame());
      if (f % 4 === 3) {
        page.take(m.frame, m.ram.slice(), pending);
        pending = [];
      }
    }
    const v = page.views();
    return { small: mapHtml({ v, size: { width: 400, height: 300, mm: 3 }, dpr: 1, art: null } as never), wide: systemsHtml(v, ui).html };
  };
  const both = (x: { small: string; wide: string }, is: RegExp | null) => {
    for (const h of [x.small, x.wide]) is ? assert.match(h, is) : assert.doesNotMatch(h, /Interstel|Logged already/);
  };
  both(play(null), null);
  // The Science officer may miss it (???): each Scan is a new try.
  for (let n = 0; n < 8 && !/Water/.test(play("scan").small); n++);
  const scanned = play(null);
  both({ ...scanned, small: scanned.small.replace("what Interstel would say", "") }, null);
  assert.match(scanned.small, /Analyse, and what Interstel would say of it shows here/);
  both(play("analyse"), /Interstel would take it.*Pays 35,000 MU when you dock\./);
  both(play("logplanet"), /Logged already/);
});

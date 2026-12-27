// ToeJam & Earl: module registration, level map and cover-bit readers, seen-ground observer,
// and (when a local US revision 00 ROM is present) live checks on Level 1, Level 2 and 2-player.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import { GAMES } from "../../index.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import {
  CELL_GROUND,
  CELL_UNSEEN,
  CELL_VOID,
  CELL_WATER,
  MAP_CELLS,
  MAP_COLS,
  RAM,
  classifyTile,
  coverBitCount,
  coverSeen,
  levelName,
  readPlayState,
  viewportCells,
  worldToCell,
} from "../level.ts";
import { game } from "../module.ts";
import { FOLK_STRIDE, FOLK_TABLE, nearFolk } from "../folk.ts";
import { observer } from "../panels.ts";
import {
  PRESENT_EMPTY,
  PRESENT_MYSTERY,
  PRESENT_STARTER,
  STATUS_RAM,
  maxHealthFor,
  presentName,
  readPresents,
  readStatus,
} from "../status.ts";

function memStore(): PanelStore {
  const map = new Map<string, Uint8Array>();
  return {
    async get(k) {
      return map.get(k) ?? null;
    },
    async set(k, v) {
      map.set(k, new Uint8Array(v));
    },
    async keys(prefix) {
      return [...map.keys()].filter((k) => k.startsWith(prefix)).sort();
    },
  };
}

function w16(ram: Uint8Array, addr: number, val: number): void {
  ram[addr] = (val >> 8) & 0xff;
  ram[addr + 1] = val & 0xff;
}

function syntheticPlayRam(level = 1, twoPlayer = false): Uint8Array {
  const ram = new Uint8Array(0x10000);
  // Fill map with clouds (0x52) and place a small ground island around (7..9, 11..13) and water at (2, 2).
  for (let i = 0; i < MAP_CELLS; i++) w16(ram, RAM.p1Map + i * 2, 0x0052);
  for (let r = 11; r <= 13; r++) {
    for (let c = 7; c <= 9; c++) w16(ram, RAM.p1Map + (r * MAP_COLS + c) * 2, 0x001e);
  }
  w16(ram, RAM.p1Map + (2 * MAP_COLS + 2) * 2, 0x0022);
  // Also place unseen ground far away at (17, 5) to verify fog masking.
  w16(ram, RAM.p1Map + (5 * MAP_COLS + 17) * 2, 0x0044);

  ram[RAM.p1MapLevel] = level;
  ram[RAM.p2MapLevel] = level;
  ram[RAM.p1Active] = 3;
  ram[RAM.p2Active] = twoPlayer ? 3 : 0xff;
  w16(ram, RAM.p1X, 1087);
  w16(ram, RAM.p1Y, 863);
  ram[RAM.p1Level] = level;
  if (twoPlayer) {
    w16(ram, RAM.p2X, 1151);
    w16(ram, RAM.p2Y, 863);
    ram[RAM.p2Level] = level;
  } else {
    ram[RAM.p2Level] = 99;
  }
  w16(ram, RAM.camX, 959);
  w16(ram, RAM.camY, 751);
  // Mark cover block (3, 3) visited for this level.
  ram[RAM.visitedCover + level * 7 + 3] = 0x10;
  // Seed presents, status and ship pieces so synthetic RAM reflects live play.
  ram[STATUS_RAM.p1Bucks] = 3;
  w16(ram, STATUS_RAM.p1Points, 1);
  ram[STATUS_RAM.p1Rank] = 0;
  ram[STATUS_RAM.p1Health] = 23;
  ram[STATUS_RAM.activePresent] = 0xff;
  ram[STATUS_RAM.activePresent + 1] = 0xff;
  ram.fill(PRESENT_EMPTY, STATUS_RAM.p1Presents, STATUS_RAM.p1Presents + 16);
  ram.fill(PRESENT_EMPTY, STATUS_RAM.p2Presents, STATUS_RAM.p2Presents + 16);
  ram[STATUS_RAM.presentTable + PRESENT_STARTER * 2] = PRESENT_STARTER;
  ram[STATUS_RAM.presentTable + PRESENT_STARTER * 2 + 1] = 1;
  ram[STATUS_RAM.p1Presents] = PRESENT_STARTER;
  ram[STATUS_RAM.p1Presents + 1] = PRESENT_STARTER;
  if (twoPlayer) {
    ram[STATUS_RAM.p2Bucks] = 3;
    w16(ram, STATUS_RAM.p2Points, 1);
    ram[STATUS_RAM.p2Rank] = 0;
    ram[STATUS_RAM.p2Health] = 31;
    ram[STATUS_RAM.p2Presents] = PRESENT_STARTER;
    ram[STATUS_RAM.p2Presents + 1] = PRESENT_STARTER;
  }
  for (let i = 0; i < 10; i++) ram[STATUS_RAM.shipPieces + i] = i + 2;
  return ram;
}

test("the module is listed, has Map, Presents and Status panels and accepts only US revision 00", () => {
  const entry = GAMES.find((k) => k.game.id === "toejam-and-earl");
  assert.ok(entry);
  assert.equal(game.title, "ToeJam & Earl");
  assert.equal(typeof game.wideView, "function");
  assert.ok(entry.pagePanels);
  assert.deepEqual(
    entry.pagePanels.panels.map((p) => p.id),
    ["map", "presents", "status", "earthlings", "food"],
  );

  // Synthetic image with matching serial is not accepted without matching the verified hash.
  const rom = new Uint8Array(0x100000);
  rom.set(new TextEncoder().encode("SEGA GENESIS    "), 0x100);
  rom.set(new TextEncoder().encode("GM MK-1020 -00"), 0x180);
  assert.equal(game.identify(rom).support, "not-this-game");
});

test("tile classifier, coordinate math and cover-bit lookups", () => {
  assert.equal(classifyTile(0x0052), CELL_WATER);
  assert.equal(classifyTile(0x0054), CELL_WATER);
  assert.equal(classifyTile(0x00d2), CELL_WATER); // mirrored
  assert.equal(classifyTile(0x0022), CELL_VOID);
  assert.equal(classifyTile(0x6022), CELL_VOID); // a hidden path not shown yet
  assert.equal(classifyTile(0x0122), CELL_GROUND); // a path laid over space
  assert.equal(classifyTile(0x001e), CELL_GROUND);
  assert.equal(classifyTile(0x00c2), CELL_GROUND);

  const c = worldToCell(1087, 863);
  assert.equal(Math.floor(c.cellX), 7);
  assert.equal(Math.floor(c.cellY), 12);

  const rect = viewportCells(959, 751, false);
  assert.equal(rect.x0, 6);
  assert.equal(rect.x1, 8);
  assert.equal(rect.y0, 10);
  assert.equal(rect.y1, 14);

  assert.equal(levelName(0), "Secret Level 0");
  assert.equal(levelName(1), "Level 1");
  assert.equal(levelName(26), "Funkotron");

  const ram = syntheticPlayRam(1, false);
  assert.equal(coverBitCount(ram, 1), 1);
  assert.equal(coverSeen(ram, 1, 7, 12), true);
  assert.equal(coverSeen(ram, 1, 17, 5), false);
  assert.equal(readPlayState(new Uint8Array(0x10000)), null);
});

test("observer masks unseen ground, tracks both players and resets on a new level", async () => {
  const store = memStore();
  let t = 1000;
  const obs = await observer(store, () => t);

  // Title/menu state yields level null.
  obs.take(1, new Uint8Array(0x10000), []);
  assert.equal(obs.views().level, null);

  // Level 1 in 2-player mode: starting island is seen, distant ground at (17, 5) stays unseen ('0').
  const ram1 = syntheticPlayRam(1, true);
  obs.take(2, ram1, []);
  const v1 = obs.views();
  assert.equal(v1.level, 1);
  assert.equal(v1.cells.length, MAP_CELLS);
  assert.ok(v1.seenGround > 0);
  assert.equal(v1.cells.charCodeAt(12 * MAP_COLS + 7) - 48, CELL_GROUND);
  assert.equal(v1.cells.charCodeAt(5 * MAP_COLS + 17) - 48, CELL_UNSEEN);
  assert.ok(v1.p1 && v1.p2);
  assert.equal(v1.p1.level, 1);
  assert.equal(v1.p2.level, 1);

  // Moving to Level 2 resets seen cells: previously seen (7, 12) is unseen if Level 2 camera is elsewhere.
  t += 5000;
  const ram2 = syntheticPlayRam(2, false);
  w16(ram2, RAM.camX, 128);
  w16(ram2, RAM.camY, 64);
  w16(ram2, RAM.p1X, 256);
  w16(ram2, RAM.p1Y, 128);
  ram2[RAM.visitedCover + 2 * 7 + 3] = 0;
  ram2[RAM.visitedCover + 2 * 7 + 0] = 0x80;
  obs.take(3, ram2, []);
  const v2 = obs.views();
  assert.equal(v2.level, 2);
  assert.equal(v2.p2, null);
  assert.equal(v2.cells.charCodeAt(12 * MAP_COLS + 7) - 48, CELL_UNSEEN);
  assert.equal(v2.cells.charCodeAt(2 * MAP_COLS + 2) - 48, CELL_VOID);
  obs.close?.();
});

test("a level being set up, its camera still at the corner, marks nothing as seen", async () => {
  const obs = await observer(memStore(), () => 1000);
  const ram = syntheticPlayRam(1, false);
  w16(ram, RAM.camX, 0);
  w16(ram, RAM.camY, 0);
  obs.take(1, ram, []);
  assert.equal(obs.views().cells.charCodeAt(0) - 48, CELL_UNSEEN);
  obs.close?.();
});

test("a new life's health, 100 until the game trims it, reads as a full bar", () => {
  const ram = syntheticPlayRam(1, false);
  ram[STATUS_RAM.p1Health] = 100;
  const [p1] = readStatus(ram, true, false).players;
  assert.equal(p1.health, p1.maxHealth);
  assert.equal(p1.maxHealth, 23);
});

test("presents and status readers group counts, hide unknown kinds, and cover both players", () => {
  const ram = syntheticPlayRam(2, true);
  // Set up wrapper mappings and identify ID 12 (changes label between 1P and 2P) and ID 9.
  ram[STATUS_RAM.presentTable + 3 * 2] = 11; // ID 3 unknown, wrap 11
  ram[STATUS_RAM.presentTable + 3 * 2 + 1] = 0;
  ram[STATUS_RAM.presentTable + 9 * 2] = 22; // ID 9 known
  ram[STATUS_RAM.presentTable + 9 * 2 + 1] = 1;
  ram[STATUS_RAM.presentTable + 12 * 2] = 25; // ID 12 known
  ram[STATUS_RAM.presentTable + 12 * 2 + 1] = 1;
  ram[STATUS_RAM.presentTable + PRESENT_MYSTERY * 2] = PRESENT_MYSTERY;
  ram[STATUS_RAM.presentTable + PRESENT_MYSTERY * 2 + 1] = 0;

  // P1 holds 2x starter, 2x unknown ID 3, 1x mystery, 1x known ID 12.
  ram[STATUS_RAM.p1Presents + 2] = 3;
  ram[STATUS_RAM.p1Presents + 3] = 3;
  ram[STATUS_RAM.p1Presents + 4] = PRESENT_MYSTERY;
  ram[STATUS_RAM.p1Presents + 5] = 12;
  // P2 holds 2x starter and 1x known ID 9.
  ram[STATUS_RAM.p2Presents + 2] = 9;

  // Ship pieces: 2 found (zero), one missing piece on Level 2 (P1 & P2's level).
  ram[STATUS_RAM.shipPieces + 0] = 0;
  ram[STATUS_RAM.shipPieces + 1] = 0;
  ram[STATUS_RAM.shipPieces + 2] = 2;
  // P1 rank 2 (Rank 3, max HP 23 + 8 = 31), points 120, bucks 7, wearing ID 7.
  ram[STATUS_RAM.p1Rank] = 2;
  w16(ram, STATUS_RAM.p1Points, 120);
  ram[STATUS_RAM.p1Bucks] = 7;
  ram[STATUS_RAM.p1Health] = 25;
  ram[STATUS_RAM.activePresent] = 7;

  const p2Mode = readPresents(ram, true, true);
  assert.equal(p2Mode.knownKinds, 2);
  assert.equal(p2Mode.totalKinds, 26);
  assert.equal(p2Mode.players.length, 2);
  assert.equal(p2Mode.players[0].slotsUsed, 6);
  assert.deepEqual(p2Mode.players[0].items, [
    { id: PRESENT_STARTER, wrap: null, name: "Bonus hitops", known: true, mystery: false, count: 2, look: 27 },
    { id: null, wrap: 12, name: "?????", known: false, mystery: false, count: 2, look: 11 },
    { id: null, wrap: null, name: "?????", known: false, mystery: true, count: 1, look: 26 },
    { id: 12, wrap: null, name: "Togetherness", known: true, mystery: false, count: 1, look: 25 },
  ]);
  assert.equal(p2Mode.players[1].items[1].name, "Food");

  // In 1-player mode, present ID 12 uses its 1P label.
  assert.equal(presentName(12, false), "Un-fall");
  assert.equal(presentName(12, true), "Togetherness");
  assert.equal(maxHealthFor(0, 0), 23);
  assert.equal(maxHealthFor(1, 0), 31);
  assert.equal(maxHealthFor(0, 8), 55);

  const st = readStatus(ram, true, true);
  assert.equal(st.shipFound, 2);
  assert.equal(st.shipTotal, 10);
  assert.equal(st.players.length, 2);
  assert.equal(st.players[0].rank, 3);
  assert.equal(st.players[0].nextRankPoints, 180);
  assert.equal(st.players[0].health, 25);
  assert.equal(st.players[0].maxHealth, 31);
  assert.equal(st.players[0].bucks, 7);
  assert.equal(st.players[0].points, 120);
  assert.equal(st.players[0].activePresent, "Super hitops");
  assert.equal(st.players[0].pieceOnLevel, true);

  // Secret Level 0 must never match found pieces (0) as "piece on this level".
  ram[STATUS_RAM.p1Level] = 0;
  assert.equal(readStatus(ram, true, false).players[0].pieceOnLevel, false);
});

test("what an unknown present can be is counted from what is known, and what is inside is told only when asked", () => {
  const ram = syntheticPlayRam(2, false);
  ram[STATUS_RAM.presentTable + 16 * 2] = 4; // a total bummer, not known yet
  ram[STATUS_RAM.p1Presents + 2] = 16;
  const before = readPresents(ram, true, false);
  assert.equal(before.unknown?.bad, 5);
  assert.equal(before.unknown?.good, 19);
  assert.ok(
    before.players[0].items.every((it) => it.inside === undefined),
    "nothing is given away",
  );
  assert.equal(readPresents(ram, true, false, true).players[0].items[1].inside, 16);
  ram[STATUS_RAM.presentTable + 16 * 2 + 1] = 1;
  const after = readPresents(ram, true, false);
  assert.equal(after.unknown?.bad, 4);
  assert.ok(after.unknown!.goodOdds > before.unknown!.goodOdds);
});

test("every level visited is kept, comes back with an older position, and is empty in a new game", async () => {
  const store = memStore();
  const seed = (ram: Uint8Array, level: number, value: number) => w16(ram, RAM.levelSeeds + level * 2, value);
  const one = syntheticPlayRam(1, false);
  seed(one, 1, 111);
  const obs = await observer(store, () => 1000);
  obs.take(1, one, []);
  const two = syntheticPlayRam(2, false);
  seed(two, 1, 111);
  seed(two, 2, 222);
  two[RAM.visitedCover + 7 + 3] = 0x10; // Level 1 was visited
  obs.take(2, two, []);
  assert.deepEqual(obs.views().look?.levels, [1, 2]);
  assert.equal(obs.views().look?.level, 2);
  obs.act!({ look: 1 });
  assert.equal(obs.views().look?.level, 1);
  assert.equal(obs.views().look!.land.charCodeAt(12 * MAP_COLS + 7) - 0x100, 0x1e, "its ground as it was");
  assert.equal(obs.views().look!.land.charCodeAt(5 * MAP_COLS + 17), 0, "what was not seen stays dark");
  obs.close?.();

  const again = await observer(store, () => 2000);
  again.take(1, two, []);
  assert.deepEqual(again.views().look?.levels, [1, 2], "kept until the next session");
  const fresh = syntheticPlayRam(1, false);
  seed(fresh, 1, 333);
  again.take(2, fresh, []);
  assert.deepEqual(again.views().look?.levels, [1], "another game's levels are not this one's");
  again.take(3, two, []);
  assert.deepEqual(again.views().look?.levels, [2], "Level 1's record is the new game's now; the other is still there");
});

test("a harmful one drawing near from beyond the picture is called out, a helper is not", () => {
  const rom = new Uint8Array(0x30000);
  const facts = (kind: number, harm: number, hits: number) => {
    rom[0x25f82 + kind * 38 + 0x1c] = harm;
    rom[0x25f82 + kind * 38 + 0x24] = hits;
  };
  facts(4, 8, 2);
  facts(10, 0, 2);
  const ram = syntheticPlayRam(5, false);
  ram[0xe1ac] = 5;
  ram.fill(0xff, FOLK_TABLE, FOLK_TABLE + 40 * FOLK_STRIDE);
  const stand = (slot: number, kind: number, entity: number, x: number) => {
    const a = FOLK_TABLE + slot * FOLK_STRIDE;
    ram.set([kind, entity, 5, 0], a);
    w16(ram, 0xa25a + entity * 0x80, x);
    w16(ram, 0xa25c + entity * 0x80, 863);
  };
  stand(0, 4, 5, 1087 + 220);
  stand(1, 10, 6, 1087 - 230);
  const near = nearFolk(
    rom,
    ram,
    0,
    5,
    new Map([
      ["0:0", 260],
      ["0:1", 260],
    ]),
  );
  assert.deepEqual(
    near.map((n) => [n.name, n.side, n.coming, n.touches]),
    [
      ["Dentist", "right", true, 3],
      ["Wizard", "left", false, 0],
    ],
  );
  assert.equal(nearFolk(rom, ram, 0, 5, new Map())[0].coming, false, "not on the first look");
});

const romFile = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported")?.path;

const BTN_UP = 1 << 0;
const BTN_DOWN = 1 << 1;
const BTN_LEFT = 1 << 2;
const BTN_RIGHT = 1 << 3;
const BTN_B = 1 << 4;
const BTN_A = 1 << 6;
const BTN_START = 1 << 7;

function press(m: Genesis, btn: number, hold: number, wait: number, port = 0): void {
  m.setButtons(port, btn);
  for (let i = 0; i < hold; i++) m.runFrame();
  m.setButtons(port, 0);
  for (let i = 0; i < wait; i++) m.runFrame();
}

test("live ROM: boots with sound, tracks seen ground on Level 1, resets on Level 2, and marks both players in 2P", {
  skip: !romFile ? "no ToeJam & Earl (US REV00) ROM" : false,
}, async () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));

  // 1-player run: boot -> Level 1 -> walk -> elevator to Level 2.
  const m = new Genesis(rom, { sound: true });
  for (let i = 0; i < 600; i++) m.runFrame();
  const obs = await observer(memStore(), Date.now, rom);
  obs.take(600, m.ram, []);
  assert.equal(obs.views().level, null, "title screen has no active level");
  assert.equal(obs.views().presents, null, "title screen has no presents view");
  assert.equal(obs.views().status, null, "title screen has no status view");

  press(m, BTN_START, 5, 60);
  press(m, BTN_START, 5, 60);
  press(m, BTN_DOWN, 5, 20); // 1 player
  press(m, BTN_START, 5, 60);
  press(m, BTN_START, 5, 120);

  obs.take(900, m.ram, []);
  const atStart = obs.views();
  assert.equal(atStart.level, 1);
  assert.ok(atStart.p1 && !atStart.p2);
  assert.ok(atStart.seenGround > 0, "starting island has seen ground");
  // Far island on Level 1 at (17, 5) must stay unseen.
  assert.equal(atStart.cells.charCodeAt(5 * MAP_COLS + 17) - 48, CELL_UNSEEN);
  assert.ok(atStart.status && atStart.presents);
  assert.equal(atStart.status.shipFound, 0);
  assert.equal(atStart.status.players.length, 1);
  assert.equal(atStart.status.players[0].lives, 3);
  assert.equal(atStart.status.players[0].bucks, 3);
  assert.equal(atStart.status.players[0].health, 23);
  assert.equal(atStart.status.players[0].maxHealth, 23);
  assert.equal(atStart.status.players[0].rank, 1);
  assert.equal(atStart.status.players[0].points, 1);
  assert.equal(atStart.presents.knownKinds, 0);
  assert.deepEqual(atStart.presents.players[0].items, [
    { id: PRESENT_STARTER, wrap: null, name: "Bonus hitops", known: true, mystery: false, count: 4, look: 27 },
  ]);

  const level1Start = m.snapshot();

  // Walk to the elevator on Level 1 (1392, 763) and ride to Level 2.
  for (let step = 0; step < 60; step++) {
    const s = readPlayState(m.ram);
    assert.ok(s);
    if (Math.abs(s.p1.x - 1392) <= 8 && Math.abs(s.p1.y - 800) <= 8) break;
    let btn = 0;
    if (s.p1.x < 1388) btn |= BTN_RIGHT;
    else if (s.p1.x > 1396) btn |= BTN_LEFT;
    if (s.p1.y > 804) btn |= BTN_UP;
    else if (s.p1.y < 796) btn |= BTN_DOWN;
    press(m, btn, 10, 0);
  }
  press(m, BTN_RIGHT, 15, 0);
  press(m, BTN_UP, 30, 60);
  press(m, BTN_UP, 60, 0);
  for (let f = 0; f < 600 && m.ram[RAM.p1MapLevel] === 1; f++) m.runFrame();
  assert.equal(m.ram[RAM.p1MapLevel], 2, "reached Level 2 via elevator");
  for (let f = 0; f < 420; f++) m.runFrame();
  obs.take(2000, m.ram, []);
  assert.equal(obs.views().level, 2, "observer switched and reset for Level 2");
  assert.equal(obs.views().status?.players[0].level, 2, "Status panel tracks Level 2");
  assert.deepEqual(obs.views().look?.levels, [1, 2], "Level 1 can still be looked at");
  assert.ok(obs.views().folk?.levels[0].kinds.some((k) => k.name === "Little devil" && k.harm === 2 && k.hits === 2));

  // Restore Level 1 start, walk to the present at (996, 810), confirm it appears unknown, then open it.
  m.restore(level1Start);
  for (let step = 0; step < 60; step++) {
    const s = readPlayState(m.ram);
    assert.ok(s);
    if (Math.abs(s.p1.x - 996) <= 8 && Math.abs(s.p1.y - 810) <= 8) break;
    let btn = 0;
    if (s.p1.x < 992) btn |= BTN_RIGHT;
    else if (s.p1.x > 1000) btn |= BTN_LEFT;
    if (s.p1.y > 814) btn |= BTN_UP;
    else if (s.p1.y < 806) btn |= BTN_DOWN;
    press(m, btn, 6, 0);
  }
  obs.take(2200, m.ram, []);
  const afterPickup = obs.views().presents;
  assert.ok(afterPickup);
  assert.equal(afterPickup.players[0].slotsUsed, 5, "picked up 1 unknown present on Level 1");
  assert.equal(afterPickup.players[0].items[1].known, false);
  assert.equal(afterPickup.players[0].items[1].name, "?????");
  assert.equal(afterPickup.players[0].items[1].id, null);

  // Open the presents menu (B), select slot 4 (row 2, col 0) and open it (A).
  press(m, BTN_B, 5, 30);
  press(m, BTN_DOWN, 5, 15);
  press(m, BTN_DOWN, 5, 15);
  press(m, BTN_A, 5, 120);
  obs.take(2400, m.ram, []);
  assert.equal(obs.views().presents?.knownKinds, 1, "opening unknown present marks its kind known");
  assert.ok((obs.views().status?.players[0].points ?? 0) > 1, "opening present awards points");

  // 2-player run: default menu option starts 2-player on Level 1.
  const m2 = new Genesis(rom, { sound: true });
  for (let i = 0; i < 600; i++) m2.runFrame();
  press(m2, BTN_START, 5, 60);
  press(m2, BTN_START, 5, 60);
  press(m2, BTN_START, 5, 60);
  press(m2, BTN_START, 5, 120);
  const obs2 = await observer(memStore());
  obs2.take(900, m2.ram, []);
  const v2p = obs2.views();
  assert.equal(v2p.level, 1);
  assert.ok(v2p.p1 && v2p.p2, "both players marked in 2-player mode");
  assert.equal(v2p.p1.level, 1);
  assert.equal(v2p.p2.level, 1);
  assert.equal(v2p.presents?.players.length, 2, "both players listed in 2P Presents panel");
  assert.equal(v2p.presents?.players[0].items[0].count, 2);
  assert.equal(v2p.presents?.players[1].items[0].count, 2);
  assert.equal(v2p.status?.players.length, 2, "both players listed in 2P Status panel");
  assert.equal(v2p.status?.players[0].maxHealth, 23);
  assert.equal(v2p.status?.players[1].maxHealth, 31);
});

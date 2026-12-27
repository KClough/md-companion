// Light Crusader: ROM and saved-state integration tests on the US and European verified dumps, and
// from power-on on the Japanese and Korean ones. Finds cartridges via library.ts or genesis-roms/Light Crusader, and saved
// states via shared/localdata.ts; skips cleanly only when a file is absent.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { RoomView, roomTile } from "../wideview.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { resolveConsole, versionRegister } from "../../../machine/src/game.ts";
import { decodeState, encodeState } from "../../../machine/src/state.ts";
import { sha1Hex } from "../../../machine/src/hash.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { rank } from "../../identify.ts";
import { MAIN, localPath } from "../../shared/localdata.ts";
import { SHA1_EU, SHA1_JP, SHA1_KR, SHA1_US, game, identify, region } from "../module.ts";
import { openCompanion } from "../companion.ts";
import { LANGUAGE, LANGUAGES_AT, shownNames } from "../names.ts";
import { u32 } from "../../shared/bytes.ts";
import { HERO_FOOT, HERO_Z, ITEM_NAME_COUNT, ROOM, inPlay, readJump, readNames, readStatus } from "../panels.ts";

/** Find the verified cartridges by SHA-1 (checking library.ts first, then genesis-roms/Light Crusader). */
function findRomCopies() {
  let us: Uint8Array | null = null;
  let eu: Uint8Array | null = null;
  let jp: Uint8Array | null = null;
  let kr: Uint8Array | null = null;
  const others: Uint8Array[] = [];
  const candidates: string[] = [];

  const found = findGames().find((g) => g.known.game.id === "light-crusader");
  if (found) {
    candidates.push(found.path);
    for (const c of found.copies ?? []) {
      if (!candidates.includes(c.path)) candidates.push(c.path);
    }
  }
  const subDir = join(MAIN, "genesis-roms", "Light Crusader");
  if (existsSync(subDir)) {
    for (const name of readdirSync(subDir).sort()) {
      if (/\.(gen|md|bin|smd)$/i.test(name)) {
        const p = join(subDir, name);
        if (!candidates.includes(p)) candidates.push(p);
      }
    }
  }
  for (const p of candidates) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(p)));
    const hash = sha1Hex(rom);
    if (hash === SHA1_US && !us) us = rom;
    else if (hash === SHA1_EU && !eu) eu = rom;
    else if (hash === SHA1_JP) jp = rom;
    else if (hash === SHA1_KR) kr = rom;
    else others.push(rom);
  }
  return { us, eu, jp, kr, others };
}

const { us: US_ROM, eu: EU_ROM, jp: JP_ROM, kr: KR_ROM, others: OTHER_ROMS } = findRomCopies();
const STATE_DIR = localPath("states/light-crusader");
/** The Japanese and Korean positions in the throne room are played to from power-on. */
const PLAYED: Record<string, Uint8Array | null> = { "jp-throne.state": JP_ROM, "kr-throne.state": KR_ROM };
const played = new Map<string, Uint8Array>();
const hasState = (name: string) => !!PLAYED[name] || existsSync(join(STATE_DIR, name));
function loadStateBytes(name: string): Uint8Array {
  const rom = PLAYED[name];
  if (!rom) return new Uint8Array(readFileSync(join(STATE_DIR, name)));
  if (!played.has(name)) played.set(name, encodeState(toThrone(rom).snapshot()));
  return played.get(name)!;
}

function makeMachine(rom: Uint8Array, battery?: Uint8Array): Genesis {
  const cartridge = readCartridge(rom);
  const reg = game.region?.(rom);
  const version = versionRegister(resolveConsole(reg, cartridge.regions, undefined));
  return new Genesis(rom, { render: false, sound: false, battery: battery ?? true, cartridge, version });
}

test("US and Europe dumps are both supported, Europe sets 50 Hz PAL, and altered Japanese copies are not claimed", {
  skip: US_ROM && EU_ROM ? false : "US or Europe Light Crusader ROM not found",
}, () => {
  const idUs = identify(US_ROM!);
  const idEu = identify(EU_ROM!);
  assert.equal(idUs.support, "supported");
  assert.equal(idUs.version, "US");
  assert.equal(region(US_ROM!), undefined);

  assert.equal(idEu.support, "supported");
  assert.equal(idEu.version, "Europe");
  assert.equal(region(EU_ROM!), "europe");
  assert.match(idEu.message, /50 frames a second/);

  assert.ok(rank(idUs, region(US_ROM!)) > rank(idEu, region(EU_ROM!)), "US ranks ahead of Europe");

  // Both ROMs expose identical English item and spell name tables.
  const usNames = readNames(US_ROM!);
  const euNames = readNames(EU_ROM!);
  assert.equal(usNames.items.length, ITEM_NAME_COUNT + 1);
  assert.equal(usNames.spells.length, 16);
  assert.deepEqual(usNames, euNames);

  // Altered copies with the Japanese and Korean product code are not claimed.
  for (const rom of OTHER_ROMS) {
    const serial = new TextDecoder().decode(rom.subarray(0x180, 0x18e));
    if (serial.includes("G-005545")) {
      assert.equal(identify(rom).support, "not-this-game");
    }
  }
});

test("status and floor-height readers match saved US and Europe states across Throne Room, Weapon Shop and Floor B1", {
  skip:
    US_ROM &&
    EU_ROM &&
    hasState("us-throne.state") &&
    hasState("eu-throne.state") &&
    hasState("us-shop.state") &&
    hasState("us-b1-fight.state")
      ? false
      : "ROM or saved states missing",
}, () => {
  const names = readNames(US_ROM!);

  // 1. US Throne Room
  const mUs = makeMachine(US_ROM!);
  mUs.restore(decodeState(loadStateBytes("us-throne.state")) as MachineState);
  assert.equal(inPlay(mUs.ram), true);
  const sUs = readStatus(mUs.ram, names);
  assert.equal(sUs.room, 0x0000);
  assert.equal(sUs.roomCode, "Castle and town");
  assert.deepEqual([sUs.hp, sUs.hpMax, sUs.gold], [100, 100, 200]);
  assert.deepEqual([sUs.attack, sUs.defence], [24, 10]);
  assert.equal(sUs.itemCount, 8);
  assert.equal(sUs.spellMask, 0);
  assert.equal(readJump(mUs.ram).floorUnder, 96);

  // 2. Europe Throne Room (50 Hz)
  const mEu = makeMachine(EU_ROM!);
  mEu.restore(decodeState(loadStateBytes("eu-throne.state")) as MachineState);
  assert.equal(inPlay(mEu.ram), true);
  const sEu = readStatus(mEu.ram, readNames(EU_ROM!));
  assert.equal(sEu.room, 0x0000);
  assert.deepEqual([sEu.hp, sEu.hpMax, sEu.gold], [100, 100, 200]);
  assert.equal(sEu.itemCount, 8);
  assert.equal(readJump(mEu.ram).floorUnder, 96);

  // 3. US Weapon Shop after buying a potion (gold confirmed 200 -> 165, 8 -> 9 items)
  mUs.restore(decodeState(loadStateBytes("us-shop.state")) as MachineState);
  const sShop = readStatus(mUs.ram, names);
  assert.equal(sShop.room, 0x0016);
  assert.equal(sShop.gold, 165);
  assert.equal(sShop.itemCount, 9);
  assert.ok(
    sShop.items.some((it) => it.id === 5 && it.count === 2),
    "bought item increments count to 2",
  );

  // 4. US Floor B1 after taking a hit in battle (live life confirmed 100 -> 97 while max stays 100)
  mUs.restore(decodeState(loadStateBytes("us-b1-fight.state")) as MachineState);
  const sFight = readStatus(mUs.ram, names);
  assert.equal(sFight.room, 0x0101);
  assert.equal(sFight.roomCode, "Floor B1");
  assert.deepEqual([sFight.hp, sFight.hpMax, sFight.gold], [97, 100, 200]);
  assert.equal(readJump(mUs.ram).floorUnder, 32);

  const comp = openCompanion({ rom: US_ROM!, kept: {}, keep() {} });
  const views = comp.observe(mUs.ram);
  assert.equal(views.on, true);
  assert.equal(views.status?.hp, 97);
  assert.equal(views.jump?.floorUnder, 32);
});

test("jump helper gives the exact landing frame and floor in two jumps from the throne room, on the dais and off it, on every release found", {
  skip: US_ROM && EU_ROM && hasState("us-throne.state") && hasState("eu-throne.state") ? false : "ROM or states missing",
}, () => {
  const verifyJump = (rom: Uint8Array, stateFile: string, holdDown: boolean, expectedLandingFloor: number) => {
    const m = makeMachine(rom);
    m.restore(decodeState(loadStateBytes(stateFile)) as MachineState);
    const down = holdDown ? buttonMask("Down") : 0;
    const jump = buttonMask("C");
    m.setButtons(0, down);
    for (let i = 0; i < 6; i++) m.runFrame();

    const frames: { f: number; predFrames: number; predFloor: number }[] = [];
    let landedAt = -1;
    let actualLandingFloor = -1;
    for (let f = 0; f < 90; f++) {
      m.setButtons(0, f < 4 ? down | jump : down);
      m.runFrame();
      const j = readJump(m.ram);
      if (j.airborne) {
        frames.push({ f, predFrames: j.landingFrames, predFloor: j.landingFloor });
      } else if (f > 2) {
        landedAt = f;
        actualLandingFloor = ((m.ram[HERO_Z] << 8) | m.ram[HERO_Z + 1]) - ((m.ram[HERO_FOOT] << 8) | m.ram[HERO_FOOT + 1]);
        break;
      }
    }
    assert.ok(landedAt > 30, `${stateFile}: jump landed at frame ${landedAt}`);
    assert.equal(actualLandingFloor, expectedLandingFloor);
    for (const rec of frames) {
      assert.equal(rec.predFrames, landedAt - rec.f, `${stateFile} f=${rec.f}: exact landing frame`);
      assert.equal(rec.predFloor, expectedLandingFloor, `${stateFile} f=${rec.f}: exact landing floor`);
    }
  };

  verifyJump(US_ROM!, "us-throne.state", false, 96);
  verifyJump(EU_ROM!, "eu-throne.state", false, 96);
  verifyJump(US_ROM!, "us-throne.state", true, 32);
  verifyJump(EU_ROM!, "eu-throne.state", true, 32);
  for (const [rom, state] of [
    [JP_ROM, "jp-throne.state"],
    [KR_ROM, "kr-throne.state"],
  ] as const) {
    if (!rom) continue;
    verifyJump(rom, state, false, 96);
    verifyJump(rom, state, true, 32);
  }
});

test("battery save survives a full power cycle and reloads by buttons on every release", {
  skip: US_ROM && EU_ROM && hasState("us-throne.state") && hasState("eu-throne.state") ? false : "ROM or states missing",
  timeout: 180000,
}, () => {
  const u16 = (m: Genesis, a: number) => (m.ram[a] << 8) | m.ram[a + 1];
  const dirFor = (dx: number, dy: number) => {
    const sx = dx - dy;
    const sy = dx + dy;
    let mask = 0;
    if (sx > 4) mask |= buttonMask("Right");
    else if (sx < -4) mask |= buttonMask("Left");
    if (sy > 4) mask |= buttonMask("Down");
    else if (sy < -4) mask |= buttonMask("Up");
    return mask;
  };
  const walkTo = (m: Genesis, tx: number, ty: number) => {
    const r0 = u16(m, ROOM);
    for (let i = 0; i < 600; i++) {
      const dx = tx - u16(m, 0xd02a);
      const dy = ty - u16(m, 0xd02e);
      if (Math.abs(dx) <= 6 && Math.abs(dy) <= 6) break;
      m.setButtons(0, dirFor(dx, dy));
      m.runFrame();
      if (u16(m, ROOM) !== r0) {
        m.setButtons(0, 0);
        for (let w = 0; w < 90; w++) m.runFrame();
        return;
      }
    }
    m.setButtons(0, 0);
  };
  const tap = (m: Genesis, btn: string, hold = 4, wait = 30) => {
    m.setButtons(0, buttonMask(btn));
    for (let i = 0; i < hold; i++) m.runFrame();
    m.setButtons(0, 0);
    for (let i = 0; i < wait; i++) m.runFrame();
  };

  for (const [label, rom, stateFile] of [
    ["US", US_ROM!, "us-throne.state"],
    ["Europe", EU_ROM!, "eu-throne.state"],
    ["Japan", JP_ROM, "jp-throne.state"],
    ["Korea", KR_ROM, "kr-throne.state"],
  ] as const) {
    if (!rom) continue;
    const m = makeMachine(rom);
    m.restore(decodeState(loadStateBytes(stateFile)) as MachineState);
    // Walk from Throne Room ($0000) to Castle Save Room ($0003) and step on the save pad.
    walkTo(m, 192, 340);
    walkTo(m, 192, 528);
    walkTo(m, 16, 528);
    walkTo(m, 112, 400);
    walkTo(m, 16, 400);
    walkTo(m, 128, 128);
    for (let i = 0; i < 40; i++) m.runFrame();
    tap(m, "C", 4, 30);
    tap(m, "B", 4, 30);
    tap(m, "C", 4, 30);
    tap(m, "C", 4, 40);

    const sram = m.battery?.slice();
    assert.ok(sram && sram.length === 8192, `${label}: 8 KB battery SRAM written`);
    assert.ok(
      sram.some((b) => b !== 0 && b !== 0xff),
      `${label}: SRAM holds save data`,
    );

    // Boot a brand-new machine with only the saved SRAM and load Slot 1 by buttons.
    const m2 = makeMachine(rom, sram);
    for (let i = 0; i < 900; i++) m2.runFrame();
    let loaded = false;
    for (let step = 0; step < 30; step++) {
      tap(m2, step < 3 ? "Start" : "C", 6, 60);
      if (inPlay(m2.ram) && u16(m2, ROOM) === 0x0003) {
        loaded = true;
        break;
      }
    }
    assert.equal(loaded, true, `${label}: reloaded into Castle Save Room $0003 after power cycle`);
    const st = readStatus(m2.ram, readNames(rom));
    assert.deepEqual([st.hp, st.hpMax, st.gold], [100, 100, 200]);
  }
});

/** Through the opening to the throne room, until David answers the pad. */
function toThrone(rom: Uint8Array): Genesis {
  const m = makeMachine(rom);
  pressThroughTitles(m);
  const hold = (button: string, frames: number) => {
    m.setButtons(0, button ? buttonMask(button) : 0);
    for (let i = 0; i < frames; i++) m.runFrame();
  };
  for (let i = 0; i < 120; i++) {
    hold("C", 6);
    hold("", 30);
    if (((m.ram[ROOM] << 8) | m.ram[ROOM + 1]) !== 0 || !inPlay(m.ram)) continue;
    const before = m.snapshot();
    const y = readJump(m.ram).y;
    hold("Down", 20);
    const free = readJump(m.ram).y !== y;
    m.restore(before);
    if (free && !readJump(m.ram).airborne) break;
  }
  hold("", 60);
  return m;
}

/**
 * Names as the cartridges show them, by item number. They are the game's text, so they are kept in a
 * private file outside the repository; without it the test that needs them is skipped and says so.
 */
interface ShownNames {
  japan: Record<string, string>;
  korea: Record<string, string>;
  /** By the language's place in the European cartridge's list. */
  europe: Record<string, Record<string, string>>;
}
const NAMES_FILE = localPath("expected/light-crusader/names.json");
const SHOWN: ShownNames | null = existsSync(NAMES_FILE) ? JSON.parse(readFileSync(NAMES_FILE, "utf8")) : null;

/** Start and C in turn from power-on until play starts. */
function pressThroughTitles(m: Genesis): void {
  for (let f = 0; f < 8000 && !inPlay(m.ram); f++) {
    m.setButtons(0, f % 36 < 6 ? buttonMask(f % 72 < 36 ? "Start" : "C") : 0);
    m.runFrame();
  }
}

test("Japan and Korea are recognised and start on a Japanese console, with the player's own choice first", {
  skip: !JP_ROM || !KR_ROM || !US_ROM,
  timeout: 120000,
}, () => {
  for (const [rom, version] of [
    [JP_ROM!, "Japan"],
    [KR_ROM!, "Korea"],
  ] as const) {
    const id = identify(rom);
    assert.equal(id.support, "supported");
    assert.equal(id.version, version);
    assert.equal(id.extras, undefined);
    assert.doesNotMatch(id.message, /50 frames/);
    assert.ok(rank(identify(US_ROM!), region(US_ROM!)) > rank(id, region(rom)), "the US copy is still preferred");
    const console = (setting?: string) => resolveConsole(region(rom), readCartridge(rom).regions, setting);
    assert.equal(console(), "japan");
    assert.equal(console("60"), "overseas");
    assert.equal(console("50"), "europe");
    assert.equal(console("japan"), "japan");

    // Auto reaches play; the 60 setting still gives the console that stops at the game's own screen.
    const auto = makeMachine(rom);
    pressThroughTitles(auto);
    assert.ok(inPlay(auto.ram), version + " plays in Auto");
    assert.equal(auto.vdp.linesPerFrame, 262);
    const overseas = new Genesis(rom, { battery: true, version: versionRegister(console("60")) });
    pressThroughTitles(overseas);
    assert.equal(inPlay(overseas.ram), false);

    // A changed copy keeps the plain player.
    const changed = rom.slice();
    changed[0x30000] ^= 1;
    assert.equal(identify(changed).support, "not-this-game");
    assert.equal(region(changed), undefined);

    // Every place that has a name has a whole one.
    const names = shownNames(rom, auto.ram)!;
    for (let i = 1; i <= 0x57; i++) if (i < 0x24 || (i > 0x26 && i < 0x39) || i > 0x3f) assert.ok(names.items[i], version + " item " + i);
    const card = openCompanion({ rom, kept: {}, keep() {} }).observe(auto.ram).status!;
    assert.equal(card.items[0].name, names.items[5]);
    assert.deepEqual([card.hp, card.hpMax, card.gold, card.itemCount], [100, 100, 200, 8]);
  }
});

test("Names follow the language chosen in the European game", { skip: !EU_ROM, timeout: 60000 }, () => {
  const m = makeMachine(EU_ROM!);
  pressThroughTitles(m);
  assert.deepEqual(shownNames(EU_ROM!, m.ram)!.items.slice(1, 0x24), readNames(EU_ROM!).items.slice(1, 0x24));
  assert.deepEqual(shownNames(EU_ROM!, m.ram)!.spells, readNames(EU_ROM!).spells);
  const ram = m.ram.slice();
  const list = u32(EU_ROM!, LANGUAGES_AT);
  const seen = new Set<string>();
  for (const i of [2, 3, 4]) {
    ram.set(EU_ROM!.subarray(list + i * 4, list + i * 4 + 4), LANGUAGE);
    seen.add(shownNames(EU_ROM!, ram)!.items[7]);
  }
  assert.equal(seen.size, 3, "each language has its own");
  ram.fill(0, LANGUAGE, LANGUAGE + 4);
  assert.equal(shownNames(EU_ROM!, ram), null);
});

test("Names are the ones the game's own menu shows, in Japanese, Korean, German, Spanish and French", {
  skip: !SHOWN
    ? "the private file of expected names, local/expected/light-crusader/names.json, is not here"
    : JP_ROM && KR_ROM && EU_ROM
      ? false
      : "the Japanese, Korean or European ROM not found",
  timeout: 60000,
}, () => {
  let checked = 0;
  const check = (names: { items: string[] }, wanted: Record<string, string>) => {
    for (const [i, name] of Object.entries(wanted)) {
      assert.equal(names.items[Number(i)], name);
      checked++;
    }
  };
  for (const [rom, wanted] of [
    [JP_ROM!, SHOWN!.japan],
    [KR_ROM!, SHOWN!.korea],
  ] as const) {
    const m = makeMachine(rom);
    pressThroughTitles(m);
    check(shownNames(rom, m.ram)!, wanted);
  }
  const m = makeMachine(EU_ROM!);
  pressThroughTitles(m);
  const ram = m.ram.slice();
  const list = u32(EU_ROM!, LANGUAGES_AT);
  for (const [i, wanted] of Object.entries(SHOWN!.europe)) {
    ram.set(EU_ROM!.subarray(list + Number(i) * 4, list + Number(i) * 4 + 4), LANGUAGE);
    check(shownNames(EU_ROM!, ram)!, wanted);
  }
  assert.ok(checked >= 7, "the private file holds two names each for Japan and Korea and one for each language");
});

test("Starting gold changes new files on every release", { skip: !US_ROM || !EU_ROM, timeout: 120000 }, () => {
  for (const rom of [US_ROM!, EU_ROM!, JP_ROM, KR_ROM]) {
    if (!rom) continue;
    const rule = game.houseRules![0];
    assert.equal(rule.patchFor!(new Uint8Array(rom.length)), null);
    for (const on of [false, true]) {
      const m = makeMachine(rom);
      if (on) assert.equal(m.applyPatch(rule.patchFor!(rom)!), "done");
      pressThroughTitles(m);
      assert.ok(inPlay(m.ram));
      assert.equal(readStatus(m.ram, readNames(rom)).gold, on ? 400 : 200);
    }
  }
});

test("Whole room agrees with the jump window and the opening hint clears on B1", {
  skip: !US_ROM || !EU_ROM || !["us-throne", "eu-throne", "us-shop", "us-b1-fight"].every((n) => hasState(n + ".state")),
}, () => {
  for (const name of ["us-throne", "eu-throne", "us-shop", "us-b1-fight"]) {
    const rom = name === "eu-throne" ? EU_ROM! : US_ROM!;
    const m = makeMachine(rom);
    m.restore(decodeState(loadStateBytes(name + ".state")) as MachineState);
    const comp = openCompanion({ rom, kept: {}, keep() {} });
    const { jump, map, goal } = comp.observe(m.ram);
    assert.ok(jump && map);
    assert.equal(map.length, 1600);
    assert.equal(Boolean(goal), name !== "us-b1-fight");
    const x = jump.x >> 4,
      y = jump.y >> 4;
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        if (x + dx >= 0 && x + dx < 40 && y + dy >= 0 && y + dy < 40)
          assert.equal(map[(y + dy) * 40 + x + dx], jump.grid[(dy + 4) * 9 + dx + 4]);
      }
    assert.equal(map[y * 40 + x], jump.floorUnder);
  }
});

test("the room stream reads both halves of a pair at a signed offset and clips outside the grid", () => {
  const r = new Uint8Array(65536);
  r[0xf00] = 1;
  r.set([255, 253], 0x1080);
  r.set([0x21, 0x23, 0x84, 0x56], 0x4ffc);
  assert.equal(roomTile(r, 0, 0, 0), 0x2123);
  assert.equal(roomTile(r, 0, 1, 0), 0x8456);
  assert.equal(roomTile(r, 1, 0, 0), 0);
  assert.equal(roomTile(r, 0, 256, 0), 0);
  assert.equal(roomTile(r, 0, 0, 128), 0);
});

for (const name of ["us-throne", "eu-throne", "us-shop", "us-b1-fight", "jp-throne", "kr-throne"]) {
  const rom = { us: US_ROM, eu: EU_ROM, jp: JP_ROM, kr: KR_ROM }[name.slice(0, 2)];
  const file = name + ".state";
  test("Fill checks both scrolling planes, console pixels and work RAM in " + name, { skip: !rom || !hasState(file) }, (t) => {
    const make = () => {
      const m = new Genesis(rom!, {
        render: drawWide,
        battery: true,
        version: versionRegister(resolveConsole(region(rom!), "", undefined)),
      });
      m.restore(decodeState(loadStateBytes(file)) as MachineState);
      return m;
    };
    const m = make(),
      plain = make();
    const view = game.wideView!(m);
    assert.ok(view instanceof RoomView);
    const r = wideRenderer(m)!,
      p = wideRenderer(plain)!;
    view.viewWidth = 480;
    view.viewHeight = 320;
    const jump = name.endsWith("throne");
    const hidden: number[] = [];
    let left = 0,
      below = 0;
    for (let i = 0; i < 140; i++) {
      const pad = jump && i < 70 ? buttonMask(i >= 6 && i < 10 ? "Down+C" : "Down") : 0;
      view.panelsAtEdges = i < 80;
      view.beforeFrame();
      for (const machine of [m, plain]) {
        machine.setButtons(0, pad);
        machine.runFrame();
      }
      assert.ok(r.mapDrawn, name + " frame " + i);
      assert.equal(r.outWidth, 480);
      if (!i && jump) {
        // Remember four complete rows of the lower margin before the jump.
        left = (view.originX[1] + 7) >> 3;
        below = (view.originY[1] + 224 + 7) >> 3;
        for (let layer = 0; layer < 2; layer++)
          for (let y = below; y < below + 4; y++) for (let x = left; x < left + 39; x++) hidden.push(view.tile(layer, x, y));
      }
      if (i % 20 === 0) {
        for (let y = 0; y < 224; y++) {
          const moved = i < 80 && y < 32;
          const at: number = moved ? y * r.outWidth : (y + r.top) * r.outWidth + r.left;
          assert.deepEqual(r.pixels.subarray(at, at + 320), p.pixels.subarray(y * 320, y * 320 + 320));
        }
      }
    }
    assert.deepEqual(m.ram, plain.ram);
    assert.ok(r.pixels.some((c, i) => (i % 480 < 80 || i % 480 >= 400) && (c & 0xffffff) !== 0));
    if (jump) {
      assert.ok(below * 8 >= view.originY[1] + 32 && (below + 4) * 8 <= view.originY[1] + 224);
      assert.equal((view.originX[1] + 7) >> 3, left);
      assert.ok(hidden.some(Boolean));
      let checked = 0;
      for (let layer = 0; layer < 2; layer++)
        for (let y = below; y < below + 4; y++)
          for (let x = left; x < left + 39; x++) assert.equal(hidden[checked++], r.mapPlaneEntry(layer, x, y));
      t.diagnostic(checked + " margin entries agree after scrolling");
      m.setButtons(0, buttonMask("Start"));
      for (let i = 0; i < 6; i++) m.runFrame();
      m.setButtons(0, 0);
      for (let i = 0; i < 60; i++) m.runFrame();
      view.beforeFrame();
      assert.equal(view.scene, "console");
      assert.equal(r.outWidth, 320);
    }
  });
}

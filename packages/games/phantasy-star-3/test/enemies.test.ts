// The enemies in battle, decoded from the saved first random battle. Needs the ROM (names and
// full hit points) and the saved battle.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { u16, u32 } from "../../shared/bytes.ts";
import { localPath } from "../../shared/localdata.ts";
import { BATTLE_SCENE, ENEMY_OBJECTS, enemiesView, partyView, SCENE } from "../panels.ts";
import { openCompanion } from "../companion/pagepanels.ts";

for (const position of ["battle-first-random", "battle-knife-held", "open-field-near-start"]) {
  const file = localPath(`states/phantasy-star-3/${position}.state`);
  test(`Rhys shows zero TP despite stored points at ${position}`, { skip: !existsSync(file) }, () => {
    const { ram } = decodeState(new Uint8Array(readFileSync(file))) as MachineState;
    const [rhys] = partyView(ram);
    const record = new DataView(ram.buffer, ram.byteOffset + 0xc080);
    assert.deepEqual([record.getUint8(0x3e), record.getUint16(0x30), record.getUint16(0x34)], [1, 8, 8]);
    assert.deepEqual([rhys.tp, rhys.tpMax], [0, 0]);
  });
}

const found = findGames().find((g) => g.known.game.id === "phantasy-star-3");
const STATE = localPath("states/phantasy-star-3/battle-first-random.state");
const skip = !found
  ? "no Phantasy Star III ROM found"
  : !existsSync(STATE)
    ? "needs states/phantasy-star-3/battle-first-random.state"
    : false;

test("the first random battle shows its two enemies with names and hit points", { skip }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const ram = (decodeState(new Uint8Array(readFileSync(STATE))) as MachineState).ram;
  const logic = openCompanion({ rom, kept: {}, keep() {} });
  assert.deepEqual(logic.observe(ram).enemies, [
    { name: "Chirper", hp: 10, hpMax: 10 },
    { name: "Chirper", hp: 10, hpMax: 10 },
  ]);
  assert.equal(logic.observe(new Uint8Array(0x10000)).enemies, undefined, "out of battle: no enemies");
});

// While a technique plays, its effect takes a place in the enemies' table with no name and no data.
test("only the battle's own enemies are shown while an enemy uses a technique", { skip }, () => {
  const m = new Genesis(new Uint8Array(readFileSync(found!.path)), { render: false, sound: false });
  m.restore(decodeState(new Uint8Array(readFileSync(STATE))) as MachineState);
  const fight = buttonMask("C");
  let effects = 0;
  for (let frame = 0; frame < 6000 && u16(m.ram, SCENE) === BATTLE_SCENE; frame++) {
    m.setButtons(0, frame % 40 < 3 ? fight : 0);
    m.runFrame();
    if (u16(m.ram, SCENE) !== BATTLE_SCENE) break;
    let real = 0;
    for (let o = ENEMY_OBJECTS; o < ENEMY_OBJECTS + 8 * 0x40; o += 0x40) {
      if (!(m.ram[o] & 0x80)) continue;
      if (u32(m.ram, o + 0x34) || u32(m.ram, o + 0x3c)) real++;
      else effects++;
    }
    const shown = enemiesView(m.ram, m.rom);
    assert.equal(shown.length, real, `frame ${frame}`);
    for (const e of shown) assert.deepEqual([e.name, e.hpMax], ["Chirper", 10], `frame ${frame}`);
  }
  assert.ok(effects > 0, "a technique was used");
});

test("an object in the enemies' table with no name and no data is not an enemy", () => {
  const rom = new Uint8Array(0x1000);
  rom.set([0x41, 0x62, 0xfc], 0x300);
  rom[0x40b] = 12;
  rom[0x0a] = 2;
  const ram = new Uint8Array(0x10000);
  ram[ENEMY_OBJECTS] = 0x80;
  ram.set([0, 7, 0, 0, 3, 0], ENEMY_OBJECTS + 0x32);
  ram.set([0, 0, 4, 0], ENEMY_OBJECTS + 0x3c);
  ram[ENEMY_OBJECTS + 0x40] = 0x80;
  assert.deepEqual(enemiesView(ram, rom), [{ name: "Ab", hp: 7, hpMax: 12 }]);
});

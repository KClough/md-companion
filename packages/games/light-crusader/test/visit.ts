// For the tests only: a game from a saved position, walked by presses, and the made-up parts (gold, a
// bag, a room far from the last one) that no press reached. Made-up things are named so where used.

import { existsSync, readFileSync } from "node:fs";
import { versionRegister } from "../../../machine/src/game.ts";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { sha1Hex } from "../../../machine/src/hash.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { s16, u16, u32 } from "../../shared/bytes.ts";
import { localPath } from "../../shared/localdata.ts";

const copies = findGames().find((g) => g.known.game.id === "light-crusader")?.copies ?? [];
export const roms = new Map(copies.map((c) => cartridgeImage(new Uint8Array(readFileSync(c.path)))).map((rom) => [sha1Hex(rom), rom]));
const file = (name: string) => localPath(`states/light-crusader/${name}.state`);
export const hasState = (name: string) => existsSync(file(name));

export function start(rom: Uint8Array, state: string): Genesis {
  const m = new Genesis(rom, { render: false, battery: true, version: versionRegister("overseas") });
  m.restore(decodeState(new Uint8Array(readFileSync(file(state)))) as MachineState);
  return m;
}

/** "Up+Left*20 -*30 C*4": a button held for so many frames, "-" for none. */
export function press(m: Genesis, keys: string, each?: () => void): void {
  for (const word of keys.split(/\s+/).filter(Boolean)) {
    const [button, count] = word.split("*");
    for (let i = 0; i < Number(count ?? 1); i++) {
      m.setButtons(0, button === "-" ? 0 : buttonMask(button!));
      m.runFrame();
      each?.();
    }
  }
}

/** Made up: David stands in another room, by the door the game itself would bring him through. */
export function jumpTo(m: Genesis, room: number): void {
  const rom = m.rom;
  let table = -1;
  for (let at = 0x6000; at < 0x8000; at += 2) if (u32(rom, at) === 0x41fa0014 && u32(rom, at + 4) === 0xb0586408) table = at + 0x16;
  const rooms = u32(rom, table + 2 + (room >> 8) * 4);
  let p = rooms + (room & 0xff) * 4 + 2;
  p += s16(rom, p);
  while ((u16(rom, p) & 0xf000) !== 0xc000) p += u16(rom, p) & 0x8000 ? 8 : 6;
  const door = u16(rom, p + 2) & 0xfff;
  m.ram.set([door >> 8, door & 255], 0xf018);
  m.ram.set([m.ram[0xd058]!, m.ram[0xd059]!], 0xf010);
  m.ram.set([0, 2], 0xea06);
  press(m, "-*260");
}

/** Made up: gold, the bag, gear owned and life. */
export function give(m: Genesis, what: { gold?: number; bag?: number[]; owned?: [number, number, number]; life?: number }): void {
  if (what.gold !== undefined) m.ram.set([what.gold >> 8, what.gold & 255], 0xf028);
  if (what.bag) m.ram.fill(0, 0xf100, 0xf130).set(what.bag, 0xf100);
  if (what.owned) m.ram.set(what.owned, 0xf134);
  if (what.life !== undefined) m.ram.set([what.life >> 8, what.life & 255], 0xd058);
}

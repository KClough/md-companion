// Holds spoilers. Makes the three Floor B1 positions the tests start from, on the US cartridge, by
// replaying b1-buttons.txt from power-on: beside a chest (us-b1-chest), on top of the tower
// (us-b1-tower) and facing the first great enemy (us-b1-boss). Only buttons, never a write to memory.
//
//   node packages/games/light-crusader/bot/b1states.ts [folder]
//
// Without a folder they go to local/states/light-crusader/ of this checkout. Each file's SHA-1 is
// printed, and compared with local/states/light-crusader/b1-checksums.json when there is one: a
// difference ends with an error. A file already there that differs is left alone, also an error.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { versionRegister } from "../../../machine/src/game.ts";
import { sha1Hex } from "../../../machine/src/hash.ts";
import { encodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { ROOT, localPath } from "../../shared/localdata.ts";
import { SHA1_US } from "../module.ts";

const rom = (findGames().find((g) => g.known.game.id === "light-crusader")?.copies ?? [])
  .map((c) => cartridgeImage(new Uint8Array(readFileSync(c.path))))
  .find((image) => sha1Hex(image) === SHA1_US);
if (!rom) throw new Error("the US Light Crusader cartridge is not in the library");

const folder = process.argv[2] ?? join(ROOT, "local/states/light-crusader");
const sums = localPath("states/light-crusader/b1-checksums.json");
const expected: Record<string, string> = existsSync(sums) ? JSON.parse(readFileSync(sums, "utf8")) : {};
mkdirSync(folder, { recursive: true });

const machine = new Genesis(rom, { render: false, battery: true, version: versionRegister("overseas") });
const words = readFileSync(join(import.meta.dirname, "b1-buttons.txt"), "utf8")
  .split("\n")
  .filter((line) => !line.startsWith("#"))
  .join(" ")
  .split(/\s+/)
  .filter(Boolean);
let frame = 0;
for (const word of words) {
  if (word.startsWith("=")) {
    const name = word.slice(1);
    const bytes = encodeState(machine.snapshot());
    const sum = sha1Hex(bytes);
    const file = join(folder, name + ".state");
    const right = expected[name];
    const kept = existsSync(file) && sha1Hex(new Uint8Array(readFileSync(file))) !== sum;
    if (!existsSync(file)) writeFileSync(file, bytes);
    if (kept || (right && right !== sum)) process.exitCode = 1;
    const verdict = right ? (right === sum ? "as recorded" : "DIFFERS from the record") : "no record to compare with";
    console.log(`${name} frame ${frame} SHA-1 ${sum}: ${verdict}${kept ? "; another file of that name was there and was left alone" : ""}`);
    continue;
  }
  const [button, count] = word.split("*");
  machine.setButtons(0, button === "-" ? 0 : buttonMask(button));
  for (let i = 0; i < Number(count); i++, frame++) machine.runFrame();
}

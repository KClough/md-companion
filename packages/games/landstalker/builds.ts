// Which copies of Landstalker get the wide view, the panels and the Tweaks, by what their code says.
//
// Two cartridges are known: the US one and the French one ("Le Trésor du Roi Nole"). Work RAM, the
// walkers and the two tables the wide view reads ($A77E, $B77E) are at the same places in both; the
// French letter routine lies $16 bytes further on and its font has accented letters. Both were
// compared byte for byte at the places named here.
//
// A changed copy of either (a fan translation) is known by the same places, never by its checksum:
// the next version of a translation is then known too. A cartridge of another country fits neither
// and plays with the console's own picture until somebody has checked it.

import type { GameIdentity, GameModule } from "../../machine/src/game.ts";
import { identifyCartridge, sameLayoutCode } from "../identify.ts";
import type { CartridgeFacts } from "../identify.ts";

/** Code and tables at the same place in both cartridges. */
const BOTH = [
  { at: 0x19b8, hex: "4a3900ff11466b0e082d0006000467000080600005b0082d" }, // one direction alone
  { at: 0x1a48, hex: "4a7900ff12de660808b9000700ff1146322d001c303900ff" }, // the up-right walker
  { at: 0xa77e, hex: "40006004408060844084608841046108" }, // where a cell of the picture is
  { at: 0xaf7e, hex: "4460646444e064e444e464e845646568" },
  { at: 0xb77e, hex: "00150016001700180019001a001b001c" }, // the cursor's cell
  { at: 0xbb7e, hex: "01600161016201630164016501660167" },
];
const LOAD_FONT = "207900022e84d1c7"; // movea.l (MainFontPtr).l,a0; adda.l d7,a0

const facts = (layoutOf: string, own: { at: number; hex: string }[]): CartridgeFacts => ({
  title: "Landstalker",
  productCodes: ["MK-1353"],
  romSize: 0x200000,
  verified: {},
  layoutOf,
  layoutSamples: [...BOTH, ...own],
});
// The US letters' place would fit another English cartridge too, so its header has to say US as well.
export const US = facts("US", [
  { at: 0x23644, hex: LOAD_FONT },
  { at: 0x1f0, hex: "55" },
]);
export const FRENCH = facts("French", [{ at: 0x2365a, hex: LOAD_FONT }]);

/**
 * The French fan translation walks by its own table: the pad's reader at $18FC jumps to a new
 * routine, which picks one of 32 addresses. Answers that table's place, or null where the game
 * still uses its own. Its walkers are the game's, and each direction alone always walks one way.
 */
const PAD_READER = 0x18fc;
const OWN_WALK = "103900ff0f8e4bf900ff54000240000f4a7900ff12de660e123900ff114602010002e7098001e5082f3b00044e75";
export function ownWalkTable(rom: Uint8Array): number | null {
  if (rom[PAD_READER] !== 0x4e || rom[PAD_READER + 1] !== 0xf9) return null;
  const at = ((rom[PAD_READER + 2]! << 24) | (rom[PAD_READER + 3]! << 16) | (rom[PAD_READER + 4]! << 8) | rom[PAD_READER + 5]!) >>> 0;
  const table = at + OWN_WALK.length / 2;
  if (table + 32 * 4 > rom.length) return null;
  for (let i = 0; i < OWN_WALK.length / 2; i++) if (rom[at + i] !== Number.parseInt(OWN_WALK.slice(i * 2, i * 2 + 2), 16)) return null;
  return table;
}

/** The catalogue's answer for a checked cartridge; any other copy by where its code is. */
export function identifyWith(catalogue: GameModule["identify"]): (rom: Uint8Array) => GameIdentity {
  return (rom) => {
    const id = catalogue(rom);
    if (id.support === "supported" || id.support === "not-this-game") return id;
    // Neither fits: the US facts, whose samples then say "no wide view or Tweaks".
    if (!sameLayoutCode(FRENCH, rom)) return identifyCartridge(US, rom);
    return { ...identifyCartridge(FRENCH, rom), version: ownWalkTable(rom) === null ? "French, changed copy" : "French fan translation" };
  };
}

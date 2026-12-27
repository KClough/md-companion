// Light Crusader (Sega Genesis / Mega Drive): the US, European, Japanese and Korean releases, with a
// wide view, a starting-gold Tweak, a jump helper and a status panel (companion.ts, host.ts,
// companion/). Pure, so the same file runs in Node and in the browser page.
//
// All four verified dumps run the same program with the same work-RAM layout; the code sits a few
// bytes apart. `region()` names the console each one asks for: Europe a PAL one (50 Hz), Japan and
// Korea a Japanese one (60 Hz). On an overseas 60 Hz console the last two stop at their own
// "for use only with" screen. Every header declares 8 KB battery-backed SRAM on the odd bytes at
// $200001-$203FFF, which the machine reads directly without a cartridge override.

import { RoomView } from "./wideview.ts";
import { startingGold } from "./houserules.ts";
import { lcStyleWatch } from "./gamestyle.ts";
import type { ConsoleRegion, GameIdentity, GameModule } from "../../machine/src/game.ts";
import { sha1Hex } from "../../machine/src/hash.ts";
import { ascii, coreFingerprint, identifyCartridge } from "../identify.ts";
import type { CartridgeFacts } from "../identify.ts";

/** The product code in the US and European headers ("GM MK-01187-00"). */
export const PRODUCT_CODE = "MK-01187";
/** The one in the Japanese and Korean headers ("GM G-005545-00"). */
export const PRODUCT_CODE_ASIA = "G-005545";
/** The cartridge image size: 2 MB. */
export const ROM_SIZE = 0x200000;

/** The verified ("[!]") dumps, by SHA-1 of the whole file. US is listed first, the one a library with several prefers. */
export const SHA1_US = "DF58FBCBEDE4B9659740B5505641D4CC7DD1B7F8";
export const SHA1_EU = "4352AE7BA1316E4384C4632BE80F2FE277443F51";
export const SHA1_JP = "2B8C0931C33C143D41EF7CFF6A8DBB9B8351D613";
export const SHA1_KR = "0F018F95B4933BB5B3B3A91CEE8B9A8ECB376942";

/** Core fingerprints (SHA-1 of the 2 MB image with the $100-$1FF header zeroed). */
export const CORE_US = "B02876C2CAF60278BE1F74C14BE042F987B60A45";
export const CORE_EU = "4D80D853C3ED9D51C19DCF74B44D36D03F8D929B";
export const CORE_JP = "F6C2AFC980DA992D952448516A7673775D30B902";
export const CORE_KR = "851F197FFC5576C87271CC744C4ADED87BEAE1A9";

export const FACTS: CartridgeFacts = {
  title: "Light Crusader",
  productCodes: [PRODUCT_CODE],
  romSize: ROM_SIZE,
  verified: {
    [SHA1_US]: { version: "US", crc32: "BEB715DC" },
    [SHA1_EU]: { version: "Europe", crc32: "52C7252B" },
    [SHA1_JP]: { version: "Japan", crc32: "237076A4" },
    [SHA1_KR]: { version: "Korea", crc32: "6D0CBCB2" },
  },
  builds: [
    { core: CORE_US, size: ROM_SIZE, name: "US", layout: "same" },
    { core: CORE_EU, size: ROM_SIZE, name: "Europe", layout: "same" },
    { core: CORE_JP, size: ROM_SIZE, name: "Japan", layout: "same" },
    { core: CORE_KR, size: ROM_SIZE, name: "Korea", layout: "same" },
  ],
};

/** The Japanese and Korean product code counts only for the two releases checked here, not for altered copies. */
const FACTS_ASIA: CartridgeFacts = { ...FACTS, productCodes: [PRODUCT_CODE_ASIA] };

/** Whether this is the Japanese or Korean release, by its contents. */
function asia(rom: Uint8Array): boolean {
  if (rom.length < ROM_SIZE || !ascii(rom, 0x180, 14).includes(PRODUCT_CODE_ASIA)) return false;
  const core = coreFingerprint(rom, ROM_SIZE);
  return core === CORE_JP || core === CORE_KR;
}

/** European timing, matching the catalogue's note for 50 Hz PAL releases. */
const FIFTY_HZ = "Runs at 50 frames a second. A 240-line picture is drawn when the game asks for it.";

/**
 * The console a copy asks for. The European release sets region byte "A" (PAL Europe + Asia) at
 * $1F0, which the default header parser does not map to PAL on its own; name "europe" explicitly
 * for the European build and PAL-only headers so it boots with register $E0 at 50 Hz. The Japanese
 * ("B") and Korean ("1") releases ask for a Japanese console at 60 Hz.
 */
export function region(rom: Uint8Array): ConsoleRegion | undefined {
  if (rom.length === ROM_SIZE && sha1Hex(rom) === SHA1_EU) return "europe";
  if (rom.length >= ROM_SIZE && coreFingerprint(rom, ROM_SIZE) === CORE_EU) return "europe";
  if (rom.length >= 0x200) {
    const code = ascii(rom, 0x1f0, 16).trim();
    if (code === "A" || code === "E" || code === "8") return "europe";
  }
  if (asia(rom)) return "japan";
  return undefined;
}

export function identify(rom: Uint8Array): GameIdentity {
  const id = identifyCartridge(asia(rom) ? FACTS_ASIA : FACTS, rom);
  if (id.support === "not-this-game" || id.support === "unsupported") return id;
  if (region(rom) === "europe") return { ...id, message: `${id.message} ${FIFTY_HZ}` };
  return id;
}

export const game: GameModule = {
  id: "light-crusader",
  title: "Light Crusader",
  identify,
  region,
  wideView: (machine) => new RoomView(machine),
  houseRules: [startingGold],
  watch: lcStyleWatch,
  buttonsHelp:
    "In play <b>B</b> attacks and talks, <b>C</b> jumps and confirms, <b>A</b> casts the selected spell, and <b>Start</b> opens the menu and floor map.",
};

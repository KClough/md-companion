// All scene data is read-only. The street, shop, terminal and dialogue loops
// reuse temporary fields, so read those fields only with the matching caller.
import { bytesToBase64 } from "../shared/artmap.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { PASSCODES, PLAYER_FLAGS, RUNNER_COUNT, STORY_FLAGS, GROUP_ITEMS } from "./goals.ts";
import { readRunnerName, recordInUse, RECORD, RECORD_BYTES, PARTY_RECORDS, ATTRIBUTES } from "./panels.ts";
import { readWeapon, CYBERWARE, WEAPON_ID, HIRE_TERM } from "./runners.ts";
import { ITEMS, ITEM_BYTES, SHOP_COUNT, parts, shopRow } from "./shops.ts";
import { shopOffer, type Offer } from "./shopcompare.ts";
import { FIXED_COLOURS } from "./areamap.ts";

export const PORTRAIT_MAPS = 0x720fa;
export const PORTRAIT_TILES = 0x6acfa;
export const RUNNER_TEMPLATES = 0x72c1a;
const cache = new WeakMap<Uint8Array, Map<number, string>>();

// The character screen ($11014..$1103C) follows the list at character +$50.
// Its 80 words select 8 by 10 tiles, row first. Pack the palette followed by
// the same tiles as the screen, so no pictures are stored with a save.
export function portrait(rom: Uint8Array, map: number): string {
  if (map < PORTRAIT_MAPS || (map - PORTRAIT_MAPS) % 160 || map + 160 > RUNNER_TEMPLATES || rom.length < FIXED_COLOURS + 32) return "";
  let pictures = cache.get(rom);
  if (!pictures) cache.set(rom, (pictures = new Map()));
  const found = pictures.get(map);
  if (found !== undefined) return found;
  const bytes = new Uint8Array(32 + 80 * 32);
  bytes.set(rom.subarray(FIXED_COLOURS, FIXED_COLOURS + 32));
  for (let i = 0; i < 80; i++) {
    const at = PORTRAIT_TILES + u16(rom, map + 2 * i) * 32;
    // $11020 uses the whole word as an index. One of Freya's tiles
    // is beyond the contiguous block in front of the maps.
    if (at + 32 > rom.length) return "";
    bytes.set(rom.subarray(at, at + 32), 32 + i * 32);
  }
  const picture = bytesToBase64(bytes);
  pictures.set(map, picture);
  return picture;
}

export function capacity(rom: Uint8Array, id: number): number | null {
  if (id < 1 || id > 12) return null;
  return rom[ITEMS + (id - 1) * ITEM_BYTES + 0x24] || null;
}
export interface Profile {
  name: string;
  face: string;
  weapon: ReturnType<typeof readWeapon>;
  capacity: number | null;
  term: string;
  hasJack: boolean;
}
function profile(rom: Uint8Array, data: Uint8Array, base: number, term: string): Profile {
  const weapon = readWeapon(rom, data, base);
  return {
    name: readRunnerName(data, base),
    face: portrait(rom, u32(data, base + 0x50)),
    weapon,
    capacity: weapon.kind === "gun" ? capacity(rom, data[base + WEAPON_ID]) : null,
    term,
    hasJack: !!(u16(data, base + CYBERWARE) & 1),
  };
}
export interface Candidate {
  member: Profile;
  attributes: number[];
  fees: [number, number] | null;
}
export interface Counter {
  shop: number;
  section: number;
  row: number;
  quote: number | null;
}
export type Screen = "field" | "fixer" | "recruit" | "shop" | "terminal" | "cyberspace" | "programs" | "matrix";
export interface FieldGuide {
  crew: Profile[];
  candidate: Candidate | null;
  screen: Screen;
  counter: Counter | null;
  /** The shop is drawing its next item: what a panel shows of the last one stays for these few frames. */
  drawing: boolean;
  /** What buying the item under the shop's cursor would change; null with none under it, or nothing sure to say. */
  offer: Offer | null;
  deck: boolean;
  clearedRent: boolean;
  visa: boolean;
  codes: string[];
  selected: number;
}
/** Return addresses inside the shop's own loop: $56C5A waiting for a button, $56D0C in a purchase, its question and its messages. */
const WAITING = 0x56c5a;
const BUYING = 0x56d0c;
const inShop = (at: number) => at >= 0x56be8 && at < 0x56d98;
/**
 * The shop routine ($56AC0) has two callers: the way in ($1FD6E), and the "do business" entry of a
 * clinic's talk ($CA1E), which leaves it three calls deeper. Leaving either way drops the $9AC caller.
 */
function shopStep(ram: Uint8Array): number {
  const [door, talk] = [u32(ram, 0xffe8), u32(ram, 0xffdc)];
  return inShop(door) ? door : u32(ram, 0xffe0) === 0xca24 && inShop(talk) ? talk : 0;
}
/** True while the shop draws the item it has moved to: the row is the new one and the price still the last. */
export function shopDrawing(ram: Uint8Array): boolean {
  const step = shopStep(ram);
  return step !== WAITING && step !== BUYING;
}
export function currentScreen(ram: Uint8Array): Screen {
  const caller = u32(ram, 0xfff4);
  if (caller === 0x9ac && ram[0xf0b6] < SHOP_COUNT && shopStep(ram)) return "shop";
  if (caller !== 0xb44) return "field";
  if (u32(ram, 0xfff0) === 0x211e6 && u32(ram, 0xffec) === 0x1f27c) return "recruit";
  if (u32(ram, 0xffec) === 0x20ba2 && u32(ram, 0xffe8) === 0x1f27c) return "fixer";
  if (u32(ram, 0xfff0) === 0xdb6c) return "terminal";
  if (u32(ram, 0xfff0) !== 0xdbc2) return "field";
  if (u32(ram, 0xffe8) === 0xdff4) {
    const entering = u32(ram, 0xffe0);
    if (entering === 0xe494) return "programs";
    if (entering === 0xe4a4) return "matrix";
  }
  return "cyberspace";
}
export function readCounter(ram: Uint8Array): Counter | null {
  if (currentScreen(ram) !== "shop") return null;
  const items = ram[0xf0d1] === 1;
  // A list keeps its number in $F0B8; on the menu above it, $F0D0 is the list pointed at.
  const { section, row } = shopRow(ram[0xf0b6], ram[0xf0b7], items ? ram[0xf0b8] : ram[0xf0d0], items ? ram[0xf0d0] : -1);
  return { shop: ram[0xf0b6], section, row, quote: items && section >= 0 ? u32(ram, 0xf0be) : null };
}
export function fieldGuide(rom: Uint8Array, ram: Uint8Array): FieldGuide {
  const crew: Profile[] = [];
  let selected = 0;
  for (let slot = 0; slot < PARTY_RECORDS; slot++) {
    const at = RECORD + slot * RECORD_BYTES;
    if (slot && (!recordInUse(ram, slot) || !readRunnerName(ram, at))) continue;
    if (u32(ram, 0xfc04) === 0xff0000 + at) selected = crew.length;
    crew.push(profile(rom, ram, at, slot ? (ram[at + HIRE_TERM] & 128 ? "For life" : "One run") : ""));
  }
  const screen = currentScreen(ram);
  const i = screen === "recruit" ? ram[0xf0ae] : 0;
  const base = RUNNER_TEMPLATES + i * RECORD_BYTES;
  let candidate: Candidate | null = null;
  if (i < RUNNER_COUNT && base + RECORD_BYTES <= rom.length && readRunnerName(rom, base)) {
    const one = u32(ram, 0xef16),
      life = u32(ram, 0xef36);
    // The amounts are filled for the terms page and tested at $21328/$21336.
    // They share the dialogue scratch area. Do not predict a quote before it.
    const fees: [number, number] | null = screen === "recruit" && one > 0 && life > 0 && one <= 65535 && life <= 65535 ? [one, life] : null;
    if (screen === "recruit" || crew.length === 1)
      candidate = {
        member: profile(rom, rom, base, ""),
        attributes: Array.from(rom.slice(base + ATTRIBUTES, base + ATTRIBUTES + 6)),
        fees,
      };
  }
  const codes: string[] = [];
  const held = u16(ram, PASSCODES);
  for (let k = 0; k < 12; k++)
    if (held & (1 << k)) {
      const name = parts(rom, u32(rom, 0xc19c2 + 4 * k), 64)
        ?.join(" ")
        .trim();
      if (name) codes.push(name);
    }
  return {
    crew,
    selected,
    candidate,
    screen,
    counter: readCounter(ram),
    drawing: screen === "shop" && shopDrawing(ram),
    offer: screen === "shop" && !shopDrawing(ram) ? shopOffer(rom, ram) : null,
    deck: !!(ram[PLAYER_FLAGS] & 1),
    clearedRent: !!(u32(ram, STORY_FLAGS) & 1),
    visa: !!(u32(ram, GROUP_ITEMS) & 2),
    codes,
  };
}

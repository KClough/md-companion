// The planets that cost the ship: where landing crushes it, and the one that melts its hull in orbit.
// Read once from the cartridge; a panel names one only when the player has its gravity from the Analysis.
//
// The game makes a planet's record from fifteen bytes for its kind ($E146 to $E180); the seventh is its class of
// gravity, 0 to 4, and a table turns that into the pull at landing ($1986A). At a pull of 6 the ship is crushed:
// it warns once ($19574), then ends the game ($74A8). Circling planet $74D melts the hull ($1C790).

import { headerRevision, romAddress } from "./addresses.ts";
import { PLACE_COUNT, PLACE_KINDS } from "./core/ram/map-rev01.ts";

export interface Perils {
  /** Place numbers of the planets that crush a ship that lands. */
  crush: readonly number[];
  /** Place number of the planet that melts the hull; -1 when there is none. */
  melts: number;
}

const KIND_RECORDS = 0x749f2;
const KIND_BYTES = 15;
const GRAVITY_CLASS = 6;
const PULLS = 0x198f9;
/** `cmpi.b #6,($BAFC).w`: the pull that crushes, at the warning and at the landing. */
const TESTS = [0x19574, 0x74a8] as const;
const COMPARE_BYTE = 0x0c38;
/** Its star × 8 + orbit - 1: planet $74D counts the orbits the other way round ($1AF80). */
const MELTING = 233 * 8 + 3;

const known = new WeakMap<Uint8Array, Perils | null>();

/** Null for a ROM where they cannot be read: then no planet is known to be safe. */
export function perilsOf(rom: Uint8Array): Perils | null {
  let p = known.get(rom);
  if (p === undefined) known.set(rom, (p = read(rom)));
  return p;
}

function read(rom: Uint8Array): Perils | null {
  const revision = headerRevision(rom);
  if (!revision) return null;
  const at = (a: number) => romAddress(revision, a),
    word = (a: number) => (rom[a] << 8) | rom[a + 1];
  const tests = TESTS.map(at),
    kinds = at(PLACE_KINDS),
    records = at(KIND_RECORDS),
    pulls = at(PULLS);
  if ([...tests, kinds, records, pulls].some((a) => a < 0)) return null;
  const least = word(tests[0] + 2);
  if (tests.some((a) => word(a) !== COMPARE_BYTE || word(a + 2) !== least)) return null;
  const crush: number[] = [];
  let melts = -1;
  for (let i = 0, place = 0; place < PLACE_COUNT; i++) {
    const kind = rom[kinds + i];
    if (kind === undefined) return null;
    if (!kind) continue;
    const gravity = rom[records + KIND_BYTES * kind + GRAVITY_CLASS];
    if (gravity > 4) return null;
    if (rom[pulls + gravity] >= least) crush.push(place);
    if (i === MELTING) melts = place;
    place++;
  }
  return { crush, melts };
}

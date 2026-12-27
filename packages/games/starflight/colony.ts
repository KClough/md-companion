// Interstel's answer to the planet the ship is in orbit round, before it is logged: taken, and what that pays,
// or refused, and why. Only that planet is judged, from its record as the game worked it out on arrival.
//
// The game judges a planet when it is logged ($1BB70): six reasons against it, any one of which refuses it, and
// its worth in points. It pays or fines at the starport's desk ($18690): so many MU a point; the first refusal
// is a warning, each later one costs the fine times how many there have been. The limits are read from that code.

import { headerRevision, ramAddress, romAddress } from "./addresses.ts";
import { RamView } from "./core/memory/source.ts";
import { placeOf } from "./core/ram/decode.ts";
import { PLACE_MARKS, SYSTEM_OBJECT_STRIDE, mapOf } from "./core/ram/map-rev01.ts";

export interface Colony {
  /** Its record in the system's table: which planet this is about. */
  index: number;
  /** The reasons against it; none when Interstel would take it. */
  against: string[];
  /** MU it pays, 0 when refused. */
  pays: number;
  /** MU it costs when refused, and what the next one would. */
  fine: number;
  nextFine: number;
  logged: boolean;
  /** Five planets are waiting: the log takes no more before the ship docks. */
  full: boolean;
}

export interface ColonyRule {
  /** On the game's scale of 0 to 5: too hot when the cold end of its weather is over the first, too cold when the hot end is at most the second. */
  hottest: number;
  coldest: number;
  /** Gravity, 60 to a g: a point over the first, a point under the second, refused over the third. */
  light: number;
  heavy: number;
  crushing: number;
  /** Storms: a point under the first, another under the second, refused over the third. */
  calm: number;
  still: number;
  storms: number;
  air: number[];
  water: number[];
  /** Mineral numbers to a point. */
  minerals: number;
  pay: number;
  warning: number;
  fine: number;
  /** The fine stops growing at this many. */
  most: number;
  room: number;
}

/** The instructions that hold the limits: address in revision 01, the words before the number, the words after it. */
const LIMITS = {
  hottest: [0x1bb7c, [0x0c28], [0x17]],
  coldest: [0x1bb90, [0x0c28], [0x16]],
  light: [0x1bba4, [0x0c68], [0x12]],
  heavy: [0x1bbb0, [0x0c68], [0x12]],
  crushing: [0x1bbbc, [0x0c68], [0x12]],
  calm: [0x1bbca, [0x0c68], [0x18]],
  still: [0x1bbd6, [0x0c68], [0x18]],
  storms: [0x1bbe2, [0x0c68], [0x18]],
  minerals: [0x1bc36, [0x80fc], [0xd138]],
  pay: [0x186f2, [0xc4fc], [0x0282]],
  fine: [0x18720, [0xc4fc], [0x3142]],
  most: [0x18716, [0xb47c], [0x6f04]],
  room: [0x1baba, [0x0c38], []],
} as const;
const AIR = [0x1bbf4, 0x1bbfa, 0x1bc00, 0x1bc06];
const WATER = [0x1bc12, 0x1bc1a];
/** `moveq #100,d2`: the warning. */
const WARNING = 0x18736;

const known = new WeakMap<Uint8Array, ColonyRule | null>();
export function colonyRule(rom: Uint8Array): ColonyRule | null {
  let r = known.get(rom);
  if (r === undefined) known.set(rom, (r = readRule(rom)));
  return r;
}

function readRule(rom: Uint8Array): ColonyRule | null {
  const revision = headerRevision(rom);
  if (!revision) return null;
  let sure = true;
  /** The number an instruction compares with or multiplies by; the words round it say it is that instruction. */
  const number = (at: number, before: readonly number[], after: readonly number[]) => {
    const a = romAddress(revision, at),
      w = (i: number) => (rom[a + 2 * i] << 8) | rom[a + 2 * i + 1];
    if (a < 0 || before.some((x, i) => w(i) !== x) || after.some((x, i) => w(before.length + 1 + i) !== x)) sure = false;
    return w(before.length);
  };
  const limits = Object.fromEntries(
    Object.entries(LIMITS).map(([k, [at, before, after]]) => [k, number(at, before, after)]),
  ) as unknown as Omit<ColonyRule, "air" | "water" | "warning">;
  const warning = number(WARNING, [], [0x6100]);
  const rule = {
    ...limits,
    air: AIR.map((a) => number(a, [0xb07c], [0x6700 | rom[romAddress(revision, a) + 5]])),
    water: WATER.map((a) => number(a, [0x0c68], [0x1c])),
    warning: warning & 0xff,
  };
  return sure && warning >> 8 === 0x74 ? rule : null;
}

const RAM = { inOrbit: 0xadd2, planet: 0xba44, star: 0xc53c, waiting: 0xbc90, against: 0xbc7b, refused: 0xbc91 } as const;
/** The starport's own planet, which the log command passes over ($1BA90). */
const STARPORT = 0x7cb;

/** The answer for the planet the ship is in orbit round; null out of orbit, at the star or the starport, or when the rule cannot be read. */
export function readColony(rom: Uint8Array, ram: Uint8Array): Colony | null {
  const rule = colonyRule(rom),
    revision = headerRevision(rom);
  if (!rule || !revision) return null;
  const view = new RamView(ram),
    map = mapOf(rom),
    at = (k: keyof typeof RAM) => ramAddress(revision, RAM[k]);
  if (ram[at("inOrbit")] !== 1 || ram[at("star")] || view.u16(at("planet")) === STARPORT) return null;
  const record = view.u32(map.fields.planetRecord.addr) & 0xffff,
    byte = (o: number) => ram[record + o],
    word = (o: number) => view.u16(record + o);
  const place = placeOf(view, rom, record, map);
  if (place == null) return null;

  const coldEnd = byte(0x17),
    hotEnd = byte(0x16),
    gravity = word(0x12),
    storms = word(0x18);
  const against = (
    [
      ["extreme heat", coldEnd > rule.hottest],
      ["extreme cold", hotEnd <= rule.coldest],
      ["crushing gravity", gravity > rule.crushing],
      ["violent storms", storms > rule.storms],
      ["no oxygen", !rule.air.includes(word(0x1a))],
      ["no water", !rule.water.includes(word(0x1c))],
    ] as const
  ).flatMap(([name, is]) => (is ? [name] : []));
  // A point each for what is good, one for life of any kind, and the minerals.
  const good = [
    coldEnd <= rule.hottest,
    hotEnd > rule.coldest,
    gravity > rule.light,
    gravity < rule.heavy,
    storms < rule.calm,
    storms < rule.still,
    word(0x0e) > 0,
  ];
  const points = good.filter(Boolean).length + Math.floor(word(0x0c) / rule.minerals);
  // Those refused at the desk before, and those waiting that will be before this one.
  const waiting = ram[at("waiting")],
    before = ram[at("refused")] + Array.from({ length: waiting }, (_, i) => ram[at("against") + i]).filter(Boolean).length;
  const fine = (n: number) => (n === 1 ? rule.warning : rule.fine * Math.min(n, rule.most));
  return {
    index: (record - (map.fields.systemObjects.addr & 0xffff)) / SYSTEM_OBJECT_STRIDE,
    against,
    pays: against.length ? 0 : rule.pay * points,
    fine: against.length ? fine(before + 1) : 0,
    nextFine: fine(before + (against.length ? 2 : 1)),
    logged: (view.u16(map.fields.places.addr + 2 * place) & PLACE_MARKS.a) !== 0,
    full: waiting >= rule.room,
  };
}

/**
 * Whether the game's own readings of the planet have given all that the answer rests on: the Scan its air and
 * water, the Analysis its heat, gravity and weather. Before that nothing is told.
 */
export const readEnough = (readouts: Readonly<Record<string, unknown>> | undefined): boolean =>
  !!readouts && ["ATMOSPHERE", "HYDROSPHERE", "TEMPERATURE"].every((k) => k in readouts);

/** The same in words: a line to read at a glance, and what it rests on. */
export function sayColony(c: Colony): { good: boolean | null; head: string; lines: string[] } {
  if (c.logged) return { good: null, head: "Logged already", lines: [] };
  const mu = (n: number) => n.toLocaleString("en-US"),
    room = c.full ? ["The log is full: dock before you log more."] : [];
  if (!c.against.length) return { good: true, head: "Interstel would take it", lines: [`Pays ${mu(c.pays)} MU when you dock.`, ...room] };
  const why = c.against.join(", ");
  return {
    good: false,
    head: "Interstel would fine you",
    lines: [
      `${why[0].toUpperCase()}${why.slice(1)}.`,
      c.nextFine > c.fine && c.fine < 1000 ? `${mu(c.fine)} MU as a warning; the next one costs ${mu(c.nextFine)}.` : `${mu(c.fine)} MU.`,
      ...room,
    ],
  };
}

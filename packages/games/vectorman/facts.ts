// What the second screen tells of a day, read from the running game and the cartridge; nothing is written to either.
// The places are those of the US and European cartridge; another one gets no pages.
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { artMapWatch, cramBrightnessSum } from "../shared/artmap.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { Layer } from "./map.ts";

/** The day being played, 0 to 15; 255 outside one. */
const DAY = 0xc47e;
/** The low word of the pointer to Vectorman, 0 when he is not there. */
const PLAYER = 0xc476;
/** The low word of the pointer to the layer he walks on. */
const GROUND = 0xbe5e;
/** The first of the things in the day, each with the place of the next at +4. */
const THINGS = 0xc4f6;
/** The layouts begin here in the world ($205A). */
const ORIGIN = 1024;
const BLOCK = 32;

export const DAY_NAMES = [
  "Terraport",
  "Metalhead",
  "Tidal Surge",
  "Absolute Zero",
  "Arctic Ridge",
  "Bamboo Mill",
  "Rock 'n' Roller",
  "Death Alley",
  "Hydroponic Lab",
  "Superstructure",
  "Stayin' Alive",
  "Nightscape",
  "Dark Ruins",
  "Underground Vault",
  "Worldlink Center",
  "Twist and Shout",
];

/** The code the facts were read from: the hit of a photon, the tally at the end of a day and the TV sets' list. */
export function sameGame(rom: Uint8Array): boolean {
  return u32(rom, 0x17774) === u32(CHECK, 0) && u32(rom, 0x6c6a8) === u32(CHECK, 4) && u32(rom, 0x668b8) === u32(CHECK, 8);
}
const CHECK = Uint8Array.of(0x29, 0x7c, 0x00, 0x01, 0x22, 0x40, 0x08, 0xd2, 0x30, 0x38, 0xc4, 0x90);

export const dayOf = (ram: Uint8Array): number => (ram[DAY] < 16 && u16(ram, PLAYER) !== 0 ? ram[DAY] : -1);

// ---- Status

export interface Status {
  day: number;
  /** 0 Lame, 1 Wicked, 2 Insane. */
  level: number;
  energy: number;
  full: number;
  lives: number;
  score: number;
  nextLife: number;
  seconds: number;
  photons: number;
  photonsOf: number;
  sets: number;
  setsOf: number;
  times: number;
  timesLeft: number;
  weapon: number;
  shots: number;
  /** 0, or the shape he has taken. */
  form: number;
  formLeft: number;
  /** A shot was fired on this day. */
  fired: boolean;
  /** What the buttons do, as chosen in the game's options: 0 to 2. */
  controls: number;
}

/** How long each shape lasts, in sixtieths of a second. */
const FORM_FRAMES: Record<number, number> = { 2: 600, 5: 400, 8: 600, 9: 800, 10: 450 };

export function status(ram: Uint8Array): Status | null {
  const day = dayOf(ram);
  if (day < 0) return null;
  const me = u16(ram, PLAYER);
  const shape = ram[me + 1];
  const form = FORMS.some((f) => f.id === shape) ? shape : 0;
  const lasts = form === 6 ? u16(ram, 0xe8ce) : form === 7 ? u16(ram, 0xe8d0) : (FORM_FRAMES[form] ?? 0);
  const held = u16(ram, 0xe884);
  // The word is empty for the moments its picture blinks.
  const weapon = held < 6 ? held : u16(ram, 0xf65a);
  return {
    day,
    level: Math.min(2, ram[0x1a]),
    energy: Math.min(10, u16(ram, 0xe878)),
    full: Math.min(10, u16(ram, 0xe87a)),
    lives: Math.max(0, ram[0xe87d] - 1),
    score: u32(ram, 0xe864),
    nextLife: u32(ram, 0xe868),
    seconds: ram[0xe890] * 60 + ram[0xe891],
    photons: u16(ram, 0xe874),
    photonsOf: u16(ram, 0xe876),
    sets: ram[0xe88c],
    setsOf: ram[0xe88d],
    times: Math.max(1, u16(ram, 0xe880)),
    timesLeft: Math.ceil(u16(ram, 0xe882) / 60),
    weapon: weapon < 6 ? weapon : 0,
    shots: u16(ram, 0xe886),
    form,
    formLeft: Math.max(0, Math.ceil((lasts - u16(ram, me + 0x124)) / 60)),
    fired: ram[0xe88e] !== 0,
    controls: Math.min(2, ram[0x1d]),
  };
}

// ---- Weapons and shapes

export interface Weapon {
  name: string;
  /** Hits each shot takes. */
  harm: string;
  rate: string;
  reach: string;
  /** Shots, or seconds, it comes with. */
  lasts: string;
  does: string;
}
// $61C1A shots at once, $61C20 how often a held button shoots, $69C36 how many; the shots' own code from $61ED4 to $63ABE.
export const WEAPONS: readonly Weapon[] = [
  { name: "Blaster", harm: "1", rate: "1 a press", reach: "Far", lasts: "Always", does: "Goes to the edge of the picture." },
  {
    name: "Rapid fire",
    harm: "1",
    rate: "10, held",
    reach: "Near",
    lasts: "120 shots",
    does: "Falls after a third of the picture. Hold the button.",
  },
  {
    name: "Wave",
    harm: "1",
    rate: "1 a press",
    reach: "Middle",
    lasts: "64 shots",
    does: "Grows taller as it goes, and goes through walls.",
  },
  {
    name: "Bolo",
    harm: "15 a s",
    rate: "1 a press",
    reach: "Far",
    lasts: "64 shots",
    does: "Spins on through enemies. Walls stop it.",
  },
  { name: "Orb", harm: "All", rate: "Once", reach: "All round", lasts: "1 shot", does: "Destroys what is about. Halves many guardians." },
  {
    name: "Nucleus",
    harm: "Nonstop",
    rate: "By itself",
    reach: "Touching",
    lasts: "20 seconds",
    does: "Two orbs round you hit all that comes close.",
  },
];

export type Press = "jump" | "shoot" | "sides" | "all ways";
export interface Form {
  id: number;
  name: string;
  /** How to use it; the words between bars are buttons. */
  use: string;
  lasts: string;
  opens: string;
}
export const FORMS: readonly Form[] = [
  { id: 2, lasts: "10 s", name: "Drill", use: "|sides| to move. It digs down by itself.", opens: "Digs through soft floors." },
  { id: 5, lasts: "7 s", name: "Bomb", use: "|sides| to move. |shoot| sets it off.", opens: "Blows up weak walls." },
  { id: 6, lasts: "15 s", name: "Jets", use: "|all ways| to fly. Landing ends it.", opens: "For what is too high to jump to." },
  { id: 7, lasts: "5 to 20 s", name: "Fish", use: "|all ways| to swim. Only in water.", opens: "Moves freely under water." },
  { id: 8, lasts: "10 s", name: "Rocket", use: "|sides| to steer. It climbs by itself.", opens: "Breaks through weak ceilings." },
  { id: 9, lasts: "13 s", name: "Rotor", use: "|sides| to move. It lets you down slowly.", opens: "For wide gaps and long drops." },
  { id: 10, lasts: "7 s", name: "Buggy", use: "|sides| to steer. It drives by itself.", opens: "Drives through weak walls." },
];

// ---- What the TV sets hold

const SET_LIST = 0x6bd3a;
const SET = 0x6c6a8;
const PHOTON_LIST = 0x668b8;
export type SetKind = "points" | "body" | "weapon" | "form" | "restart";
export interface TvSet {
  x: number;
  y: number;
  kind: SetKind;
  /** On the map, short; and in full. */
  tag: string;
  text: string;
  weapon: number;
}

function held(kind: number, sub: number): Omit<TvSet, "x" | "y"> | null {
  const plain = (k: SetKind, tag: string, text: string) => ({ kind: k, tag, text, weapon: 0 });
  if (kind === 1) return plain("points", "Photons", "Photons");
  if (kind === 2) return plain("points", `x${sub}`, `Everything counts ${sub} times`);
  if (kind === 3) return plain("body", "Energy", "Energy");
  if (kind === 4) return plain("body", "More energy", "One more energy ball, and all full");
  if (kind === 5) return plain("body", "Life", "A life");
  if (kind === 6 && WEAPONS[sub]) return { kind: "weapon", tag: WEAPONS[sub].name, text: WEAPONS[sub].name, weapon: sub };
  if (kind === 7) {
    const name = FORMS.find((f) => f.id === sub)?.name;
    return name ? plain("form", name, name) : null;
  }
  if (kind === 8) return plain("body", "Full", "All energy");
  if (kind === 9) return plain("restart", "Restart", "You come back here after a lost life");
  if (kind === 10) return plain("points", "2 minutes", "Two more minutes");
  return null;
}

/** The things of the day, as the game goes through them. */
function* things(ram: Uint8Array): Generator<number> {
  for (
    let link = u16(ram, THINGS), n = 0;
    n < 300 && link > 0x100 && link < 0xffc0 && u16(ram, link + 2) !== 0;
    n++, link = u16(ram, link + 2)
  )
    yield link - 2;
}
const runs = (ram: Uint8Array, thing: number): number => u32(ram, thing + 8) & 0xffffff;

/** The TV sets not opened yet and the photons left, on the picture of the day. */
export function treasure(rom: Uint8Array, ram: Uint8Array): { sets: TvSet[]; photons: [number, number][] } {
  const sets: TvSet[] = [];
  const photons: [number, number][] = [];
  if (dayOf(ram) < 0) return { sets, photons };
  for (const t of things(ram)) {
    const code = runs(ram, t);
    if (code === SET_LIST) {
      const from = u32(ram, t + 0x10);
      for (let i = 0; i <= u16(ram, t + 0xe) && from + i * 16 + 16 <= rom.length; i++) {
        const at = from + i * 16;
        if (u32(rom, at + 8) !== SET || ram[0xf6a8 + rom[at + 14]] & 1) continue;
        const what = held(rom[at + 12], rom[at + 13]);
        if (what) sets.push({ x: u16(rom, at) - ORIGIN, y: u16(rom, at + 2) - ORIGIN + (rom[at + 15] & 0x40 ? 0 : 20), ...what });
      }
    } else if (code === PHOTON_LIST) {
      const from = u32(ram, t + 0x32);
      const left = new Set<number>();
      for (let i = 0; i <= ram[t + 0x2f]; i++) if (ram[t + 0x5e + (i >> 3)] & (1 << (i & 7))) left.add(i);
      for (let i = 0; i < Math.min(64, ram[t + 0x3b]); i++) left.add(ram[(u32(ram, t + 0xea + i * 4) & 0xffff) + 5]);
      for (const i of left)
        if (from + i * 4 + 4 <= rom.length) photons.push([u16(rom, from + i * 4) - ORIGIN, u16(rom, from + i * 4 + 2) - ORIGIN]);
    }
  }
  return { sets, photons };
}

// ---- The ways of a day, from the kind each block of the ground has

export type WayKind = "out" | "through" | "drill" | "buggy" | "rocket" | "bomb";
export interface Way {
  kind: WayKind;
  x: number;
  y: number;
  w: number;
  h: number;
}
const WAYS: Record<number, WayKind> = { 7: "out", 8: "drill", 9: "through", 10: "through", 11: "buggy", 12: "rocket", 14: "bomb" };

/** The ground's blocks: how many across, and what kind each is (0 is air). */
function blocks(rom: Uint8Array, ram: Uint8Array): { wide: number; high: number; kinds: Uint8Array } | null {
  const at = u16(ram, GROUND);
  if (dayOf(ram) < 0 || !new Layer(ram, rom).read(at)) return null;
  const [wide, high] = [u16(ram, at + 6), u16(ram, at + 8)];
  const from = u32(ram, at + 0xe) & 0xffffff;
  const [bytes, first] = from >= 0xff0000 ? [ram, from & 0xffff] : [rom, from];
  const kinds = new Uint8Array(wide * high);
  for (let y = 0; y < high; y++)
    for (let x = 0; x < wide; x++) kinds[y * wide + x] = bytes[first + (u16(ram, at + 0x50 + y * 2) + x) * 2] >> 3;
  return { wide, high, kinds };
}

/** Day 9 draws its floors behind the ground, so the picture lacks them: the top of each, as place and width. */
export function floors(rom: Uint8Array, ram: Uint8Array): [x: number, y: number, w: number][] {
  const ground = dayOf(ram) === 8 ? blocks(rom, ram) : null;
  if (!ground) return [];
  const { wide, high, kinds } = ground;
  const found: [number, number, number][] = [];
  for (let y = 1; y < high; y++)
    for (let x = 0; x < wide; x++) {
      const from = x;
      while (x < wide && kinds[y * wide + x] === 1 && kinds[(y - 1) * wide + x] !== 1) x++;
      if (x > from) found.push([from * BLOCK, y * BLOCK, (x - from) * BLOCK]);
    }
  return found;
}

/** Neighbouring blocks of one kind are one way. */
export function ways(rom: Uint8Array, ram: Uint8Array): Way[] {
  const ground = blocks(rom, ram);
  if (!ground) return [];
  const { wide, high } = ground;
  const kinds = Array.from(ground.kinds, (kind): WayKind | undefined => WAYS[kind]);
  const found: Way[] = [];
  for (let i = 0; i < kinds.length; i++) {
    const kind = kinds[i];
    if (!kind) continue;
    let [left, right, top, bottom] = [wide, 0, high, 0];
    const next = [i];
    kinds[i] = undefined;
    while (next.length) {
      const n = next.pop()!;
      const [x, y] = [n % wide, (n / wide) | 0];
      [left, right, top, bottom] = [Math.min(left, x), Math.max(right, x), Math.min(top, y), Math.max(bottom, y)];
      for (const [sx, sy] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ]) {
        const [u, v] = [x + sx, y + sy];
        if (u < 0 || v < 0 || u >= wide || v >= high || kinds[v * wide + u] !== kind) continue;
        kinds[v * wide + u] = undefined;
        next.push(v * wide + u);
      }
    }
    found.push({ kind, x: left * BLOCK, y: top * BLOCK, w: (right - left + 1) * BLOCK, h: (bottom - top + 1) * BLOCK });
  }
  return found;
}

/** Vectorman's middle on the picture of the day. */
export function whereabouts(ram: Uint8Array): { x: number; y: number } | null {
  const me = u16(ram, PLAYER);
  return dayOf(ram) < 0 ? null : { x: u16(ram, me + 0x3a) - ORIGIN, y: u16(ram, me + 0x3e) - ORIGIN - 24 };
}

// ---- Guardians

export interface Guardian {
  name: string;
  left: number;
  full: number;
  /** Shots do harm at this moment. */
  open: boolean;
  tip: string;
}
interface GuardianFacts {
  name: string;
  /** Hits it takes, by the level of play. */
  full: readonly [number, number, number];
  /** Where it keeps those left. */
  at: number;
  /** The code a hit runs when it does harm; and where that is a second one, where it is named. */
  hit: readonly number[];
  by?: number;
  tip: string;
}
const HALF = "The Orb takes half of what is left.";
const GUARDIANS: Record<number, readonly GuardianFacts[]> = {
  0: [
    { name: "Sludge Barge", full: [36, 52, 64], at: 0x70, hit: [0x4ffba], tip: "Only shots going up do harm. Get under it and shoot up." },
  ],
  1: [
    {
      name: "Metalhead",
      full: [36, 52, 64],
      at: 0x25,
      hit: [0x4d834],
      tip: "At times no shot counts: hold your fire until they do again.",
    },
  ],
  3: [
    {
      name: "Aurora Borealis",
      full: [27, 39, 48],
      at: 0x25,
      hit: [0x5b9d8],
      by: 0x68,
      tip: `Some of its moves let no shot in: save your shots for the others. ${HALF}`,
    },
  ],
  5: [
    {
      name: "Clockwork",
      full: [9, 13, 16],
      at: 0x60,
      hit: [0x59a1c],
      by: 0x70,
      tip: `Only shots high up on it do harm. Jump and shoot at its head. ${HALF}`,
    },
  ],
  6: [
    {
      name: "Rock 'n' Roller",
      full: [18, 26, 32],
      at: 0x60,
      hit: [0x5e3b4],
      tip: "Every shot counts. Climb level with it and keep shooting.",
    },
  ],
  8: [
    {
      name: "Acrobat",
      full: [72, 104, 128],
      at: 0x60,
      hit: [0x575c0],
      by: 0x66,
      tip: `Its jumps let no shot in: shoot between them. ${HALF}`,
    },
  ],
  10: [
    { name: "Stayin' Alive", full: [16, 28, 40], at: 0x60, hit: [0x44854], tip: "Every shot counts, wherever it lands. Keep shooting." },
  ],
  13: [
    { name: "Spider Bomber", full: [9, 13, 16], at: 0x25, hit: [0x52e9e], by: 0x64, tip: `First of three. ${HALF}` },
    { name: "Piranha", full: [8, 10, 11], at: 0x60, hit: [0x5237a, 0x52380], by: 0x66, tip: `Second of three. ${HALF}` },
    { name: "Monkey", full: [18, 26, 32], at: 0x25, hit: [0x51502, 0x51508], by: 0x64, tip: `Last of three. ${HALF}` },
  ],
  15: [
    { name: "Warhead", full: [48, 64, 80], at: 0x25, hit: [0x5f82c, 0x5f836], tip: "Every shot counts until it breaks up. Keep shooting." },
  ],
};
/** The code each of them runs when anything hits it, for those the game keeps no pointer to. */
const ANSWERS: Record<number, readonly number[]> = { 3: [0x5bc68], 13: [0x52e72, 0x5234c, 0x514d4] };

export const guardiansOf = (day: number): readonly { name: string; tip: string; full: readonly [number, number, number] }[] =>
  GUARDIANS[day] ?? [];

export function guardian(ram: Uint8Array): Guardian | null {
  const day = dayOf(ram);
  const all = GUARDIANS[day];
  if (!all) return null;
  let [body, which] = [u16(ram, 0xecac), 0];
  const answers = ANSWERS[day];
  if (answers) {
    body = 0;
    for (const t of things(ram)) {
      const n = answers.indexOf(u32(ram, t + 0x26));
      if (n >= 0) [body, which] = [t, n];
    }
  }
  if (!body) return null;
  const facts = all[which];
  const full = facts.full[Math.min(2, ram[0x1a])];
  const left = ram[body + facts.at];
  if (left === 0 || left > full) return null;
  return { name: facts.name, left, full, open: facts.hit.includes(u32(ram, body + (facts.by ?? 0x26))), tip: facts.tip };
}

// ---- Points

/** What the end of each day brings by itself ($17F3C). */
const DAY_POINTS = [2000, 10000, 4000, 6000, 8000, 10000, 20000, 12000, 14000, 16000, 40000, 18000, 20000, 22000, 24000, 60000];
export interface Line {
  name: string;
  now: number;
  /** What would bring more. */
  more: string;
}
/** The tally as it would be if the day ended now ($17774). */
export function tally(s: Status): Line[] {
  const lines: Line[] = [{ name: "The day", now: DAY_POINTS[s.day], more: "" }];
  if (s.day === 15) lines.push({ name: "Lives", now: (s.lives + 1) * 1000, more: "1000 each" });
  if (s.photonsOf === 0 && s.setsOf === 0) return lines;
  const share = (n: number, of: number): number => (n >= of ? 15000 : Math.floor((n * 100) / of) * 100);
  const none = s.photons === 0;
  lines.push(
    { name: "Time left", now: Math.floor(s.seconds / 60) * 1000 + (s.seconds % 60) * 10, more: "1000 a minute" },
    { name: "TV sets", now: share(s.sets, s.setsOf), more: "All: 15000" },
    { name: "Photons", now: none ? 20000 : share(s.photons, s.photonsOf), more: none ? "One taken: 0" : "All: 15000" },
    { name: "No shot fired", now: s.fired ? 0 : 50000, more: s.fired ? "Fired" : "Do not shoot" },
  );
  return lines;
}

// ---- The picture of a day

export const areaKey = (day: number): string => `day ${day + 1}`;

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  const ground = new Layer(machine.ram, machine.rom);
  const read = (): boolean => sameGame(machine.rom) && dayOf(machine.ram) >= 0 && ground.read(u16(machine.ram, GROUND));
  return artMapWatch({
    areaSize: () => (read() ? [ground.width * BLOCK, ground.height * BLOCK] : null),
    areaKey: (_rom, ram) => areaKey(ram[DAY]),
    inPlay: read,
    prepare: read,
    // His own colours and the lights of a day change all the time; those of the bar at the foot only with the picture.
    settleSum: (cram) => cramBrightnessSum(cram, 48),
    // The ground alone: what is behind it moves at a speed of its own.
    cell: (_rom, _ram, _layer, x, y) => ground.direct(x, y),
  })(machine, sink);
}

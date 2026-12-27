// Holds spoilers. The way through the story, step by step to its end, told in our own words: what is
// next, where it is and how to get there; and for the room David is in, a word of help with its puzzle
// and, one tap further, the answer. Which step is next is read from the game's own flags (dungeon.ts
// `holds`), and four answers from the puzzle itself while it runs. Pure: nothing here writes.

import { s16, u16, u32 } from "../shared/bytes.ts";
import type { Dungeon, Way } from "./dungeon.ts";
import { CRYSTAL_ROOM, THING, chests, doorName, holds, route, visited } from "./dungeon.ts";
import { ROOM } from "./panels.ts";
import type { RomNames } from "./panels.ts";

interface Step {
  aim: string;
  how: string[];
  /** Done once any of these codes holds, or, for a floor's number, once a room of it was entered. */
  done: number[];
  rooms: number[];
  /** Can be left out: passed over as soon as a later step is done. */
  spare?: boolean;
  /** One thing a room, in the rooms' order: done when all are, and the nearest one left is next. */
  each?: number[];
}
const floor = (n: number) => -n;
const ORBS = [0x2030, 0x2031, 0x2032, 0x2033];
const WIZARDS = [0xd020, 0xd021, 0xd022, 0xd023, 0xd024, 0xd025, 0xd026, 0xd027];

/** In the order the cartridge's own list of the story has them. */
const STEPS: Step[] = [
  {
    aim: "Find the stairs under the graveyard",
    how: [
      "The graveyard lies past the last street of the town.",
      "In the fourth row of stones from its gate, push the one at the upper left end. Stand behind it and push to the lower left.",
    ],
    done: [0xb004],
    rooms: [0x00d],
  },
  { aim: "Go down to Floor B1", how: ["Down the stairs in the graveyard, then on through the passage."], done: [floor(1)], rooms: [0x100] },
  {
    aim: "Get Key 1",
    how: ["Its chest stands on a column of ice, in the room behind three goblins.", "Beat all three and the slab door opens."],
    done: [0x2028],
    rooms: [0x104],
  },
  {
    aim: "Hit the box in the room of the four elements",
    how: [
      "Key 1 opens the door on the way.",
      "The box on the wall there opens a door in the hall of the blue steps. Take the four elements too.",
    ],
    done: [0xd001],
    rooms: [0x108],
  },
  {
    aim: "Beat the first great enemy",
    how: ["Its room lies past the water.", "It is hurt most from on top: jump onto it and keep swinging."],
    done: [0xb011],
    rooms: [0x12d],
  },
  {
    aim: "Get Key 2",
    how: ["Two chests stand behind the first great enemy: Key 2, and one with more life."],
    done: [0x2029],
    rooms: [0x10f],
  },
  {
    aim: "Hit the box at the top of the stone steps",
    how: [
      "Key 2 opens the slab door near the start of the floor.",
      "Two slab doors on the way have no lock: a barrel against them blows them open.",
    ],
    done: [0xd002],
    rooms: [0x117],
  },
  {
    aim: "Get the Rapier, and hit the box beside it",
    how: ["Roll a barrel to the slab door in the room before.", "The box opens the door to the dragon's part of the floor."],
    done: [0xd003],
    rooms: [0x120],
  },
  { aim: "Beat the Red Dragon", how: ["A fountain in the room before the last door heals you."], done: [0xb012], rooms: [0x12e] },
  {
    aim: "Free the man behind the dragon",
    how: ["Talk to him. The chest beside him holds more life."],
    done: [0xb013],
    rooms: [0x124],
  },
  {
    aim: "Ask the king for the Talisman",
    how: ["The teleporter behind the man you freed takes you to the castle.", "The king sits in the throne room."],
    done: [0x202e],
    rooms: [0x000],
  },
  { aim: "Pass the barrier to Floor B2", how: ["With the Talisman the stairs on Floor B1 are open."], done: [floor(2)], rooms: [0x200] },
  { aim: "Get the Gold Key", how: ["An old man in a hall of statues gives it to you. Talk to him."], done: [0x202a], rooms: [0x215] },
  {
    aim: "Collect the four orbs",
    how: ["Each lies in a room with a puzzle of its own. This is the nearest one left.", "Scrolls on the floor hold clues."],
    done: [0xb02c],
    rooms: [0x224, 0x225, 0x226, 0x227],
    each: ORBS,
  },
  { aim: "Beat Medusa", how: ["Whoever took the orbs has dropped you into her room."], done: [0xb02e], rooms: [0x33d] },
  {
    aim: "Get the goblin Costume",
    how: [
      "A Water Dragon guards the way to its chest.",
      "Put it on under Start, Item, and goblins talk to you and open their gates. You cannot cast while you wear it.",
    ],
    done: [0x2035],
    rooms: [0x325],
  },
  {
    aim: "Get Key 3",
    how: ["Goblins open the gates on the way for one who wears the Costume."],
    done: [0x202d],
    rooms: [0x31e],
  },
  {
    aim: "Find the Stone Tablet",
    how: ["Key 3 opens the gate. The man inside has it.", "The princess in the castle can read it to you."],
    done: [0x2036],
    rooms: [0x320],
    spare: true,
  },
  {
    aim: "Open the Iron Gate to Floor B4",
    how: ["Key 3 opens the kitchen on the way.", "The letters on the floor want the name of the king who sealed the demon."],
    done: [floor(4)],
    rooms: [0x333],
  },
  {
    aim: "Get the Crest",
    how: ["The wizards' guards let nobody pass without it.", "Its chest rides on a moving stone."],
    done: [0x2037],
    rooms: [0x432],
  },
  {
    aim: "Save the man on trial",
    how: ["Show the Crest at the gates by talking to the guards.", "Beat the wizards, then talk to the man."],
    done: [0xb048],
    rooms: [0x434],
  },
  { aim: "Beat the Giant Scorpion", how: ["It waits behind the room of the trial."], done: [0xb049], rooms: [0x42c] },
  { aim: "Get Key 4", how: ["The chest is in the hall behind the scorpion."], done: [0x202c], rooms: [0x406] },
  {
    aim: "Win the sword Light Crusader",
    how: ["Key 4 opens the gate to the trial by fire.", "Beat the king's armour behind it, and the sword is yours."],
    done: [0x2047],
    rooms: [0x42b],
  },
  { aim: "Go down to Floor B5", how: ["The stairs are behind the room of the king's armour."], done: [0xb051], rooms: [CRYSTAL_ROOM] },
  {
    aim: "Free the eight wizards",
    how: [
      "The crystal leads to eight worlds with a wizard in each. It turns by itself: where it points when you jump in is where you go.",
      "In every world beat all there is, room by room, to the last one.",
    ],
    done: [],
    rooms: [0x52a, 0x523, 0x51c, 0x515, 0x50e, 0x53e, 0x538, 0x531],
    each: WIZARDS,
  },
  {
    aim: "Beat the Necromancer",
    how: ["All eight wizards are free. Talk to them in the room of the crystal, then jump in once more."],
    done: [0xb05e],
    rooms: [0x507],
  },
  { aim: "Go down to Floor B6", how: ["The way down has opened in the room of the crystal."], done: [floor(6)], rooms: [0x600] },
  { aim: "Beat the enemy that guards the princess", how: ["Its hall is full of candles."], done: [0xb067], rooms: [0x634] },
  { aim: "Free the princess", how: ["She is two rooms on. Talk to her."], done: [0xb068], rooms: [0x633] },
  {
    aim: "Beat Ramiah",
    how: [
      "Save first: a save room and a fountain are beside the last hall.",
      "Destroy the four orbs Ramiah holds. Only then can the demon be hurt for good.",
    ],
    done: [0xb080],
    rooms: [0x635],
  },
];
/** More life: the events of the ten chests that hold it. */
const LIVES = [0xd010, 0xd011, 0xd012, 0xd013, 0xd014, 0xd015, 0xd016, 0xd017, 0xd018, 0xd019];

const been = (ram: Uint8Array, n: number) => Array.from({ length: 64 }, (_, r) => (n << 8) | r).some((room) => visited(ram, room));
const doneAt = (ram: Uint8Array, s: Step): boolean =>
  s.done.length ? s.done.some((c) => (c < 0 ? been(ram, -c) : holds(ram, c))) : s.each!.every((c) => holds(ram, c));

export interface Spot {
  /** Its place in the room, and what stands beside it: the order to take them in, or a mark. */
  x: number;
  y: number;
  label: string;
}
export interface RoomHelp {
  help: string;
  answer: string;
  spots?: Spot[];
}
export interface StoryView {
  aim: string;
  how: string[];
  /** "2 of 4": how many of a step's things are done. */
  part: string;
  /** The next door, and how many rooms are left. */
  way: string;
  /** The rooms of the way on this floor, as places in rooms: for the map. */
  path: { room: number; x: number; y: number }[];
  room: number;
  goalRoom: number;
  help: RoomHelp | null;
  lives: number;
  /** Life and gear on this floor not found yet, the nearest first. */
  detours: string[];
}

// ---- Rooms ----

const LAMP = "Push the lamp until it stands in line with the door, then hit it until its beam points at the door.";
const BLAST = "A blast opens it: push it against the door and hit it, or let its fuse run out.";
const WEIGHTS = "Whatever stands on the plates holds the gate open: crates, stone balls or you.";
/** Help and answer for the rooms that want more than the general words below. */
const ROOMS: Record<number, [string, string]> = {
  0x100: ["The gate at the upper left has no lock.", "Hit the box on the wall beside it with your sword, once."],
  0x102: ["The slab door wants light.", LAMP],
  0x104: ["The chest stands on ice.", "Break the ice with your sword until the chest is down."],
  0x107: [
    "Something heavy must stay on the red plate.",
    "Push the crate off the top step to the lower right, along the straw blocks, and back to the upper left onto the plate. Jump for the last push.",
  ],
  0x108: ["The box on the wall opens a door elsewhere on this floor.", "Hit it once. Take the element on each of the four stands."],
  0x10c: ["Four cold candles, and a wall that hides something.", "Light all four with your sword: a hidden door opens at the upper right."],
  0x11c: ["The gate wants a weight.", "Push the crate onto the red plate and leave it there. Mind the turning beam."],
  0x11d: [
    "The barrier in the middle covers the stairs to Floor B2.",
    "The king gives you the Talisman that lifts it, once you have freed the man behind the Red Dragon.",
  ],
  0x11f: [
    "The slab door wants a blast.",
    "Roll one barrel to the door at the upper left. The other barrels along the wall keep it on its line. Then hit it.",
  ],
  0x122: [
    "Four burning candles, and a wall that hides something.",
    "Put out all four with your sword: a hidden door opens at the lower left, to gold and a Red Potion.",
  ],
  0x203: [
    "The bomb goes off before it reaches the door.",
    "Hit the clock: time stands still for the bomb. Push it to the slab door, then hit the clock again.",
  ],
  0x205: ["The stones over the spikes come and go in turn.", "Watch one round first. Jump as the next stone appears, not when you see it."],
  0x206: ["The slab door at the lower left wants light. The sword Thunder is behind it.", LAMP],
  0x213: ["The word on the sign is about the next room.", "It means the half shadow of an eclipse: earth between sun and moon."],
  0x215: ["The old man can help you.", "Talk to him: he gives you the Gold Key for the iron gates of this floor."],
  0x217: ["Four boxes work the gate together.", "Hit each of the four once, so that all are on."],
  0x221: [
    "Each candle that burns pushes the big stone one way.",
    "Light the candle whose side the stone should move to, and put it out to stop. The chest under the stone holds more life.",
  ],
  0x224: [
    "The four forks want a tune. The Music Box on this floor plays it.",
    "Hit them in the order of the numbers: front, left, right, back, left, right, front.",
  ],
  0x225: [
    "Earth, sun, moon and star. The sign before this room says what they should show.",
    "Push the statues until the earth, the dark globe, stands exactly between the sun, the white disc, and the moon. The star does not count.",
  ],
  0x226: [
    "The four tiles want an order. The scrolls on this floor tell it.",
    "Step on them in the order of the numbers: left, right, back, front.",
  ],
  0x227: [
    "News, and order is important.",
    "Turn the beam to N, E, W and S, one after the other, and let it rest a moment on each. N is the upper right.",
  ],
  0x31e: ["The chest with Key 3 is high up.", "Climb by the three moving stones, from the lowest at the front to the highest."],
  0x314: ["This lever changes the big hall behind you.", "Pull it: other stones wait in the hall then."],
  0x321: ["This lever changes the big hall behind you.", "Pull it: other stones wait in the hall then."],
  0x322: [
    "The bombs go off too soon.",
    "Hit the clock and time stands still for them. Push one to the gate at the upper right, then hit the clock again.",
  ],
  0x324: ["Four plates and only three crates.", "Put a crate on three of the plates and stand on the fourth yourself."],
  0x333: [
    "Iron Gate, say the letters. They want a name instead.",
    "Step on the letters of GARRIOTT in order: G, A, R, R, I, O, T, T. Step off and on again for a double letter.",
  ],
  0x41a: [
    "Each candle that burns pushes the big stone one way.",
    "Light the candle whose side the stone should move to, and put it out to stop it over the spikes where you need a step.",
  ],
  0x41f: [
    "The slab door wants light, and the lamp is inside the ice.",
    "Break the ice with your sword, then push the lamp in line with the door and hit it until its beam points there.",
  ],
  0x416: ["The stone moves when you do.", "It goes where your directional pad points, while you stand on it."],
  0x609: ["The stone moves when you do.", "It goes where your directional pad points, while you stand on it."],
  0x422: ["The gate has a button high on the wall.", "Push the ice block so that it slides into the button on the upper right wall."],
  0x432: ["The Crest lies in the chest on the moving stones.", "Jump from the low stones to the one that carries the chest."],
  0x50a: [
    "Four crystals spin, and one of them spins the other way round.",
    "Hit the left, the front and the right one once each, so that all spin like the one at the back.",
  ],
  0x525: ["Hit the machine and see how you jump.", "Each hit changes how strongly you are pulled down. Hit it until you jump high enough."],
  0x526: ["Hit the machine and see how you jump.", "Each hit changes how strongly you are pulled down. Hit it until you jump high enough."],
  0x530: ["The slab door has a button on the wall.", "Roll a stone ball into the button."],
  0x610: ["A hidden door is in the wall.", "It opens once you have given Water to the thirsty man behind the Silver Key's gate."],
  0x632: [
    "He is thirsty.",
    "Bring him the drink called Water from the magic shop in town. He tells of a way through the mirror: a hidden door opens near by.",
  ],
};

const words = (n: number) => (n === 1 ? "1 room" : `${n} rooms`);

/** Help from what the room itself waits for, for rooms without words of their own. */
function general(d: Dungeon, ram: Uint8Array, room: number, names: RomNames): [string, string] | null {
  const list = d.things.get(room) ?? [];
  const has = (kind: number) => list.some((t) => t.kind === kind);
  const ways = d.ways.get(room) ?? [];
  const leaves = ways.filter((w) => w.leaf);
  if (!leaves.length) return null;
  if (leaves.some((w) => w.waits === 0) && (has(THING.barrel) || has(THING.bomb)))
    return [`The door has no lock, and ${has(THING.barrel) ? "a barrel stands" : "a bomb lies"} in the room.`, BLAST];
  if (leaves.some((w) => w.waits === 0) && has(THING.plate)) return ["The gate wants a weight on the red plate.", WEIGHTS];
  if (leaves.some((w) => w.waits === 0) && has(THING.wallBox)) return ["The gate has no lock.", "Hit the box on the wall with your sword."];
  const key = leaves.find((w) => w.waits >> 12 === 2 && holds(ram, w.waits) === false);
  if (key) return [`${cap(doorName(d, room, key))} wants the ${names.items[key.waits & 0xff] || "key"}.`, ""];
  if (leaves.some((w) => w.waits === 0xe000)) return ["The way on opens when every enemy in here is beaten.", ""];
  return null;
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---- Puzzles read while they run ----

/** The running object of a kind, by the program it runs, and its place in work RAM. */
function running(rom: Uint8Array, ram: Uint8Array, kind: number): number {
  let base = 0;
  for (let at = 0x5000; at < 0x7000 && !base; at += 2) if (u32(rom, at) === 0x3f0141fa) base = at + 4 + u16(rom, at + 4);
  if (!base) return 0;
  // The game's own walk through its table of kinds (US $004404).
  let at = base,
    left = kind & 0xff00,
    bits = 4;
  for (let i = 0; i < 6 && bits; i++) {
    const v = left * 2 ** bits;
    at = u16(rom, at + Math.floor(v / 65536) * 2);
    left = v % 65536;
    bits = u16(rom, at);
    at += 2;
  }
  const program = u32(rom, u16(rom, at) + (kind & 0xff) * 8) & 0xffffff;
  for (let p = 0xd000, n = 0; n < 160 && p < 0xe880; n++) {
    const size = u16(ram, p);
    if (!(size & 0x1fff)) return 0;
    if (size & 0x8000 && (u32(ram, p + 2) & 0xffffff) === program) return p;
    p += size & 0x1fff;
  }
  return 0;
}
/** The things of a puzzle in the order the game counts them. */
const spots = (d: Dungeon, room: number, kind: number) => (d.things.get(room) ?? []).filter((t) => t.kind === kind);

/** Where a thing stands among a few others, as the picture shows it. */
function placeIn(all: { x: number; y: number }[], t: { x: number; y: number }): string {
  const mid = (f: (p: { x: number; y: number }) => number) => (Math.max(...all.map(f)) + Math.min(...all.map(f))) / 2;
  const across = t.x - t.y - mid((p) => p.x - p.y);
  const down = t.x + t.y - mid((p) => p.x + p.y);
  if (Math.abs(across) < 9 && Math.abs(down) < 9) return "middle";
  if (Math.abs(across) >= 2 * Math.abs(down)) return across < 0 ? "left" : "right";
  if (Math.abs(down) >= 2 * Math.abs(across)) return down < 0 ? "back" : "front";
  return `${down < 0 ? "upper" : "lower"} ${across < 0 ? "left" : "right"}`;
}

const URNS = 0x3060,
  URN = 0x305e,
  LAMPS = 0x3073,
  CANDLE = 0x3052,
  RINGS = 0x3048,
  CRYSTAL = 0x400c;

function live(d: Dungeon, rom: Uint8Array, ram: Uint8Array, room: number): RoomHelp | null {
  const list = d.things.get(room) ?? [];
  const has = (kind: number) => list.some((t) => t.kind === kind);
  if (has(URNS)) {
    const help = "The urns sing a tune that grows by one each time. Hit them in the same order.";
    const at = running(rom, ram, URNS);
    const urns = spots(d, room, URN).sort((a, b) => a.id - b.id);
    const rounds = Math.max(0, (list.find((t) => t.kind === URNS)?.id ?? 1) - 1);
    const length = at ? u16(ram, at + 0x3e) : 0;
    if (!at || urns.length !== 4) return { help, answer: "" };
    if (!length) return { help, answer: `${rounds} rounds. The order stands here as soon as they sing.` };
    const order = Array.from({ length: Math.min(length, 20) }, (_, i) => ram[at + 0x4c + i]! & 3);
    const next = u16(ram, at + 8) === 6 ? u16(ram, at + 0x40) : 0;
    const names = order.map((n) => placeIn(urns, urns[n]!));
    return {
      help,
      answer: `Round ${length} of ${rounds}. ${next ? "Still to hit" : "Hit"}: ${names.slice(next).join(", ")}.`,
      spots: urns.map((u, n) => ({ x: u.x, y: u.y, label: order.flatMap((o, i) => (o === n && i >= next ? [i + 1] : [])).join(" ") })),
    };
  }
  if (has(LAMPS)) {
    const help = "The lamps flash one after the other, then ask you.";
    const at = running(rom, ram, LAMPS);
    const lamps = spots(d, room, CANDLE);
    const last = at ? s16(ram, at + 0x42) : -1;
    const answer = "Hit the lamp that flashed last.";
    if (last < 0 || last >= lamps.length) return { help, answer };
    return {
      help,
      answer: `${answer} Now: the one at the ${placeIn(lamps, lamps[last]!)}.`,
      spots: lamps.map((l, n) => ({ x: l.x, y: l.y, label: n === last ? "!" : "" })),
    };
  }
  if (has(RINGS)) {
    const help = "Nine rings: the gate opens when all of them glow.";
    const at = running(rom, ram, RINGS);
    if (!at) return { help, answer: "" };
    const cross = (u16(ram, at + 0x38) & 0xff) === 2;
    const step = ringSteps(u16(ram, at + 0x48), cross);
    // All of them glow: the gate is open.
    if (!step.length) return null;
    const mid = list.find((t) => t.kind === RINGS)!;
    return {
      help: cross ? `${help} A step turns a ring and those beside it on or off.` : `${help} A step turns a ring on or off.`,
      answer: "Step once on each ring marked here, in any order.",
      spots: Array.from({ length: 9 }, (_, i) => ({
        x: mid.x - 48 + 32 * (i % 3),
        y: mid.y - 48 + 32 * Math.floor(i / 3),
        label: step.includes(i) ? "!" : "",
      })),
    };
  }
  if (room === CRYSTAL_ROOM) {
    const at = running(rom, ram, CRYSTAL);
    if (!at || holds(ram, 0xb05e) || WIZARDS.every((c) => holds(ram, c))) return null;
    // The world an eighth of a turn leads to, counted from the upper right as the crystal turns.
    const wizard = [4, 3, 2, 1, 0, 7, 6, 5][((ram[at + 0x34]! + 0x10) & 0xe0) >> 5]!;
    const free = holds(ram, WIZARDS[wizard]!);
    const place = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({ x: [32, 64, 64, 64, 32, 0, 0, 0][n]!, y: [64, 64, 32, 0, 0, 0, 32, 64][n]! }));
    return {
      help: "Jump into the crystal while it points at a world with a wizard still in it.",
      answer: free ? "Wait: it points at a world you have freed." : "Jump now: a wizard waits where it points.",
      spots: place.map((p, n) => ({ ...p, label: n === wizard ? (free ? "X" : "!") : holds(ram, WIZARDS[n]!) ? "X" : "" })),
    };
  }
  return null;
}

/** The rings to step on, each once, so that all nine glow; ring 0 to 8, row by row. */
export function ringSteps(glow: number, cross: boolean): number[] {
  const bit = (x: number, y: number) => (x < 0 || y < 0 || x > 2 || y > 2 ? 0 : 1 << (x + 4 * y));
  const turns = Array.from({ length: 9 }, (_, i) => {
    const [x, y] = [i % 3, Math.floor(i / 3)];
    return cross ? bit(x, y) | bit(x - 1, y) | bit(x + 1, y) | bit(x, y - 1) | bit(x, y + 1) : bit(x, y);
  });
  for (let set = 0; set < 512; set++) {
    let now = glow & 0x777;
    for (let i = 0; i < 9; i++) if (set & (1 << i)) now ^= turns[i]!;
    if (now === 0x777) return turns.flatMap((_, i) => (set & (1 << i) ? [i] : []));
  }
  return [];
}

/** Orders that never change, as numbers beside the things. */
const ORDER: Record<number, (d: Dungeon) => Spot[]> = {
  // Forks round the middle of the room, in the order the game sets them up: 3, 1, 2, 0, 1, 2, 3.
  0x224: () => [
    { x: 160, y: 80, label: "4" },
    { x: 160, y: 176, label: "2 5" },
    { x: 304, y: 80, label: "3 6" },
    { x: 304, y: 176, label: "1 7" },
  ],
  0x226: () => [
    { x: 208, y: 144, label: "1" },
    { x: 240, y: 112, label: "2" },
    { x: 208, y: 112, label: "3" },
    { x: 240, y: 144, label: "4" },
  ],
  0x227: () => [
    { x: 24, y: 0, label: "1" },
    { x: 48, y: 24, label: "2" },
    { x: 0, y: 24, label: "3" },
    { x: 24, y: 48, label: "4" },
  ],
};

export function roomHelp(d: Dungeon, rom: Uint8Array, ram: Uint8Array, room: number, names: RomNames): RoomHelp | null {
  const now = live(d, rom, ram, room);
  if (now) return now;
  // An orb taken, a door already blown open or a chest emptied: nothing left to solve.
  const orb = [0x224, 0x225, 0x226, 0x227].indexOf(room);
  if (orb >= 0 && (holds(ram, ORBS[orb]!) || holds(ram, 0xb02c))) return null;
  const text = ROOMS[room] ?? general(d, ram, room, names);
  if (!text) return null;
  const order = ORDER[room]?.(d);
  return { help: text[0], answer: text[1], ...(order ? { spots: order } : {}) };
}

// ---- The step ----

const isGear = (id: number) => id >> 12 === 2 && (id & 0xff) > 0x40 && (id & 0xff) < 0x58;
const isLife = (id: number) => id >= 0xd010 && id <= 0xd019;

export function readStory(d: Dungeon, rom: Uint8Array, ram: Uint8Array, names: RomNames): StoryView | null {
  const room = u16(ram, ROOM);
  if (room >> 8 > 6) return null;
  const last = STEPS.reduce((n, s, i) => (doneAt(ram, s) ? i : n), -1);
  // How far the story is settles all that came before, whatever is no longer carried.
  const told = STEPS.reduce((n, s, i) => (s.done.some((c) => c >> 12 === 0xb) && doneAt(ram, s) ? i : n), -1);
  const step = STEPS.find((s, i) => i > told && !doneAt(ram, s) && !(s.spare && i < last));
  if (!step) return null;
  const left = step.rooms.filter((_, i) => !step.each || !holds(ram, step.each[i]!));
  const allOrbs = step.each === ORBS && !left.length;
  const goals = left.length ? left : step.rooms;
  const ways = route(d, ram, room, goals) ?? [];
  const end = ways.at(-1)?.to ?? (goals.includes(room) ? room : goals[0]!);
  const path: StoryView["path"] = [];
  let at = room;
  for (const w of ways) {
    if (at >> 8 !== room >> 8) break;
    path.push({ room: at, x: w.x, y: w.y });
    at = w.to;
  }
  if (at >> 8 === room >> 8) path.push({ room: at, x: -1, y: -1 });

  const detours = [...d.things.keys()]
    .filter((r) => r >> 8 === room >> 8)
    .flatMap((r) => {
      const wants = chests(d, ram, r).filter((c) => !c.open && (isGear(c.id) || isLife(c.id)));
      const far = wants.length ? route(d, ram, room, [r]) : null;
      return far ? wants.map((c) => ({ far, name: isLife(c.id) ? "More life" : names.items[c.id & 0xff] || "Gear" })) : [];
    })
    .sort((a, b) => a.far.length - b.far.length)
    .map(({ far, name }) => `${name}: ${far.length ? words(far.length) + " away" : "in this room"}`);
  const first: Way | undefined = ways[0];
  return {
    aim: allOrbs ? "Stay by the last orb" : step.aim,
    how: allOrbs ? ["You have all four. A man comes for them, and the story goes on."] : step.how,
    part: step.each ? `${step.rooms.length - left.length} of ${step.rooms.length}` : "",
    way: !first
      ? room === end
        ? "It is in this room."
        : ""
      : room === CRYSTAL_ROOM && step.each
        ? "Jump into the crystal."
        : `Take ${doorName(d, room, first)}. ${words(ways.length)} to go.`,
    path,
    room,
    goalRoom: end,
    help: roomHelp(d, rom, ram, room, names),
    lives: LIVES.filter((c) => holds(ram, c)).length,
    detours,
  };
}

// Spoilers. Who the guardian on the screen is, its strength left, and how it is beaten; and what stands on each square of
// the dice palace. The game announces each by a list of lines, and keeps where it is in that list: that names the guardian.
// The ways to beat them are in our words, from the lines the game shows and from Sebrex's walkthrough of the Genesis game.
import { u16, u32 } from "../shared/bytes.ts";
import { ACTIVE, diceRoom, playing, STAGE } from "./wideview.ts";

/** Where the game is in its list of lines, and what the display of the strength is doing. */
const LINES = 0x80c8;
const METER = 0x80c2;
const COUNTING = 0x18;
/** The object the strength belongs to. */
const WHOSE = 0x80d6;

export interface Known {
  name: string;
  how: string;
}
/** By the list each is announced with: its place in the cartridge and its end. */
const ANNOUNCED: readonly (Known & { from: number; to: number })[] = [
  { from: 0x398f0, to: 0x39904, name: "Papaya Dance", how: "Shoot the top of the stem. The balloons and the insects only cost you time." },
  {
    from: 0x39904,
    to: 0x39918,
    name: "Bravoo Man",
    how: "Do not touch the parts that turn green. Beat him before he rests, or his strength comes back. Lightning + Chaser hits all his parts at once.",
  },
  {
    from: 0x39918,
    to: 0x3992c,
    name: "Pinky Roader",
    how: "Its bombs follow you, so keep moving while you fire. On harder levels it jumps at you too.",
  },
  {
    from: 0x3992c,
    to: 0x3993c,
    name: "Swapping Reg",
    how: "When he jumps at you, slide through between his legs. Keep firing at his body.",
  },
  {
    from: 0x399ac,
    to: 0x399c4,
    name: "Orange",
    how: "Do not hang below him: he burns downward. Throw him down onto the plane, that costs him more than throwing him off it.",
  },
  {
    from: 0x39a54,
    to: 0x39a70,
    name: "Black Beat Stepper",
    how: "He is slow. The colour he steps on starts the attack: red a fireball, green a cutter, blue a cracker, yellow a laser.",
  },
  { from: 0x39a70, to: 0x39a80, name: "Final Great Soldier", how: "" },
  {
    from: 0x39a80,
    to: 0x39a98,
    name: "Smash Daisaku",
    how: "In the air, jump over his rush and do not grab him. On foot, keep away and jump over his lowest shots.",
  },
  {
    from: 0x39ab0,
    to: 0x39abc,
    name: "Seven Force",
    how: "The same forms as in the mine, in the open. Do not stay level with it: the tiger rushes along your line.",
  },
  {
    from: 0x39aec,
    to: 0x39b04,
    name: "Duck Battalion",
    how: "Jump off the wall over its rush. When it is wrecked, someone steps out with a gun. Fight that one close up.",
  },
  {
    from: 0x39b04,
    to: 0x39b1c,
    name: "Pink Lobster",
    how: "Keep out of reach of its claws. Your shots burst the bubbles. Near the end it fills the room with them from a corner.",
  },
  { from: 0x39b1c, to: 0x39b30, name: "Orange", how: "" },
  {
    from: 0x39b30,
    to: 0x39b44,
    name: "Black Fly",
    how: "Shoot it before it goes up. Break the ones with arms by their middle. Near the end, go round with its stream of shots.",
  },
  { from: 0x39b44, to: 0x39b54, name: "Green", how: "Change to another platform when he throws his stars." },
  {
    from: 0x39b54,
    to: 0x39b6c,
    name: "Golden Silver",
    how: "Shoot the gems, not him. Grey: duck under the shots. Green: bombs that follow you. Blue: a laser. Red: a whip, dash under it when it is up.",
  },
];
/** The three machines at the core have one list. They come one at a time, each an object of its own kind. */
const CORE: Record<number, Known> = {
  0x420: { name: "The Hammer", how: "Stand still, then step aside as the arm comes down." },
  0x534: { name: "The Dragon", how: "Dodge its blue flames, and fire while it is near." },
  0x428: { name: "The Runner", how: "It throws straight, then slanting, in turn. Its arms hit too, so keep your distance." },
};

/** Green's machine. $921A counts the forms still to come; two orders are drawn before the fight, one for each kind of road. */
const LEFT = 0x921a;
const FORMS_BY_LEVEL = 0x2679a;
const ORDERS = 0x2757a;
const FORMS = {
  soldier: { name: "Soldier Force", how: "Jump just as he reaches for you. Change between floor and ceiling when he throws." },
  tails: { name: "Tails Force", how: "Stay clear of the spiked tail, and dodge the bursts of shots." },
  eagle: { name: "Eagle Force", how: "Rush past when wings and tail leave a gap. When it dives, get to the bottom fast." },
  urchin: {
    name: "Urchin Force",
    how: "It rushes to and fro. Stay at the far side from it. Below about 1,500 it shoots balls you can dodge.",
  },
  tiger: { name: "Tiger Force", how: "Stay on the ceiling. Move when its sight stops: the shot goes there." },
  crab: { name: "Crab Force", how: "It has no weak spot. Jump over the metal balls, and change to the ceiling before the spike grows." },
  blaster: { name: "Blaster Force", how: "Keep moving and jumping. After its round of shots it loads anew: that is your moment." },
} satisfies Record<string, Known>;
/** By the order's word, 0, 2 or 4: on the road that runs along, and in the shaft. */
const ALONG = [FORMS.tiger, FORMS.crab, FORMS.blaster];
const SHAFT = [FORMS.tails, FORMS.urchin, FORMS.eagle];

export interface Form {
  number: number;
  of: number;
}
function sevenForce(rom: Uint8Array, ram: Uint8Array): Known & { form: Form } {
  const more = u16(rom, FORMS_BY_LEVEL + (u16(ram, 0xa20a) & 6));
  const number = Math.max(1, more - u16(ram, LEFT) + 1);
  const form = { number, of: more + 1 };
  if (number === 1) return { ...FORMS.soldier, form };
  // The step of the order moves on as a form is chosen, and round after the third.
  const shaft = (ram[0xa981] & 2) !== 0;
  const order = u32(rom, ORDERS + (u16(ram, shaft ? 0x921c : 0x9200) & 0x1c));
  const step = u16(ram, shaft ? 0x9220 : 0x921e);
  const which = u16(rom, order + (step === 0 ? 4 : step - 2)) / 2;
  return { ...((shaft ? SHAFT : ALONG)[which] ?? { name: "Seven Force", how: "" }), form };
}

export interface Guardian extends Known {
  strength: number;
  form: Form | null;
}
/** The four figures at the top of the picture ($38B36), while the game shows them. */
export function bossMeter(r: Uint8Array): number | null {
  if (u16(r, METER) !== COUNTING) return null;
  let result = 0;
  for (let i = 0x8204; i < 0x8220; i += 8) {
    const digit = u16(r, i) - 0x87b5;
    if (digit < 0 || digit > 9) return null;
    result = 10 * result + digit;
  }
  return result;
}
export function guardian(rom: Uint8Array, ram: Uint8Array): Guardian | null {
  const strength = playing(ram) ? bossMeter(ram) : null;
  if (strength === null) return null;
  const whose = u16(ram, WHOSE);
  if (whose >= 0xa800 && u16(ram, whose) === 0x24 && u16(ram, STAGE) === 4) return { strength, ...sevenForce(rom, ram) };
  const at = u32(ram, LINES);
  const core = whose >= 0xa800 && u16(ram, STAGE) === 20 ? CORE[u16(ram, whose)] : undefined;
  const known = core ?? diceFight(ram) ?? ANNOUNCED.find((g) => at > g.from && at <= g.to);
  return { name: known?.name ?? "A guardian", how: known?.how ?? "", strength, form: null };
}

/** What the palace has behind a square, by the number of the room there ($9800). The names are the ones it announces. */
const ROOMS: Record<number, Known & { on: string[] }> = {
  1: { name: "Valvalion", on: ["Valva-", "lion"], how: "It charges at you. Shoot the head." },
  2: { name: "Pit", on: ["Pit"], how: "Destroy them all. Look out for the wall that crushes." },
  3: { name: "Curry and Rice", on: ["Curry"], how: "No guns here. Dive at him, get away, and dive again." },
  4: { name: "Vortex Base", on: ["Vortex"], how: "Destroy the core. Its lasers bounce off the orbs." },
  5: { name: "Black", on: ["Black"], how: "The last fight of the palace." },
  6: { name: "Items", on: ["Items"], how: "No fight. Take a weapon and vitality, then leave." },
  7: { name: "Rush and Go", on: ["Rush"], how: "Run for the way out. You need not beat the soldiers." },
  8: {
    name: "Super Gondola",
    on: ["Gon-", "dola"],
    how: "Destroy the guns, but keep away from the burning one. The lever stops the skull bombs.",
  },
  9: { name: "Destroy", on: ["Smash"], how: "No enemy, only a thing to smash. It gives you vitality." },
  10: { name: "Rush and Go", on: ["Rush"], how: "Run for the way out. Look out for the balls that roll." },
  11: {
    name: "Timeron",
    on: ["Time-", "ron"],
    how: "Destroy the core. After ten seconds time runs back and the bombs return to him, so keep off their way.",
  },
  12: { name: "Melon Bread", on: ["Melon"], how: "A guardian." },
  13: { name: "Minion Soldier", on: ["Minion"], how: "A guardian." },
  14: { name: "Abarenbou Gel", on: ["Gel"], how: "Keep your distance and fire. When it is close, jump off the wall to its other side." },
  15: { name: "Phantom", on: ["Phan-", "tom"], how: "A guardian." },
};
const BOARD = 0x9800;
const MARKER = 0x8040;

export type Kind = "start" | "fight" | "items" | "bare" | "back" | "black";
export interface Square extends Known {
  kind: Kind;
  /** The name as it goes on the square. */
  on: string[];
  /** Beaten, or taken: nothing is left there. */
  done: boolean;
}
export const SQUARES = 19;
/** The room of a square stays readable while a fight is on; once it is over the game takes it off the board. */
const roomOf = (ram: Uint8Array, square: number): number => ram[BOARD + square * 2 + 1] & 0x1f;

/** The room of every square, as the palace lays them out. For one whose room has been taken off, this keeps its name. */
const LAID = [31, 1, 6, 11, 10, 13, 12, 9, 2, 7, 6, 15, 4, 3, 14, 8, 6, 31, 5];

export interface Palace {
  /** The square you are on, 0 the start to 18 Black. */
  here: number;
  squares: Square[];
}
export function palace(ram: Uint8Array): Palace | null {
  if (!playing(ram) || !diceRoom(ram)) return null;
  // Alone, player two has a square of their own.
  const here = u16(ram, ram[ACTIVE] & 1 ? MARKER : MARKER + 2) / 2;
  if (!Number.isInteger(here) || here >= SQUARES) return null;
  const squares = LAID.map((room, i): Square => {
    if (i === 0) return { kind: "start", name: "Start", on: ["Start"], how: "You begin here, and the way back leads here.", done: false };
    if (i === 17)
      return {
        kind: "back",
        name: "Way back",
        on: ["Way", "back"],
        how: "Back to the start. What you have beaten stays beaten.",
        done: false,
      };
    const kind: Kind = room === 5 ? "black" : room === 6 ? "items" : room === 3 ? "bare" : "fight";
    return { kind, ...ROOMS[room], done: roomOf(ram, i) === 0 };
  });
  return { here, squares };
}
/** In the palace the square says who it is. */
function diceFight(ram: Uint8Array): Known | undefined {
  const at = palace(ram);
  const square = at?.squares[at.here];
  return square && (square.kind === "fight" || square.kind === "bare") ? square : undefined;
}

// Holds spoilers. The way through the story, step by step to its end, told in our own words: what is next,
// where it is and which door leads there; and for the room Nigel is in, a word on how its gates and
// switches work and, one tap further, the answer. Which step is next is read from the game's own flags:
// what each flag means and where it is set are facts from the public US disassembly
// (github.com/lordmir/landstalker_disasm, docs/flags.md and code/scripthandling), read again in the
// scripts of the cartridge; the order of the deeds was checked against the public walkthrough of
// shrines.rpgclassics.com. Pure: nothing here writes.

import { u16 } from "../shared/bytes.ts";
import { held } from "./status.ts";
import { ROOM } from "./wideview.ts";
import { CHEST, INSET, OPENING, ROOMS, WALL, areaOf, chestOpen, flag, route, seen } from "./world.ts";
import type { Leg, Thing, World } from "./world.ts";

/** A flag of the game, a thing in the bag, a room entered. */
type Done = number | { item: number } | { room: number };
export interface Step {
  aim: string;
  how: string[];
  done: Done[];
  rooms: number[];
  /** Can be left out: passed over as soon as a later step is done. */
  spare?: true;
  /** One flag a room, in the rooms' order: done when all are, and the nearest one left is next. */
  each?: number[];
}

const KEY = 50;
export const STEPS: readonly Step[] = [
  {
    aim: "Get through the cave to the raft",
    how: ["The Map page rings the way out of each room.", "At the ledge too high to jump, carry the box up and stand on it."],
    done: [{ room: 592 }, 0x10],
    rooms: [159],
  },
  {
    aim: "Find Prospero in the Waterfall Shrine",
    how: [
      "Leave Massan and follow the path past the broken bridge to the two pillars.",
      "Inside, a chest upstairs holds the key; two switches by the great pit open the stairs to him.",
    ],
    done: [0x00],
    rooms: [180],
  },
  {
    aim: "See what goes on in Gumi",
    how: ["The bridge is mended. At the crossroads take the way to Gumi.", "The front way in is barred: climb the steps on the left."],
    done: [0x14],
    rooms: [601],
  },
  {
    aim: "Take the Idol Stone from the elder's house in Gumi",
    how: ["It lies on top of the furniture: jump up to it."],
    done: [{ item: 49 }, 0x06],
    rooms: [605],
  },
  {
    aim: "Open the Swamp Shrine",
    how: ["Stand before its door and use the Idol Stone from the bag."],
    done: [0x06],
    rooms: [433],
  },
  {
    aim: "Beat the Orc Kings and free Fara",
    how: ["They wait at the top of the Swamp Shrine.", "Keep a wall behind you, so that they come one at a time."],
    done: [0x15],
    rooms: [28],
  },
  { aim: "Go back to Massan's elder for the Red Jewel", how: ["Fara's grandfather gives it to you."], done: [0x22], rooms: [593] },
  {
    aim: "Get the Magic Sword from Kado",
    how: ["Past Gumi, then up the hill of many ledges. Nothing barred: he hands it over."],
    done: [0xdf, { item: 1 }],
    rooms: [477],
    spare: true,
  },
  {
    aim: "Go to Ryuma",
    how: ["South from the crossroads by the beach.", "Talk to the people about the thieves."],
    done: [0x17],
    rooms: [610],
  },
  {
    aim: "Stop the water in the Thieves' Hideout",
    how: ["Take the raft at Ryuma's port.", "On the third floor jump onto the statue of the goddess: the water runs off."],
    done: [0x03],
    rooms: [219],
  },
  {
    aim: "Reach the treasure room of the thieves",
    how: [
      "Where the water stood, a passage leads to Pockets and the first key.",
      "The knight in the pit hides the second one: the floor in his room gives way.",
    ],
    done: [0x21],
    rooms: [224],
  },
  { aim: "Get the Safety Pass from Ryuma's mayor", how: ["He is back in his house."], done: [0x23], rooms: [622] },
  {
    aim: "Show the Safety Pass at Mercator's gate",
    how: ["From the crossroads by the beach, away from Ryuma."],
    done: [0x27],
    rooms: [454],
  },
  {
    aim: "Ask at the castle gate and at Madame Yard's",
    how: ["Both turn you away. Only when both have done so does the story go on."],
    done: [0x2c],
    rooms: [680],
  },
  {
    aim: "Talk to the girl by the castle's moat",
    how: ["Two men come out of the castle. Watch where they go."],
    done: [0x2d],
    rooms: [638],
  },
  {
    aim: "Let the fortune teller change your looks",
    how: ["Ask at Madame Yard's once more: a woman there sends you to the fortune teller."],
    done: [0x1c, 0x1d],
    rooms: [685],
  },
  { aim: "Go into Madame Yard's in your new looks", how: ["Follow the woman upstairs."], done: [0x1d], rooms: [680] },
  {
    aim: "Meet the Duke in Mercator Castle",
    how: ["The gate is open to you now. The Duke sits in the throne room."],
    done: [0x91],
    rooms: [51],
  },
  { aim: "See your room in the castle", how: ["The maid takes you there."], done: [0x92], rooms: [97] },
  {
    aim: "Look round the castle until the banquet",
    how: ["Talk to General Arthur in the training room, then to the woman at the kitchen's door."],
    done: [0x93],
    rooms: [83],
  },
  { aim: "Go to the banquet", how: ["The hall is on the second floor."], done: [0x94], rooms: [85] },
  {
    aim: "Sleep in your room",
    how: ["Arthur tells of the Armlet that opens Mir's Tower. Then go to bed."],
    done: [0xa0],
    rooms: [97],
  },
  {
    aim: "Solve the eight riddles of the crypt",
    how: [
      "Its stairs are in the house beside the church. Each grave room is one riddle.",
      "This is the nearest one left. The Goals page has a hint in each.",
    ],
    done: [0xb3],
    rooms: [655, 654, 653, 659, 658, 657, 652, 648],
    each: [0xa8, 0xa9, 0xaa, 0xab, 0xac, 0xad, 0xae, 0xaf],
  },
  {
    aim: "Take the Armlet from the mummy",
    how: [
      "Over the water by the raft, past one more riddle.",
      "Your sword goes through its body: strike beside it, on its right, where its ghost stands.",
    ],
    done: [0xa6, { item: 31 }],
    rooms: [651],
  },
  {
    aim: "Walk up to Mir's Tower",
    how: ["Through Mercator's harbour and on by the signs.", "The Armlet takes the barrier away by itself."],
    done: [0xb4],
    rooms: [475],
  },
  { aim: "Answer Mir's three questions", how: ["Say yes to all three."], done: [0xb7], rooms: [751] },
  {
    aim: "Get the Garlic in Mir's Tower",
    how: [
      "Its chest stands at the end of a room against the clock.",
      "Press the switch, run to the platform, jump to the block, press the next.",
    ],
    done: [{ item: 27 }, 0xb8],
    rooms: [750],
  },
  { aim: "Use the Garlic on Miro", how: ["Walk up to him and use it from the bag. He runs."], done: [0xb8], rooms: [758] },
  {
    aim: "Go after Miro through the wall",
    how: [
      "He vanishes into a false wall.",
      "Press the switch in the room past the upper left door first: it puts a platform behind that wall.",
    ],
    done: [0xb9],
    rooms: [762],
  },
  {
    aim: "Climb Mir's Tower to Miro",
    how: ["The rooms of warps are a maze: the way is worked out below.", "The key for the locked door lies in the room against the clock."],
    done: [0xbd],
    rooms: [782],
  },
  {
    aim: "Beat Mir",
    how: ["Use a Golden Statue, then stay close and keep swinging: he only throws fire from afar."],
    done: [0xbf],
    rooms: [784],
  },
  { aim: "Take the Purple Jewel", how: ["Fall through the hole below Mir's room. Three chests stand there."], done: [0xbe], rooms: [781] },
  { aim: "Bring the news to the Duke", how: ["He sits in the throne room of Mercator Castle."], done: [0x98, 0x99], rooms: [51] },
  {
    aim: "Find Moralis in the cells under the castle",
    how: ["Four jars stand in one room: one onto each corner works the lift.", "His cell holds a key as well."],
    done: [0x9a],
    rooms: [42],
  },
  {
    aim: "Get up out of the castle's cellars",
    how: ["The way leads through the west tower, full of knights, to its top."],
    done: [0x105],
    rooms: [35],
  },
  { aim: "Help General Arthur", how: ["He fights knights in the training room."], done: [0x106], rooms: [84] },
  {
    aim: "Open the way to Greenmaze",
    how: [
      "Strike the suit of armour upstairs: a ladder comes down, and a key lies above it.",
      "Unlock the door in the castle's outer wall and press the switch behind it.",
    ],
    done: [0x71],
    rooms: [640],
  },
  {
    aim: "Help the hurt dog in Greenmaze",
    how: ["It lies in the western part. Say yes, and Friday gives it an EkeEke."],
    done: [0x120, 0x124],
    rooms: [560],
  },
  { aim: "Get the Einstein Whistle from Cutter", how: ["Follow the dog to its master."], done: [0x124], rooms: [560] },
  {
    aim: "Whistle where trees hide the Sun Stone",
    how: [
      "It shines behind trees in the eastern part.",
      "Stand right before them and use the Einstein Whistle: the dog brings Cutter, who fells them.",
    ],
    done: [0x130, { item: 30 }, 0x131],
    rooms: [564],
  },
  { aim: "Take the Sun Stone", how: ["It lies where the trees stood."], done: [{ item: 30 }, 0x131], rooms: [564] },
  { aim: "Bring the Sun Stone to Ryuma's lighthouse", how: ["The keeper stands at the top."], done: [0x131], rooms: [627] },
  {
    aim: "Sail to Verla",
    how: ["Talk to the man at the pier in Mercator's harbour. The ride is free."],
    done: [0x144, 0x140],
    rooms: [493],
  },
  {
    aim: "Beat Slasher in the Verla Mines",
    how: ["First floors down, left. A spike ball hall and lifts lead to him.", "He leaves a key."],
    done: [0x135],
    rooms: [255],
  },
  {
    aim: "Beat Dex in the Verla Mines",
    how: ["Behind the first locked door, by the platforms over the drop.", "In the hall with jars, stack them into stairs."],
    done: [0x137],
    rooms: [242],
  },
  {
    aim: "Beat Marley and free the miners",
    how: [
      "Down to the great lava room, then on over the platforms.",
      "The Chrome Breast lies in a corner of the lava room: take it on the way.",
    ],
    done: [0x140],
    rooms: [269],
  },
  {
    aim: "Get the Thunder Sword from Verla's well",
    how: ["The people are home again. Jump down the well and look round."],
    done: [{ item: 3 }],
    rooms: [711],
    spare: true,
  },
  {
    aim: "Go through the mines to Destel",
    how: ["At the bottom of the mines the statues have moved off a door. Up the stairs and out."],
    done: [{ room: 726 }, 0x150],
    rooms: [726],
  },
  {
    aim: "Go to the lake behind Destel",
    how: ["Out at the back of the town, up the steps, then on to the pier."],
    done: [0x147, 0x150],
    rooms: [488],
  },
  { aim: "Watch the Duke from the hill", how: ["Along the shore, then up the hill at its end."], done: [0x150], rooms: [525] },
  {
    aim: "Beat the Stone Warrior in Destel Well",
    how: [
      "The well in Destel is open now.",
      "Be in the air when he strikes the floor, or you stand frozen. A Golden Statue shortens the fight.",
      "He leaves the Healing Boots.",
    ],
    done: [0x1a3],
    rooms: [288],
  },
  {
    aim: "Freeze the lava lake",
    how: ["Two Statues of Gaia lie in the cave with the goddess.", "Use one of them right before the goddess."],
    done: [0x13a],
    rooms: [522],
  },
  {
    aim: "Find the Duke in the Lake Shrine",
    how: [
      "The statues in the halls point the way: follow where they look.",
      "Golden golems cannot be beaten: stay away from them until a switch comes up.",
    ],
    done: [0x155],
    rooms: [348],
  },
  {
    aim: "Fetch the Fireproof boots under Massan",
    how: [
      "Mir gave you the Axe Magic. Cut the two sacred trees in Massan and drop down the hole.",
      "They make the fight with Ifrit far easier.",
    ],
    done: [{ item: 5 }],
    rooms: [807],
    spare: true,
  },
  {
    aim: "Cross the mountains and meet Zak",
    how: ["Cut the sacred trees at Greenmaze's edge.", "He stops you on the great bridge."],
    done: [0x157, 0x138],
    rooms: [486],
  },
  {
    aim: "Beat Zak",
    how: ["North of the bridge, at the top.", "Step aside when he dives, and strike from afar with the Sword of Ice."],
    done: [0x138, 0x156],
    rooms: [492],
  },
  {
    aim: "Use Gola's Eye at the statue below the bridge",
    how: ["Stand before the great statue and use the Eye from the bag. Then step on the plate it uncovers."],
    done: [0x156],
    rooms: [486],
  },
  {
    aim: "Follow the Duke through King Nole's Cave",
    how: ["The way you came at the very start, with foes in it now.", "Past the boulders a door stands open."],
    done: [0x139],
    rooms: [170],
  },
  {
    aim: "Get the Lantern in King Nole's Labyrinth",
    how: ["Step on the plate to Kazalt, stock up there, and leave at its lower end.", "In the dark rooms keep to the walls."],
    done: [{ item: 26 }],
    rooms: [387],
  },
  {
    aim: "Get the Iron Boots",
    how: ["Drop down the large hole behind the first locked door, and light the dark room there."],
    done: [{ item: 6 }],
    rooms: [374],
  },
  {
    aim: "Get the Sword of Gaia",
    how: [
      "Back near the entrance, walk over the spikes in the Iron Boots.",
      "Outside, cut the four trees and drop down the hole under them.",
    ],
    done: [{ item: 4 }],
    rooms: [363],
    spare: true,
  },
  {
    aim: "Beat Ifrit",
    how: [
      "Wear the Fireproof boots and stand on the lava in the middle.",
      "Use a Golden Statue, and shake the room with the Sword of Gaia each time he comes up.",
    ],
    done: [0x1c5],
    rooms: [404],
  },
  {
    aim: "Get the Snow Spikes",
    how: [
      "In the shaft with the floating hands: fall, and steer onto the one that holds them.",
      "Three rooms fall into each other, so you can try again.",
    ],
    done: [{ item: 8 }],
    rooms: [418],
  },
  {
    aim: "Get two Logs",
    how: ["Talk to the gnome who bars the stairs; he steps aside.", "Cut the sacred tree above and take both Logs."],
    done: [{ item: 47 }, 0x158],
    rooms: [415],
  },
  {
    aim: "Build a raft",
    how: ["In the Snow Spikes cross the ice, go down the hole, and use a Log at the water's edge."],
    done: [0x158],
    rooms: [406],
  },
  { aim: "Build the second raft", how: ["Use the other Log at the water's edge."], done: [0x159], rooms: [409] },
  {
    aim: "Beat Spinner",
    how: ["Stay out of his way while he rolls: nothing hurts him then.", "A Golden Statue and the Sword of Gaia hit him from afar."],
    done: [0x1c0],
    rooms: [410],
  },
  {
    aim: "Beat Miro once more",
    how: ["Behind the last locked door. Its key lies past Spinner, near the Hyper Breast.", "Drive him into a corner and keep swinging."],
    done: [0x1c2],
    rooms: [417],
  },
  {
    aim: "Get through King Nole's Palace",
    how: [
      "Four guards wait one after the other in the cellar. Keep a Golden Statue for the Gold Warrior and one for Spinner.",
      "Gola's Nail, Horn and Fang open the last door.",
    ],
    done: [{ room: 421 }],
    rooms: [421],
  },
  {
    aim: "Beat King Nole, and what comes after",
    how: [
      "Nole: a Golden Statue and the Sword of Gaia the moment he appears. His axe takes the most of all.",
      "Then Gola: strike when the head comes low, jump when it is high and the ground shakes.",
    ],
    done: [],
    rooms: [111],
  },
];

/** Help told in our own words for rooms where the works alone do not say it. */
interface Puzzle {
  help: string;
  answer: string;
  /** Places to mark in the small picture, in cells. */
  spots?: [number, number, string][];
}
const PUZZLES: Record<number, Puzzle> = {
  655: { help: "Three bubbles, and only one order.", answer: "Beat the white one first, then the red one, then the yellow one." },
  654: { help: "Her name is the riddle.", answer: "Be silent: stand still, do not jump or swing, and wait." },
  653: {
    help: "Walk where nobody seems to walk.",
    answer: "Jump up at the steps on the lower right, then on through the air to the marked place.",
    spots: [[28, 20, "1"]],
  },
  659: { help: "Not by the sword.", answer: "Do not swing. Lift the ball and throw it at the foe." },
  658: {
    help: "Leave the four foes be, and look at the floor by the wall.",
    answer: "Step on one of the marked places.",
    spots: [
      [19, 17, "1"],
      [20, 18, "2"],
      [19, 19, "3"],
      [19, 21, "4"],
      [20, 22, "5"],
      [19, 23, "6"],
    ],
  },
  657: { help: "Greed is the trap.", answer: "Open none of the four chests. Stand and wait." },
  652: {
    help: "Four alike, but one is the dark one.",
    answer: "Beat the dark skeleton first, the others still standing. It is the one at the upper right of the row.",
    spots: [[21, 18, "1"]],
  },
  648: {
    help: "The box is not for the switch: there is none.",
    answer: "Push the box to the grave, jump onto the grave and walk on into the wall.",
  },
  650: {
    help: "The fire can open more than a wound.",
    answer: "Stand so that the fireball flies past you into the doorway: it opens the door.",
  },
  651: {
    help: "Your sword goes through him.",
    answer: "Strike the empty air at his right side: his ghost stands there. Keep at it without a pause.",
  },
  22: {
    help: "The rolling balls must not have the run of the floor.",
    answer:
      "Put one crate in front of the two balls while they are at the far end. Throw the other onto the first light switch, then use the first crate on the second.",
  },
  27: { help: "Do not beat the orcs too soon.", answer: "Let an orc step on the switch and slip through the door meanwhile." },
  274: {
    help: "Four holes and three crates: you are the fourth weight.",
    answer: "Stand in a hole, jump out, turn round at once and drop a crate in. After the third, jump into the last hole yourself.",
  },
  391: {
    help: "Each foe keeps one switch.",
    answer:
      "Beat all three for the switches. Then put the crate on the switch for the stairs you want: the middle one goes on, the others lead down to the sides.",
  },
  367: {
    help: "Something must lie on the switch.",
    answer: "Carry the crate over and throw it onto the switch: a lift comes for the far doors.",
  },
  750: {
    help: "All of it runs against the clock.",
    answer: "Press the switch, run straight to the platform, jump to the block and press its switch; then run for the chest.",
  },
  751: { help: "The gate opens to polite people.", answer: "Read the signs and say yes to every question." },
  754: { help: "Not every chest is one.", answer: "Four of them are Mimics and none here holds a thing: beat what moves and go on." },
  318: {
    help: "Leave through the one door that is not barred.",
    answer: "Take the four things first. You can fall in here again by the pit above.",
  },
  304: {
    help: "The golden golems cannot be beaten.",
    answer: "Keep running round them until a switch comes up, and step on it: they stop for good.",
  },
  418: {
    help: "The hands float in the shaft.",
    answer: "Fall from the edge near the marked hand and steer onto it.",
    spots: [[30, 43, "1"]],
  },
  802: { help: "She talks too much.", answer: "Walk up to her and wait: she presses the wrong switch herself." },
};

export interface Spot {
  x: number;
  y: number;
  label: string;
}
export interface RoomHelp {
  help: string;
  answer: string | null;
  spots: Spot[];
}
/** What the works of a room are, read from the scripts of its things. */
interface Works {
  /** Effects of beating every foe. */
  foes: string[];
  /** Switches, in the list's order: where, whether something must stay on it, what it works. */
  switches: { x: number; y: number; hold: boolean; does: string[] }[];
  /** What all switches together do. */
  together: string[];
  /** Things to carry: crates, jars and balls. */
  loads: { name: string; count: number }[];
}
const UNSEEN = 0x51;
const SWITCHES = [0x54, 0x55, UNSEEN];
const LOADS: Record<number, string> = { 0x16: "crate", 0x11: "jar", 0x13: "ball", 0x14: "large ball" };
/** What a thing does once its wait is over: when it comes into sight, when it goes, and when it only moves; null for nothing worth a word. */
const EFFECTS: [number[], string | null, string, string][] = [
  // A gate that comes into sight has shut behind Nigel.
  [[0x67, 0x68], null, "a gate opens", "a gate opens"],
  [[CHEST], "a chest appears", "a chest goes", "a chest comes down"],
  [[0x54, 0x55], "a switch comes up", "a switch goes", "a switch comes up"],
  [[0x15, 0x4c, 0x59, 0x5a, 0x5d, 0x71, 0x72, 0x53], "a platform appears", "a platform goes away", "a platform moves"],
  [[0x49, 0x4a, 0x8d, 0x8e], "spikes come up", "spikes go away", "spikes move"],
];
const SHOW = 0x45;
const GONE = [0x3e, 0x44];
function effectOf(t: Thing, after: number[][]): string | null {
  const kind = EFFECTS.find(([types]) => types.includes(t.type));
  if (!kind) return null;
  const sight = after.find(([s]) => s === SHOW || GONE.includes(s!));
  return !sight ? kind[3] : sight[0] === SHOW ? kind[1] : kind[2];
}
/** Steps that wait for a condition, and the conditions known here. */
const WAIT = 0x36;
const ON_IT = 1;
const NO_FOES = 0x02;
const OFF_IT = 0x1e;
const ALL_FOUR = 0x5f;

export function worksOf(w: World, room: number): Works {
  const things = w.things(room).map((t) => ({ t, steps: w.script(t.script) }));
  const waitAt = (steps: number[][], on: readonly number[]) => steps.findIndex(([s, n]) => s === WAIT && on.includes(n!));
  const waits = (steps: number[][], on: readonly number[]) => waitAt(steps, on) >= 0;
  const add = (to: string[], words: string | null) => {
    if (words && !to.includes(words)) to.push(words);
  };
  const out: Works = { foes: [], switches: [], together: [], loads: [] };
  const swaps = (steps: number[][]) => steps.some(([s]) => s === 0x57);
  for (const { t, steps } of things) {
    const after = (on: number) => effectOf(t, steps.slice(waitAt(steps, [on]) + 1));
    if (waits(steps, [NO_FOES])) add(out.foes, after(NO_FOES) ?? (swaps(steps) ? "the way opens" : null));
    if (waits(steps, [ALL_FOUR])) add(out.together, after(ALL_FOUR) ?? (swaps(steps) ? "the way opens" : "a lift comes"));
    if (SWITCHES.includes(t.type) && waits(steps, [ON_IT])) {
      const sets = steps.filter(([s]) => s === 0x41).map(([, byte, bit]) => byte! * 8 + bit!);
      const does: string[] = swaps(steps) ? ["the way opens"] : [];
      for (const o of things) {
        const at = o.steps.findIndex(([s, byte, bit]) => s === 0x42 && sets.includes(byte! * 8 + bit!));
        if (o.t !== t && at >= 0) add(does, effectOf(o.t, o.steps.slice(at + 1)));
      }
      const hold = waits(steps, [OFF_IT]);
      // An unseen spot of floor that only shuts a gate or starts a scene is no switch.
      if (hold || t.type !== UNSEEN || does.length) out.switches.push({ x: t.x, y: t.y, hold, does });
    }
    const name = LOADS[t.type];
    if (name && steps.length <= 1) {
      const load = out.loads.find((l) => l.name === name);
      if (load) load.count++;
      else out.loads.push({ name, count: 1 });
    }
  }
  return out;
}
const list = (words: string[]) => (words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);
const many = (n: number, word: string) => (n === 1 ? `a ${word}` : `${n} ${word}s`);
const cap = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** Help with the room's works or its riddle; null for a room with neither. */
export function roomHelp(w: World, ram: Uint8Array, room: number): RoomHelp | null {
  const own = PUZZLES[w.base(room)];
  // A riddle once solved needs no help.
  const solved = STEPS.some((s) => s.each?.some((f, i) => s.rooms[i] === w.base(room) && flag(ram, f)));
  if (own && !solved) return { help: own.help, answer: own.answer, spots: (own.spots ?? []).map(([x, y, label]) => ({ x, y, label })) };
  if (solved) return null;
  const works = worksOf(w, room);
  const help: string[] = [];
  if (works.foes.length) help.push(`Beat every foe here: ${list(works.foes)}.`);
  const held = works.switches.filter((s) => s.hold),
    pressed = works.switches.filter((s) => !s.hold);
  const loads = works.loads.length
    ? ` Here to carry: ${list(works.loads.map((l) => many(l.count, l.name)))}.`
    : " Nothing here to carry: you and the foes weigh as well.";
  if (works.together.length) help.push(`Four places must be weighed down at the same time.${loads}`);
  else if (held.length)
    help.push(
      `${held.length === 1 ? "A switch works" : `${held.length} switches work`} only while something stays on ${held.length === 1 ? "it" : "them"}.${loads}`,
    );
  if (pressed.length) help.push(pressed.length === 1 ? "One step on the switch is enough." : `${pressed.length} switches, one step each.`);
  if (!help.length) return null;
  const spots = works.switches.map((s, i) => ({ x: s.x, y: s.y, label: String(i + 1) }));
  const does = works.switches.flatMap((s, i) =>
    s.does.length ? [`${i + 1}: ${list(s.does)}${s.hold ? " while weighed down" : ""}.`] : [],
  );
  const answer = [...(works.together.length ? [`All at once: ${list(works.together)}.`] : []), ...does].join(" ");
  return { help: help.join(" "), answer: spots.length && answer ? answer : null, spots };
}

/** Which side of the room a place is on, as the game's picture shows it. */
export function sideOf(w: World, room: number, x: number, y: number): string {
  const f = w.floor(room);
  if (!f) return "";
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  f.cells.forEach((c, k) => {
    if (c & WALL) return;
    const [i, j] = [(k % f.cols) + INSET, ((k / f.cols) | 0) + INSET];
    left = Math.min(left, i);
    right = Math.max(right, i);
    top = Math.min(top, j);
    bottom = Math.max(bottom, j);
  });
  const near: [number, string][] = [
    [x - left, "upper left"],
    [right - x, "lower right"],
    [y - top, "upper right"],
    [bottom - y, "lower left"],
  ];
  return near.sort((a, b) => a[0] - b[0])[0]![1];
}
/** A way out in words. */
export function wayName(w: World, leg: Leg): string {
  if (leg.kind === "fall") return "the drop";
  if (leg.kind === "climb") return "the ladder up";
  const side = sideOf(w, leg.room, leg.x, leg.y);
  // Doors on the same side, a wide one counted once, from left to right as the picture shows them.
  const same = w
    .waysOf(leg.room)
    .filter((d) => d.kind === "door" && sideOf(w, leg.room, d.x, d.y) === side)
    .sort((a, b) => a.x - a.y - (b.x - b.y))
    .filter((d, i, all) => i === 0 || Math.abs(d.x - all[i - 1]!.x) + Math.abs(d.y - all[i - 1]!.y) > 3);
  const at = same.findIndex((d) => Math.abs(d.x - leg.x) + Math.abs(d.y - leg.y) <= 3);
  if (same.length > 3 && at >= 0) return `door ${at + 1} of ${same.length} at the ${side}`;
  const place = same.length < 2 || at < 0 ? "" : same.length === 2 ? ["left ", "right "][at] : `${["1st", "2nd", "3rd"][at]} `;
  return `the ${place}door at the ${side}`;
}

const isDone = (w: World, ram: Uint8Array, d: Done): boolean =>
  typeof d === "number" ? flag(ram, d) : "item" in d ? held(ram, d.item) > 0 : seen(w, ram, d.room);

/** Which step is next: the first one not done after the last main one that is. */
export function nextStep(w: World, ram: Uint8Array): number {
  const did = STEPS.map((s) => s.done.some((d) => isDone(w, ram, d)));
  const last = did.findLastIndex((d, i) => d && !STEPS[i]!.spare);
  const next = did.findIndex((d, i) => i > last && !d);
  // Gear left out right before the last deed is still worth telling.
  const spare = last > 0 && STEPS[last - 1]!.spare && !did[last - 1] ? last - 1 : -1;
  return spare >= 0 && next === last + 1 ? spare : next < 0 ? STEPS.length - 1 : next;
}

/** A room gone through: from where one comes in to the door out of it. */
export interface Hop {
  room: number;
  from: [number, number];
  to: [number, number];
}
export interface WayView {
  /** In words; null while it is worked out. */
  way: string | null;
  /** All of a maze's doors, for its answer. */
  whole: string | null;
  path: Hop[];
}
export interface StoryView extends WayView {
  aim: string;
  how: string[];
  help: RoomHelp | null;
  /** Steps done and all there are. */
  done: number;
  total: number;
}
const MAZES = ["Greenmaze", "Mir's Tower", "King Nole's Labyrinth", "Lake Shrine"];

/** Before the first step there is nothing to find yet. */
const BEGINNING = {
  aim: "See how it all begins",
  how: ["The game leads Nigel to the island by itself. Press C when somebody has spoken."],
};
/** The next step without the way to it: cheap, for every look. */
export function storyNow(w: World, ram: Uint8Array, room: number): StoryView {
  const n = nextStep(w, ram);
  const { aim, how } = areaOf(room) === OPENING ? BEGINNING : STEPS[n]!;
  return { aim, how, way: null, whole: null, path: [], help: roomHelp(w, ram, room), done: n, total: STEPS.length };
}

/** The way to the next step, as a search done a little at a time (`run` in world.ts): `entry` is where Nigel came into the room. */
export function* storyWay(
  w: World,
  ram: Uint8Array,
  entry: { x: number; y: number },
): Generator<undefined, WayView & { key: string | null }, undefined> {
  const room = u16(ram, ROOM);
  if (areaOf(room) === OPENING) return { way: "No door to look for yet.", whole: null, path: [], key: null };
  const step = STEPS[nextStep(w, ram)]!;
  const left = step.each ? step.rooms.filter((_, i) => !flag(ram, step.each![i]!)) : step.rooms;
  const legs = yield* route(w, ram, room, entry.x, entry.y, left);
  // A locked door on the way, and no key: the nearest key of the place comes first.
  const locked = legs?.find((l) => l.locked);
  if (locked && !held(ram, KEY)) {
    const place = areaOf(w.base(locked.room));
    const keys: number[] = [];
    for (let r = 0; r < ROOMS; r++)
      if (areaOf(r) === place)
        for (const t of w.things(r)) if (t.chest >= 0 && w.inChest(t.chest) === KEY && !chestOpen(ram, t.chest)) keys.push(r);
    const first = keys.length ? yield* route(w, ram, room, entry.x, entry.y, keys) : null;
    if (first && !first.some((l) => l.locked))
      return { ...wayWords(w, room, first), key: "A locked door bars the way further on: this leads to the nearest chest with a key." };
  }
  return { ...wayWords(w, room, legs), key: null };
}
/** The way to the nearest of some rooms. */
export function* wayTo(
  w: World,
  ram: Uint8Array,
  entry: { x: number; y: number },
  rooms: number[],
): Generator<undefined, WayView, undefined> {
  const room = u16(ram, ROOM);
  return wayWords(w, room, yield* route(w, ram, room, entry.x, entry.y, rooms));
}

function wayWords(w: World, room: number, legs: Leg[] | null): WayView {
  if (!legs) return { way: "No door known to the map leads on from here.", whole: null, path: [] };
  if (!legs.length) return { way: "It is in this room.", whole: null, path: [] };
  const path = legs.map(
    (l, i): Hop => ({
      room: w.base(l.room),
      from: i ? [legs[i - 1]!.tx, legs[i - 1]!.ty] : [l.x, l.y],
      to: [l.x, l.y],
    }),
  );
  const first = legs[0]!;
  const place = areaOf(w.base(legs.at(-1)!.to));
  const far = legs.length === 1 ? "The next room" : `${legs.length} rooms on`;
  const where = place && place !== areaOf(w.base(room)) ? `${far}, ${place === "The island" ? "out on the island" : `in ${place}`}` : far;
  const also = first.locked
    ? " It is locked."
    : first.gate
      ? " A gate bars it until its work is done."
      : first.work
        ? " Walking alone does not reach it: look for a lift, a switch or a box."
        : "";
  const names = legs.map((l) => wayName(w, l));
  const next = legs.length > 1 ? ` Then ${names.slice(1, 4).join(", then ")}.` : "";
  const maze = legs.length > 4 && MAZES.includes(areaOf(w.base(room)) ?? "");
  return {
    way: `${where}: take ${names[0]}.${also}${next}${names.slice(0, 4).some((n) => n.startsWith("door ")) ? " Count doors from the left." : ""}`,
    whole: maze ? cap(`${names.slice(0, 14).join(", then ")}${names.length > 14 ? ", and on" : ""}.`) : null,
    path,
  };
}

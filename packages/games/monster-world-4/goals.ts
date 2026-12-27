// SPOILERS: this file lists Monster World IV's story goals, places, items, and hints.
//
// Plain-text story checklist evaluated against work RAM flags and per-game manual ticks/hints.
// Persistent event flags live at $FFCCCA..$FFCD29 (indexed from $FFCCAA by flag >> 3, bit flag & 7),
// area at $FFCBB2, carried items at $FFDE1A..$FFDE23, medicine at $FFDAA8, and Pepelogoo's stage
// at $FFDE2A ($FF before hatching). Goals with no permanent flag stay manual for the player to tick.

import { u16 } from "../shared/bytes.ts";
import {
  currentGoal,
  emptyGoalRecord,
  evaluateGoals,
  parseGoalRecord,
  type GoalCond,
  type GoalDef,
  type GoalRecord,
  type GoalView,
} from "../shared/goals.ts";

/** Base of the 1024-bit event flag table in work RAM; flags $100..$3FF ($FFCCCA..$FFCD29) persist in saves. */
export const FLAG_BASE = 0xccaa;
export const AREA_WORD = 0xcbb2;
export const MEDICINE_FLAG = 0xdaa8;
export const ITEMS_START = 0xde1a;
export const ITEMS_END = 0xde24;
export const PEPE_STAGE = 0xde2a;

export type MonsterWorld4Leaf =
  | { start: true }
  | { flag: number }
  | { area: number }
  | { item: number }
  | { medicine: true }
  | { pepeMin: number };

export type MonsterWorld4Cond = GoalCond<MonsterWorld4Leaf>;
export type MonsterWorld4GoalDef = GoalDef<MonsterWorld4Leaf>;

export function hasFlag(ram: Uint8Array, id: number): boolean {
  const byte = FLAG_BASE + (id >> 3);
  return byte >= 0 && byte < ram.length && ((ram[byte] >> (id & 7)) & 1) === 1;
}

export function hasCarriedItem(ram: Uint8Array, id: number): boolean {
  for (let i = ITEMS_START; i < ITEMS_END && i < ram.length; i++) {
    if (ram[i] === id) return true;
  }
  return false;
}

export function hasPepelogoo(ram: Uint8Array, minStage = 0): boolean {
  const stage = ram[PEPE_STAGE];
  return stage !== undefined && stage !== 0xff && stage >= minStage;
}

/** The flags the game sets for good at the end of each part of the story. */
const LEFT_TOWER = 0x3eb;
const [EARTH, MOON, SUN, WIND] = [0x10b, 0x10c, 0x10d, 0x10e];

const flag = (id: number): MonsterWorld4Cond => ({ flag: id });
const area = (id: number): MonsterWorld4Cond => ({ area: id });

type Step = Omit<MonsterWorld4GoalDef, "unlock" | "group" | "complete"> & { complete: MonsterWorld4Cond[] | null };
/** Steps that follow one another. `end` is the flag that closes their part: with it every one of them is behind the player. */
function part(group: MonsterWorld4GoalDef["group"], after: string | null, end: number | null, steps: Step[]): MonsterWorld4GoalDef[] {
  return steps.map((step, i) => {
    const before = i ? steps[i - 1]!.id : after;
    const complete = step.complete && { any: end === null ? step.complete : [...step.complete, flag(end)] };
    return { ...step, group, unlock: before === null ? { start: true } : { done: before }, complete };
  });
}
/** Five statues of one part of the pyramid. */
const statues = (first: number): MonsterWorld4Cond => ({ all: [0, 1, 2, 3, 4].map((i) => flag(first + i)) });

export const GOALS: readonly MonsterWorld4GoalDef[] = [
  ...part("start", null, LEFT_TOWER, [
    {
      id: "father",
      title: "Speak with Asha’s father",
      body: "Finish the opening talk on the clifftop above Estafan Village.",
      hint: "Walk right into Estafan Village once the conversation finishes.",
      complete: [flag(0x110), area(1)],
    },
    {
      id: "mother",
      title: "Get medicine from Asha’s mother",
      body: "Enter Asha’s house, climb down by the rope and speak with her mother.",
      hint: "Open the chest she offers to pack medicine for the road.",
      complete: [flag(0x111), { medicine: true }, flag(0x3ec), area(1)],
    },
    {
      id: "grandmother",
      title: "Visit Grandmother for Life Drops",
      body: "Take the door beside the rope to see Grandmother and open her chest.",
      hint: "Her chest holds five Life Drops. Ten of them make one more heart.",
      complete: [flag(0x113), flag(0x3ec), area(1)],
    },
    {
      id: "crystal",
      title: "Take the Courage Crystal",
      body: "Leave Grandmother’s room through the left door and open the chest.",
      hint: "Carry the crystal east along Estafan Road and Altar Road.",
      complete: [flag(0x112), { item: 0x1f }, flag(0x3ec), area(1)],
    },
  ]),
  ...part("main", "crystal", LEFT_TOWER, [
    {
      id: "raise_tower",
      title: "Raise the Tower of Silence",
      body: "Go right along Estafan Road and Altar Road to the Altar of Courage.",
      hint: "At the altar open the item screen with Start, go to the crystal and press C.",
      complete: [flag(0x3ec), area(13), area(1)],
    },
    {
      id: "tower_key_1",
      title: "Find the first key of the tower",
      body: "In the Lower Hall take the door at the top right. The key is in the chest there.",
      hint: "The door at the bottom right and the one above it lead into the same room: that is a way up.",
      complete: [flag(0x151), flag(0x14f)],
    },
    {
      id: "tower_lock_1",
      title: "Unlock the door in the Lower Hall",
      body: "The locked door is on the ground, the second from the left.",
      hint: "Stand in front of it, open the item screen with Start, go to the key and press C. Behind it is the way up.",
      complete: [flag(0x14f)],
    },
    {
      id: "tower_key_2",
      title: "Find the second key of the tower",
      body: "Climb to the Middle Hall. The key is behind the two doors in the middle on the left.",
      hint: "Both of those doors lead into the same room. Open the chest in it.",
      complete: [flag(0x152), flag(0x150)],
    },
    {
      id: "tower_lock_2",
      title: "Unlock the door in the Middle Hall",
      body: "The locked door is right of the middle, on the same level as the room with the key.",
      hint: "Use the key in front of it, as below. The way to the Upper Hall is behind it.",
      complete: [flag(0x150)],
    },
    {
      id: "tower_silence",
      title: "Clear the Tower of Silence",
      body: "In the Upper Hall take the door at the very top, beat the guardian and open the chest.",
      hint: "Save with the sage in the Upper Hall first. The Magic Lamp takes Asha to Rapadagna City.",
      complete: [area(1), { item: 0x1d }],
    },
  ]),
  ...part("main", "tower_silence", EARTH, [
    {
      id: "see_queen",
      title: "See the Queen",
      body: "Climb the Palace Steps and go up through the palace to the Queen’s Room.",
      hint: "Through the hall with the two stairs, up to the Map Gallery, then the door at its left end.",
      complete: [flag(0x132), flag(0x133), flag(0x134), flag(0x127), { pepeMin: 0 }],
    },
    {
      id: "palace_gifts",
      title: "Take the egg and the Earth Medallion",
      body: "Both are in the West Treasure Room of the palace.",
      hint: "From the Stair Hall go down to the Portrait Hall and left into the West Wing. Open every chest.",
      complete: [{ all: [flag(0x133), flag(0x134)] }, flag(0x127)],
    },
    {
      id: "hatch_pepe",
      title: "Hatch the Pepelogoo Egg",
      body: "Carry the egg to the spring in Central Square.",
      hint: "Use the egg from the item screen in front of the spring.",
      complete: [{ pepeMin: 0 }, flag(0x127)],
    },
    {
      id: "earth_gate",
      title: "Open the Earth Gate",
      body: "Go left from Central Square to the end. The gates are in the house with the dome.",
      hint: "Stand before the first gate and use the Earth Medallion from the item screen.",
      complete: [flag(0x127), area(8), area(15)],
    },
    {
      id: "volcano_road",
      title: "Reach Handera Volcano",
      body: "Climb the mountain road. A great rock blocks the volcano’s entrance.",
      hint: "The chest near the entrance holds a bomb. Use it from the item screen in front of the rock.",
      complete: [flag(0x13d), area(15)],
    },
    {
      id: "volcano_bar_1",
      title: "Volcano: blast the first barred door",
      body: "It is in Room 1, above the way in. The first cave has a chest with a bomb.",
      hint: "Stand in the doorway, open the item screen with Start, go to the bomb and press C.",
      complete: [flag(0x179), flag(0x17a), flag(0x17d), flag(0x17b), flag(0x178), flag(0x17c)],
    },
    {
      id: "volcano_bar_2",
      title: "Volcano: blast the second barred door",
      body: "It is in the room with the sage, near the top. Two chests there hold bombs.",
      hint: "Keep one bomb: the way goes on to another barred door.",
      complete: [flag(0x17a), flag(0x17d), flag(0x17b), flag(0x178), flag(0x17c)],
    },
    {
      id: "volcano_bar_3",
      title: "Volcano: blast the barred door in Room 13",
      body: "Room 13 is a tall shaft. The door is at its top, and a chest on the way up holds a bomb.",
      hint: "Behind it is Room 4, with another chest with a bomb and another barred door.",
      complete: [flag(0x17d), flag(0x17b), flag(0x178), flag(0x17c)],
    },
    {
      id: "volcano_bar_4",
      title: "Volcano: blast the barred door in Room 4",
      body: "It is at the top left of the room.",
      hint: "Have your hearts full: a strong foe waits behind it and the doors close.",
      complete: [flag(0x17b), flag(0x178), flag(0x17c)],
    },
    {
      id: "volcano_guard",
      title: "Volcano: win the fight in Room 33",
      body: "The doors stay shut until the foe is beaten.",
      hint: "Open the chest it leaves: the bomb in it is for the next barred door.",
      complete: [flag(0x178), flag(0x17c)],
    },
    {
      id: "volcano_bar_5",
      title: "Volcano: blast the barred door in Room 5",
      body: "It is at the top left of the next room.",
      hint: "The other door there leads back to the room with the sage.",
      complete: [flag(0x17c)],
    },
    {
      id: "earth_spirit",
      title: "Free the Earth Spirit",
      body: "Go on through the volcano to the Flame Wizard, beat him and open what he leaves.",
      hint: "The last sage is in Room 26. After the drop there is no way back up, and the volcano stays shut once the spirit is free.",
      complete: [flag(EARTH), { item: 0x2c }],
    },
  ]),
  ...part("main", "earth_spirit", MOON, [
    {
      id: "pepe_grows_1",
      title: "Let Pepelogoo grow",
      body: "A fruit now hangs on the big tree left of the Palace Steps. The Moon Gate does not open for a small Pepelogoo.",
      hint: "Stand at the trunk and press Up. The fruit falls and he eats it.",
      complete: [{ pepeMin: 1 }, flag(0x12b)],
    },
    {
      id: "moon_medal",
      title: "Take the Moon Medallion",
      body: "It is in a chest in the tall house on the Upper Terrace.",
      hint: "The doors in the West Market lead up to the terrace.",
      complete: [flag(0x118), { item: 0x2c }, flag(0x128)],
    },
    {
      id: "moon_gate",
      title: "Open the Moon Gate",
      body: "Use the Moon Medallion at the second gate in the hall of gates.",
      hint: "Look at the traders first: they have new things after each spirit.",
      complete: [flag(0x128), area(7), area(14)],
    },
    {
      id: "stream_bucket",
      title: "Stream Sanctuary: find the bucket",
      body: "It is in a chest in Room 5, near the water that falls from the ceiling.",
      hint: "Stand under the falling water and use the empty bucket: it fills. A full one puts out a fire.",
      complete: [flag(0x15a), { item: 0x22 }, { item: 0x23 }, flag(0x161)],
    },
    {
      id: "stream_fire_1",
      title: "Stream Sanctuary: put out the fire in Room 7",
      body: "Carry a full bucket to the fire that blocks the way and use it from the item screen.",
      hint: "The bucket is empty after that. Keep it: it can be filled again.",
      complete: [flag(0x161), flag(0x162), flag(0x163), flag(0x167)],
    },
    {
      id: "stream_fire_2",
      title: "Stream Sanctuary: put out the fires in Room 10",
      body: "Two fires stand at the right end of the room.",
      hint: "Each takes one bucket of water.",
      complete: [{ all: [flag(0x162), flag(0x163)] }, flag(0x167)],
    },
    {
      id: "stream_guard",
      title: "Stream Sanctuary: win the fight in Room 19",
      body: "Go on past the room with the sage. The way right opens when the foe is beaten.",
      hint: "Save with the sage in the room just before.",
      complete: [flag(0x167)],
    },
    {
      id: "stream_well",
      title: "Stream Sanctuary: throw the bucket into the well",
      body: "It is in the last room on the way left. Stand on the ground just right of its wall, open the item screen with Start, go to the bucket and press C.",
      hint: "From the step near the sign it does not work. You are asked three times if it was a finer bucket. Each time press Down for No, then C: after a Yes it starts again.",
      complete: [flag(0x168)],
    },
    {
      id: "water_spirit",
      title: "Free the Moon Spirit",
      body: "Jump onto the well’s wall and on to the left: Asha drops in. Beat the Water Wizard and open what he leaves.",
      hint: "Have your hearts full before you jump. The sanctuary stays shut once the spirit is free.",
      complete: [flag(MOON), { item: 0x2d }],
    },
  ]),
  ...part("main", "water_spirit", SUN, [
    {
      id: "pepe_grows_2",
      title: "Let Pepelogoo grow again",
      body: "There is a new fruit on the big tree left of the Palace Steps.",
      hint: "Press Up at the trunk. The Sun Gate opens only once he has eaten it.",
      complete: [{ pepeMin: 2 }, flag(0x12c)],
    },
    {
      id: "sun_medal",
      title: "Take the Sun Medallion",
      body: "It is in a chest at the right end of the Upper Terrace.",
      hint: "It was not there before the Moon Spirit was free.",
      complete: [flag(0x11a), { item: 0x2d }, flag(0x129)],
    },
    {
      id: "sun_gate",
      title: "Open the Sun Gate",
      body: "Use the Sun Medallion at the third gate in the hall of gates.",
      hint: "Go left through the desert to the Ice Pyramid.",
      complete: [flag(0x129), area(10), area(17)],
    },
    {
      id: "pyramid_1_statues",
      title: "First pyramid door: find five statues",
      body: "They are in chests in Rooms 8, 17, 23 and 24. Room 8 has two.",
      hint: "On the Map, Show chests and doors tells which way leads to each.",
      complete: [statues(0x3fa), flag(0x3f9), flag(0x194), flag(0x195)],
    },
    {
      id: "pyramid_1_place",
      title: "First pyramid door: set the statues in place",
      body: "The five niches in the wall of Room 26 take them.",
      hint: "Stand in the middle below them and use the statues from the item screen, one after another. The door there opens.",
      complete: [flag(0x3f9), flag(0x194), flag(0x195)],
    },
    {
      id: "pyramid_1",
      title: "First pyramid door: pass the trial",
      body: "Go through the door in Room 26.",
      hint: "The Chest Spirit in Room 71 gives one gift of your choice and saves the game. The way out leads back to the desert.",
      complete: [flag(0x194), flag(0x195)],
    },
    {
      id: "pyramid_2_statues",
      title: "Second pyramid door: find five statues",
      body: "They are in chests in Rooms 31, 34, 37, 38 and 44.",
      hint: "Room 32 is the middle of this part: it has six ways out.",
      complete: [statues(0x3f4), flag(0x3f3), flag(0x195)],
    },
    {
      id: "pyramid_2_place",
      title: "Second pyramid door: set the statues in place",
      body: "The niches in the wall of Room 42 take them.",
      hint: "The door there leads to a room with a sage.",
      complete: [flag(0x3f3), flag(0x195)],
    },
    {
      id: "pyramid_2",
      title: "Second pyramid door: pass the trial",
      body: "Go on past the sage to the bottom of Room 45.",
      hint: "The way out leads back to the desert, where the third door opens.",
      complete: [flag(0x195)],
    },
    {
      id: "pyramid_3_statues",
      title: "Third pyramid door: find five statues",
      body: "They are in chests in Rooms 64, 66, 67, 68 and 69.",
      hint: "The long corridors run round and round. Rooms 66 to 69 join them, two doors each.",
      complete: [statues(0x3ee), flag(0x3ed)],
    },
    {
      id: "pyramid_3_place",
      title: "Third pyramid door: set the statues in place",
      body: "The niches in the wall of Room 62 take them.",
      hint: "Save in Room 69 before you go through the door there: the Ice Wizard is behind it.",
      complete: [flag(0x3ed)],
    },
    {
      id: "ice_spirit",
      title: "Free the Sun Spirit",
      body: "Beat the Ice Wizard and open what he leaves.",
      hint: "The pyramid stays shut once the spirit is free.",
      complete: [flag(SUN), { item: 0x2e }],
    },
  ]),
  ...part("main", "ice_spirit", WIND, [
    {
      id: "queen_fight",
      title: "See the Queen about the Wind Medallion",
      body: "Go up to the Queen’s Room. It comes to a fight.",
      hint: "Have your hearts full before you go in. Pepelogoo is not at Asha’s side after it.",
      complete: [flag(0x3ea), flag(0x12a)],
    },
    {
      id: "wind_medal",
      title: "Take the Wind Medallion",
      body: "It is in a chest in Central Square, where Asha wakes up.",
      hint: "The sage there saves your game.",
      complete: [flag(0x120), { item: 0x2e }, flag(0x12a)],
    },
    {
      id: "wind_gate",
      title: "Open the Wind Gate",
      body: "Use the Wind Medallion at the fourth gate in the hall of gates.",
      hint: "Look at the traders first: this is the time for the best gear they have.",
      complete: [flag(0x12a), area(6), area(16)],
    },
    {
      id: "magic_carpet",
      title: "Find the Magic Carpet",
      body: "It is in a chest on the road behind the Wind Gate.",
      hint: "At the right end of the road use it from the item screen: it flies to Sky Castle.",
      complete: [flag(0x13b), { item: 0x2f }, area(16)],
    },
    {
      id: "wind_spirit",
      title: "Free the Wind Spirit",
      body: "Go left on the upper way behind the second sage, down the shaft in Room 28 and beat the Cloud Wizard.",
      hint: "Right of that sage, on the lower way, a fight in Room 7 opens a room with four chests. The castle stays shut once the spirit is free.",
      complete: [flag(WIND), flag(0x3e8)],
    },
  ]),
  ...part("main", "wind_spirit", null, [
    {
      id: "queen_again",
      title: "Go back to the Queen",
      body: "Go up to the Map Gallery and on to the Queen’s Room. It comes to a second fight.",
      hint: "Buy what you still need in the city first.",
      complete: [flag(0x3e9), area(12)],
    },
    {
      id: "enter_fort",
      title: "Enter the Underground Fort",
      body: "The floor of the palace is broken open. Drop down into the fort.",
      hint: "There are holes in the Entrance and on the way down from the Queen’s Room. Both lead to the same place.",
      complete: [area(12)],
    },
    {
      id: "final_boss",
      title: "Defeat the final boss",
      body: "The fort is one long way with no side turns. Follow it down to the Last Hall and win the fight.",
      hint: "Tick this step by hand once the ending begins.",
      complete: null,
    },
  ]),
];

/** Where a step is done, for the Map: area, room, and the place in it. A door's or chest's foot, as the cartridge has it. */
export const GOAL_PLACES: Record<string, [number, number, number, number]> = {
  mother: [0, 1, 608, 272],
  grandmother: [0, 8, 528, 272],
  crystal: [0, 1, 48, 336],
  tower_key_1: [13, 1, 896, 160],
  tower_lock_1: [13, 1, 320, 480],
  tower_key_2: [13, 16, 544, 240],
  tower_lock_2: [13, 2, 688, 320],
  tower_silence: [13, 3, 704, 112],
  palace_gifts: [4, 4, 112, 208],
  earth_gate: [1, 6, 176, 144],
  volcano_road: [8, 3, 112, 576],
  volcano_bar_1: [15, 1, 400, 192],
  volcano_bar_2: [15, 2, 336, 160],
  volcano_bar_3: [15, 13, 64, 160],
  volcano_bar_4: [15, 4, 112, 128],
  volcano_bar_5: [15, 5, 112, 128],
  pepe_grows_1: [1, 7, 96, 144],
  moon_medal: [1, 2, 416, 288],
  moon_gate: [1, 6, 240, 144],
  stream_bucket: [14, 5, 160, 288],
  stream_fire_1: [14, 7, 192, 336],
  stream_fire_2: [14, 10, 848, 224],
  stream_well: [14, 28, 128, 144],
  water_spirit: [14, 28, 64, 128],
  pepe_grows_2: [1, 7, 96, 144],
  sun_medal: [1, 2, 848, 288],
  sun_gate: [1, 6, 304, 144],
  pyramid_1_place: [17, 26, 240, 160],
  pyramid_2_place: [17, 42, 240, 160],
  pyramid_3_place: [17, 62, 240, 160],
  wind_medal: [1, 9, 368, 224],
  wind_gate: [1, 6, 368, 144],
  magic_carpet: [6, 3, 624, 160],
};

export type GoalAction = { type: "tick"; id: string } | { type: "untick"; id: string } | { type: "hint"; id: string };

export interface GoalsView {
  goals: GoalView[];
  current: GoalView | null;
  done: number;
  total: number;
}

export function testLeaf(ram: Uint8Array, leaf: MonsterWorld4Leaf): boolean {
  if ("start" in leaf) return true;
  if ("flag" in leaf) return hasFlag(ram, leaf.flag);
  if ("area" in leaf) return u16(ram, AREA_WORD) === leaf.area;
  if ("item" in leaf) return hasCarriedItem(ram, leaf.item);
  if ("medicine" in leaf) return ram[MEDICINE_FLAG] !== 0;
  return hasPepelogoo(ram, leaf.pepeMin);
}

export function evaluateMonsterWorld4Goals(ram: Uint8Array, record: GoalRecord = emptyGoalRecord()): GoalsView {
  const goals = evaluateGoals(GOALS, (leaf) => testLeaf(ram, leaf), record);
  const done = goals.filter((g) => g.state === "done").length;
  return {
    goals,
    current: currentGoal(goals),
    done,
    total: GOALS.length,
  };
}

export function parseGoalAction(raw: unknown): GoalAction | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { type?: unknown; id?: unknown };
  if (typeof r.id !== "string" || !GOALS.some((g) => g.id === r.id)) return null;
  if (r.type === "tick" || r.type === "untick" || r.type === "hint") {
    return { type: r.type, id: r.id };
  }
  return null;
}

export class GoalTracker {
  private rec: GoalRecord;

  constructor(kept?: unknown) {
    this.rec = parseGoalRecord(kept);
  }

  record(): GoalRecord {
    return { done: [...this.rec.done], undone: [...this.rec.undone], hints: [...this.rec.hints] };
  }

  apply(action: GoalAction): boolean {
    if (action.type === "tick") {
      const had = this.rec.done.includes(action.id);
      const hadU = this.rec.undone.includes(action.id);
      if (had && !hadU) return false;
      if (!had) this.rec.done.push(action.id);
      this.rec.undone = this.rec.undone.filter((x) => x !== action.id);
      return true;
    }
    if (action.type === "untick") {
      const def = GOALS.find((g) => g.id === action.id);
      const hadD = this.rec.done.includes(action.id);
      const hadU = this.rec.undone.includes(action.id);
      this.rec.done = this.rec.done.filter((x) => x !== action.id);
      if (def?.complete !== null && !hadU) {
        this.rec.undone.push(action.id);
        return true;
      }
      return hadD;
    }
    if (this.rec.hints.includes(action.id)) {
      this.rec.hints = this.rec.hints.filter((x) => x !== action.id);
    } else {
      this.rec.hints.push(action.id);
    }
    return true;
  }

  view(ram: Uint8Array): GoalsView {
    return evaluateMonsterWorld4Goals(ram, this.rec);
  }
}

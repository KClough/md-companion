// The way through the story, in our own words, and what is easily missed on it. Holds spoilers.
//
// Which step is done is read from the game's own progress flags (the public disassembly's flag map
// names them); the way itself, where each hidden member and thing is, comes from public walkthroughs
// told in our own words, and what lies where from the cartridge (guide.ts `finds`). Pure.

export const FLAG_BYTES = 128;

/** Whether progress flag n is set in the 128 bytes, written in hexadecimal. */
export const flagIn = (flags: string, n: number): boolean =>
  (Number.parseInt(flags.slice((n >> 3) * 2, (n >> 3) * 2 + 2) || "0", 16) & (0x80 >> (n & 7))) !== 0;

const WON = 500;
export const won = (flags: string, battle: number): boolean => flagIn(flags, WON + battle);

export interface Step {
  /** The flag that says it is done; a battle's is its own. */
  done: number;
  battle?: number;
  way: string[];
}
const to = (done: number, ...way: string[]): Step => ({ done, way });
const fight = (battle: number, ...way: string[]): Step => ({ done: WON + battle, battle, way });

/** Every step, in order. The one to take now is the one after the last that is done. */
export const STEPS: readonly Step[] = [
  to(
    600,
    "Go to school. Speak to Sarah, then to Sir Astral downstairs, and sit down beside Chester.",
    "When Astral is called to the castle, agree to go after him.",
  ),
  to(608, "Go up to the king's bedroom in the castle, then follow Astral and agree to go to the tower with him."),
  fight(1, "The Ancient Tower lies outside the town. Walk in with Astral."),
  to(610, "Go back to the king's bedroom with Astral, then hear what the king asks of you."),
  fight(2, "Buy what you need, then leave Granseal by the west gate for Hawel's house."),
  fight(3, "Go north-east to Yeel and speak to Kazin. Leave the town on the north side."),
  to(650, "Hawel's house is to the north-west. Go in."),
  fight(4, "Step out of Hawel's house with Kazin."),
  to(662, "In the cell, stand beside Jaha. When Slade has opened the doors, walk to the stairs: a way down opens."),
  fight(5, "Follow the tunnel under Galam Castle, then climb to the way out."),
  fight(6, "Shop in Galam, then go home to Granseal."),
  fight(7, "Follow Astral and Lemon into the Ancient Tower."),
  to(700, "The town breaks up. Go through the broken back wall of the school, down to the pier, and speak to the captain on the ship."),
  to(703, "Below deck, pick up the plank and carry it up to the deck."),
  fight(8, "Look for the worker who has not come back from the cliff in the north."),
  to(702, "A year has gone by. Go to the king in New Granseal Castle and hear Peter out."),
  fight(9, "Take the road from New Granseal to Ribble."),
  to(709, "In Ribble, go to the elder's house in the north: Peter clears you there."),
  fight(10, "Take the road east from Ribble."),
  fight(11, "Go into the dark cave in the mountains."),
  fight(12, "Leave the cave in the west for Polca. The way to Bedoe climbs Mount Volcano, north-west of Polca."),
  to(722, "In Bedoe, speak to the king, then to Volcanon."),
  fight(13, "Go back down to Polca."),
  to(718, "Speak to the mayor of Polca until the raft is yours. Take Oddler along when he runs after you."),
  fight(14, "Sail south, then east where the river forks, and land by the north-east bend."),
  to(729, "In the cave on the right lives Petro's grandfather. Speak to him until he comes along."),
  fight(15, "Sail west to the shrine by the river fork. The old man opens it."),
  to(731, "Take the Wooden Panel from upstairs in the shrine. Sail to Ribble, stand at the tree and use it."),
  fight(16, "Take the Achilles Sword from the chest under Ribble and keep it with Bowie. Then sail south, past the shrine."),
  to(725, "In Hassan, speak to Rohde upstairs in the southern house with the Achilles Sword on you."),
  fight(17, "Go west from Hassan."),
  fight(18, "Go into the shrine in the west. Bowie must wear the Achilles Sword: nothing else hurts Taros."),
  to(65, "Rohde finds the Caravan here. It carries spare members and things for you."),
  fight(19, "Take the Caravan west along the river to the Elven Village, in the light green wood. Leave it on the west side."),
  fight(20, "Go on to the pond."),
  fight(21, "Leave the pond and come back: Elric opens a passage. Go through it."),
  to(777, "Go to Creed's Mansion. On the desk you are small: speak to the king of the Desktop Kingdom."),
  fight(22, "Fight the king's chess army."),
  to(779, "Take the Cotton Balloon. Speak to the guard at the south-east edge and use it."),
  fight(23, "Go into the crack in the north-east wall and down to Willard."),
  to(787, "Follow Creed down to the Evil Spirit, take the fairy along, and choose one of the four who wait upstairs."),
  to(761, "Bring the fairy to the sick dwarf in the mine by the river. The dwarves give you the Cannon."),
  to(804, "Go home to New Granseal and see Astral. The dwarf by the weapon shop has the Dynamite."),
  fight(24, "Leave New Granseal for the north."),
  to(750, "At the cave in the north-east Rohde shoots the way open."),
  fight(25, "Go through the cave in the north."),
  fight(26, "Leave the cave in the east, stop in Ketto, then take the path north to the beach."),
  fight(27, "See the king of Pacalon, then go on to the north."),
  fight(28, "Go east to the bridge."),
  fight(29, "Rest in Tristan, then go to Mitula's Shrine."),
  fight(30, "Heal in Tristan if you need it, then go into the shrine."),
  to(811, "Go back to Pacalon Castle and speak to Frayja, who wants to go to Moun."),
  fight(31, "Leave Pacalon for the south."),
  fight(32, "Go on towards Moun."),
  to(831, "Go to Moun, in the north-west. Frayja opens the gate."),
  fight(33, "Fight your way through Moun."),
  fight(34, "Leave Moun in the west and walk along the great bird, from its tail."),
  to(999, "Go in at the bird's head and use the Sky Orb at the front. You then leave Parmecia: look at what is hidden first."),
  fight(35, "The Dojo is south-west of the ship. Go south through the grass to the beach, then west."),
  to(911, "In Roft, go to Petro's house in the north-west."),
  fight(36, "Leave Roft for the south."),
  fight(37, "Go on towards Galam."),
  fight(38, "Heal and shop in Galam Castle, then go south."),
  to(940, "Go west into Yeel. Find the piano and play it: a way down opens in the church."),
  fight(39, "Leave Yeel for the south."),
  to(902, "Go east into the cave. The jewels open the shrine: pull out the Force Sword."),
  to(930, "Go round the great hole where Granseal stood, to the devil's head of stone, and use the Force Sword."),
  fight(40, "Take the lower ways through the labyrinth, not the slides, north to the door."),
  fight(41, "Heal and save with Creed at the foot of the tower, then climb."),
  fight(42, "Heal with Creed once more, then go up to King Galam."),
  fight(43, "Zeon himself. Heal and save first: Egress takes you out if you need it."),
];

/** The step to take now, or null when the last is done. */
export function stepNow(flags: string): Step | null {
  let last = -1;
  STEPS.forEach((s, i) => {
    if (flagIn(flags, s.done)) last = i;
  });
  return STEPS[last + 1] ?? null;
}

const OVER_THE_SEA = 700;
const BACK_HOME = 999;

export interface Recruit {
  id: number;
  /** From this flag on, and up to that one. */
  from: number;
  until?: number;
  where(flags: string): string;
}
const CREED = (flags: string) =>
  flagIn(flags, 787)
    ? "Waits at Creed's Mansion: go back there before you fly off in the bird."
    : "At Creed's Mansion: one comes now, the others when you return.";

/** Those who join only when looked for. */
export const RECRUITS: readonly Recruit[] = [
  {
    id: 6,
    from: WON + 5,
    until: WON + 7,
    where: () => "In the house left of the docks in Granseal. Speak there before you follow Astral to the tower.",
  },
  { id: 8, from: 709, where: () => "Near the entrance of Ribble." },
  {
    id: 20,
    from: 721,
    where: (f) =>
      flagIn(f, 724)
        ? flagIn(f, WON + 30)
          ? "Walk out of Tristan: the chick you caught comes along."
          : "You caught the chick in Bedoe. It joins in Tristan, after Mitula's Shrine."
        : "In Bedoe, speak to the bird's mother, then stand in the gap between the bushes below the entrance and catch the chick.",
  },
  { id: 12, from: WON + 18, where: () => "In Hassan, right of the gate." },
  ...[14, 15, 16, 17].map((id): Recruit => ({ id, from: 784, until: BACK_HOME, where: CREED })),
  { id: 21, from: WON + 30, where: () => "In Mitula's Shrine: look at the statue in the room on the west side." },
  { id: 24, from: WON + 33, where: () => "In the rooms under Moun, on the right." },
  {
    id: 29,
    from: WON + 33,
    where: (f) =>
      flagIn(f, 835)
        ? "Bring the Arm of Golem to the old passage south of Roft, step on the grate and look at the golem."
        : "Needs the Arm of Golem: ask the girl in Moun, then look in the north-west of the town.",
  },
  { id: 25, from: BACK_HOME, where: () => "At the Dojo: take the path through the trees to the waterfall." },
  { id: 26, from: 911, where: () => "Joins as you leave Petro's house in Roft." },
  { id: 27, from: 940, where: () => "In Yeel, down the stairs that open in the church." },
  { id: 28, from: 940, where: () => "In the hole in Yeel. Speak, then walk to the way out." },
];

/** Who can be found now, and who is lost. */
export function recruitsNow(flags: string): { id: number; where: string; lost: boolean }[] {
  return RECRUITS.filter((r) => flagIn(flags, r.from) && !flagIn(flags, r.id)).flatMap((r) => {
    const lost = r.until !== undefined && flagIn(flags, r.until);
    // One who is lost is no use to know about for the rest of the game.
    return lost ? [] : [{ id: r.id, where: r.where(flags), lost }];
  });
}

/** Where a thing worth a detour lies, by the flag its taking sets: from when it can be reached, and up to when. */
export interface Hint {
  flag: number;
  from: number;
  until?: number;
  where: string;
}
export const HINTS: readonly Hint[] = [
  // What a second class takes.
  { flag: 143, from: 702, where: "New Granseal, the headquarters: search the eagle shield." },
  { flag: 146, from: WON + 11, where: "The dark cave east of Ribble: the chest on the right." },
  { flag: 158, from: 65, where: "Elven Village, the nearest house: the right bookshelf upstairs." },
  { flag: 221, from: 65, where: "Elven Village: the north-west corner, round behind the houses." },
  { flag: 175, from: WON + 26, where: "Pacalon Castle, the throne room: down the carpet's right edge, search the wall." },
  { flag: 186, from: BACK_HOME, where: "The Dojo: the path left of the entrance, the lone tree near the top." },
  // Mithril.
  { flag: 132, from: 608, until: OVER_THE_SEA, where: "Behind the Ancient Tower, by the path between the trees on its right." },
  { flag: 213, from: WON + 2, until: OVER_THE_SEA, where: "South of Granseal: the mountain just left of the cave." },
  { flag: 206, from: 662, until: OVER_THE_SEA, where: "The tunnel out of Galam's jail: the north wall." },
  { flag: 217, from: WON + 7, until: OVER_THE_SEA, where: "The new hole right of the castle steps, before you go to the ship." },
  { flag: 145, from: 709, where: "Ribble: search the sandbox." },
  { flag: 188, from: WON + 11, where: "East of the dark cave: over the east bridge, the notch in the mountains." },
  { flag: 201, from: WON + 16, where: "Hassan: outside the fence on the west side." },
  { flag: 154, from: WON + 16, where: "Hassan: the upper right barrel on the pier." },
  { flag: 202, from: 65, where: "Elven Village: the south-east corner." },
  { flag: 163, from: 751, where: "The passage Elric opens: the south side." },
  { flag: 214, from: WON + 21, where: "The mountains north-east of Creed's Mansion." },
  { flag: 176, from: WON + 26, where: "Under Pacalon Castle: the hidden way in is outside." },
  { flag: 169, from: WON + 27, where: "North of Pacalon: the tip of the mountain." },
  { flag: 204, from: WON + 30, where: "Mitula's Shrine: the chest in the east." },
  { flag: 189, from: BACK_HOME, where: "The Dojo: the chest on the far side of the grounds." },
  // The fire that opens the way to the blacksmith.
  { flag: 156, from: 65, where: "The dwarves' mine by the river: search the fire. It opens the way to the blacksmith later on." },
];
const PARMECIA = new Set([143, 146, 158, 221, 175, 145, 188, 201, 154, 202, 163, 214, 176, 169, 204, 156]);

/** The hints in reach now and not taken yet. */
export const hintsNow = (flags: string): Hint[] =>
  HINTS.filter((h) => flagIn(flags, h.from) && !(h.until !== undefined && flagIn(flags, h.until)) && !flagIn(flags, h.flag)).map((h) =>
    PARMECIA.has(h.flag) && flagIn(flags, BACK_HOME)
      ? { ...h, where: `${h.where} Parmecia is reached by the old passage south of Roft.` }
      : h,
  );

/** Where the blacksmith is, once he can be reached. */
export const SMITH_FROM = BACK_HOME;
export const SMITH_WHERE =
  "North-west of Galam, where the river is narrow by the light green wood: use the Dry Stone. The village is behind it.";

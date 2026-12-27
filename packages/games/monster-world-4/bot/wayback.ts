// Spoilers for the opening of Monster World IV.
//
// Button lists for the first steps of the route, for tests: each entry is a pad value (the
// machine's button bits) and the number of frames it is held. They were made by holding a direction until
// Asha reached a place read from work RAM, jumping when a step stopped her, and tapping C through a talk
// until she could move again; the lists are what was pressed, and nothing here reads or writes memory.

export type Press = readonly [buttons: number, frames: number];

const UP = 1,
  DOWN = 2,
  LEFT = 4,
  RIGHT = 8,
  C = 32;

/** C presses that end the mother's lines: the three checked copies differ in nothing else on this stretch. */
export const MOTHER_TAPS: Readonly<Record<string, number>> = {
  "Official English (Genesis Mini)": 38,
  Japan: 22,
  "Fan English 1.02": 46,
};

/**
 * Steps 2 to 4 and the start of 5, from the village's first screen: into the house, down beside the rope, the
 * mother and her medicine chest, the door beside the rope into the grandmother's room (Asha arrives at x 432),
 * then the left door out to the crystal room and straight back in (x 326 both times).
 */
export function houseOutAndBack(taps: number): Press[] {
  const talk: Press[] = [];
  for (let i = 0; i < taps; i++) talk.push([C, 5], [0, i === taps - 1 ? 100 : 40]);
  const chest: Press[] = [];
  for (let i = 0; i < 8; i++) chest.push([C, 5], [0, 60]);
  return [
    // The house door.
    [RIGHT, 172],
    [0, 12],
    [UP, 8],
    [0, 165],
    // Down the shaft and along to the mother.
    [RIGHT, 30],
    [0, 40],
    [RIGHT, 69],
    [0, 14],
    [UP, 8],
    [0, 40],
    ...talk,
    // Her chest.
    [RIGHT, 15],
    [0, 14],
    [UP, 6],
    [0, 120],
    ...chest,
    // The door beside the rope.
    [LEFT, 89],
    [0, 14],
    [UP, 1],
    [0, 129],
    // Out by the left door, and back.
    [LEFT, 53],
    [0, 12],
    [DOWN, 1],
    [0, 152],
    [UP, 1],
    [0, 148],
  ];
}

/**
 * From the grandmother's room with the medicine and her five drops (Genesis Mini English): out and back through
 * her left door with a wrong turn inside, out by her right door to the hall, up the rope, out of the house,
 * through the village and the five rooms of the road to the first screen of Altar Road. Steps 5 to 7.
 */
// biome-ignore format: a list of presses, many to a line
export const GRANDMOTHER_TO_ALTAR_ROAD: readonly Press[] = [
  [4, 101], [0, 12], [2, 2], [0, 152], [4, 40], [0, 64], [8, 40], [0, 64], [1, 2], [0, 152], [8, 54], [0, 12],
  [2, 2], [0, 152], [4, 16], [0, 10], [33, 14], [1, 300], [36, 8], [4, 6], [0, 50], [2, 1], [0, 162], [8, 844],
  [0, 111], [8, 244], [0, 100], [8, 153], [40, 18], [8, 32], [40, 18], [8, 228], [40, 18], [8, 91], [0, 108],
  [8, 393], [40, 18], [8, 36], [40, 18], [8, 75], [0, 103], [8, 105], [40, 18], [8, 32], [40, 18], [8, 20], [40, 18],
  [8, 95], [0, 103], [8, 234], [40, 18], [8, 5], [40, 18], [8, 5], [40, 18], [8, 5], [40, 18], [8, 5], [40, 18],
  [8, 65], [40, 18], [8, 5], [40, 18], [8, 5], [40, 18], [8, 5], [40, 18], [8, 5], [40, 18], [8, 5], [40, 18],
  [8, 5], [40, 18], [8, 5], [40, 18], [8, 5], [40, 18], [8, 5], [40, 18], [8, 80], [40, 18], [8, 5], [40, 18],
  [8, 5], [40, 18], [8, 5], [40, 18], [8, 5], [40, 18], [8, 22], [40, 18], [8, 36], [40, 18], [8, 75], [0, 121],
];

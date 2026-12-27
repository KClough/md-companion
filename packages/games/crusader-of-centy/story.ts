// Spoilers: the whole story, step by step. Each step ends on a flag of the game's own, read from its scripts.
// The way through is in our own words, after RPGClassics' walkthrough
// (shrines.rpgclassics.com/genesis/centy/walkthrough.shtml) and what the cartridge's scripts ask for.
import { flag, joined } from "./places.ts";

export interface Step {
  title: string;
  text: string;
  /** Where: the area and the pixel in it. */
  area: number;
  x: number;
  y: number;
  /** The one way out that leads there, for a hero still in the land before it. */
  via?: { area: number; x: number; y: number };
}
/** Done once this flag is set, or once this animal has joined. */
type Done = { flag: number } | { animal: number };
type Row = [done: Done, area: number, x: number, y: number, title: string, text: string, via?: Step["via"]];
const f = (n: number): Done => ({ flag: n });
const with_ = (animal: number): Done => ({ animal });

const STORY: Row[] = [
  [f(16), 38, 256, 72, "See the king", "The castle is north of the fountain. Watch the ceremony, then walk up to the king and talk."],
  [
    f(19),
    51,
    160,
    96,
    "Learn to throw your sword",
    "Go north to Rafflesia School. The house inside the gate teaches it for 20 malins. The beginners' course has more than that in its grass and boxes.",
  ],
  [
    f(20),
    20,
    344,
    1240,
    "The house in Dahlia Valley",
    "Dahlia Valley is west of town. Climb the vines, go left between the rocks and throw your sword straight ahead. In the house, throw it at the wolf.",
  ],
  [
    f(24),
    58,
    160,
    120,
    "The fortune teller",
    "Take the west road out of Soleil Town to the plaza. The first house there is the fortune teller's.",
  ],
  [f(29), 1, 1864, 416, "Find Mac", "You understand animals now. Your dog Mac is outside your own house, at the east end of town."],
  [
    f(35),
    20,
    648,
    288,
    "Learn to jump",
    "Climb to the top of Dahlia Valley and talk to the hare until he gives in. Mac speaks up for you.",
  ],
  [
    f(41),
    55,
    160,
    128,
    "Learn to lift",
    "Go through Anemone Beach to the village of Water Lily. Jump three times in front of the elephant's hut, on the left, to open it.",
    { area: 20, x: 664, y: 0 },
  ],
  [
    f(44),
    57,
    160,
    112,
    "Beat the octopus",
    "Lift the big rock north of the village and cross the windy cape. Throw your sword at the octopus until he gives up. Chilly joins you.",
  ],
  [
    f(49),
    66,
    64,
    104,
    "Through Hot Daisy and Burn Daisy",
    "Hot Daisy is far to the north. Chilly's ice stops fire dragons and geysers. At the end the Shuffler hides among copies: hit the one that flashes.",
    { area: 34, x: 4072, y: 264 },
  ],
  [
    with_(10),
    27,
    480,
    112,
    "Race the cheetah",
    "Go through Iris to the village of Medium Lily. The race track is at its top right and costs 20 malins. Give Flash 50 first and he runs slowly.",
  ],
  [
    f(68),
    29,
    128,
    416,
    "Play with the slimes",
    "South of Medium Lily, run with Flash and jump the gap into the wood. The slimes play on its west side. Go and join them.",
  ],
  [
    f(75),
    77,
    160,
    120,
    "Tell the slime mother",
    "You look like a slime now. Talk to the mother in the hut you ran into and tell her the truth.",
  ],
  [f(80), 63, 144, 112, "Ask Klin", "Klin lives in the big house in the middle of the wood. Tell him the mother found out."],
  [f(81), 77, 160, 120, "Back to the slime mother", "Klin's magic was not enough. Tell the mother."],
  [
    f(96),
    62,
    144,
    368,
    "The witch's puzzle",
    "Step on the middle of the star in the south east of the wood ten times: the gate opens. In the witch's second room, never leave the caterpillar alone with the flower or the bird.",
  ],
  [with_(16), 62, 216, 320, "Take Pieces along", "The caterpillar in the witch's house wants to come with you."],
  [
    f(94),
    71,
    256,
    704,
    "Cross the desert to Babel",
    "Camellia Desert is south of Iris. Its way out to the tower is far in the south. In the tower take the lift on the right. At the top, stay right under the rope and strike when its heart shows.",
    { area: 41, x: 344, y: 1000 },
  ],
  [
    with_(11),
    41,
    1008,
    528,
    "Ask Dippy to come",
    "Go back to the animals at the pool in the south of the desert. Talk to Dippy and start to leave.",
  ],
  [
    with_(8),
    69,
    464,
    352,
    "Free the lion",
    "Dippy carries you over the sea. Freesia is the island in the south east. With Cecil, bounce your sword off the wall onto the lion's switch.",
  ],
  [
    f(105),
    107,
    248,
    72,
    "The giant seed",
    "Go through Castle Freesia. Inferno's fire melts what is frozen. Open the chest in the last room. Then fight Georama: Chilly while it is red, Inferno while it is blue.",
  ],
  [
    f(111),
    88,
    168,
    32,
    "Through Root Temple",
    "The west door of the penguins' hall in Castle Freesia leads under the sea. Come up for air in time. Guard your mother's image from Leviathan and knock his shots back.",
  ],
  [f(116), 71, 256, 1792, "Plant the seed", "Climb the Tower of Babel on foot, floor by floor. Plant the seed in the mound on the roof."],
  [
    f(125),
    39,
    512,
    520,
    "Through the Place of Peace",
    "Climb the vine and go on to the end. In the ring of paths hit the switch in each corner and beat Maldra, throwing past her shield. Then go through the door at the top.",
  ],
  [f(115), 71, 256, 704, "Pieces wakes up", "Your friend waits at the foot of the Tower of Babel. Talk to the man there, then talk again."],
  [
    f(161),
    73,
    168,
    128,
    "Hear grandma's story",
    "It snows in Iris. In the lower house of Iris village, talk to Chai, hear her grandmother out, then ask Chai about the magic shoes.",
  ],
  [
    f(164),
    32,
    400,
    224,
    "The flower's secret",
    "Go up to the great hole above Iris village. The flower beside it sells what it knows for 50 malins.",
  ],
  [
    with_(17),
    99,
    472,
    360,
    "Get Rio out of the pool",
    "Stand at the top edge of the great hole: it carries you into the past. In Medium Lily throw a plank into the water, jump on it and talk to the armadillo.",
  ],
  [
    f(174),
    98,
    384,
    168,
    "The Magic Shoes",
    "In the Iris village of the past, throw Rio into the water and jump on him to reach the chest.",
  ],
  [
    f(185),
    47,
    552,
    704,
    "The awakening powder",
    "Camellia Desert is now as it was long ago. Go to the palace north of the old town. Some walls upstairs cast no shadow: walk through them. Rio reaches switches and gaps.",
  ],
  [f(188), 16, 160, 40, "Wake Moa", "The door left of the chest leads to the Chameleon. Keep away from its tongue. Then use the powder."],
  [f(207), 103, 792, 704, "Out of prison", "Slash the wall of your cell. In the old town outside, talk to the man who plants."],
  [
    with_(12),
    116,
    1792,
    320,
    "Help the bird",
    "The way on is Burn Daisy, from its east entrance. The bird that lay dead is alive here. His name is Dodo.",
  ],
  [
    f(215),
    117,
    64,
    104,
    "The Puppet Master",
    "Hook the puppet in the hall with Dodo. Beat it, then throw your sword at its master while he gathers the pieces.",
  ],
  [
    f(231),
    110,
    512,
    408,
    "The monkey's village",
    "In Water Lily, promise the old monkey your help. Ask everyone, in the huts too, then go back to him.",
  ],
  [
    f(239),
    109,
    440,
    1512,
    "Fight Baron",
    "On Anemone Beach, jump into the middle of the ring of starfish where nobody leaves footprints. Baron comes up from the sand.",
  ],
  [f(260), 114, 160, 144, "See the monkey", "He lies in his hut in Water Lily. Talk to everyone there until he has spoken his last."],
  [
    f(269),
    20,
    520,
    1992,
    "Into Dahlia Valley",
    "Near the south entrance there is a way down into the valley itself. Dippy crosses what burns. At the end, strike the heart with Chilly and Inferno together.",
  ],
  [f(274), 135, 144, 376, "Save the king", "Monsters broke out in Soleil Castle. Go up the stairs to the king's room."],
  [f(288), 133, 184, 312, "Follow the monsters", "They fled into the church. Talk to all four, leave, and come back in."],
  [f(292), 134, 256, 72, "Back to the king", "The king is on his throne again. Talk to him."],
  [f(293), 119, 1008, 656, "The sign at the fountain", "Read the sign where the fountain is being built. It takes you home."],
  [
    f(306),
    121,
    1064,
    480,
    "Black Night",
    "A new place stands north of Soleil Town. Push the block to lead the water and use every animal you have. Show the Mother of Monsters her horn.",
  ],
];
/** The five doors before the last one, by the flag each guardian leaves. */
const SENSES: Row[] = [
  [f(358), 121, 1064, 136, "Smell", ""],
  [f(360), 121, 968, 200, "Hearing", ""],
  [f(362), 121, 1160, 200, "Taste", ""],
  [f(359), 121, 1000, 328, "Sight", ""],
  [f(361), 121, 1128, 328, "Touch", ""],
];
const LAST: Row = [f(63), 121, 1064, 216, "The middle door", "Open its eye with Dodo, then throw your sword into it."];

/** Worth doing beside the story: shown from one step's flag until its own. The medals come one at a time. */
const MEDALS: [from: Done, ...Row][] = [
  [f(16), f(22), 4, 584, 168, "Bronze medal", "At the end of the beginners' course, past the blocks."],
  [with_(11), f(139), 22, 440, 368, "Silver medal", "The middle course, left at the school. Never give it to Billy."],
  [f(115), f(140), 23, 1832, 200, "Gold medal", "The expert course, right at the school. Bring Flash and Monarchy."],
];
const WONG: [from: Done, ...Row] = [
  f(125),
  with_(14),
  137,
  160,
  104,
  "Wong",
  "See the house for sale, then your mother, then the house again with Mac.",
];

const done = (ram: Uint8Array, d: Done): boolean => ("flag" in d ? flag(ram, d.flag) : joined(ram, d.animal));
const step = ([, area, x, y, title, text, via]: Row): Step => ({ title, text, area, x, y, via });

export interface Story {
  now: Step | null;
  /** The doors still shut, once they are all that is left. */
  doors: Step[];
  beside: Step[];
  /** How far the story is, in steps. */
  at: number;
  of: number;
}
/** What comes next. A step the player went past without it (a race not run) does not hold the page up. */
export function story(ram: Uint8Array): Story {
  let at = 0;
  STORY.forEach((row, i) => {
    if (done(ram, row[0])) at = i + 1;
  });
  const beside: Step[] = [];
  if (!flag(ram, 63)) {
    const open = ([from, ...row]: [from: Done, ...Row]): boolean => done(ram, from) && !done(ram, row[0]);
    for (const [, ...row] of [MEDALS.find(open), WONG].filter((side) => side !== undefined && open(side)) as [Done, ...Row][])
      beside.push(step(row));
    if ([22, 139, 140].every((n) => flag(ram, n)) && !flag(ram, 143))
      beside.unshift({ title: "Holy Sword", text: "You have all three medals. Bring them to the king.", area: 38, x: 256, y: 72 });
  }
  const of = STORY.length + 2;
  if (at < STORY.length) return { now: step(STORY[at]), doors: [], beside, at, of };
  const doors = SENSES.filter((row) => !done(ram, row[0])).map(step);
  if (doors.length)
    return {
      now: {
        ...doors[0],
        title: "The five doors",
        text: `Beat the guardian behind each door. Left: ${doors.map((d) => d.title).join(", ")}.`,
      },
      doors,
      beside,
      at,
      of,
    };
  if (!flag(ram, 63)) return { now: step(LAST), doors: [], beside, at: at + 1, of };
  return { now: null, doors: [], beside, at: of, of };
}

// This file tells the whole story of Sword of Vermilion: where it goes next and what to bring, from the
// first house to the last throne. Spoilers all through. Pure: work RAM in, a goal out.
//
// The order and the places follow the game's own "it happened" bytes ($C720 on, a byte each, $FF once
// done), the towns it remembers ($C508) and the rings held ($C818), named after the public disassembly
// (RAMPKORV/sword-of-vermilion-disassembly) and read again in the cartridge: which conversation or
// victory sets each one, and where the caves' people stand ($20780). Doors, guides and hiding places
// also from Mike's RPG Center (mikesrpgcenter.com/vermilion). All of it in our own words.

import { RINGS_HELD, TOWNS_SEEN } from "./atlas.ts";
import { u16 } from "../shared/bytes.ts";

export interface Goal {
  /** What the game has asked for, or the next town. */
  aim: string;
  /** Where to look, who to ask, what to bring: shown when asked for. */
  how: string[];
  /** The place on the land it leads to. */
  at: { x: number; y: number; name: string } | null;
}
export interface StoryView extends Goal {
  /** Steps done, of all. */
  done: number;
  steps: number;
  rings: string[];
  /** Worth a detour now. */
  extras: Goal[];
}

type Ram = Uint8Array;
interface Step {
  done(ram: Ram): boolean;
  /** No way round it: the rings, and what follows on them. Any other step passed over is taken as done once a later one of these is. */
  must?: true;
  aim: string;
  how: string[];
  at?: [x: number, y: number, name: string];
}

const flag = (at: number) => (ram: Ram) => ram[at] !== 0;
const been = (town: number) => (ram: Ram) => ram[TOWNS_SEEN + town] !== 0;
const holds = (ram: Ram, item: number) =>
  Array.from({ length: Math.min(8, u16(ram, 0xc442)) }, (_, i) => ram[0xc445 + i * 2]).includes(item);

const PLACE = {
  wyclif: [8, 108, "Wyclif"],
  peak: [7, 125, "Peak Cave"],
  parma: [23, 69, "Parma"],
  troy: [53, 76, "Cave of Troy"],
  watling: [104, 83, "Watling"],
  verlin: [100, 58, "Verlin's Cave"],
  deepdale: [68, 119, "Deepdale"],
  bremen: [34, 98, "Bremen's Cave"],
  stow: [186, 116, "Stow"],
  sanguios: [157, 109, "Sanguios Cave"],
  asti: [202, 89, "Asti's Cave"],
  keltwick: [228, 68, "Keltwick"],
  blazon: [193, 71, "Blazon's Cave"],
  north: [221, 60, "Cave to Malaga"],
  malaga: [196, 37, "Malaga"],
  harmony: [253, 49, "Harmony Cave"],
  barrow: [233, 4, "Barrow"],
  burgandy: [193, 30, "Cave of Burgandy"],
  tadcaster: [154, 21, "Tadcaster"],
  darmon: [129, 2, "Darmon's Cave"],
  helwig: [102, 14, "Helwig"],
  methuen: [66, 30, "Methuen's Cave"],
  swaffham: [23, 6, "Swaffham"],
  ivory: [45, 29, "Ivory Cave"],
  ruby: [2, 23, "Ruby Cave"],
  sapphire: [1, 13, "Sapphire Cave"],
  excalabria: [90, 36, "Excalabria"],
  secret: [17, 55, "Secret Cave"],
  hastings: [149, 35, "Hastings"],
  whisby: [189, 33, "Whisby Cave"],
  cartahena: [168, 87, "Cartahena"],
  thule: [190, 94, "Thule Cave"],
} as const satisfies Record<string, readonly [number, number, string]>;
const at = (place: keyof typeof PLACE): [number, number, string] => [...PLACE[place]];

const STEPS: Step[] = [
  {
    done: flag(0xc720),
    aim: "Go to your father in Wyclif",
    how: ["Blade lies upstairs in the northwest house. Face him by the bed and choose Talk."],
    at: at("wyclif"),
  },
  {
    done: flag(0xc818),
    must: true,
    aim: "Find the ring hidden in Peak Cave",
    how: [
      "Buy a sword in Wyclif and wear it. The man outside the church has a map of the road south.",
      "Bring candles. Left at the first fork is a chest with the cave's map: Open, then Take.",
      "The old man with the ring stands in the northwest, behind a door you open from the south.",
    ],
    at: at("peak"),
  },
  {
    done: been(1),
    aim: "Go north to Parma",
    how: ["The man behind the equipment shop in Wyclif gives the map of the way."],
    at: at("parma"),
  },
  { done: flag(0xc722), aim: "Ask the king of Parma for his ring", how: ["He sits in the castle."], at: at("parma") },
  {
    done: flag(0xc726),
    aim: "Bring the king the Treasure of Troy",
    how: [
      "Two people in Parma give maps: one of the west, where the foes are weaker, and one of the east.",
      "The Cave of Troy lies east. The treasure is on floor 2, in the northeast corner.",
      "Bring a Lantern and a free place in your bag.",
    ],
    at: at("troy"),
  },
  {
    done: flag(0xc724),
    aim: "Take the Treasure of Troy to the king",
    how: [
      "Rest and save in the church first: once he has it, his guards keep you in the castle.",
      "He asks you to settle in Parma, and goes on asking until you say Yes.",
    ],
    at: at("parma"),
  },
  {
    done: flag(0xc723),
    aim: "The guards bar the way: face the king again",
    how: ["Talk to him twice. He turns into the Blue Dragon: 1,000 HP."],
    at: at("parma"),
  },
  {
    done: flag(0xc725),
    must: true,
    aim: "Find the true king of Parma",
    how: ["He is held in the dungeon under the castle. Say No when he asks you to stay, and he gives the Ring of Sky."],
    at: at("parma"),
  },
  {
    done: been(2),
    aim: "Go east to Watling",
    how: ["The man in the house by Parma's gate gives the map. The way passes the Cave of Troy."],
    at: at("watling"),
  },
  {
    done: flag(0xc73e),
    aim: "Learn why Watling has no young people",
    how: ["The man in the northeast house tells it and gives the map to Verlin's Cave."],
    at: at("watling"),
  },
  {
    done: flag(0xc729),
    aim: "Destroy the thief of youth in Verlin's Cave",
    how: ["The cave lies north of Watling. He waits on floor 2, in the northeast: the Grey Cyclops, 1,500 HP."],
    at: at("verlin"),
  },
  {
    done: been(3),
    aim: "Go southwest to Deepdale",
    how: ["The villager outside Watling's church now gives the map."],
    at: at("deepdale"),
  },
  {
    done: flag(0xc72b),
    aim: "Ask for the king of Deepdale",
    how: ["He is not in his castle. The men there say so, and that he likes to go about in disguise."],
    at: at("deepdale"),
  },
  {
    done: flag(0xc72c),
    aim: "Find what the king of Deepdale likes best",
    how: [
      "Truffles. The man beside the throne room gives the map to Bremen's Cave, in the northwest.",
      "They grow on floor 2, in the north half. Keep a place free in your bag.",
    ],
    at: at("bremen"),
  },
  {
    done: flag(0xc72d),
    must: true,
    aim: "Bring the truffles to the king of Deepdale",
    how: ["He is the man in the house by the town's entrance. He gives the Ring of Wind."],
    at: at("deepdale"),
  },
  {
    done: been(4),
    aim: "Go far east to Stow",
    how: ["The villager outside Deepdale's church gives the map. Sanguios Cave lies on the way: Stow first."],
    at: at("stow"),
  },
  {
    done: (r) => r[0xc72e] !== 0 || r[0xc766] !== 0,
    aim: "Look into the cave on the way to Stow",
    how: [
      "In Stow nobody has time. Go west to Sanguios Cave: a girl on floor 2, in the northwest corner, sells a book for 1,000 kims.",
      "You must buy it to go on, and you will not keep it. Have a place free among your eight books.",
    ],
    at: at("sanguios"),
  },
  {
    done: flag(0xc72f),
    aim: "See the king of Stow",
    how: ["He takes the book and all your rings and calls you a thief. The rings come back later."],
    at: at("stow"),
  },
  {
    done: flag(0xc730),
    aim: "Prove your innocence: find who sold you the book",
    how: ["The girl is still in Sanguios Cave. Do not believe her. She turns into the Blue Demon: two heads of 2,800 HP."],
    at: at("sanguios"),
  },
  {
    done: flag(0xc77f),
    aim: "Go back to the king of Stow",
    how: ["The town was attacked while you were away. The tavern keeper then has the map to Asti's Cave."],
    at: at("stow"),
  },
  {
    done: flag(0xc731),
    must: true,
    aim: "Win back your rings in Asti's Cave",
    how: [
      "The cave lies north of Stow. The demon waits in the middle of floor 2: two heads of 3,500 HP. The Ring of Fire is yours with it.",
    ],
    at: at("asti"),
  },
  {
    done: (r) => been(5)(r) || r[0xc732] !== 0,
    aim: "Stow needs a doctor: Basil in Keltwick",
    how: ["Tell the king of Stow that the rings are safe, and he gives the map. Keltwick lies northeast."],
    at: at("keltwick"),
  },
  {
    done: flag(0xc732),
    aim: "Bring Doctor Basil to Stow",
    how: ["He sleeps upstairs at Keltwick's inn. Buy the Alarm Clock in the item shop, use it beside him, then Talk."],
    at: at("keltwick"),
  },
  {
    done: flag(0xc733),
    aim: "Go back to the king of Stow",
    how: ["He gives the Book of Sanguia, if a place is free among your eight books."],
    at: at("stow"),
  },
  {
    done: flag(0xc7a7),
    aim: "Bearwulf of Keltwick wants to see you",
    how: ["Talk to his son Anselm at home in Keltwick."],
    at: at("keltwick"),
  },
  {
    done: flag(0xc734),
    aim: "Find Bearwulf in Blazon's Cave",
    how: [
      "The man behind Keltwick's inn gives the map: the cave lies west. Bearwulf is on floor 1, in the east.",
      "The Poison Shield lies on floor 2, in the southwest corner: while you wear it no enemy can poison you.",
    ],
    at: at("blazon"),
  },
  {
    done: flag(0xc7ab),
    aim: "Get the key to the cave that leads to Malaga",
    how: ["Bearwulf's house in Keltwick: he gives the Dungeon Key, if your bag has a place. A man outside has the map north."],
    at: at("keltwick"),
  },
  {
    done: been(6),
    aim: "Go through the north cave to Malaga",
    how: ["Use the Dungeon Key at the gate in the cave, and leave by the other side."],
    at: at("north"),
  },
  {
    done: flag(0xc7a8),
    aim: "See the princess of Malaga",
    how: [
      "She waits in the castle and gives the map to Harmony Cave. Talk to the ministers Thar and Luther too: Bruno shows himself only then.",
      "Buy nothing in Malaga's item shop yet: the keeper takes your swords and all your kims.",
    ],
    at: at("malaga"),
  },
  {
    done: flag(0xc7ed),
    aim: "Find Bruno in Harmony Cave",
    how: ["The cave lies east of Malaga. Bruno stands on floor 1, in the west."],
    at: at("harmony"),
  },
  {
    done: flag(0xc75b),
    aim: "Bring Bruno the crown",
    how: ["It lies in the east of floor 1. The way there goes down to floor 2 and up again."],
    at: at("harmony"),
  },
  {
    done: flag(0xc73b),
    must: true,
    aim: "Take the crown to Bruno",
    how: ["He gives the Ring of Water and makes you king of Malaga."],
    at: at("harmony"),
  },
  {
    done: been(7),
    aim: "Go northeast to Barrow",
    how: ["Return to Malaga's castle. The man in its southeast gives the map."],
    at: at("barrow"),
  },
  {
    done: been(8),
    aim: "Go west to Tadcaster",
    how: ["Someone in Barrow's northwest corner gives the map."],
    at: at("tadcaster"),
  },
  {
    done: flag(0xc742),
    aim: "See the king of Tadcaster",
    how: ["Someone came before you, in your name."],
    at: at("tadcaster"),
  },
  {
    done: flag(0xc741),
    aim: "Show Tadcaster who the true prince is",
    how: ["The imposter's men are in town, eating the tavern bare. Talk to them and beat all five."],
    at: at("tadcaster"),
  },
  {
    done: flag(0xc73d),
    aim: "Face the imposter in Darmon's Cave",
    how: [
      "The man beside the fortune teller's gives the map: northwest of Tadcaster.",
      "Go through the near cave, out on its far side and into the next. He stands at the south wall: the Necromancer, 2,500 HP.",
    ],
    at: at("darmon"),
  },
  {
    done: been(9),
    aim: "Go west to Helwig",
    how: ["The old man beside Tadcaster's weapon shop gives the map."],
    at: at("helwig"),
  },
  {
    done: flag(0xc7a9),
    aim: "Learn where the men of Helwig are",
    how: ["The woman behind the inn tells it and gives the map to Methuen's Cave."],
    at: at("helwig"),
  },
  {
    done: flag(0xc744),
    aim: "Free the men in Methuen's Cave",
    how: ["The cave lies southwest. Go down to floor 2 and up its southeast stairs: they are held in the southeast of floor 1."],
    at: at("methuen"),
  },
  {
    done: been(10),
    aim: "Go west to Swaffham",
    how: ["The young woman behind Helwig's church gives the map."],
    at: at("swaffham"),
  },
  {
    done: flag(0xc74a),
    aim: "Ask the king of Swaffham for the Ring of Earth",
    how: ["He wants a crystal for it and lends the key: keep a place free in your bag."],
    at: at("swaffham"),
  },
  {
    done: flag(0xc74b),
    aim: "Fetch the White Crystal from Ivory Cave",
    how: ["Southeast of Swaffham. Use the White Key at the gate. The Dark Demon stands in the west: 6,500 HP. Then take the crystal."],
    at: at("ivory"),
  },
  {
    done: flag(0xc74c),
    aim: "Take the White Crystal to the king of Swaffham",
    how: ["He keeps the ring, asks for the Red Crystal and gives the Red Key."],
    at: at("swaffham"),
  },
  {
    done: flag(0xc74d),
    aim: "Fetch the Red Crystal from Ruby Cave",
    how: ["Southwest of Swaffham. Use the Red Key at the gate. The Blood Demon stands in the southeast of floor 2: 7,000 HP."],
    at: at("ruby"),
  },
  {
    done: flag(0xc74e),
    aim: "Take the Red Crystal to the king of Swaffham",
    how: ["He asks for the Blue Crystal and gives the Blue Key."],
    at: at("swaffham"),
  },
  {
    done: flag(0xc74f),
    aim: "Fetch the Blue Crystal from Sapphire Cave",
    how: [
      "West of Swaffham. Use the Blue Key at the gate. The Gray Demon stands in the southwest of floor 2: 7,000 HP.",
      "The Critical Sword lies on floor 5, in the northwest corner.",
    ],
    at: at("sapphire"),
  },
  {
    done: flag(0xc749),
    must: true,
    aim: "Take the Blue Crystal to the king of Swaffham",
    how: ["He gives a ring at last."],
    at: at("swaffham"),
  },
  {
    done: flag(0xc748),
    must: true,
    aim: "Look for the ruined town, Excalabria",
    how: [
      "South of Swaffham, then east, through three caves. An old man on the way has the map.",
      "Knute waits in the northwest of the ruins. He sees that the king's ring is false.",
    ],
    at: at("excalabria"),
  },
  {
    done: flag(0xc76b),
    must: true,
    aim: "Return to Swaffham for the true ring",
    how: ["Aries takes you there at once. The town is in ruins; the last man left tells who has the ring."],
    at: at("swaffham"),
  },
  {
    done: been(12),
    aim: "Go on past Excalabria to Hastings",
    how: ["Tell Knute first. Then go east and keep to the trees on the left: an old man gives the map."],
    at: at("hastings"),
  },
  {
    done: flag(0xc745),
    aim: "Find a way into Cartahena",
    how: [
      "Talk to the people of Hastings: they know who sells a pass.",
      "Do not eat in the northwest house: the dinner is poisoned, and no church cures it.",
    ],
    at: at("hastings"),
  },
  {
    done: (r) => r[0xc754] !== 0 || r[0xc765] !== 0,
    must: true,
    aim: "Buy the pass to Cartahena",
    how: [
      "Uncle Tibor lives in the forest beside Barrow. Walk east through the trees from the southeast post of the church's fence.",
      "It costs 50,000 kims and takes a place in your bag. Aries takes you to Barrow.",
    ],
    at: at("barrow"),
  },
  {
    done: been(13),
    aim: "Go south from Hastings to Cartahena",
    how: ["The guard lets you in with the pass."],
    at: at("cartahena"),
  },
  {
    done: flag(0xc773),
    must: true,
    aim: "Face whoever sits on Cartahena's throne",
    how: ["Save first: it is the Gold Dragon, 5,000 HP, and its hit is 390 before your armour."],
    at: at("cartahena"),
  },
  {
    done: flag(0xc784),
    must: true,
    aim: "Follow Tsarkon",
    how: ["He fled east to Thule Cave. The man in the house in Cartahena's southeast corner gives the key, if your bag has a place."],
    at: at("cartahena"),
  },
  {
    done: (r) => [5, 6, 7].every((ring) => r[RINGS_HELD + ring] !== 0),
    must: true,
    aim: "Win the last three rings in Thule Cave",
    how: [],
    at: at("thule"),
  },
  {
    done: (r) => r[0xc758] !== 0 || r[0xc778] !== 0,
    must: true,
    aim: "Reach Tsarkon in Thule Cave",
    how: [
      "From the northwest of floor 3 use the Bronze Key, on floor 2 the Silver Key, on floor 1 the Gold Key. Keep all three.",
      "He fights twice: 5,000 HP, then his true form. Bring everything that heals.",
    ],
    at: at("thule"),
  },
  {
    done: flag(0xc77e),
    must: true,
    aim: "Use the rings at the throne",
    how: ["Return to Cartahena's castle. Stand before the throne and use the Sixteen Rings."],
    at: at("cartahena"),
  },
];

/** The three guardians of Thule Cave, for those not yet done. */
function thule(ram: Ram): string[] {
  const left: [boolean, string][] = [
    [ram[RINGS_HELD + 7] === 0, "Southwest: Luther, the Red Cyclops, 9,999 HP. His Gold Key opens the gate to the Ring of Power."],
    [ram[RINGS_HELD + 6] === 0, "Southeast: Thar, the Red Demon, two heads of 7,500 HP. His Silver Key: the Ring of Sun."],
    [ram[RINGS_HELD + 5] === 0, "North: the poisoner, the Red Dragon, 5,000 HP. Her Bronze Key: the Ring of Earth."],
  ];
  return [
    "East of Cartahena. Use the Thule Key at the first gate. All three wait on floor 1, up the stairs from floor 2.",
    ...left.flatMap(([on, words]) => (on ? [words] : [])),
  ];
}

interface Extra extends Omit<Step, "done" | "must"> {
  on(ram: Ram): boolean;
}
const EXTRAS: Extra[] = [
  {
    on: (r) => r[0xc7a7] !== 0 && r[0xc769] === 0 && r[0xc734] !== 0,
    aim: "The Poison Shield",
    how: ["Blazon's Cave, floor 2, southwest corner. While you wear it no enemy can poison you."],
    at: at("blazon"),
  },
  {
    on: (r) => been(7)(r) && r[0xc73f] === 0,
    aim: "Treasure in the Cave of Burgandy",
    how: [
      "Southwest of Barrow. On floor 3 lie 8,000 kims, the Graphite Sword and more. The man in Barrow who tells of it wants half afterwards.",
    ],
    at: at("burgandy"),
  },
  {
    on: (r) => r[0xc744] !== 0 && r[0xc786] === 0,
    aim: "The Secret Key",
    how: [
      "Behind Helwig's magic shop, once the men are home. It opens the Secret Cave, where only the cursed Death Sword lies: a shop pays 40,000 for it.",
    ],
    at: at("helwig"),
  },
  {
    on: (r) => r[0xc744] !== 0 && r[0xc736] === 0,
    aim: "The Dragon Shield: two lonely people",
    how: ["The old woman in Helwig's northeast corner gives a sketch of herself. An old man behind Keltwick's church would like it."],
    at: at("helwig"),
  },
  {
    on: (r) => r[0xc736] !== 0 && r[0xc746] === 0,
    aim: "The Dragon Shield: show the old woman's sketch",
    how: ["Take it to the old man behind Keltwick's church. Aries takes you there."],
    at: at("keltwick"),
  },
  {
    on: (r) => r[0xc79a] !== 0 && r[0xc78b] === 0,
    aim: "The Crimson Armor",
    how: ["The old man's gift: under the lone tree in the mountains northeast of Keltwick. It gives 5 HP back with each step on the road."],
    at: [253, 55, "The lone tree"],
  },
  {
    on: (r) => r[0xc746] !== 0 && r[0xc764] === 0,
    aim: "The Dragon Shield: show the old man's sketch",
    how: ["Take it to the old woman in Helwig's northeast corner. Have a place free among your eight pieces."],
    at: at("helwig"),
  },
  {
    on: (r) => been(12)(r) && r[0xc755] === 0 && r[0xc757] === 0,
    aim: "The Sword of Vermilion: a thief must have your sword",
    how: [
      "Buy anything in Malaga's item shop. The keeper takes every sword and every kim you have and leaves an Iron Sword.",
      "Spend your kims before: on the pass to Cartahena, armour or books. Sell the swords you do not wear.",
    ],
    at: at("malaga"),
  },
  {
    on: (r) => r[0xc755] !== 0 && r[0xc756] === 0 && r[0xc757] === 0,
    aim: "The Sword of Vermilion: why he took it",
    how: ["Your father's servants wait in the church of Hastings. Talk to them all."],
    at: at("hastings"),
  },
  {
    on: (r) => r[0xc756] !== 0 && r[0xc757] === 0,
    aim: "Fetch the Sword of Vermilion",
    how: ["Go back to Malaga's item shop. Have a place free among your eight pieces."],
    at: at("malaga"),
  },
  {
    on: (r) => r[0xc7c2] !== 0 && r[0xc7c3] === 0,
    aim: "Titania's Mirror",
    how: ["Buried left of the dead tree in Excalabria. Stand there and choose Seek. It shows the land around you, as often as you like."],
    at: at("excalabria"),
  },
];

const goal = (s: Omit<Step, "done" | "must">, how = s.how): Goal => ({
  aim: s.aim,
  how,
  at: s.at ? { x: s.at[0], y: s.at[1], name: s.at[2] } : null,
});
const RINGS = ["Wisdom", "Sky", "Wind", "Fire", "Water", "Earth", "Sun", "Power"];

/** Where the story stands: the first step not done. A cure for the poisoned dinner goes before all. */
export function storyView(ram: Ram): StoryView {
  const last = STEPS.findLastIndex((s) => s.must && s.done(ram));
  const open = STEPS.findIndex((s, i) => !s.done(ram) && (s.must || i > last));
  const done = open < 0 ? STEPS.length : open;
  const step = STEPS[done];
  // The rings of Thule follow the key, and the way to Tsarkon the rings.
  const next = !step
    ? goal({ aim: "The story is told", how: ["The land is at peace."] })
    : step.how.length
      ? goal(step)
      : goal(step, thule(ram));
  const sick = u16(ram, 0xc642) !== 0 && ram[0xc76c] !== 0;
  const cure = holds(ram, 0x0c)
    ? goal({ aim: "Use the Digot Plant", how: ["Item, Use: it cures what no church can."] })
    : goal({
        aim: "You are poisoned: find the Digot Plant",
        how: ["It grows in Whisby Cave, east of Hastings, on the first floor in the east. Keep a place free in your bag."],
        at: at("whisby"),
      });
  return {
    ...(sick ? cure : next),
    done,
    steps: STEPS.length,
    rings: RINGS.filter((_, i) => ram[RINGS_HELD + i] !== 0),
    extras: EXTRAS.filter((e) => e.on(ram)).map((e) => goal(e)),
  };
}

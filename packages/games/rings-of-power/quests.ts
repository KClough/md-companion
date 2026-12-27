// Spoilers for the whole of Rings of Power: every errand of the quest in our own words, and the flags
// the game itself keeps for each. Pure; reads work RAM only.
//
// The game keeps its story in 184 bits from $FFC326 (bit n of byte n/8, low bit first). Bits 0 to 160
// are the things of the world, one line of six bytes each at $D601E: a person present, a thing
// lying, hidden or carried (1 until it is taken), a door or chest (1 once open). From 161 on they are
// what has been said and done. Held things are one bit each: rings with the party's record, keys at
// $FFC33E, items at $FFC340, papers at $FFC345; trade goods are counted a byte each from $FFC34A.
// Table layouts after https://github.com/Dayset/RoPSegaMD16 (docs/logic.md, docs/npc-by-location.md),
// each errand then read from the cartridge's own tables and talk. The places are those of the anchor
// table at $D1D00; the game writes a place 117,113 as 11'7" 11'3".

import { u16 } from "../shared/bytes.ts";

export type Spot = readonly [x: number, y: number];

const STORY = 0xc326;
const HELD: Record<number, number> = { 12: 0xc33e, 13: 0xc340, 17: 0xc345 };
const GOODS = 0xc34a;
const bit = (ram: Uint8Array, at: number, n: number) => ((ram[at + (n >> 3)] >> (n & 7)) & 1) === 1;

/** What an errand may ask of the game. */
export interface Story {
  /** Story bit `n` is set. */
  on(n: number): boolean;
  /** Story bit `n` is clear: the thing has been taken, the person has left or joined. */
  off(n: number): boolean;
  /** Held now: a key (12), an item (13), a paper (17) or a trade good (14). */
  has(kind: number, n: number): boolean;
  ring(n: number): boolean;
  /** The place in the party, 1 to 5, is taken: Slash, Feather, Mortimer, Obliky, Alexi. */
  joined(n: number): boolean;
  /** How far the academy's opening is. */
  school: number;
  warn: boolean;
}

export function story(ram: Uint8Array): Story {
  const owner = 0x2b4 + u16(ram, 0x2b2) * 0x34;
  const rings = owner + 0x34 <= 0xe82 && (u16(ram, owner) & 15) === 1 ? ram[owner + 46] | ((ram[owner + 47] & 7) << 8) : 0;
  return {
    on: (n) => bit(ram, STORY, n),
    off: (n) => !bit(ram, STORY, n),
    has: (kind, n) => (kind === 14 ? ram[GOODS + n] > 0 : bit(ram, HELD[kind], n)),
    ring: (n) => ((rings >> n) & 1) === 1,
    joined: (n) => u16(ram, 0xe82 + 2 * n) !== 0,
    school: ram[0xc33a] & 15,
    warn: (ram[0x316] & 4) !== 0,
  };
}

export interface Step {
  /** Whom to ask, what to do or bring. */
  do: string;
  at: Spot;
  done(s: Story): boolean;
  /** Can be done before the steps above it, so its being done says nothing of them. */
  loose?: true;
}
export interface Quest {
  id: string;
  title: string;
  /** What is sought, told without the way. */
  aim: string;
  /** Finished whatever its steps say. */
  end(s: Story): boolean;
  steps: Step[];
}

const step = (at: Spot, text: string, done: (s: Story) => boolean): Step => ({ do: text, at, done });
const loose = (at: Spot, text: string, done: (s: Story) => boolean): Step => ({ do: text, at, done, loose: true });
const ACADEMY: Spot = [116, 113],
  FLEMM: Spot = [154, 171],
  HAZE: Spot = [36, 139],
  XYLOTYL: Spot = [105, 83],
  HACK: Spot = [170, 108],
  GREAT: Spot = [52, 84],
  DOGGON: Spot = [131, 156],
  BUS: Spot = [243, 25],
  LODGE: Spot = [107, 123],
  LIBRARY: Spot = [254, 54],
  TOMB: Spot = [308, 123],
  STARS: Spot = [204, 46],
  RICHI: Spot = [219, 41],
  GLASS: Spot = [174, 202],
  SUNMOON: Spot = [263, 154],
  FEN: Spot = [81, 167],
  SPARTA: Spot = [115, 215],
  POWER: Spot = [280, 182],
  BANDITS: Spot = [307, 181],
  FOUNT: Spot = [12, 184];

/** In the order that lets each lean on those before it. */
export const QUESTS: Quest[] = [
  {
    id: "school",
    title: "First steps",
    aim: "Learn from Thalmus at the academy in Mind.",
    end: (s) => s.on(164),
    steps: [
      step(ACADEMY, "Find Thalmus at the back of the academy.", (s) => s.school !== 1),
      step([120, 107], "Visit Ak Thul in the temple by the square.", (s) => s.school !== 3),
      step(ACADEMY, "Take the tome back to Thalmus.", (s) => s.school === 11 || s.on(163)),
      step(ACADEMY, "Take the key beside the bed in Thalmus's room.", (s) => s.off(9)),
      step(ACADEMY, "Open the chest in Thalmus's room for the map.", (s) => s.off(12) || s.has(13, 6)),
      step(ACADEMY, "Pick up Warn near the map chest.", (s) => s.off(10) || s.warn),
      step([118, 119], "Ask the hermit Algoro in the hills south of Mind about your quest. He attacks: beat him and take the Eye.", (s) =>
        s.off(8),
      ),
      step(ACADEMY, "Show the Eye to Thalmus. Save first: his meeting sends you far away.", (s) => s.on(164)),
    ],
  },
  {
    id: "slash",
    title: "Find Slash",
    aim: "A knight for your party. Hack, master of the knights in Division, was Thalmus's friend.",
    end: (s) => s.joined(1) || s.off(13),
    steps: [
      step(HACK, "Talk to Hack in the Guild of Pieces in Division.", (s) => s.on(165)),
      step([172, 114], "Climb down the ladder before Division's temple. Beat the black priest Scourge and take his key.", (s) => s.off(15)),
      step(HACK, "Show that key to the guard of the guild's treasury and take the knights' symbol from the chest.", (s) => s.off(18)),
      step(HACK, "Show the symbol to Hack. Slash joins you.", (s) => s.off(13)),
    ],
  },
  {
    id: "feather",
    title: "Find Feather",
    aim: "An archer for your party. Arrow, mistress of the archers in Speed, will send her best student.",
    end: (s) => s.joined(2) || s.off(21),
    steps: [
      step(
        [43, 144],
        "Buy flowers at the store in Perfection, for the woman at the archers' door in Speed.",
        (s) => s.on(20) || s.has(14, 8),
      ),
      step([11, 89], "Show her the flowers. She lets you upstairs and tells of the sextant.", (s) => s.on(20)),
      loose(
        [16, 93],
        "Pick up a flip stone in the old factory, in the south-east corner of Speed.",
        (s) => s.off(23) || s.has(14, 4) || s.off(22),
      ),
      loose([18, 81], "Show the flip stone to Lenny in the jail of Speed. He gives you a map of the mines.", (s) => s.off(22)),
      step([11, 89], "Show the map to Arrow, upstairs. She gives you the archers' symbol.", (s) => s.has(13, 2)),
      step([36, 80], "Clear the Mines of Misery in the hills east of Speed and show the symbol to Quill. Feather joins you.", (s) =>
        s.off(21),
      ),
    ],
  },
  {
    id: "sextant",
    title: "The sextant",
    aim: "A pirate hid it behind a waterfall. With it the game's own map tells where you are.",
    end: (s) => s.has(13, 7) || s.off(146),
    steps: [step([38, 88], "Open the chest in the cave behind the falls, west of Cathedral.", (s) => s.off(146))],
  },
  {
    id: "alexi",
    title: "Find Alexi",
    aim: "A conjurer for your party. Haze, mistress of the conjurers in Perfection, will help once her door is open.",
    end: (s) => s.joined(5) || s.off(41),
    steps: [
      step(
        [82, 54],
        "Sail to the small island north of Kaos and beat the old conjurer for his fire key. He keeps it even if you bring him his egg.",
        (s) => s.off(45),
      ),
      step([54, 108], "Sail to the Fire Cave south of Cathedral and open its chest for the flame wood.", (s) => s.off(49)),
      step(
        [40, 136],
        "Show the flame wood to the conjurer in Perfection's restaurant. He gives you the key to the guild.",
        (s) => s.has(12, 3) || s.on(173),
      ),
      step(HAZE, "Talk to Haze at the top of the conjurers' guild. She gives you her symbol.", (s) => s.on(173)),
      loose(
        FLEMM,
        "Flemm in Blood has the necromancers' symbol. He sees you once his doorman's corpse is buried: see Mortimer.",
        (s) => s.has(13, 3) || s.on(170),
      ),
      step(HAZE, "Show the necromancers' symbol to Haze.", (s) => s.on(170)),
      step(HAZE, "Talk to Alexi downstairs in the guild. She joins you and brings a ruby.", (s) => s.off(41)),
    ],
  },
  {
    id: "obliky",
    title: "Find Obliky",
    aim: "An enchanter for your party. Xylotyl of Kaos can only be found through his secretary.",
    end: (s) => s.joined(4) || s.off(31),
    steps: [
      step([11, 81], "Search the crypt under Speed's temple for the holy mirror.", (s) => s.off(37)),
      step([106, 80], "Show the mirror to the man in the cell of the temple in Kaos.", (s) => s.on(171)),
      loose(XYLOTYL, "Buy a bingo card for 10 gold in the Tower of Kaos, one floor up.", (s) => s.has(13, 8) || s.on(32)),
      step([106, 80], "Show the bingo card to the man in the cell.", (s) => s.on(32)),
      step(XYLOTYL, "By night, talk to Xylotyl on top of the tower. He gives you his symbol.", (s) => s.on(172)),
      loose(HAZE, "Haze in Perfection gives you the conjurers' symbol: see Alexi.", (s) => s.has(13, 5) || s.on(169)),
      step(XYLOTYL, "By night, show the conjurers' symbol to Xylotyl.", (s) => s.on(169)),
      step([137, 189], "Talk to Obliky at the Drunken Dragon, south of Blood. He joins you.", (s) => s.off(31)),
    ],
  },
  {
    id: "mortimer",
    title: "Find Mortimer",
    aim: "A necromancer for your party. Flemm in Blood sees nobody during a burial.",
    end: (s) => s.joined(3) || s.off(29),
    steps: [
      step(
        FLEMM,
        "In Blood's academy, ask the man at Flemm's door about your quest. Search the bookshelves for the lab key.",
        (s) => s.off(27) || s.off(24) || s.on(25),
      ),
      step(FLEMM, "Take the corpse out of the lab.", (s) => s.off(24) || s.on(25)),
      step([156, 183], "By night, bring the corpse to Old Tsalami's grave on the hill south of Blood.", (s) => s.on(25)),
      step(FLEMM, "Talk to Flemm. He gives you the necromancers' symbol.", (s) => s.on(168)),
      loose(XYLOTYL, "Xylotyl of Kaos gives you the enchanters' symbol: see Obliky.", (s) => s.has(13, 4) || s.on(167)),
      step(FLEMM, "Show the enchanters' symbol to Flemm.", (s) => s.on(167)),
      step([145, 170], "Talk to Mortimer in the guild hall north of Blood. He joins you.", (s) => s.off(29)),
    ],
  },
  {
    id: "ring1",
    title: "Ring of Thought",
    aim: "A statue of Nexus in the Great Cathedral has lost an eye.",
    end: (s) => s.ring(1),
    steps: [
      loose(HAZE, "You need the ruby Alexi brings when she joins: see Alexi.", (s) => s.has(13, 30)),
      step(
        GREAT,
        "With the ruby, touch the one-eyed statue in the Great Cathedral. It gives you a scroll.",
        (s) => s.has(17, 27) || s.off(61),
      ),
      step([35, 222], "Show the scroll to Bob in Sunrise.", (s) => s.off(61)),
      loose([60, 177], "Pick up the skull in the Shady Rest funeral home.", (s) => s.off(114)),
      loose([55, 60], "Pick up the goblet in the house north of Cathedral.", (s) => s.off(115)),
      loose([106, 80], "Beat the black priests in the temple of Kaos and take their whip.", (s) => s.off(34)),
      step(
        SUNMOON,
        "Between the temples of Sun and Moon five guards each ask for a thing. Show in turn: the sorcerers' symbol, the whip, the skull, the goblet, the ruby.",
        (s) => s.on(113),
      ),
      step(SUNMOON, "Take the ring on the lowest floor.", (s) => s.ring(1)),
    ],
  },
  {
    id: "ring4",
    title: "Ring of Advancement",
    aim: "The queen of Richi knows of it, and wants a favour.",
    end: (s) => s.ring(4),
    steps: [
      step(STARS, "Ask the man in the observatory west of Richi about your quest. He gives you the plans of a lens.", (s) => s.on(177)),
      loose([48, 74], "Buy a bundle of tomes at the store in Cathedral.", (s) => s.has(14, 9) || s.on(72)),
      step(GLASS, "Show the plans, then the tomes, to the master of the glass works in Shard.", (s) => s.on(72)),
      loose([238, 135], "Search for magic sand in the north-west corner of Mesa.", (s) => s.has(14, 19) || s.has(13, 18) || s.on(178)),
      step(GLASS, "Show the sand to the glass blower upstairs in Shard. He makes the lens.", (s) => s.has(13, 18) || s.on(178)),
      step(STARS, "Show the lens to the man in the observatory.", (s) => s.on(178)),
      step(RICHI, "Ask the queen of Richi about your quest. She opens the way to the crypt.", (s) => s.on(66)),
      step(
        RICHI,
        "In the crypt under the south-east tower, step on every square of the floor to get past. Beat Imino and take the ring.",
        (s) => s.ring(4),
      ),
    ],
  },
  {
    id: "ring7",
    title: "Ring of Mutation",
    aim: "It has taken the form of a woman, and must see its own picture.",
    end: (s) => s.ring(7),
    steps: [
      step([137, 189], "Beat the enchanters on the ground floor of the Drunken Dragon and take their picture of the ring.", (s) =>
        s.off(39),
      ),
      step([241, 143], "Show the picture to the woman upstairs in the inn of Mesa.", (s) => s.ring(7)),
    ],
  },
  {
    id: "ring3",
    title: "Ring of Division",
    aim: "The king of Doggania is ill, and his regent is not to be trusted.",
    end: (s) => s.ring(3),
    steps: [
      loose(
        [152, 19],
        "Ask Fiver in Commerce about his city and let him leave. Do not kill him: he can save your life later.",
        (s) => s.on(174) || s.off(53),
      ),
      step([121, 137], "Search the south-east corner of the swamp hut for the witch's finger bone.", (s) => s.off(65)),
      step([120, 133], "In the witch Hideous's hut, use the finger bone to end her, then take the lock of hair.", (s) => s.off(63)),
      step([34, 214], "Show the hair to Sarah in the old people's home in Sunrise. She gives you the king's key.", (s) => s.off(60)),
      loose([30, 217], "Search beside the bed in the children's house in Sunrise for the key to their cellar.", (s) => s.off(57)),
      loose([32, 219], "Take the Milk of Youth from the cellar in Sunrise.", (s) => s.off(59)),
      step(
        DOGGON,
        "Give the milk to the king himself, never to the regent. The guards of Doggania's castle want 1000 gold; the iron key opens the king's room.",
        (s) => s.ring(3),
      ),
    ],
  },
  {
    id: "ring2",
    title: "Ring of Intuition",
    aim: "A dragon took it from the academy long ago, and the last witnesses fled to Oxbridge.",
    end: (s) => s.ring(2),
    steps: [
      step([251, 54], "Search the sorcerers' guild in Oxbridge for a scrap of paper.", (s) => s.off(94) || s.off(105)),
      step([262, 6], "Search the middle of the snow bank in the far north for the lost orb.", (s) => s.off(105)),
      step([136, 47], "By night, show the orb to the sorcerer on the Island of Light. He gives you the key to the dragon's cave.", (s) =>
        s.has(12, 9),
      ),
      step([251, 54], "Bribe the sorcerer who tells stories in Oxbridge's guild. He sells you a dove.", (s) => s.on(179)),
      step([303, 118], "Bring the dove to the dragon Flamory, on the edge of the eastern desert, and talk to him.", (s) => s.ring(2)),
    ],
  },
  {
    id: "ring0",
    title: "Ring of Will",
    aim: "Keef, king of the thieves, had it last. He wants a leaf.",
    end: (s) => s.ring(0),
    steps: [
      step([120, 133], "End the witch Hideous first, or the Fen will not let you in: see Ring of Division.", (s) => s.off(62)),
      loose([338, 105], "Talk to the bear in the forest on the east coast. He gives you honey.", (s) => s.on(181)),
      step([76, 23], "Show the honey in the Protectors' citadel. You get a contract.", (s) => s.has(17, 20) || s.has(17, 19)),
      step(FEN, "Show the contract to Fen Ho in Fenopolis. He tells you how the tree is kept.", (s) => s.has(17, 19)),
      loose(
        [7, 192],
        "In the cave on the western island, step on the eight mounds of grass: each takes a stump away. Then take the leaf.",
        (s) => s.off(141),
      ),
      step([243, 180], "Show the leaf to Keef, below the guild in Thieves Haven.", (s) => s.on(139)),
      step(GREAT, "Beat Yoppa and his friends in the Great Cathedral and take the ring.", (s) => s.ring(0)),
    ],
  },
  {
    id: "ring9",
    title: "Ring of Calling",
    aim: "A woman behind a waterfall lost her crystal ball to a pirate ship.",
    end: (s) => s.ring(9),
    steps: [
      step(
        [309, 31],
        "Beat five bands of pirates at sea off Magicnia. Use their flags beside the merchant in Magicnia: he gives you half a map.",
        (s) => s.has(17, 16) || s.off(125),
      ),
      step(
        [164, 115],
        "Show it to Red Beard in the tavern of Division and pay 100 gold for the other half.",
        (s) => s.has(17, 17) || s.off(125),
      ),
      step([185, 40], "Take a small boat to the wreck of the Ahab and open its chest for the crystal ball.", (s) => s.off(125)),
      step([301, 54], "Show the ball to the woman behind the waterfall. She gives you the ring.", (s) => s.ring(9)),
    ],
  },
  {
    id: "ring8",
    title: "Ring of Variation",
    aim: "It lies in a golden temple where every wrong step hurts.",
    end: (s) => s.ring(8),
    steps: [step([330, 62], "Walk these steps through the temple, from the third square off the south wall.", (s) => s.ring(8))],
  },
  {
    id: "ring6",
    title: "Ring of Bile",
    aim: "It was buried with the black priest Pain, in the Great Tomb.",
    end: (s) => s.ring(6),
    steps: [
      step(
        [274, 97],
        "Ask the actor in the theatre about your quest. He lends you a false moustache.",
        (s) => s.has(13, 20) || s.off(76) || s.on(77),
      ),
      step(
        BUS,
        "With Mortimer beside you, show the moustache to Lucius at Magic B Us. He gives you the spell Raise.",
        (s) => s.off(76) || s.on(77),
      ),
      step(TOMB, "Show the spell Raise to the keeper of the Great Tomb in the Necropolis. He opens the way.", (s) => s.off(76) || s.on(77)),
      step(TOMB, "Hurry through the tomb and take the ring in the far north-west: its floor drains your life with every step.", (s) =>
        s.ring(6),
      ),
    ],
  },
  {
    id: "ring10",
    title: "Ring of Perfection",
    aim: "The people of the Sun and of the Moon each keep half of its lock.",
    end: (s) => s.ring(10),
    steps: [
      step(LIBRARY, "Search the shelves of Oxbridge's library for the pass to the lab in Blood.", (s) => s.off(102)),
      step([156, 183], "Go under Old Tsalami's grave with the pass and talk to the researcher. He gives you embalming fluids.", (s) =>
        s.on(182),
      ),
      step(
        [268, 154],
        "By day, show the fluids to the priest in the temple of the Sun, one floor down. He gives you a key.",
        (s) => s.has(12, 10) || s.off(98),
      ),
      step([268, 154], "Open the chest on the lowest floor of the temple of the Sun for the sun gem.", (s) => s.off(98)),
      loose(
        [258, 152],
        "By night, ask the priest in the temple of the Moon about your quest. He gives you a letter.",
        (s) => s.has(17, 24) || s.on(183),
      ),
      loose(
        SPARTA,
        "Show the letter to the king of Sparta. Then beat the bears and the dragons in his arena.",
        (s) => s.off(91) && s.off(92),
      ),
      loose(SPARTA, "Talk to the king of Sparta again.", (s) => s.on(183)),
      loose(
        [258, 152],
        "By night, ask the Moon priest about your quest, then search the middle of the pool on the top floor for the moon gem.",
        (s) => s.has(13, 28) || s.on(100),
      ),
      step([329, 184], "Bring both gems to the Chamber of Perfection. Beat Fezzik and take the ring.", (s) => s.ring(10)),
    ],
  },
  {
    id: "ring5",
    title: "Ring of Blood",
    aim: "A necromancer who gambles has it. His casino is on the southern ice.",
    end: (s) => s.ring(5),
    steps: [
      step([244, 210], "Bribe the poor gambler in the casino. He gives you a card.", (s) => s.has(17, 29) || s.off(148)),
      step(LODGE, "In the Lobotomy Club west of Mind, beat Mean Dean and take his pass.", (s) => s.off(148)),
      step(POWER, "Fight up through the Power Lord's fortress. His men carry the keys, one of them the skull key to the crypt.", (s) =>
        s.off(154),
      ),
      step([132, 17], "Open Motarin's crypt west of Commerce, beat him on the lowest floor and take the ring.", (s) => s.ring(5)),
    ],
  },
  {
    id: "end",
    title: "The Fount of Heaven",
    aim: "With all eleven rings, seek Nexus on the highest mountain.",
    end: (s) => s.off(144),
    steps: [
      step([248, 143], "Take the log from the lowest floor of the great house in Mesa.", (s) => s.off(137)),
      step([204, 117], "Show the log to Mr. Belmont in his manor. He gives you the run of the house.", (s) => s.on(134)),
      step([204, 117], "Open the chest one floor down in the manor for a bandit's pass.", (s) => s.off(136)),
      step(
        BANDITS,
        "Show yourself at the bandits' fortress with the pass. If you freed Lenny in Speed, he lets you into the treasury: take the Holy Seal.",
        (s) => s.off(130),
      ),
      step(
        FOUNT,
        "Collect all eleven rings. Then fly to the Fount of Heaven and use the seal before its closed door. Rest and save first.",
        (s) => s.off(144),
      ),
    ],
  },
];

/**
 * Where a quest stands: the step to do (its length once over). It goes on from the last step the game says
 * is done, for a step can be done without the ones before it leaving a trace; a loose step only counts in its turn.
 */
export function stepOf(q: Quest, s: Story): number {
  if (q.end(s)) return q.steps.length;
  let i = q.steps.length;
  while (i > 0 && (q.steps[i - 1].loose || !q.steps[i - 1].done(s))) i--;
  while (i < q.steps.length - 1 && q.steps[i].done(s)) i++;
  return Math.min(i, q.steps.length - 1);
}
/** Every quest's step, in the order of QUESTS. */
export const progress = (ram: Uint8Array): number[] => {
  const s = story(ram);
  return QUESTS.map((q) => stepOf(q, s));
};
/** The first quest that is not over. */
export const nextQuest = (steps: number[]): number =>
  Math.max(
    0,
    QUESTS.findIndex((q, i) => steps[i] < q.steps.length),
  );

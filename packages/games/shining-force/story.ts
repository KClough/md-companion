// Spoilers: the whole of Shining Force, chapter by chapter. The way from each battle to the next, how each
// is won, and who and what is easily missed, in our own words. Pure.
//
// The order of battles, which foe's fall ends one and the story bits are the game's own: the battle's
// number is the chapter's first plus the lowest unset bit at $9C53 (the game's advice counts so, $6078);
// the foes whose fall ends it come from the scripts at $12A4C4. The way between was written after
// RPGClassics' walkthrough (shrines.rpgclassics.com/genesis/shiningforce) and, for who joins where,
// checked against a second list (fantasyanime.com/shiningforce/sflist.htm).

/** Battles before each chapter's first ($609E), and how many it has. */
const FIRST = [0, 4, 8, 11, 14, 17, 21, 25];
const COUNT = [4, 4, 3, 3, 3, 4, 4, 5];
/** The story bits of the battles won in this chapter. */
const WON = 0x9c53;

/** The foes whose fall ends a battle, by their number in it; a battle not named here ends with its last foe. */
const LEADERS: Record<number, number[]> = {
  1: [0],
  6: [0],
  7: [1],
  9: [2],
  11: [2],
  12: [0],
  13: [0, 5],
  14: [0],
  16: [0],
  18: [0],
  19: [0],
  21: [0],
  23: [0],
  24: [0],
  25: [0],
  27: [0],
  28: [0],
  29: [0],
  30: [0, 1, 2],
};
export const leadersOf = (battle: number): number[] => LEADERS[battle] ?? [];
/** Who that is, in words. */
const WHO: Record<number, string> = {
  1: "the Rune Knight",
  6: "the Skeleton",
  7: "the Marionette",
  9: "the Master Mage",
  11: "the Silver Knight",
  12: "Elliott",
  13: "the Hellhound and the Artillery at the doors",
  14: "Balbazak",
  16: "the Master Mage",
  18: "the Durahan",
  19: "Kane",
  21: "Mishaela",
  23: "the Demon Master",
  24: "Chaos",
  25: "the Armed Skeleton at the gate",
  27: "Ramladu",
  28: "the Colossus in the middle",
  29: "Darksol",
  30: "all three heads of the Dark Dragon",
};
export const winWords = (battle: number): string => `Win: defeat ${WHO[battle] ?? "every foe"}.`;

export interface Place {
  chapter: number;
  /** 1 to 30: the battle being fought, or the next one. */
  battle: number;
  /** Every battle of the chapter is won: the steps to its end. */
  over: boolean;
}

/** Where the story stands. `fought`: the version of the battle on now, or null outside one. */
export function placeOf(ram: Uint8Array, fought: number | null): Place | null {
  const chapter = ram[0x9c00];
  if (chapter < 1 || chapter > 8) return null;
  const count = COUNT[chapter - 1];
  let n = 0;
  while (n < count && ram[WON] & (1 << n)) n++;
  const over = fought === null && n === count;
  const at = fought !== null && fought < count ? fought : Math.min(n, count - 1);
  return { chapter, battle: FIRST[chapter - 1] + at + 1, over };
}

export const CHAPTERS = [
  "Runefaust's invasion",
  "The spirit of the holy spring",
  "Runefaust's secret weapon",
  "On to Uranbatol",
  "The great sea",
  "The sacred dragon's heir",
  "The lost civilisation",
  "The ancient castle rises",
];

export interface Stretch {
  name: string;
  /** The steps that lead to the battle. */
  way: string[];
  /** What helps in it, and another way through. */
  fight: string[];
}

/** The thirty battles, in order. */
export const BATTLES: Stretch[] = [
  {
    name: "The Ancients' Gate",
    way: ["See the king in the castle north of town.", "Gather the Force in town, see the king again, and leave by the south gate."],
    fight: ["Hold the entrance with your fighters and let the goblins come."],
  },
  {
    name: "The road home",
    way: ["Leave the gate by the south road."],
    fight: ["The south road is broken: go north around the mountains, then west.", "Or bring Max into Guardiana."],
  },
  {
    name: "The road to Alterone",
    way: ["In Guardiana go north into the castle.", "Leave by the south gate and turn to Alterone in the north."],
    fight: ["Meet the bats first: they come ahead of the rest.", "Or bring Max into Alterone."],
  },
  {
    name: "Alterone",
    way: [
      "Talk to the man by the statue in Alterone's bar, then see the king in the castle.",
      "In the cell, search the bars. Khris shows a hidden stair.",
      "Down the stair, south along the hall, west and up.",
    ],
    fight: ["Stand apart: the mage's Blaze burns those side by side."],
  },
  {
    name: "To Manarina",
    way: ["In Rindo see the mayor in the north of town, then leave by the south."],
    fight: ["Stand apart against the mages and strike the zombies first.", "Or bring Max into Manarina."],
  },
  {
    name: "The Cavern of Darkness",
    way: ["In Manarina talk to Otrant behind the north door.", "The wizard there sends you into the cavern."],
    fight: ["Hold the bridge so that they come one by one.", "The Skeleton waits by the chest."],
  },
  {
    name: "The circus tent",
    way: [
      "Take the Orb of Light in the cavern and use it at the pool in the north.",
      "Tell Otrant in Manarina, then see Rindo's mayor.",
      "Go to the dock, then into the circus.",
    ],
    fight: ["Put the hardest fighters in front.", "The clowns cast Freeze: do not bunch up."],
  },
  {
    name: "Shade Abbey",
    way: [
      "See the mayor, board the ship at the dock and talk to him there.",
      "Stock up and leave Rindo by the south.",
      "In the abbey see the friar by the door on the right, then go north.",
    ],
    fight: ["Stay near the middle and keep Max covered: the Ghoul hits very hard."],
  },
  {
    name: "Bustoke's quarry",
    way: ["Go through Bustoke to the quarry."],
    fight: ["Spread out before the Master Mage: he casts Freeze."],
  },
  {
    name: "Outside Bustoke",
    way: [
      "Take the Moon Stone from the quarry's cave to the first house back in Bustoke. It becomes the Lunar Dew.",
      "Leave town by the stairs near the entrance, east and northeast.",
    ],
    fight: ["Fell the Dark Priests early: they heal.", "Or bring Max onto the bridge."],
  },
  {
    name: "The Laser Eye",
    way: ["Heal in Bustoke if you need to, then cross to the bridge."],
    fight: ["Keep off the bridge when the Laser Eye fires. It burns its own side too."],
  },
  {
    name: "Pao prairie",
    way: ["Visit Pao while its wagons stand.", "Follow the wagons over the prairie."],
    fight: ["Let them come in small groups, then ring Elliott."],
  },
  {
    name: "Uranbatol's gate",
    way: ["Go into Pao again and see the queen's wagon in the east.", "Follow the road to Uranbatol."],
    fight: ["Two foes hold the doors: the Hellhound and the Artillery beside them."],
  },
  {
    name: "Uranbatol's dock",
    way: ["Inside the town take the north stairs, then southeast to the guard, then north to the dock."],
    fight: ["Artillery strikes from afar: close in fast, or keep out of its reach."],
  },
  {
    name: "On the ship",
    way: ["Talk to your people below deck and set out."],
    fight: ["Strong fighters outside, weak ones in the middle.", "They come to you."],
  },
  {
    name: "The Ring Reef",
    way: [
      "In Waral see the king in the castle.",
      "East over the bridge, take the boat south to the mermaid between the buoys. Say yes.",
      "On the reef go through the cracked blue building and follow the skeleton.",
    ],
    fight: ["The skeletons here are much harder than before.", "Heal before you meet the hellhounds."],
  },
  {
    name: "Back at sea",
    way: ["Step south out of the Shining Path and take the boat north to Waral.", "See the king and say yes to him."],
    fight: ["Most come from below. Those at the bow wait for you."],
  },
  {
    name: "To Dragonia",
    way: ["In Rudo talk to Karin in the north house.", "The boy by the two boulders lets you out."],
    fight: ["Or bring Max into Dragonia."],
  },
  {
    name: "Dragonia",
    way: ["Talk to the small dragon and to Karin.", "Leave by the headquarters."],
    fight: ["Do not let Kane meet your weak ones."],
  },
  {
    name: "To the Demon Castle",
    way: ["Open the shrine in Dragonia and go down.", "In Rudo talk to Karin, then to Krin in the house on the left, then to Karin again."],
    fight: ["Or bring Max to the Demon Castle."],
  },
  {
    name: "The Demon Castle",
    way: ["Heal first: Egress takes you back to Rudo.", "Go in."],
    fight: ["Mishaela casts far. Heal, then close in together."],
  },
  {
    name: "To the Tower of the Ancients",
    way: [
      "In Prompt's castle take the stairs in the broken room, southwest.",
      "In the cell search the bars and talk to Boken.",
      "See the king, then the man in bed, and leave town by the east.",
    ],
    fight: ["Or bring Max into the tower."],
  },
  {
    name: "The Tower of the Ancients",
    way: ["Go up through the tower and out by the lower door."],
    fight: ["The chest by a Steel Claw can be opened only during this fight."],
  },
  {
    name: "Metapha",
    way: [
      "See the king in Prompt.",
      "Behind the castle go down the stairs to the wall with the great eye. Use the Orb of Light and step on the sign.",
      "Use the orb again at the pool, then talk to the one on the left.",
    ],
    fight: ["Chaos waits at the far end."],
  },
  {
    name: "To Runefaust",
    way: [
      "North in Metapha lay the Sword of Light on the white altar and the Sword of Darkness on the black. Search between them for the Chaos Breaker.",
      "See the king in Prompt and leave town.",
    ],
    fight: ["Only the Armed Skeleton at the gate must fall."],
  },
  {
    name: "Runefaust Castle",
    way: ["In Runefaust find Mahoto in the north of the castle.", "South to the statue, west, and past the two guards to the far castle."],
    fight: ["All of them must fall. Chests stand up the stairs on the right."],
  },
  {
    name: "Ramladu",
    way: ["Go on through the castle."],
    fight: ["If he comes down the stairs, leave him room, then ring him."],
  },
  {
    name: "The Castle of the Ancients",
    way: [
      "Leave the castle by the stairs on the left.",
      "At the western tip of the land use the Chaos Breaker.",
      "In the building to the north step on the pad.",
    ],
    fight: ["The one in the middle must fall."],
  },
  {
    name: "Darksol",
    way: ["Up the stairs."],
    fight: ["Leaving with Egress means fighting it all again."],
  },
  {
    name: "The Dark Dragon",
    way: ["It follows at once."],
    fight: ["All three heads must fall.", "Its skeletons come back: stand on the black squares where they rise."],
  },
];

/** What is left when a chapter's last battle is won. */
export const CHAPTER_END: string[][] = [
  ["Go back in to Alterone's king.", "Search the dragon's head west of the hall and pull the chain. Go behind the waterfall."],
  ["Leave Shade Abbey by the south."],
  ["Go on over the bridge."],
  ["Answer Balbazak and board the ship."],
  ["Sail on."],
  ["Take what the Demon Castle holds before you open the chest on the right: it holds the Sword of Light and ends the chapter."],
  ["Go through the gate."],
  [],
];

export interface Hero {
  /** The member's record, for the bit that says they have joined. */
  id: number;
  chapter: number;
  name: string;
  where: string;
}

/** Those who join only if you look for them. */
export const HEROES: Hero[] = [
  { id: 17, chapter: 1, name: "Gong", where: "at the cabin on the road map, once you can leave the gate" },
  { id: 7, chapter: 1, name: "Gort", where: "in Guardiana's pub, after the road home" },
  { id: 10, chapter: 2, name: "Anri", where: "in Manarina: talk to the woman north of the entrance, then find her upstairs" },
  { id: 6, chapter: 2, name: "Arthur", where: "in Manarina after the spring: past Anri's room, through the library, up the stairs" },
  { id: 21, chapter: 2, name: "Amon", where: "outside Shade Abbey, after the fight" },
  {
    id: 18,
    chapter: 3,
    name: "Diane",
    where: "in Bustoke, the house above the ladders: say yes to the woman who walks about, then talk to Diane",
  },
  { id: 26, chapter: 3, name: "Zylo", where: "behind the sealed door in Bustoke: use the Lunar Dew on him" },
  { id: 29, chapter: 4, name: "Jogurt", where: "in Pao's chapel: search the bed beside the priest" },
  { id: 4, chapter: 4, name: "Vankar", where: "on the prairie where Pao stood, a little northwest" },
  { id: 23, chapter: 4, name: "Kokichi", where: "where Pao stood: talk twice to the red-haired girl by the last cart" },
  { id: 13, chapter: 4, name: "Domingo", where: "in the second Pao's item shop: let the man in the corner hatch the egg from Manarina" },
  { id: 9, chapter: 4, name: "Guntz", where: "in the sheep pen of the second Pao" },
  { id: 5, chapter: 4, name: "Earnest", where: "down the stairs in Uranbatol, before the dock" },
  { id: 20, chapter: 6, name: "Lyle", where: "in Rudo, on top of the tower in the west" },
  { id: 24, chapter: 6, name: "Bleu", where: "the small dragon in Dragonia: talk again after the scene" },
  { id: 27, chapter: 7, name: "Musashi", where: "in Prompt after the king: search the sign between two doors" },
  { id: 28, chapter: 8, name: "Hanzou", where: "just inside Runefaust: search the bush above you" },
];

/** Things only a search finds: no chest marks them. By the battle they lie before or in. */
export const FINDS: { from: number; to: number; what: string }[] = [
  { from: 6, to: 8, what: "Domingo Egg: the machine in the northeast of Manarina. Another town hatches it." },
  { from: 9, to: 11, what: "Kokichi's machine in Bustoke, far left: touch it, talk to him, see him fly. Else he never joins." },
  { from: 11, to: 11, what: "Kitui Huku: search where the Dark Elves start." },
  { from: 13, to: 13, what: "Kenji: in the bushes on the right." },
  { from: 28, to: 28, what: "Kaku-chan: the northwest wall, before the fight ends." },
];

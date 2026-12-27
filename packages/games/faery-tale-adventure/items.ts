// What a brother can carry, in the order the game keeps it, and what each thing does as the
// cartridge's own code has it.

export interface Item {
  name: string;
  does: string;
  /** Its picture in the game's menu, by number. */
  icon?: number;
  /** Its place in the game's Items menu, for what can be used there. */
  use?: number;
}

export const ITEMS: readonly Item[] = [
  { name: "Dirk", does: "A hit takes 1 or 3.", icon: 0, use: 0 },
  { name: "Mace", does: "A hit takes 2 or 4.", icon: 1, use: 0 },
  { name: "Sword", does: "A hit takes 3 or 5.", icon: 2, use: 0 },
  { name: "Bow", does: "A shot takes 4 to 11 and an arrow.", icon: 3, use: 0 },
  { name: "Magic Wand", does: "A shot takes 4 to 11, without arrows.", icon: 4, use: 0 },
  { name: "Golden Lasso", does: "Lets you ride the swan." },
  { name: "Sea Shell", does: "Calls the turtle to a shore.", icon: 20, use: 14 },
  { name: "Sunstone", does: "Lets your weapons hurt the witch." },
  { name: "Arrows", does: "For the bow." },
  { name: "Blue Stone", does: "In a stone ring: go to another ring.", icon: 13, use: 7 },
  { name: "Green Jewel", does: "Lights up the dark for a while.", icon: 14, use: 8 },
  { name: "Glass Vial", does: "Gives back 4 to 11 vitality.", icon: 15, use: 9 },
  { name: "Crystal Orb", does: "Shows hidden things for a while.", icon: 16, use: 10 },
  { name: "Bird Totem", does: "Shows the land around you from above.", icon: 17, use: 11 },
  { name: "Gold Ring", does: "Everyone else stands still for a while.", icon: 18, use: 12 },
  { name: "Jade Skull", does: "Kills foes near you, 1 bravery each.", icon: 19, use: 13 },
  { name: "Gold Key", does: "Opens one lock of its colour.", icon: 6, use: 1 },
  { name: "Green Key", does: "Opens one lock of its colour.", icon: 7, use: 2 },
  { name: "Blue Key", does: "Opens one lock of its colour.", icon: 8, use: 3 },
  { name: "Red Key", does: "Opens one lock of its colour.", icon: 9, use: 4 },
  { name: "Grey Key", does: "Opens one lock of its colour.", icon: 10, use: 5 },
  { name: "White Key", does: "Opens one lock of its colour.", icon: 11, use: 6 },
  { name: "Talisman", does: "What the brothers set out for." },
  { name: "Rose", does: "Keeps you from burning in the lava." },
  { name: "Apple", does: "Eaten by itself when you are hungry." },
  { name: "Gold Statue", does: "Five of them open the hidden city." },
  { name: "Book", does: "Nothing in the game asks for it." },
  { name: "Herb", does: "Nothing in the game asks for it." },
  { name: "Writ", does: "The King's letter, for his priest." },
  { name: "Bone", does: "Something to give to a spirit." },
  { name: "Shard", does: "Lets you pass where others cannot." },
];
/** The Items menu's place for the weapons, and how many things there are weapons. */
export const WEAPONS = 5;
export const ARROWS = 8;
export const APPLE = 24;
export const STATUE = 25;

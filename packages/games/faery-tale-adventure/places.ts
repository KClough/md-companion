// The places of the world: which squares belong together, what they are called and where their name
// goes. The game's own table says what each square is; the names here are short ones of our own.
import { ACROSS, OUTSIDE_ROWS, SQUARE } from "./world.ts";
import type { World } from "./world.ts";

/** By the number the game's table gives; from 27 on the ones under a roof (their number and 25). */
const OUTSIDE = [
  "",
  "",
  "Tambry",
  "Vermillion Manor",
  "Mountains of Frost",
  "Plain of Grief",
  "Marheim",
  "Witch's Castle",
  "Graveyard",
  "Stone Ring",
  "Watchtower",
  "Great Bog",
  "Crystal Palace",
  "Pixle Grove",
  "Citadel of Doom",
  "Burning Waste",
  "Oasis",
  "Azal",
  "Fort",
  "Small Keep",
  "Old Castle",
  "Log Cabin",
  "Dark Tower",
  "Lone Cabin",
  "Tombs of Hemsath",
  "Forbidden Keep",
  "Hillside Cave",
];
const INSIDE = [
  "Indoors",
  "Indoors",
  "Small Chamber",
  "Large Chamber",
  "Long Passage",
  "Twisting Tunnel",
  "Fork in the Tunnel",
  "In the Keep",
  "In the Castle",
  "King Mar's Castle",
  "Temple Sanctuary",
  "Spirit Plane",
  "Large Room",
  "Octagonal Room",
  "Stone Corridor",
  "Stone Maze",
  "Small Building",
  "Indoors",
  "Tavern",
  "Inn",
  "Crypt",
  "Cabin",
  "Behind the Door",
  "Priest's Chamber",
];
/** The stone rings by square, with the names the game gives them as places to travel to. */
const RINGS: readonly [col: number, row: number, name: string][] = [
  [0x36, 0x2b, "North of the Lake"],
  [0x47, 0x4d, "Valley near Marheim"],
  [0x4e, 0x66, "Southern Rivers"],
  [0x42, 0x79, "Southern Coast"],
  [0x0c, 0x55, "The Burning Waste"],
  [0x4f, 0x28, "West of Grimwood"],
  [0x6b, 0x26, "East of Grimwood"],
  [0x49, 0x15, "Isle of Sorcery"],
  [0x0c, 0x1a, "Mountains of Frost"],
  [0x1a, 0x35, "West of Great Bog"],
  [0x54, 0x3c, "East of Tambry"],
];
export const STONE_RING = 9;
/** Wide stretches of land: their name goes where the player came in, not to a middle still unseen. */
const WIDE = 24;

export interface Place {
  /** Its first square, row by row: a number that never changes. */
  id: number;
  name: string;
  ring: boolean;
  /** The middle of its squares in pixels of the world, or null for a wide stretch of land. */
  middle: { x: number; y: number } | null;
}

export function insideName(world: World, x: number, y: number): string {
  return INSIDE[world.placeOf(x >> 8, y >> 8)] ?? INSIDE[0];
}

export class Places {
  private readonly world: World;
  /** By square: the place it belongs to, or null; worked out when first asked. */
  private readonly known = new Map<number, Place | null>();
  constructor(world: World) {
    this.world = world;
  }

  /** The place outside at a pixel of the world, or null for open country. */
  at(x: number, y: number): Place | null {
    const col = x >> 8,
      row = y >> 8;
    if (row >= OUTSIDE_ROWS) return null;
    const square = row * ACROSS + col;
    const had = this.known.get(square);
    if (had !== undefined) return had;
    const number = this.world.placeOf(col, row);
    if (!OUTSIDE[number]) {
      this.known.set(square, null);
      return null;
    }
    // Every square of the same place that touches this one, corners too.
    const all = new Set([square]);
    const next = [square];
    while (next.length) {
      const one = next.pop()!;
      for (const [dc, dr] of NEAR) {
        const c = (one % ACROSS) + dc,
          r = Math.floor(one / ACROSS) + dr;
        const to = r * ACROSS + c;
        if (c < 0 || c >= ACROSS || r < 0 || r >= OUTSIDE_ROWS || all.has(to) || this.world.placeOf(c, r) !== number) continue;
        all.add(to);
        next.push(to);
      }
    }
    const cols = [...all].map((s) => s % ACROSS),
      rows = [...all].map((s) => Math.floor(s / ACROSS));
    const ring = RINGS.find(([c, r]) => all.has(r * ACROSS + c));
    const place: Place = {
      id: Math.min(...all),
      name: ring && number === STONE_RING ? `Ring: ${ring[2]}` : OUTSIDE[number],
      ring: number === STONE_RING,
      middle:
        all.size > WIDE
          ? null
          : {
              x: ((Math.min(...cols) + Math.max(...cols) + 1) * SQUARE) / 2,
              y: ((Math.min(...rows) + Math.max(...rows) + 1) * SQUARE) / 2,
            },
    };
    for (const one of all) this.known.set(one, place);
    return place;
  }
  /** The place with this number, or null for a number no place has. */
  byId(id: number): Place | null {
    const place = this.at((id % ACROSS) * SQUARE, Math.floor(id / ACROSS) * SQUARE);
    return place?.id === id ? place : null;
  }
}
const NEAR = [-1, 0, 1].flatMap((r) => [-1, 0, 1].map((c) => [c, r])).filter(([c, r]) => c || r);

// The words and signs beside the map, and the frame round what flying still reaches. No page in here: numbers only.
import { type Fold, foldPoint } from "../../shared/foldedmap.ts";
import { type Kind, LEVEL_COUNT, type Place } from "../panels.ts";

export interface Look {
  mark: string;
  fill: string;
  ink: string;
}
export const LOOKS: Record<Kind, Look> = {
  end: { mark: "E", fill: "#5dff8a", ink: "#000000" },
  door: { mark: "", fill: "#ffe25b", ink: "#000000" },
  bell: { mark: "T", fill: "#7cc8ff", ink: "#000000" },
  power: { mark: "P", fill: "#ff9a7a", ink: "#000000" },
  allPower: { mark: "A", fill: "#ff9a7a", ink: "#000000" },
  morePower: { mark: "M", fill: "#ff9a7a", ink: "#000000" },
  sword: { mark: "S", fill: "#ffffff", ink: "#000000" },
  life: { mark: "1", fill: "#ffffff", ink: "#000000" },
  lives: { mark: "3", fill: "#ffffff", ink: "#000000" },
  points: { mark: "N", fill: "#ffffff", ink: "#000000" },
};
/** Short enough for four in a row. */
const WORDS: Record<Kind, string> = {
  end: "Level end",
  door: "Door to",
  bell: "Fills FLY",
  power: "1 power",
  allPower: "All power",
  morePower: "Max power",
  sword: "Long sword",
  life: "1 life",
  lives: "3 lives",
  points: "Points",
};
const ORDER: Kind[] = ["end", "door", "bell", "power", "allPower", "morePower", "sword", "life", "lives", "points"];

/** The key under the map: an entry for each kind of sign on it, and for the doors one of them. */
export function key(at: Place): { look: Look; text: string }[] {
  return ORDER.flatMap((kind) => {
    const first = at.spots.find((s) => s.kind === kind);
    if (!first) return [];
    return [
      first.to
        ? { look: { ...LOOKS[kind], mark: first.to }, text: `${WORDS[kind]} ${first.to}` }
        : { look: LOOKS[kind], text: WORDS[kind] },
    ];
  });
}

/** Where the player is, and the flying time left in seconds: the game counts 60 a second. */
export const title = (at: Place): string => (at.part ? `Level ${at.level}, part ${at.part}` : `Level ${at.level} of ${LEVEL_COUNT}`);
export const seconds = (at: Place): string => (at.frames === 0 ? "empty" : (at.frames / 60).toFixed(1) + " s");

/** One line in either case, so that the map keeps its size. */
export const flying = (at: Place): string =>
  at.frames === 0 ? "Stand by Tinker Bell to fill FLY" : "Blue frame: as far as it carries, run held";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** What flying still reaches with the run held, on the folded picture: a part for each piece of the level it touches. */
export function reach(at: Place, f: Fold, width: number, height: number): Box[] {
  if (at.frames === 0) return [];
  const boxes: Box[] = [];
  const [left, right] = [Math.max(0, at.x - at.across), Math.min(width, at.x + at.across)];
  const [top, bottom] = [Math.max(0, at.y - at.down), Math.min(height, at.y + at.down)];
  for (let n = 0; n < f.pieces; n++) {
    const [px, py] = f.columns ? [0, n * f.height] : [n * f.width, 0];
    const [x0, x1] = [Math.max(left, px), Math.min(right, px + f.width)];
    const [y0, y1] = [Math.max(top, py), Math.min(bottom, py + f.height)];
    if (x1 <= x0 || y1 <= y0) continue;
    boxes.push({ ...foldPoint(f, x0, y0), width: x1 - x0, height: y1 - y0 });
  }
  return boxes;
}

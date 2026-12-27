// The words of the pages and the marks on the map. No page in here.
import type { Kind, Notes, Place } from "../panels.ts";
import type { How } from "../things.ts";

const WORLD_NAMES = ["Water", "Earth", "Air", "Fire"];
const DIFFICULTIES = ["Easy", "Normal", "Hard"];
export const NOTE_POINTS = 20000;

export const number = (n: number): string => String(n).replace(/\B(?=(\d{3})+$)/g, ",");
export const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What is still wanting for this world. */
export const wanting = (n: Notes): string =>
  n.have >= n.need ? "Enough. Go to the end" : `${number(n.toGo)} more points for all ${n.need}`;

export const spells = (magic: number): string => {
  const big = Math.floor(magic / 3);
  return big > 0 ? `${plural(magic, "small spell")}, or ${big} big` : plural(magic, "small spell");
};

export const where = (at: Place): string =>
  `World ${at.world + 1}, ${WORLD_NAMES[at.world]}: ` + (at.part >= at.parts ? "bonus room" : `part ${at.part + 1} of ${at.parts}`);

/** The rules the game keeps to itself, each a heading and a sentence or two. */
export function rules(n: Notes): { head: string; text: string }[] {
  return [
    {
      head: "A note is 20,000 points",
      text: `Every enemy, star, ball and book helps. The blue note you can pick up is ${number(NOTE_POINTS * n.blue)} points${n.blue > 1 ? `, so ${n.blue} notes` : ""}, one more dream, 3 hearts and 5 seconds without harm.`,
    },
    {
      head: `Notes to pass, ${DIFFICULTIES[n.difficulty]}`,
      text: n.asks.map((need, w) => `${WORLD_NAMES[w]} ${need}`).join(", ") + ". Only points won since the last world you passed count.",
    },
    {
      head: "Too few at the end",
      text: "The same world starts again from its first part. Your points stay, so win only what is missing.",
    },
    {
      head: "It all comes back",
      text: "Go through a door or lose a dream, and everything there is back, blue notes too. Your points stay. A continue sets them to 0.",
    },
    {
      head: "Spells",
      text: "Big: 3 magic, hits like 3 small ones, flies twice as fast. Free: fall on an enemy with Down held.",
    },
  ];
}

export interface Look {
  mark: string;
  fill: string;
  ink: string;
}
export const LOOKS: Record<Kind, Look> = {
  end: { mark: "E", fill: "#5dff8a", ink: "#000000" },
  part: { mark: "", fill: "#ffe25b", ink: "#000000" },
  bonus: { mark: "B", fill: "#ffb0f0", ink: "#000000" },
  note: { mark: "N", fill: "#58b4ff", ink: "#000000" },
  hidden: { mark: "?", fill: "#ffffff", ink: "#000000" },
};
/** The mark on what brings a hidden note out, and on the line to it. */
export const BRINGER: Look = { mark: "!", fill: "#ff9a5a", ink: "#000000" };

const HOW: Record<How, string> = { stand: "Stand on it", touch: "Touch it", beat: "Beat it" };

export interface Line {
  look: Look;
  text: string;
}
/** The key under the map: a line for each kind of mark on it. */
export function key(at: Place): Line[] {
  const lines: Line[] = [];
  const has = (kind: Kind): boolean => at.spots.some((s) => s.kind === kind);
  if (has("note")) lines.push({ look: LOOKS.note, text: "Blue note" });
  if (has("hidden")) lines.push({ look: LOOKS.hidden, text: "Hidden note" });
  const hows = [...new Set(at.spots.flatMap((s) => (s.by ? [HOW[s.by.how]] : [])))];
  if (hows.length) lines.push({ look: BRINGER, text: `${hows.join(" or ")} for the note` });
  if (has("part")) lines.push({ look: { ...LOOKS.part, mark: "1" }, text: "Door to part" });
  if (has("bonus")) lines.push({ look: LOOKS.bonus, text: "Bonus room" });
  if (has("end")) lines.push({ look: LOOKS.end, text: "World’s end" });
  return lines;
}

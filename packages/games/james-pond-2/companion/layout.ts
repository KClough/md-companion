// The words beside the map and the marks on it. No page in here.
import type { Door, Kind, Place } from "../panels.ts";

export interface Look {
  mark: string;
  fill: string;
  ink: string;
}
export const LOOKS: Record<Kind, Look> = {
  penguin: { mark: "", fill: "#ffffff", ink: "#000000" },
  on: { mark: "E", fill: "#5dff8a", ink: "#000000" },
  out: { mark: "O", fill: "#ffe25b", ink: "#000000" },
  side: { mark: "S", fill: "#7cc8ff", ink: "#000000" },
  again: { mark: "B", fill: "#ff9a7a", ink: "#000000" },
};
const WORDS: Record<Kind, string> = {
  penguin: "Penguin: touch it to free it",
  on: "Exit to the next level",
  out: "Exit to the outside",
  side: "Side room",
  again: "Takes you back",
};

export interface Line {
  look: Look;
  text: string;
}
/** The key under the map: a line for each kind of mark on it. */
export function key(at: Place): Line[] {
  const lines: Line[] = [];
  for (const kind of ["on", "out", "side", "again", "penguin"] as const) {
    const these = at.spots.filter((s) => s.kind === kind);
    if (these.length === 0) continue;
    const text = at.level === 0 ? "Hidden door" : WORDS[kind];
    lines.push({ look: LOOKS[kind], text: these.every((s) => s.waits) ? text + ", once every penguin is free" : text });
  }
  return lines;
}

/** The line that always stands under the map of a level. */
export function count(at: Place): string {
  if (at.penguins > 0) return at.penguins === 1 ? "1 penguin to free" : at.penguins + " penguins to free";
  // A guardian's room has no exit of its own.
  return at.spots.some((s) => s.kind === "on" || s.kind === "out") ? "The exit is open" : "";
}

export const DOOR_LOOKS: Record<Door["is"], { fill: string; ink: string; word: string }> = {
  done: { fill: "#8f8f9c", ink: "#000000", word: "done" },
  open: { fill: "#5dff8a", ink: "#000000", word: "open" },
  shut: { fill: "#d8413a", ink: "#ffffff", word: "shut" },
};

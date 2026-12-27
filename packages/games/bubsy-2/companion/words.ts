// The words of the pages, and how the marks look. Numbers and words only.
import type { Kind } from "../panels.ts";

export interface Look {
  mark: string;
  fill: string;
  ink: string;
  text: string;
}
export const LOOKS: Record<Kind, Look> = {
  out: { mark: "E", fill: "#5dff8a", ink: "#000", text: "The end" },
  way: { mark: "", fill: "#7cc8ff", ink: "#000", text: "A way: stop, press Up" },
  game: { mark: "G", fill: "#e49bff", ink: "#000", text: "Game: stop, press Up" },
  life: { mark: "+", fill: "#ff9ec4", ink: "#000", text: "Life or continue" },
};
export const ORB = "#ffe14a";
export const FLAG = { fill: "#fff", passed: "#5dff8a" };

/** In the plane levels nothing is pressed. */
export const FLY_IN = "A way: fly in";

/** The shop's things, in its order. */
export const GOODS: readonly { name: string; does: string }[] = [
  { name: "Ballzooka shot", does: "Flies the way Bubsy faces." },
  { name: "Smart bomb", does: "Beats every enemy in sight." },
  { name: "Diving suit", does: "Put it on before you touch water: a small game waits there." },
  { name: "Portable hole", does: "Takes you out of the level." },
  { name: "Extra life", does: "One more try." },
];

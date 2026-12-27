// Lemmings: the catalogue line with the hand by touch (touch.ts), the stick and the shoulder
// buttons (pad.ts). It reads the game's memory and presses its buttons; it writes nothing.
import type { GameModule } from "../../machine/src/game.ts";
import { lemmingsGame } from "../catalogue/games.ts";
import { mapButtons } from "./pad.ts";
import { menuInput } from "./touch.ts";

export const game: GameModule = {
  ...lemmingsGame,
  // The game itself never asks for X, Y or Z: they are places for the two buttons that step along the jobs.
  sixButton: true,
  // The shoulders step along the jobs, so running fast goes to the face button A, B and C leave free
  // and rewinding to a press of the left stick.
  defaultButtons: { pad: { X: ["4"], Z: ["5"], fast: ["3"], rewind: ["10"] } },
  buttonNames: {
    A: "Look, with left or right",
    B: "Choose a job, with left or right",
    C: "Give the job",
    Start: "Pause",
    X: "Job before",
    Z: "Next job",
  },
  touchNames: { A: "Look", B: "Jobs", C: "Give", X: "Job -", Z: "Job +" },
  mapButtons,
  menuInput,
};

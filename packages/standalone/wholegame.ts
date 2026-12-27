// The parts of a game that only playing it needs: its widescreen rules, its watcher and its panels.
//
// Run from the source, every game is complete from the start and `wholeGame` does nothing. In the built page the
// first script holds only the list and what is needed to recognise a ROM; each game's other parts are in a script of
// its own (cli/split.ts), and the build replaces `wholeGame` with a function that loads it (cli/join.ts).

import type { KnownGame } from "../games/index.ts";

/** Completes `known`, in place, before it is played or its panels are drawn. Rejects when its script cannot be read. */
export async function wholeGame(_known: KnownGame): Promise<void> {}

/** What the player is told when a game's own script cannot be read. */
export const NOT_WHOLE =
  "A part of the app could not be read. Close the app and open it again. If this stays, install the app again. Your saves are kept.";

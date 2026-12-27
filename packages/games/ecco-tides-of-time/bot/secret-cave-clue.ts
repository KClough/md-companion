// Holds spoilers: the button list for the Secret Cave clue route (secret-cave-clue.md).
//
// Each pair is the buttons held (the console's bits: 1 Up, 2 Down, 4 Left, 8 Right, 16 B, 32 C,
// 64 A, 128 Start) and for how many frames, from power-on: the title, the swim left to the password
// screen, the password typed there, the level's card, then the route. `STEPS` names the frame at
// which each part of the route has been done. Made by scripted button presses, never by a person
// playing, and never by writing the game's memory.

/** The level's public password, typed on the game's own password screen. */
export const PASSWORD = "CHGTEYZE";

export const FRAMES = 4092;

export const STEPS = {
  levelInPlay: 3452,
  beforeSwim: 3512,
  atGlyph: 3589,
  beforeSong: 3601,
  messageShown: 3643,
  messageRead: 3883,
  messageGone: 4002,
  end: 4092,
} as const;

/** Buttons and frames, in turn: 0, 700 is nothing held for 700 frames. */
const LIST: readonly number[] = [
  0, 700, 128, 8, 0, 200, 128, 8, 0, 400, 4, 700, 0, 200, 4, 3, 0, 10, 4, 3, 0, 10, 4, 3, 0, 10, 4, 3, 0, 10, 4, 3, 0, 10, 4, 3, 0, 10, 32,
  3, 0, 20, 8, 3, 0, 10, 8, 3, 0, 10, 8, 3, 0, 10, 8, 3, 0, 10, 8, 3, 0, 10, 32, 3, 0, 20, 4, 3, 0, 10, 32, 3, 0, 20, 2, 3, 0, 10, 32, 3, 0,
  20, 1, 3, 0, 10, 4, 3, 0, 10, 4, 3, 0, 10, 32, 3, 0, 20, 2, 3, 0, 10, 8, 3, 0, 10, 8, 3, 0, 10, 8, 3, 0, 10, 8, 3, 0, 10, 8, 3, 0, 10, 8,
  3, 0, 10, 8, 3, 0, 10, 32, 3, 0, 20, 8, 3, 0, 10, 32, 3, 0, 20, 1, 3, 0, 10, 4, 3, 0, 10, 4, 3, 0, 10, 4, 3, 0, 10, 4, 3, 0, 10, 4, 3, 0,
  10, 4, 3, 0, 10, 4, 3, 0, 10, 4, 3, 0, 10, 32, 3, 0, 20, 128, 3, 0, 300, 128, 40, 0, 160, 64, 40, 0, 127, 6, 40, 38, 1, 6, 24, 4, 7, 5, 5,
  6, 12, 70, 6, 0, 276, 64, 6, 0, 203,
];

/** The same as pairs: the buttons held, and for how many frames. */
export const RUNS: readonly (readonly [number, number])[] = Array.from(
  { length: LIST.length / 2 },
  (_, i) => [LIST[i * 2], LIST[i * 2 + 1]] as const,
);

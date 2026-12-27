// What to hit next and what it pays, read from the game's own counters. Each level opens the gate to the upper room on
// conditions of its own (the routines the table at $650D6 names, one a level); behind it stand a wall and the volume
// knob, which leads to the next level. Beside that the targets round the diamond lead to a bonus stage, in the same six steps on every level.
import { u16, u32 } from "../shared/bytes.ts";
import { ALIVE, AWAY, ball, HITS, kindRecord, LEVEL, lost, type Thing, things } from "./table.ts";

/** The letters under the two consoles: a bit each while it still stands, and which word they are. */
const LETTERS = 0x844c;
/** Not 0 while the letters are GATE. */
const GATE_LETTERS = 0x844d;
/** The way to the bonus stage: 0, 4, 8 ... $14. */
const BONUS = 0x844a;
/** Frames until a letter gets up again (levels 7 to 9). */
const BACK_IN = 0x8418;
/** Not 0 while the diamond's bricks count for the gate (levels 5, 7 and 9). */
const GATE_BRICKS = 0xb465;
const BRICKS_GONE = 0xb497;
const BRICKS = 24;
/** The words across the middle in levels 1 and 6: how far, letters down, cyclops of level 6 gone. */
const WORDS = 0x8448;
const WORD_DOWN = 0xb464;
const CYCLOPS = 0xb463;
/** Set once the gate is open, until the next level. */
const OPEN = 0xb491;
/** Level 4: 8 while the middle of the ramp is red. Level 8: which wave. Level 9: the light on the disc. */
const RAMP_LIGHT = 0x8404;
const WAVE = 0x8446;
const DISC_LIGHT = 0xb461;
/** Points count this many times and once more. */
const TIMES = 0x843a;
/** 4 times the number of extra balls earned by points, and what each takes (packed decimal, $6853C). */
const NEXT_BALL = 0x8436;
const BALLS_AT = 0x6853c;
/** What the volume knob pays on each level (packed decimal, $66ABC). */
const KNOB_PAYS = 0x66abc;

const BEETHOVENS = [0x0e, 0x0f, 0x10, 0x11, 0x15];
const HEADS = [0x4b];
const STILL_HEADS = [0xab];
const BRAINS = [0x5a];
const SPEAKERS = [0xa2, 0xa3];
const TWISTERS = [0x7c];
const SKELETONS = [0x79, 0x7a, 0x7b];
/** The two wheels across the middle, their turns on level 7 (the high byte is set once those are enough, $653F2), and how many. */
const WHEELS = [0x3c];
const TURNS = 0x8410;
const ALL_TURNS = 60;
const CLOWN = [0x90, 0x91, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0x9b];
const WORD = [0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9];
const DISC = [0xac];
const RAMP = [0xaf];
const SIGNS = [0x51, 0x52, 0x53, 0x54];
const CRAIGS = [0x8c, 0x8d, 0x8e, 0x8f];
const WALL = [0x4e, 0x33];
const HOLE = [0x47];
const LETTER_PAYS = 1000;
const BRICK_PAYS = 2000;
/** Where the letters stand, highest bit first. */
const LETTER_X = [0x38, 0x44, 0x50, 0x5c, 0xe8, 0xf4, 0x100, 0x10c];
const LETTER_Y = 0x1f8;
const DIAMOND = { x: 160, y: 562 };
const KNOB = [
  { x: 126, y: 117 },
  { x: 194, y: 117 },
];

export interface Spot {
  x: number;
  y: number;
}

export interface Goal {
  name: string;
  /** What is still to do, in a word or two; "" when there is nothing to count. */
  left: string;
  done: boolean;
  /** One line on how, only where the name does not say it. */
  how?: string;
  /** For each of them and for all of it, before the multiplier. */
  each?: number;
  pays?: number;
  spots: Spot[];
}

export interface Mission {
  level: number;
  gate: "shut" | "open" | "none";
  /** To go on: what opens the gate, or what is behind it. */
  goals: Goal[];
  bonus: Goal | null;
  /** The four 2X signs, while they are up. */
  signs: Goal | null;
  times: number;
  extraBallAt: number | null;
}

const decimal = (value: number): number => Number(value.toString(16));
const bits = (byte: number): number => {
  let n = 0;
  for (let b = byte; b; b &= b - 1) n++;
  return n;
};

/** Null while no ball is in play. */
export function mission(ram: Uint8Array, rom: Uint8Array): Mission | null {
  const level = u16(ram, LEVEL);
  const now = ball(ram);
  if (level > 9 || ram[AWAY] !== 0 || now === null || lost(now)) return null;
  const all = things(ram);
  const at = (kinds: number[]): Spot[] => all.filter((t) => kinds.includes(t.kind)).map(({ x, y }) => ({ x, y }));
  const alive = (kinds: number[]): number => kinds.reduce((n, kind) => n + ram[ALIVE + kind], 0);
  const hits = (kind: number): number => ram[HITS + kind];
  /** What a hit on such a thing pays: the cartridge's own list, in hundreds. */
  const each = (kind: number): number => decimal(u16(rom, kindRecord(rom, kind) + 6)) * 100;
  const step = u16(ram, BONUS);
  const gateLetters = ram[GATE_LETTERS] !== 0;
  const standing = ram[LETTERS];
  const letterSpots = (): Spot[] => (step === 0 ? [] : LETTER_X.filter((_, i) => standing & (0x80 >> i)).map((x) => ({ x, y: LETTER_Y })));
  /** So many of a number. */
  const some = (name: string, gone: number, of: number, spots: Spot[], how?: string, worth?: number): Goal => {
    const done = gone >= of;
    return {
      name,
      left: done ? "" : `${of - gone} of ${of} left`,
      done,
      how: done ? undefined : how,
      each: worth,
      spots: done ? [] : spots,
    };
  };

  const gateGoals = (): Goal[] => {
    const goals: Goal[] = [];
    const bricks = ram[GATE_BRICKS] !== 0;
    // A letter's place is known once the ball has first fallen past the consoles: only then they come up.
    const lettersDone = !gateLetters || bricks;
    const seconds = Math.ceil(u16(ram, BACK_IN) / 60);
    const down = step !== 0 && standing !== 0xff;
    const how: Record<number, string> = {
      1: "One hit drops all four on its side.",
      2: "A hit drops its twin on the other side too.",
      6: down ? `One gets up again in ${seconds} s.` : "One gets up again every 15 s.",
      7: down ? `One gets up again in ${seconds} s.` : "One gets up again every 15 s.",
      8: down ? `They all get up again in ${seconds} s.` : "All down within 20 s of the last hit.",
    };
    const rise = "They rise as the ball falls past them.";
    const letters = (): Goal =>
      some(
        "GATE letters",
        lettersDone ? 8 : 8 - (step === 0 ? 8 : bits(standing)),
        8,
        letterSpots(),
        how[level] ?? (step === 0 ? rise : undefined),
        LETTER_PAYS,
      );
    const diamond = (): Goal => ({
      ...some(
        "Diamond bricks",
        !gateLetters ? BRICKS : bricks ? ram[BRICKS_GONE] : 0,
        BRICKS,
        bricks ? [DIAMOND] : [],
        undefined,
        BRICK_PAYS,
      ),
      pays: 250000,
    });
    if (level !== 0) goals.push(letters());
    if (level === 4 || level === 6 || level === 8) goals.push(diamond());

    const words = u16(ram, WORDS);
    /** Six or twelve letters across the middle: `up` is where their turn comes, two steps on it is over. */
    const word = (name: string, up: number, of: number): Goal =>
      some(
        name,
        words >= up + 8 ? of : words === up + 4 ? Math.min(of, ram[WORD_DOWN]) : 0,
        of,
        words === up + 4 ? at(WORD) : [],
        words === up ? "They rise when the ball is up there." : undefined,
        each(WORD[0]),
      );
    const beethovens = alive(BEETHOVENS);
    if (level === 0) {
      goals.push(some("Dread heads", Math.min(3, hits(STILL_HEADS[0])), 3, at(STILL_HEADS), undefined, each(STILL_HEADS[0])));
      goals.push(word("HEAD letters", 4, 6), word("BANGER letters", 12, 6));
    } else if (level === 1) {
      const done = beethovens === 0;
      goals.push({
        name: "Beethovens",
        left: done ? "" : `${beethovens} left`,
        done,
        how: done && !goals[0].done ? "More come until the letters are down." : undefined,
        each: each(BEETHOVENS[4]),
        spots: at(BEETHOVENS),
      });
    } else if (level === 2) {
      const heads = hits(HEADS[0]);
      goals.push(some("Dread heads", Math.min(6, heads), 6, at(HEADS), undefined, each(HEADS[0])));
      const disc = heads >= 0x10;
      const brains = some("Cyclops brains", disc ? 18 : Math.min(18, hits(BRAINS[0])), 18, at(BRAINS), undefined, each(BRAINS[0]));
      // The disc waits until no more than two are left standing ($651BC).
      const over = alive(BRAINS) - 2;
      goals.push(brains.done && !disc && over > 0 ? { ...brains, done: false, left: `${over} left`, spots: at(BRAINS) } : brains);
      const lights = alive([0x9e]) ? 0 : alive([0x9d]) ? 1 : alive([0x9f]) ? 2 : 0;
      goals.push(some("Lights on the CD", disc ? lights : 0, 3, at([0x9d, 0x9e, 0x9f]), "Blue, then red, then green."));
    } else if (level === 3) {
      const ramp = alive(RAMP) !== 0;
      goals.push({
        name: "Jump the ramp",
        left: ramp ? (u16(ram, RAMP_LIGHT) === 8 ? "now!" : "wait for red") : "",
        done: !ramp,
        how: ramp ? "Shoot it hard while its middle is red." : undefined,
        spots: at(RAMP),
      });
      const clown = ramp || alive(CLOWN) !== 0;
      goals.push({
        name: "The clown",
        left: clown ? "1 left" : "",
        done: !clown,
        how: ramp || !clown ? undefined : "Jump the ramp again and land on him while he is up.",
        spots: at(CLOWN).filter((s) => s.x < 320),
      });
    } else if (level === 4) {
      const speakers = Math.min(6, hits(0xa3));
      const gone = hits(TWISTERS[0]);
      goals.push(some("Speakers", speakers, 6, at(SPEAKERS), undefined, each(SPEAKERS[1])));
      goals.push(some("Twisters", Math.min(12, gone > 6 ? gone - 1 : gone), 12, at(TWISTERS), undefined, each(TWISTERS[0])));
    } else if (level === 5) {
      goals.push(word("MOLTEN targets", 0, 12));
      goals.push(
        some(
          "Cyclops brains",
          words > 8 ? 6 : words === 8 ? Math.min(6, ram[CYCLOPS]) : 0,
          6,
          words === 8 ? at(BRAINS) : [],
          undefined,
          each(BRAINS[0]),
        ),
      );
      goals.push(word("BRUTAL targets", 12, 12));
      goals.push(
        some(
          "Twisters",
          words > 0x14 ? 6 : words === 0x14 ? Math.min(6, hits(TWISTERS[0])) : 0,
          6,
          at(TWISTERS),
          undefined,
          each(TWISTERS[0]),
        ),
      );
      goals.push(word("BRAINS targets", 0x18, 12));
    } else if (level === 6) {
      const turns = u16(ram, TURNS);
      goals.push(
        some(
          "Turns of the wheels",
          Math.min(ALL_TURNS, turns),
          ALL_TURNS,
          at(WHEELS),
          "Roll the ball over the two wheels.",
          each(WHEELS[0]),
        ),
      );
    } else if (level === 7) {
      const wave = u16(ram, WAVE);
      const done = beethovens === 0 && wave >= 4;
      goals.push({ name: "Beethovens", left: done ? "" : `${beethovens} left`, done, each: each(BEETHOVENS[4]), spots: at(BEETHOVENS) });
      const brains = alive(BRAINS);
      goals.push({
        name: "Cyclops brains",
        left: brains > 1 ? `${brains - 1} left` : wave < 4 ? "come next" : "",
        done: wave >= 4 && brains <= 1,
        each: each(BRAINS[0]),
        spots: brains > 1 ? at(BRAINS) : [],
      });
    } else if (level === 8) {
      const gone = hits(0x7b);
      const clown = hits(0x90);
      const light = alive(DISC) === 0 ? 3 : ram[DISC_LIGHT] === 0x42 ? 0 : ram[DISC_LIGHT] === 0x52 ? 1 : 2;
      goals.push(some("Skeletons", gone >= 5 ? 4 : gone, 4, gone >= 5 ? [] : at(SKELETONS)));
      goals.push(some("Light on the disc", gone >= 5 ? light : 0, 3, at(DISC), "Three hits, two seconds or more apart."));
      const here = gone >= 5 && light === 3 && clown === 0;
      goals.push({ name: "The clown", left: clown ? "" : "1 left", done: clown > 0, spots: here ? at(CLOWN) : [] });
      const last = clown < 2 ? 0 : Math.min(2, Math.max(0, gone - 5) + hits(TWISTERS[0]));
      goals.push(some("Last two skeletons", last, 2, clown < 2 ? [] : at([...SKELETONS, ...TWISTERS]), "A twister counts too."));
    }
    // On most levels the gate also waits for the ball to fall to the consoles once more.
    if (goals.every((g) => g.done))
      goals.push({ name: "The gate opens", left: "", done: false, how: "Let the ball fall to the consoles once.", spots: [] });
    return goals;
  };

  const knobGoals = (): Goal[] => {
    const wall = all.find((t: Thing) => t.kind === 0x33);
    const whole = alive(WALL) !== 0;
    // Two hits more on each level, then three that crack it ($5E882).
    const hitsLeft = wall ? level * 2 - u16(ram, wall.at + 0x3a) + 3 - u16(ram, wall.at + 0x3e) : level * 2 + 3;
    const goals: Goal[] = [
      {
        name: "Wall under the knob",
        left: !whole ? "" : hitsLeft <= 0 ? "breaking" : hitsLeft === 1 ? "1 hit" : `${hitsLeft} hits`,
        done: !whole,
        each: each(WALL[0]),
        pays: 250000,
        spots: at(WALL),
      },
      {
        name: "The volume knob",
        left: "next level",
        done: false,
        how: "Hit its left or right side, hard.",
        pays: decimal(u32(rom, KNOB_PAYS + level * 4)),
        spots: whole ? [] : KNOB,
      },
    ];
    // Level 5 sends four of the goalkeepers at once; all of them are worth a ball ($5EEAE).
    const craigs = [0x84f8, 0x84fc, 0x8500, 0x8504].some((a) => u32(ram, a) !== 0);
    if (level === 4 && craigs) goals.push(some("Craigs: extra ball", Math.min(4, hits(0x8c) + hits(0x8f)), 4, at(CRAIGS)));
    return goals;
  };

  const bonusGoal = (): Goal | null => {
    if (gateLetters) return null;
    const letters = (name: string, pays: number): Goal => ({
      ...some(name, 8 - bits(standing), 8, letterSpots(), undefined, LETTER_PAYS),
      pays,
    });
    const bricks = (name: string, each: number, pays: number): Goal => ({
      ...some(name, ram[BRICKS_GONE], BRICKS, [DIAMOND], undefined, each),
      pays,
    });
    if (step === 0)
      return {
        name: "ROCK ROLL letters",
        left: "8 of 8 left",
        done: false,
        how: "They rise as the ball falls past them.",
        each: LETTER_PAYS,
        pays: 75000,
        spots: [],
      };
    if (step === 4) return letters("ROCK ROLL letters", 75000);
    if (step === 8) return bricks("Diamond bricks", BRICK_PAYS, 150000);
    if (step === 0xc) return bricks("Bricks, second layer", 3000, 75000);
    if (step === 0x10) return letters("JUMP RAMP letters", 100000);
    if (step === 0x14)
      return { name: "Shoot up the ramp", left: "bonus stage", done: false, how: "It is in the diamond.", pays: 150000, spots: at(HOLE) };
    return null;
  };

  const signs = at(SIGNS);
  const open = ram[OPEN] !== 0;
  const times = u16(ram, TIMES) + 1;
  const won = u16(ram, NEXT_BALL);
  return {
    level: level + 1,
    gate: level === 9 ? "none" : open ? "open" : "shut",
    goals: level === 9 || open ? knobGoals() : gateGoals(),
    bonus: bonusGoal(),
    signs: signs.length
      ? {
          name: `${times + 1}X signs`,
          left: `${signs.length} of 4 left`,
          done: false,
          how: `All four: every point counts ${times + 1} times.`,
          spots: signs,
        }
      : null,
    times,
    extraBallAt: won <= 0x14 ? decimal(u32(rom, BALLS_AT + won)) : null,
  };
}

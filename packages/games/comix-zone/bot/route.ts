// This file holds spoilers: it follows the written way through the game's first page.
//
// Each step presses buttons through the pilot and then checks what the route says must be true.
// A step that does not go as written stops the run and is reported by its number.

import type { Genesis } from "../../../machine/src/genesis.ts";
import { enemies, FULL_HEALTH, health, itemSlots, MUTANT, panel } from "../memory.ts";
import { hero } from "../memory.ts";
import { BRUISER, CAGE, CAGE_STAND, CLINGER, CRATE, DRUM, HATCH, LEAPER, MANHOLE, PLAIN_DRUM, Pilot, SWITCH } from "./pilot.ts";

export interface StepResult {
  /** The step's number in the route ("3", "D1"). */
  step: string;
  ok: boolean;
  /** What was found, in a few words and numbers. */
  note: string;
  /** The machine's frame count when the step ended. */
  frame: number;
}

interface Step {
  step: string;
  /** `seen` carries what an earlier step noted for a later one (where the manhole lies). */
  run(pilot: Pilot, seen: Record<string, number>): { ok: boolean; note: string };
}

const start: Step[] = [
  {
    step: "1",
    run(p) {
      const reached = p.reachFirstPanel();
      return { ok: reached && health(p.ram) === FULL_HEALTH && panel(p.ram) === 0, note: `health ${health(p.ram)}, panel ${panel(p.ram)}` };
    },
  },
  {
    step: "2",
    run(p) {
      const full = p.pickUpAll();
      const kinds = itemSlots(p.ram);
      return {
        ok: full === 3 && kinds.join() === [0x3004, 0x3005, 0x3002].join(),
        note: `slots ${kinds.map((k) => k.toString(16)).join(" ")}`,
      };
    },
  },
];

/** The first four panels by the right-hand exit (the route's steps 1 to 10). */
export const FIRST_PAGE: Step[] = [
  ...start,
  {
    step: "3",
    run(p) {
      const there = p.toPanel(1);
      const end = there ? p.fight() : "limit";
      return { ok: there && end === "won" && panel(p.ram) === 1, note: `panel ${panel(p.ram)}, fight ${end}, health ${health(p.ram)}` };
    },
  },
  {
    step: "4",
    run(p, seen) {
      const there = p.toPanel(2);
      const cover = p.solid(MANHOLE);
      if (cover) seen.manhole = cover.x;
      return {
        ok: there && !!p.solid(DRUM) && enemies(p.ram).length === 1,
        note: `panel ${panel(p.ram)}, drum ${p.solid(DRUM) ? "stands" : "missing"}`,
      };
    },
  },
  {
    step: "5",
    run(p) {
      const drum = p.solid(DRUM);
      if (!drum) return { ok: false, note: "no drum" };
      let charges = 0;
      while (p.solid(DRUM) && charges < 6) {
        const d = p.solid(DRUM)!;
        p.walkTo(d.x - 30, 12, 200);
        p.hold("Right", 6);
        p.hold("Right+A", 4);
        p.wait(40);
        charges++;
      }
      p.wait(60);
      return { ok: !p.solid(DRUM), note: `charges ${charges}, health ${health(p.ram)}` };
    },
  },
  {
    step: "6",
    run(p) {
      p.hold("Left", 20);
      p.hold("Right+B", 30);
      p.wait(20);
      const end = p.fight();
      return { ok: end === "won", note: `fight ${end}, health ${health(p.ram)}` };
    },
  },
  {
    step: "7",
    run(p) {
      const presses = p.solid(MANHOLE) ? p.breakSolid(MANHOLE, "Down+A", 26) : 0;
      return { ok: presses >= 0 && !p.solid(MANHOLE), note: `presses ${presses}` };
    },
  },
  {
    step: "8",
    run(p, seen) {
      // The hole the cover leaves is not a record of its own: walk to where the cover lay.
      const walked = seen.manhole !== undefined && p.walkTo(seen.manhole, 8);
      // The hole opens a moment after the cover breaks: press again until the drop begins.
      for (let tries = 0; tries < 8 && panel(p.ram) !== 3; tries++) {
        p.hold("Down", 20);
        for (let f = 0; f < 90 && panel(p.ram) !== 3; f++) p.frame();
      }
      p.wait(180);
      return {
        ok: walked && panel(p.ram) === 3 && !!p.solid(CAGE),
        note: `panel ${panel(p.ram)}, cage ${p.solid(CAGE) ? "stands" : "missing"}`,
      };
    },
  },
  {
    step: "9",
    run(p) {
      const before = health(p.ram);
      const presses = p.breakSolid(CAGE, "A", 40);
      return { ok: presses > 0, note: `punches ${presses}, health ${before} to ${health(p.ram)}` };
    },
  },
  {
    step: "10",
    run(p) {
      const stand = p.solid(CAGE_STAND);
      if (!stand) return { ok: false, note: "no stand" };
      const before = health(p.ram);
      p.walkTo(stand.x + 40, 8, 120);
      p.hold("Left", 2);
      p.hold("A", 4);
      p.wait(60);
      return { ok: !!p.solid(CAGE_STAND), note: `health ${before} to ${health(p.ram)}` };
    },
  },
];

/**
 * One defeat without leaving the first panel (the route's D1): the hero's own dynamite, then paper
 * planes that fly back into him. Used again after each continue, as the page starts afresh.
 */
export const DEFEAT_STEP: Step = {
  step: "D1",
  run(p) {
    const start = p.machine.frame;
    // The third slot holds the dynamite: use it and stand in the blast.
    p.tap("Z", 6, 300);
    // A plane cannot be folded with a fifth of a bar or less; each one takes health and then returns.
    for (let planes = 0; planes < 6 && health(p.ram) > 0; planes++) {
      p.hold("A", 130);
      for (let f = 0; f < 240 && health(p.ram) > 0; f++) p.frame();
    }
    return { ok: health(p.ram) <= 0, note: `health ${health(p.ram)} after ${p.machine.frame - start} frames` };
  },
};

/** To a defeat in the first panel (the route's steps 1 and 2, then D1). */
export const DEFEAT: Step[] = [...start, DEFEAT_STEP];

const feet = (p: Pilot): number => hero(p.ram)?.y ?? 0;

/** Barges every burning drum near the hero away, as step 5 does. Returns the charges used. */
function bargeDrums(p: Pilot): number {
  let charges = 0;
  while (p.solid(DRUM) && charges < 8) {
    const d = p.solid(DRUM)!;
    p.walkTo(d.x - 30, 12, 200);
    p.hold("Right", 6);
    p.hold("Right+A", 4);
    p.wait(40);
    charges++;
  }
  p.wait(60);
  return charges;
}

/**
 * The page's lower way on, from the end of step 9 (the cage is broken, the rat is loose): down
 * through the fourth panel's three rooms, the fifth and the sixth, into the page's last panel.
 */
export const ON_FROM_CAGE: Step[] = [
  {
    step: "11",
    run(p) {
      p.hold("Left+B", 14);
      p.hold("Left", 30);
      p.wait(20);
      const on = feet(p);
      let presses = 0;
      while (feet(p) < 500 && presses < 8) {
        p.hold("Down", 12);
        p.wait(70);
        presses++;
      }
      return { ok: on < 340 && feet(p) > 500 && feet(p) < 600, note: `on the table at ${on}, ${presses} presses, feet at ${feet(p)}` };
    },
  },
  {
    step: "12",
    run(p) {
      let waited = 0;
      while (p.find(SWITCH)?.move !== 1 && waited < 600) {
        p.frame();
        waited++;
      }
      const pulled = p.find(SWITCH)?.move === 1;
      const hatch = p.find(HATCH);
      if (hatch) p.walkTo(hatch.x, 4, 300);
      p.wait(90);
      return { ok: pulled && feet(p) > 700, note: `the rat pulled the switch after ${waited} frames, feet at ${feet(p)}` };
    },
  },
  {
    step: "13",
    run(p) {
      const before = health(p.ram);
      const presses = p.breakSolid(PLAIN_DRUM, "A", 34, 80);
      return { ok: presses > 0, note: `punches ${presses}, health ${before} to ${health(p.ram)}` };
    },
  },
  {
    step: "14",
    run(p) {
      p.walkTo(650, 8, 300);
      let waited = 0;
      while (!p.find(CLINGER) && waited < 600) {
        p.frame();
        waited++;
      }
      const end = p.uppercut(CLINGER, 650, 100);
      return { ok: end === "won", note: `fight ${end}, health ${health(p.ram)}` };
    },
  },
  {
    step: "15",
    run(p) {
      const there = p.toPanel(4, "Left");
      return { ok: there, note: `panel ${panel(p.ram)}` };
    },
  },
  {
    step: "16",
    run(p) {
      const end = p.uppercut(LEAPER);
      return { ok: end === "won", note: `fight ${end}, health ${health(p.ram)}` };
    },
  },
  {
    step: "17",
    run(p) {
      const there = p.toPanel(5, "Left");
      return { ok: there, note: `panel ${panel(p.ram)}` };
    },
  },
  {
    step: "18",
    run(p) {
      const lever = p.find(SWITCH);
      if (!lever || !p.find(CRATE)) return { ok: false, note: "no switch or no crate" };
      // Walking into the crate pushes it: the hero stops when it stands under the switch.
      // (Its record cannot be read in every frame while it slides.)
      let crate = p.find(CRATE)?.x ?? 0;
      for (let f = 0; f < 600 && crate > lever.x; f++) {
        p.frame("Left");
        crate = p.find(CRATE)?.x ?? crate;
      }
      p.wait(10);
      crate = p.find(CRATE)?.x ?? crate;
      p.hold("Left+B", 6);
      p.wait(60);
      const up = feet(p);
      p.hold("A", 6);
      p.wait(90);
      return { ok: p.find(SWITCH)?.move === 1, note: `crate at ${crate}, switch at ${lever.x}, feet at ${up} on it` };
    },
  },
  {
    step: "19",
    run(p) {
      const hatch = p.find(HATCH);
      p.walkTo(hatch ? hatch.x : 135, 4, 300);
      p.wait(120);
      return { ok: feet(p) > 900, note: `feet at ${feet(p)}` };
    },
  },
  {
    step: "20",
    run(p) {
      const charges = bargeDrums(p);
      return { ok: charges > 0 && !p.solid(DRUM), note: `charges ${charges}, health ${health(p.ram)}` };
    },
  },
  {
    step: "21",
    run(p) {
      const grate = p.solid(MANHOLE);
      if (!grate) return { ok: false, note: "no grate" };
      const presses = p.breakSolid(MANHOLE, "A", 34, 30);
      return { ok: presses > 0, note: `punches ${presses}` };
    },
  },
  {
    step: "22",
    run(p) {
      const there = p.toPanel(6, "Right");
      return { ok: there, note: `panel ${panel(p.ram)}, health ${health(p.ram)}` };
    },
  },
];

/**
 * The page's upper way on, from the end of step 3 (the second panel's fight is won): down from
 * the second panel through three panels of its own, into the fifth, where the lower way joins.
 */
export const UPPER_WAY: Step[] = [
  {
    step: "U1",
    run(p) {
      const walked = p.walkTo(529, 6);
      for (let tries = 0; tries < 4 && panel(p.ram) !== 7; tries++) {
        p.hold("Down", 20);
        for (let f = 0; f < 90 && panel(p.ram) !== 7; f++) p.frame();
      }
      p.wait(150);
      return { ok: walked && panel(p.ram) === 7 && !!p.solid(PLAIN_DRUM), note: `panel ${panel(p.ram)}` };
    },
  },
  {
    step: "U2",
    run(p) {
      const before = health(p.ram);
      const presses = p.breakSolid(PLAIN_DRUM, "A", 34, 80);
      return { ok: presses > 0, note: `punches ${presses}, health ${before} to ${health(p.ram)}` };
    },
  },
  {
    step: "U3",
    run(p) {
      const there = p.toPanel(8, "Left");
      p.wait(240);
      return { ok: there && !!p.solid(MANHOLE), note: `panel ${panel(p.ram)}, cage ${p.solid(CAGE) ? "stands" : "missing"}` };
    },
  },
  {
    step: "U4",
    run(p) {
      const end = p.fight(9000, 150, [MUTANT, BRUISER]);
      // The fight's kicks may have broken the cage already.
      const punches = p.solid(CAGE) ? p.breakSolid(CAGE, "A", 40) : 0;
      return { ok: end === "won" && punches >= 0 && !p.solid(CAGE), note: `fight ${end}, punches ${punches}, health ${health(p.ram)}` };
    },
  },
  {
    step: "U5",
    run(p, seen) {
      const cover = p.solid(MANHOLE);
      if (!cover) return { ok: false, note: "no cover" };
      seen.hole = cover.x;
      const presses = p.breakSolid(MANHOLE, "Down+A", 26, 20);
      return { ok: presses > 0, note: `presses ${presses}` };
    },
  },
  {
    step: "U6",
    run(p, seen) {
      // With three full slots Down on the hole only swaps an item for the rat lying there, and back.
      p.walkTo(seen.hole, 8);
      p.wait(10);
      const full = itemSlots(p.ram).filter(Boolean).length;
      for (let i = 0; i < 3; i++) {
        p.hold("Down", 20);
        p.wait(90);
      }
      const stuck = panel(p.ram) === 8;
      // One item used up (the first slot), then Down twice: the rat, then the drop.
      p.tap("X", 6, 120);
      p.walkTo(seen.hole, 8);
      p.wait(10);
      for (let tries = 0; tries < 2 && panel(p.ram) !== 9; tries++) {
        p.hold("Down", 20);
        for (let f = 0; f < 90 && panel(p.ram) !== 9; f++) p.frame();
      }
      p.wait(240);
      return { ok: full === 3 && stuck && panel(p.ram) === 9, note: `slots full ${full}, stuck ${stuck}, panel ${panel(p.ram)}` };
    },
  },
  {
    step: "U7",
    run(p) {
      p.walkTo(400, 8, 400);
      let waited = 0;
      while (!p.find(LEAPER) && waited < 600) {
        p.frame();
        waited++;
      }
      const end = p.uppercut(LEAPER);
      return { ok: end === "won", note: `fight ${end}, health ${health(p.ram)}` };
    },
  },
  {
    step: "U8",
    run(p) {
      const walked = p.walkTo(512, 6);
      for (let tries = 0; tries < 4 && panel(p.ram) !== 4; tries++) {
        p.hold("Down", 20);
        for (let f = 0; f < 90 && panel(p.ram) !== 4; f++) p.frame();
      }
      p.wait(60);
      return { ok: walked && panel(p.ram) === 4, note: `panel ${panel(p.ram)}, health ${health(p.ram)}` };
    },
  },
];

/** Step 2 alone: after a continue the page starts again with its three things on the floor. */
export const PICK_UP: Step = start[1];

export interface FollowOptions {
  pilot?: Pilot;
  /** What earlier steps noted, when the run starts part of the way through. */
  seen?: Record<string, number>;
  /** Called after each step that went as written (a check keeps a saved state here). */
  onStep?: (result: StepResult, seen: Record<string, number>) => void;
}

/** Follows the steps in order; stops at the first that does not go as written. */
export function follow(machine: Genesis, steps: readonly Step[], options: FollowOptions = {}): StepResult[] {
  const pilot = options.pilot ?? new Pilot(machine);
  const seen = options.seen ?? {};
  const results: StepResult[] = [];
  for (const s of steps) {
    const { ok, note } = s.run(pilot, seen);
    const result = { step: s.step, ok, note, frame: machine.frame };
    results.push(result);
    if (!ok) break;
    options.onStep?.(result, seen);
  }
  return results;
}

/** The steps from `first` to `last` of a route, by their numbers. */
export function part(steps: readonly Step[], first: string, last: string): Step[] {
  const from = steps.findIndex((s) => s.step === first);
  const to = steps.findIndex((s) => s.step === last);
  if (from < 0 || to < from) throw new Error(`no steps ${first} to ${last}`);
  return steps.slice(from, to + 1);
}

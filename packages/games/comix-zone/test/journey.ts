// One run of the written route on a release, by button presses, kept for the checks that start
// from it: the result of every step, every change to health on the way, and saved states at the
// ends of the steps other checks branch from.

import type { Genesis } from "../../../machine/src/genesis.ts";
import type { RomPatch } from "../../../machine/src/patch.ts";
import { decodeState, encodeState } from "../../../machine/src/state.ts";
import { Pilot } from "../bot/pilot.ts";
import { FIRST_PAGE, follow, type StepResult } from "../bot/route.ts";
import { type Copy, power } from "./copies.ts";
import { type Entry, Ledger } from "./ledger.ts";

export interface Journey {
  results: StepResult[];
  entries: Entry[];
  /** A saved state at the end of each step that went as written, by step number. */
  states: Map<string, Uint8Array>;
  /** What the steps noted for later ones, as it stood at the end of each step. */
  seen: Map<string, Record<string, number>>;
}

const journeys = new Map<string, Journey>();

/** The route on this release in the plain game (once per release and test run). */
export function journey(copy: Copy): Journey {
  let j = journeys.get(copy.name);
  if (j) return j;
  const machine = power(copy);
  const ledger = new Ledger(machine, copy.name);
  const states = new Map<string, Uint8Array>();
  const seen = new Map<string, Record<string, number>>();
  const results = follow(machine, FIRST_PAGE, {
    onStep(result, noted) {
      states.set(result.step, encodeState(machine.snapshot()));
      seen.set(result.step, { ...noted });
    },
  });
  j = { results, entries: ledger.entries, states, seen };
  journeys.set(copy.name, j);
  return j;
}

export interface Branch {
  machine: Genesis;
  pilot: Pilot;
  ledger: Ledger;
  seen: Record<string, number>;
}

/** A machine at the end of a step of the plain journey, with a Tweak's patch put on (or none). */
export function branch(copy: Copy, from: Journey, step: string, patch: RomPatch | null): Branch {
  const state = from.states.get(step);
  if (!state) throw new Error(`${copy.name}: the journey did not reach the end of step ${step}`);
  const machine = power(copy);
  machine.restore(decodeState(state) as ReturnType<Genesis["snapshot"]>);
  if (patch) {
    const result = machine.applyPatch(patch);
    if (result !== "done") throw new Error(`${copy.name}: ${patch.id} was ${result}`);
  }
  return { machine, pilot: new Pilot(machine), ledger: new Ledger(machine, copy.name), seen: { ...from.seen.get(step) } };
}

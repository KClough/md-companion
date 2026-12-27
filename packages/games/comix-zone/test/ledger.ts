// A record of every change to the hero's health while a check plays, made by looking only: a
// hook before and after each routine that takes or gives health reads the value both times.

import type { Genesis } from "../../../machine/src/genesis.ts";
import { HEALTH, REC, s16, u16 } from "../memory.ts";
import { SITES, type Sites } from "../sites.ts";

export interface Entry {
  frame: number;
  what: "landed" | "hurt" | "plane" | "special" | "drink";
  /** What the hero hit, or what hit him (a record's kind); 0 where it does not apply. */
  kind: number;
  /** The strength of the hero's move ("landed" only). */
  strength: number;
  /** True when the game takes no cost for this attack: its word at $FFBF60 or its no-damage switch is set ("landed" only). */
  waived: boolean;
  before: number;
  after: number;
}

export class Ledger {
  readonly entries: Entry[] = [];

  constructor(machine: Genesis, name: keyof typeof SITES) {
    const sites: Sites = SITES[name];
    const ram = machine.ram;
    const open = new Map<string, Entry>();
    const watch = (what: Entry["what"], read: () => { kind: number; strength: number; waived?: boolean }) => {
      const site = sites[what];
      machine.onExec(site.at, () => {
        open.set(what, { frame: machine.frame, what, waived: false, ...read(), before: s16(ram, HEALTH), after: 0 });
      });
      machine.onExec(site.after, () => {
        const entry = open.get(what);
        if (!entry) return;
        open.delete(what);
        entry.after = s16(ram, HEALTH);
        this.entries.push(entry);
      });
    };
    const a = (n: number) => machine.cpu.r[8 + n] & 0xffff;
    watch("landed", () => ({
      kind: u16(ram, a(3) + REC.kind),
      strength: u16(ram, a(0) + REC.strength),
      waived: u16(ram, 0xbf60) !== 0 || ram[0xbee7] !== 0,
    }));
    watch("hurt", () => ({ kind: u16(ram, a(3) + REC.kind), strength: 0 }));
    watch("plane", () => ({ kind: 0, strength: 0 }));
    watch("special", () => ({ kind: 0, strength: 0 }));
    watch("drink", () => ({ kind: 0, strength: 0 }));
  }

  /** The entries of one kind of change. */
  of(what: Entry["what"]): Entry[] {
    return this.entries.filter((e) => e.what === what);
  }
}

/** What an attack that landed costs in the plain game: see the routine in houserules.ts. */
export function plainCost(entry: Entry): number {
  if (entry.waived) return 0;
  if (entry.strength === 0x100) return 0x20;
  return entry.kind >> 12 === 1 ? entry.strength : 0;
}

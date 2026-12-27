// A part the player is saving for: marked in the shop, one at a time, kept in the playthrough's log
// (core/session/planner.ts) until it is dropped or aboard. Pure sums on what the shops ask (choice.ts).

import type { PortFacts, PortNow } from "./choice.ts";

export interface Goal {
  /** "engines:3", "weapons:4", "pods:5" or "kit:2": the part, and its class, number in the shop's list, or how many. */
  id: string;
  name: string;
  /** MU it takes now, what the old part brings taken off. */
  cost: number;
  mu: number;
  /** Tenths of a cubic metre free in the hold. */
  room: number;
  /** The old part is sold for it. */
  sells: boolean;
  done: boolean;
}

const POD_PRICE = 500; // ROM $15AA8
const POD_ROOM = 500;
const PART_WORDS = { engines: "Engines", shields: "Shields", armor: "Armor" } as const;

export function goalOf(f: PortFacts, now: PortNow, id: string): Goal | null {
  const [part, text] = id.split(":"),
    n = Number(text);
  if (!text || !Number.isInteger(n)) return null;
  const goal = (name: string, cost: number, done: boolean, sells = false): Goal => ({
    id,
    name,
    cost,
    mu: now.mu,
    room: Math.max(0, now.pods * POD_ROOM - now.used),
    sells,
    done,
  });
  if (part === "engines" || part === "shields" || part === "armor") {
    const t = f[part][n - 1],
      fitted = now[part];
    return t ? goal(`${PART_WORDS[part]} class ${n}`, t.buy - (f[part][fitted - 1]?.sell ?? 0), fitted >= n, fitted > 0) : null;
  }
  if (part === "weapons") return f.weapons[n] ? goal(f.weapons[n].name, f.weapons[n].buy, (now.weapons & (1 << n)) !== 0) : null;
  if (part === "kit") return f.kit[n] ? goal(f.kit[n].name, f.kit[n].price, (now.kit & (1 << n)) !== 0) : null;
  return part === "pods" ? goal("Cargo pod", POD_PRICE * Math.max(1, n - now.pods), now.pods >= n) : null;
}

/** Ore the Scan has named on a planet the ship can land on: what it sells for, where, and how far in map squares. */
export interface KnownOre {
  name: string;
  price: number;
  where: string;
  away: number | null;
}

const mu = (n: number) => n.toLocaleString("en-US");
const cubic = (tenths: number) => (tenths / 10).toFixed(1);
/** How far, and no word of the fuel: that is for the player to weigh. */
const where = (o: KnownOre) =>
  `${o.where}${o.away == null ? "" : o.away < 0.5 ? ", in this system" : `, ${Math.max(1, Math.round(o.away))} map squares away`}`;

/** The one line; `aboard`: what the ore in the hold sells for, the fuel left out. */
export function sayGoal(g: Goal, aboard: number, known: readonly KnownOre[]): string {
  const short = g.cost - g.mu;
  if (short <= 0) return `${g.name}: you can pay for it now${g.sells ? ", with the old one sold" : ""}.`;
  const said = [`${g.name}: ${mu(short)} MU short.`],
    rest = short - aboard;
  if (aboard > 0) said.push(`The ore aboard brings ${mu(aboard)}${rest <= 0 ? ": enough" : ""}.`);
  if (rest > 0 && known.length) {
    const takes = (o: KnownOre) => Math.ceil((rest * 10) / o.price),
      far = (o: KnownOre) => o.away ?? Number.POSITIVE_INFINITY;
    const pays = known.filter((o) => takes(o) <= g.room).sort((a, b) => far(a) - far(b) || b.price - a.price)[0],
      dearest = [...known].sort((a, b) => b.price - a.price || far(a) - far(b))[0];
    said.push(
      pays
        ? `${cubic(takes(pays))} cubic metres of ${pays.name} would pay the rest: ${where(pays)}.`
        : g.room < 10
          ? "The hold is full."
          : `The ${cubic(g.room)} cubic metres of room left, full of ${dearest.name}, bring ${mu(Math.floor((g.room * dearest.price) / 10))}: ${where(dearest)}.`,
    );
  }
  return said.join(" ");
}

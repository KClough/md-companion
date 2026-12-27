// Speedball 2's two choices that cost money, before and after: ten points of training in the gym, for a
// man, a line of three or all twelve; and a man on the market beside the one he would replace. Pure.

import type { CompareCell, CompareRow, CompareTable } from "../shared/comparetable.ts";
import { u16, u32 } from "../shared/bytes.ts";
import {
  ATT,
  BUTTONS_ROM,
  DEF,
  FIGURES,
  GROUPS,
  PLACES,
  POW,
  RAM,
  RIVAL_SQUAD_ROM,
  SQUAD_ROM,
  STA,
  readMarket,
  readMoney,
  readRival,
  readSquad,
} from "./facts.ts";
import type { Man } from "./facts.ts";
import { MEANINGS, STEP, effects, gymLimit, limitOf, prices, worth } from "./rules.ts";
import type { Effect } from "./rules.ts";

export interface SpeedballCompare extends CompareTable {
  kind: "gym" | "market";
}

export const credits = (n: number): string => (n < 0 ? "-" : "") + Math.abs(n).toLocaleString("en-US");
const cell = (now: string, after: string, dir: number): CompareCell => ({ now, after, dir });
const figure = (label: string, now: number, after: number, what?: string): CompareRow => ({
  label,
  ...(what ? { what } : {}),
  cells: [cell(String(now), String(after), Math.sign(after - now))],
});
const mean = (list: number[]) => Math.floor(list.reduce((n, x) => n + x, 0) / list.length);

/** The three men of a line. */
export const line = (squad: Man[], group: number): Man[] => squad.slice(group * 3, group * 3 + 3);

/** The figures a club's nine on the pitch have between them, for the sums against them. */
export const foeFigures = (groups: number[][]): number[] => FIGURES.map((_, i) => mean(groups.slice(0, 3).map((g) => g[i]!)));

/** The same for the player's own nine. */
export const squadFigures = (squad: Man[]): number[] => FIGURES.map((_, i) => mean(squad.slice(0, 9).map((m) => m.figures[i]!)));

function effectRows(before: Effect[], after: Effect[]): CompareRow[] {
  return before.map((b, i) => {
    const a = after[i]!;
    return { label: b.label, cells: [cell(b.value, a.value, Math.sign(a.size - b.size) * b.better)] };
  });
}

/** The figures whose sums depend on the other side. */
const AGAINST = new Set<number>([ATT, DEF, POW, STA]);

/** The routine behind the gym's ALL button: ten points of all eight figures. */
const ALL_ROUTINE = 0x62fe;

export function gymCompare(ram: Uint8Array, rom: Uint8Array): SpeedballCompare | null {
  const table = u32(ram, RAM.gymSquad);
  const squad = table === SQUAD_ROM || table === RIVAL_SQUAD_ROM ? readSquad(ram, rom, table) : null;
  if (!squad) return null;
  const price = prices(rom);
  const buttons = Array.from({ length: 8 }, (_, i) => u32(rom, BUTTONS_ROM + i * 4));
  const button = u32(ram, RAM.key);
  const all = button > 0 && button < rom.length - 12 && u32(rom, button + 8) === ALL_ROUTINE;
  const chosen = buttons.indexOf(u32(ram, RAM.button));
  if (!all && chosen < 0) return null;
  const kind = u16(ram, RAM.whoKind);
  const who = u16(ram, RAM.who);
  if (kind > 2 || (kind === 0 && who > 11) || (kind === 1 && who > 3)) return null;
  const men = kind === 0 ? [squad[who]!] : kind === 1 ? line(squad, who) : squad;
  const figures = all ? FIGURES.map((_, i) => i) : [chosen];
  const purse = readMoney(ram).bank;
  let limit = gymLimit(squad, ram);
  // The game trains the men one by one and works the limit out again for each. It asks for the money of all of
  // them first, and takes it only for those who gain.
  const after = squad.map((m) => ({ ...m, figures: [...m.figures] }));
  let cost = 0;
  let short = false;
  let held = 0;
  let bought = 0;
  for (const f of figures) {
    if (price[f]! * men.length > purse - cost) {
      short = true;
      break;
    }
    bought++;
    for (const m of men) {
      const i = squad.indexOf(m);
      limit = gymLimit(after, ram);
      if (after[i]!.figures[f]! < limitOf(m, f, limit)) {
        after[i]!.figures[f]! += STEP;
        cost += price[f]!;
      } else held++;
    }
  }
  const newMen = men.map((m) => after[squad.indexOf(m)]!);
  const asked = figures.reduce((n, f) => n + price[f]!, 0) * men.length;
  const rows: CompareRow[] = [];
  if (all) {
    for (const f of figures) rows.push(figure(FIGURES[f]!, mean(men.map((m) => m.figures[f]!)), mean(newMen.map((m) => m.figures[f]!))));
  } else if (kind === 2) {
    for (const [g, name] of GROUPS.entries())
      rows.push(figure(name, mean(line(squad, g).map((m) => m.figures[chosen]!)), mean(line(after, g).map((m) => m.figures[chosen]!))));
  } else {
    for (const [i, m] of men.entries())
      rows.push(figure(kind ? m.name : FIGURES[chosen]!, m.figures[chosen]!, newMen[i]!.figures[chosen]!));
  }
  const rival = readRival(ram);
  if (!all && rival) {
    const foe = foeFigures(rival.groups);
    const keeper = kind === 0 && who === 0;
    const value = (list: Man[]) => mean(list.map((m) => m.figures[chosen]!));
    rows.push(...effectRows(effects(chosen, value(men), foe, keeper), effects(chosen, value(newMen), foe, keeper)));
  }
  const name = kind === 0 ? men[0]!.name : kind === 1 ? GROUPS[who]! : "Team";
  const full = held === men.length * figures.length;
  const top = men.length === 1 && !all ? limitOf(men[0]!, chosen, limit) : limit;
  const weakest = `The limit is ${limit} now: 30 over your weakest line.`;
  const star = "A man from the market trains only back to the figures he came with.";
  return {
    kind: "gym",
    title: all ? `${name}: all eight` : `${name}: ${FIGURES[chosen]!}`,
    sub: kind === 0 ? PLACES[who]! : `${men.length} men`,
    price: `Costs ${credits(bought ? cost : asked)}`,
    purse: `Bank ${credits(purse)}`,
    short,
    layout: "one",
    heads: rows.length ? ["Now", "After"] : [],
    rows,
    verdict: short
      ? bought
        ? `Money for the first ${bought} of 8 only.`
        : `Not enough money: ${credits(price[figures[0]!]! * men.length - purse)} short.`
      : full
        ? `No more to gain here: ${men.length === 1 && !all ? `he is at his limit, ${top}` : "all at their limit"}.`
        : `${credits(purse - cost)} left. ${all ? "Every figure up ten." : held ? `${men.length - held} of ${men.length} gain; the rest are at their limit.` : `Limit ${top}.`}`,
    tone: short || full ? -1 : 1,
    notes: [
      ...(all ? [] : [MEANINGS[chosen]! + (rival && AGAINST.has(chosen) ? ` Here against ${rival.name}.` : "")]),
      men.length === 1 && men[0]!.own ? star : weakest,
    ],
  };
}

export function marketCompare(ram: Uint8Array, rom: Uint8Array): SpeedballCompare | null {
  const squad = readSquad(ram, rom);
  const market = readMarket(ram, rom);
  const star = market[u16(ram, RAM.who)];
  const slot = u16(ram, RAM.row) * 3 + u16(ram, RAM.column);
  const mine = squad?.[slot];
  if (!squad || !star?.here || !mine) return null;
  const price = prices(rom);
  const cost = worth(star, price, ram) - worth(mine, price, ram);
  const purse = readMoney(ram).bank;
  const group = Math.floor(slot / 3);
  const fits = group === 3 || group === star.group;
  const short = cost > purse;
  const better = FIGURES.filter((_, i) => star.figures[i]! > mine.figures[i]!).length;
  return {
    kind: "market",
    title: `${star.name} for ${mine.name}`,
    sub: `${GROUPS[star.group]!}. Place: ${PLACES[slot]!}`,
    price: cost < 0 ? `You get ${credits(-cost)}` : `Costs ${credits(cost)}`,
    purse: `Bank ${credits(purse)}`,
    short,
    layout: "one",
    heads: [mine.name, star.name],
    rows: FIGURES.map((name, i) => figure(name, mine.figures[i]!, star.figures[i]!)),
    verdict: !fits
      ? `He cannot stand there: ${GROUPS[star.group]!.toLowerCase()} or the bench only.`
      : short
        ? `Not enough money: ${credits(cost - purse)} short.`
        : `${better} of 8 figures better. ${credits(purse - cost)} left.`,
    tone: !fits || short ? -1 : 1,
    notes: [`${mine.name} leaves for good. His worth is off the price.`, `${star.name} never trains past these figures.`],
  };
}

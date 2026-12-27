// Buck Rogers: Countdown to Doomsday: what the pages Gear, Fight and Skills say, worked out from the
// game's own sums (rules.ts). Plain values in our own words, no drawing; it only reads.

import type { CompareRow, CompareTable } from "../shared/comparetable.ts";
import { u32 } from "../shared/bytes.ts";
import { AREA, CAREERS, CREDITS, RACES, SCREEN, Screen, team } from "./facts.ts";
import type { Member } from "./facts.ts";
import * as rules from "./rules.ts";
import type { Fighter, Figures, InHand, Item } from "./rules.ts";

/** Gear is weighed against this armour class: that of a well armoured trooper. */
const AGAINST = 4;
/** The attack of the plain troopers of the first half of the game, for what armour is worth. */
const TROOPER = 41;
const armourOf = (armourClass: number): number => 60 - armourClass;

const one = (n: number): string => (n >= 9.95 || Number.isInteger(n) ? String(Math.round(n)) : n.toFixed(1));
const span = ([least, most]: readonly [number, number]): string => (least === most ? String(least) : `${least}-${most}`);
const shots = (f: Pick<Figures, "rate">): number => f.rate / 2;
const percent = (n: number | null): string => (n === null ? "Too far" : `${n}%`);
const money = (n: number): string => n.toLocaleString("en-GB");

// ---- gear

interface Place extends Member {
  place: number;
}
/** The members who can still use a thing, each with its place. */
function standing(ram: Uint8Array): Place[] {
  const out: Place[] = [];
  let place = 0;
  for (const m of team(ram)) {
    // `team` leaves out the empty places.
    while (place < 8 && ram[0xc470 + place * 26] === 0) place++;
    if (m.condition !== "dead") out.push({ ...m, place });
    place++;
  }
  return out;
}

const weigh = (f: Figures): { hit: number; round: number } => {
  const hit = rules.chance(f.attack, armourOf(AGAINST), 1, f.range) ?? 0;
  return { hit, round: rules.aRound(f, hit) };
};

const cell = (now: string, after: string, dir: number) => (now === after ? { now: "", after, dir: 0 } : { now, after, dir });

/** What foes shrug off, by the kind of weapon. */
const SHRUGS: Record<number, string> = {
  2: "Nearly all robots shrug off rockets, and chaff stops them.",
  3: "Some combat robots shrug off lasers, and mist stops them.",
  5: "Desert apes, hexadillos and acid frogs shrug off heat.",
  7: "Chaff stops its rockets. It needs a turn to reload.",
  9: "It needs a turn to reload.",
};

const BLAST: Record<number, string> = {
  5: "Dazzles: 2 to 5 rounds of hitting and dodging badly. Goggles or a save stop it.",
  6: "A foe that saves takes half.",
  7: "Heals whoever it reaches.",
  8: "A cloud that stops rockets and grenades.",
  9: "A cloud that stops lasers.",
  10: "A foe that saves takes half.",
  11: "A foe that saves takes half.",
  12: "No harm: whoever does not save loses 2 to 5 turns.",
};

/** What a thing without figures is for, by its base item. */
const USE: Record<number, string> = {
  16: "In the pack, it carries grenades 12 squares",
  25: "Opens doors that nothing else will",
  29: "Climbs a broken lift shaft",
  31: "Cures a poisoned member",
};

const around = (reach: number): string => `all within ${reach} ${reach === 1 ? "square" : "squares"}`;

function describe(item: Item, rom: Uint8Array): string {
  const bonus = item.tier + item.bonus;
  const harm = span([Math.max(0, item.dice + bonus), Math.max(0, item.dice * item.sides + bonus)]);
  if (item.blast) {
    const b = rules.blastOf(rom, item.blast);
    const what = rules.harmful(item.blast) ? `Harm ${harm} to ` : "";
    return `${what}${around(b.reach)}, reach ${item.range}`.replace(/^./, (c) => c.toUpperCase());
  }
  if (item.sort === 0) return `Harm ${harm}, ${one(shots(item))} ${item.kind ? "shots" : "blows"} a turn, reach ${item.range}`;
  if (item.sort === 1) return `Armour class ${10 - item.guard} by itself`;
  if (item.sort === 3) return "Keeps its wearer from being dazzled";
  if (item.sort === 7) return "Half of all rockets miss its bearer";
  return USE[item.id] ?? "Carried, not worn";
}

export interface Purse {
  credits: number;
  asks: number | null;
}

/** The whole team before and after, for the thing under the player's hand. */
export function gearTable(ram: Uint8Array, rom: Uint8Array, hand: InHand): CompareTable {
  const { item } = hand;
  const credits = u32(ram, CREDITS);
  const everyone = standing(ram);
  const left = hand.asks === null ? null : credits - hand.asks;
  const notes: string[] = [];
  let heads: string[] = [];
  let rows: CompareRow[] = [];
  let verdict = "";
  let tone = 0;
  const slot = rules.wornIn(item);
  const mine = (m: Place) => (hand.over ?? hand.owner) === m.place;

  if (item.sort === 0 && !item.blast) {
    heads = [`Hits AC ${AGAINST}`, "Harm", "A turn"];
    const gains = everyone.map((m) => {
      const now = rules.figures(ram, rom, m.place);
      const after = rules.figures(ram, rom, m.place, { weapon: item });
      const [a, b] = [weigh(now), weigh(after)];
      const worn = hand.owner === m.place && hand.slot === slot;
      rows.push({
        label: m.name,
        what: now.weapon?.name ?? "Bare hands",
        on: mine(m),
        cells: [
          cell(percent(a.hit), percent(b.hit), Math.sign(b.hit - a.hit)),
          cell(span(rules.harm(now)), span(rules.harm(after)), Math.sign(rules.middle(rules.harm(after)) - rules.middle(rules.harm(now)))),
          cell(one(a.round), one(b.round), Math.sign(b.round - a.round)),
        ],
      });
      return { name: m.name, more: worn ? 0 : b.round - a.round };
    });
    const best = gains.sort((a, b) => b.more - a.more)[0];
    if (best && best.more > 0.05) {
      verdict = `Best for ${best.name}: ${one(best.more)} more harm a turn.`;
      tone = 1;
    } else verdict = "No one does more harm with it.";
    if (SHRUGS[item.kind]) notes.push(SHRUGS[item.kind]);
    if (item.range > 1) notes.push("Past half its reach it hits 10% less often, past three quarters 25%.");
  } else if (item.sort === 0) {
    const thrown = everyone.map((m) => {
      const f = rules.figures(ram, rom, m.place, { weapon: item });
      const held = rules.pack(ram, rom, m.place);
      return {
        m,
        hit: rules.chance(f.attack, 50, 1, 3) ?? 0,
        reach: rules.reachOf(item, held),
        have: held.filter((i) => i?.blast === item.blast),
      };
    });
    heads = ["Lands", "Reach", "Has"];
    rows = thrown.map(({ m, hit, reach, have }) => ({
      label: m.name,
      on: mine(m),
      cells: [percent(hit), String(reach), String(have.reduce((n, i) => n + Math.max(1, i?.count ?? 0), 0))].map((after) => ({
        now: "",
        after,
        dir: 0,
      })),
    }));
    verdict = BLAST[item.blast] ?? "";
    if (item.kind === 8) notes.push("Your own side in the blast is hurt too. A grenade launcher in the pack makes the reach 12.");
  } else if (item.sort === 1) {
    heads = ["Armour class", "A trooper hits"];
    const gains = everyone.map((m) => {
      const now = rules.figures(ram, rom, m.place).armour;
      const after = rules.figures(ram, rom, m.place, { armour: item }).armour;
      const hit = (a: number) => rules.chance(TROOPER, a, 1, 4) ?? 0;
      rows.push({
        label: m.name,
        what: m.wears.some(Boolean) ? (rules.pack(ram, rom, m.place)[rules.ARMOUR_SLOT]?.name ?? "") : "No armour",
        on: mine(m),
        cells: [
          cell(String(rules.armourClass(now)), String(rules.armourClass(after)), Math.sign(after - now)),
          cell(percent(hit(now)), percent(hit(after)), Math.sign(hit(now) - hit(after))),
        ],
      });
      return { name: m.name, more: after - now };
    });
    const best = gains.sort((a, b) => b.more - a.more)[0];
    if (best && best.more > 0) {
      const all = gains.filter((g) => g.more === best.more).map((g) => g.name);
      verdict =
        all.length === gains.length
          ? `${best.more} better for everyone.`
          : `Best for ${all.slice(0, 2).join(" and ")}: ${best.more} better.`;
      tone = 1;
    } else verdict = "No one is better off in it.";
    notes.push("A lower armour class is better.");
  } else {
    heads = ["Has"];
    rows = everyone.map((m) => {
      const held = rules.pack(ram, rom, m.place);
      const have = held.filter((i) => i && i.id === item.id && i.sort === item.sort && i.name === item.name);
      const worn = slot !== null && held[slot] !== null;
      const n = have.reduce((sum, i) => sum + Math.max(1, i?.count ?? 0), 0);
      return { label: m.name, on: mine(m), cells: [{ now: "", after: slot === null ? String(n) : worn ? "Yes" : "No", dir: 0 }] };
    });
    const holders = rows.filter((r) => r.cells[0].after !== "0").map((r) => r.label);
    if (slot === null) verdict = holders.length ? `Carried by ${holders.join(", ")}.` : "Nobody has one.";
    else {
      const without = rows.filter((r) => r.cells[0].after === "No").map((r) => r.label);
      verdict = without.length ? `Still without: ${without.join(", ")}.` : "Everyone has one.";
    }
  }

  const full = everyone.filter((m) => rules.pack(ram, rom, m.place).slice(0, rules.WEAPON_SLOT).every(Boolean)).map((m) => m.name);
  if (hand.where !== "pack") {
    if (full.length) notes.unshift(`Pack full: ${full.join(", ")}.`);
    if (slot !== null) notes.push("It goes straight into an empty hand or on; otherwise into the pack, to be put on there.");
  }
  if (item.sort <= 1) notes.push("Anyone can use it.");
  const short = left !== null && left < 0;
  if (short) {
    verdict = `${money(-left)} credits short. ${verdict}`;
    tone = -1;
  }
  return {
    title: item.count > 1 ? `${item.name} x${item.count}` : item.name,
    sub: describe(item, rom),
    price:
      hand.asks !== null
        ? money(hand.asks)
        : hand.where === "pack"
          ? `Sells for ${money((item.price >> 1) * Math.max(1, item.count))}`
          : "",
    purse: left === null ? "" : short ? `You have ${money(credits)}` : `Leaves ${money(left)}`,
    short,
    layout: "many",
    heads,
    rows,
    verdict,
    tone,
    notes,
  };
}

/** What everyone fights with now, while nothing is being chosen. */
export function gearNow(ram: Uint8Array, rom: Uint8Array): CompareTable {
  const rows = standing(ram).map((m): CompareRow => {
    const f = rules.figures(ram, rom, m.place);
    const w = weigh(f);
    return {
      label: m.name,
      what: f.weapon?.name ?? "Bare hands",
      cells: [percent(w.hit), span(rules.harm(f)), one(w.round), String(rules.armourClass(f.armour))].map((after) => ({
        now: "",
        after,
        dir: 0,
      })),
    };
  });
  return {
    title: "The team's gear",
    sub: "",
    price: "",
    purse: `${money(u32(ram, CREDITS))} credits`,
    short: false,
    layout: "many",
    heads: [`Hits AC ${AGAINST}`, "Harm", "A turn", "AC"],
    rows,
    verdict: "Point at a thing to see it on everyone.",
    tone: 0,
    notes: [],
  };
}

// ---- a fight on foot

export interface FoeLine {
  /** The foe the game's cursor is on. */
  aimed: boolean;
  count: number;
  name: string;
  hits: string;
  armour: number;
  weapon: string;
  /** What it does to the member whose turn it is, from where it stands. */
  back: string;
  away: number;
  /** A line a weapon: how often it hits, and what the turn does on the whole. */
  arms: { name: string; hit: string; harm: string; blast: string }[];
}
export interface FightView {
  who: string;
  /** Hits left, armour class. */
  state: string;
  foes: FoeLine[];
  left: number;
}
const MOST_ARMS = 5;

/** `last`: the member who moved last; `aiming`: false while the numbers of the turn before still stand. */
export function fightView(
  ram: Uint8Array,
  rom: Uint8Array,
  last: number | null,
  aiming = true,
): { view: FightView; actor: number | null } | null {
  if (ram[SCREEN] !== Screen.fight) return null;
  const all = rules.fighters(ram, rom);
  const foes = all.filter((f) => f.foe);
  if (!foes.length) return null;
  // While a foe moves, the page stays with the member who moved last.
  const now = all.find((f) => f.place === ram[rules.ACTOR] && !f.foe && f.place < 8);
  const actor = now ?? all.find((f) => f.place === last && !f.foe) ?? all.find((f) => !f.foe) ?? null;
  if (!actor) return null;
  const aim = now && aiming ? rules.aimed(ram) : null;
  const groups = new Map<string, Fighter[]>();
  for (const f of foes) {
    const key = f.place === aim?.place ? "aim" : `${f.name}|${f.armour}|${f.weapon}`;
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }
  const arms = rules.arms(ram, rom, actor.place).slice(0, MOST_ARMS);
  const lines = [...groups].map(([key, group]): FoeLine => {
    const near = group.reduce((a, b) => (rules.squares(ram, actor.place, b.place) < rules.squares(ram, actor.place, a.place) ? b : a));
    const away = rules.squares(ram, actor.place, near.place);
    const least = Math.min(...group.map((f) => f.hits));
    const most = Math.max(...group.map((f) => f.hits));
    const back = rules.chance(near.attack, actor.armour, away, near.range);
    return {
      aimed: key === "aim",
      count: group.length,
      name: near.name,
      hits: span([least, most]),
      armour: rules.armourClass(near.armour),
      weapon: near.weapon,
      back: back === null ? "cannot reach you" : `hits you ${back}%, ${span(near.harm)} each`,
      away,
      arms: arms.map((weapon, i) => {
        const b = rules.blow(ram, rom, actor.place, weapon, near);
        // The weapon in hand at the foe under the cursor: the game's own figure, with whatever stands in the way.
        const hit = key === "aim" && i === 0 && aim && !weapon?.blast ? aim.hit : b.hit;
        const reach = weapon?.blast ? rules.blastOf(rom, weapon.blast).reach : 0;
        const caught = weapon?.blast ? rules.within(ram, all, near.place, reach) : null;
        return {
          name: weapon?.name ?? "Bare hands",
          hit: b.none ? "No use" : percent(hit),
          harm: b.none || hit === null || (weapon?.blast && !rules.harmful(weapon.blast)) ? "" : one(b.hit ? (b.about * hit) / b.hit : 0),
          blast: caught ? `catches ${caught.foes} of them${caught.own ? `, ${caught.own} of yours` : ""}` : "",
        };
      }),
    };
  });
  lines.sort((a, b) => Number(b.aimed) - Number(a.aimed) || a.away - b.away);
  return {
    actor: actor.place,
    view: {
      who: actor.name,
      state: `Hits ${actor.hits} of ${actor.most}, armour class ${rules.armourClass(actor.armour)}`,
      foes: lines,
      left: foes.length,
    },
  };
}

// ---- a fight between ships

export interface ShipView {
  foe: string;
  range: string;
  parts: { name: string; own: string; foe: string }[];
  guns: { name: string; ready: string; harm: string; reach: number; near: boolean }[];
  crew: { name: string; hits: string[] }[];
  theirs: { name: string; hit: string; harm: string; of: string; near: boolean }[];
  aims: string;
  board: string;
}
export function shipView(ram: Uint8Array, rom: Uint8Array): ShipView | null {
  const crew = standing(ram).filter((m) => m.condition === "well");
  const s = rules.shipFight(ram, rom, crew);
  if (!s) return null;
  const costs = rules.aimCost(rom);
  const left = ([now, whole]: [number, number]): string => (now === whole ? String(whole) : `${now} of ${whole}`);
  const part = (name: string, own: [number, number], foe: [number, number]) => ({ name, own: left(own), foe: left(foe) });
  // Members who shoot alike share a line.
  const alike = new Map<string, { name: string; hits: string[] }>();
  for (const m of s.crew) {
    const hits = m.hits.map((h, i) => (s.own.guns[i].range >= s.range && s.own.guns[i].ready ? `${h}%` : "-"));
    const same = alike.get(hits.join());
    if (same) same.name += `, ${m.name}`;
    else alike.set(hits.join(), { name: m.name, hits });
  }
  return {
    foe: s.foe.name,
    range: s.range > 4 ? "out of range" : `range ${s.range}`,
    parts: [
      part("Hull", s.own.hull, s.foe.hull),
      part("Controls", s.own.controls, s.foe.controls),
      part("Engines", s.own.engines, s.foe.engines),
    ],
    guns: s.own.guns.map((g) => ({
      name: g.name,
      ready: g.works ? `${g.ready} of ${g.of}` : "Broken",
      harm: String(g.harm),
      reach: g.range,
      near: g.range >= s.range && g.ready > 0,
    })),
    crew: [...alike.values()],
    theirs: s.foe.guns.map((g) => ({
      name: g.name,
      hit: g.range >= s.range && g.ready ? `${s.theirs.get(g.name)}%` : "Too far",
      harm: String(g.harm),
      of: g.works ? `${g.works} of ${g.of}` : "Broken",
      near: g.range >= s.range && g.ready > 0,
    })),
    aims: `Aiming takes off: ${rules.PARTS.map((p, i) => `${p} ${costs[i] * 5}%`).join(", ")}.`,
    board: s.board ? "It can be boarded once the ships touch." : "It cannot be boarded while its controls and engines both work.",
  };
}

// ---- skills and levels

/** What each skill is for in this version: what the game's routines and scripts ask it for. */
const USES = [
  "Flies the ship: the better pilot of a round shoots better. Asked for once on foot.",
  "Heals in fights and aboard ship, and wakes the unconscious. Asked for once in the story.",
  "In a fight the whole side hits better and you move allies yourself. Asked for twice in talks.",
  "Locks, alarms and traps: eight times in the story.",
  "In low gravity, whoever fails moves a quarter as far and hits worse.",
  "Finds what is hidden: five times in the story.",
  "Sets and stops explosives: four times in the story.",
  "Slips past patrols: seven times. In a fight, a harder blow from behind.",
  "Climbs: twice in the story.",
  "Talks the way out of a fight: four times.",
  "Keeps a dying member alive after a fight.",
  "Mends part of the ship after a space fight.",
  "Finds facts in the library of a port. Nothing else.",
  "Computers, healing machines and robots: nine times in the story.",
];

export interface SkillsView {
  /** Points being given out now. */
  hand: {
    name: string;
    left: number;
    rows: { name: string; points: number; now: string; next: string; on: boolean; given: number }[];
    use: string;
  } | null;
  members: { name: string; what: string; next: string; gains: string; warning: string; ready: boolean }[];
  best: { skill: string; who: string; chance: number }[];
  /** Before a game: what each career and race brings. */
  make: { title: string; text: string }[];
}

const TRAINING = 0x9d9e;
/** The page on which the staff of headquarters train the team. */
export const training = (ram: Uint8Array): boolean => ram[AREA] !== 0 && ram[SCREEN] === Screen.menu && ram[TRAINING] === 127;

const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));

function making(rom: Uint8Array): SkillsView["make"] {
  const own = ["", "Pilot rocket", "Treat wounds", "Tactics", "Bypass security"];
  const careers = [1, 2, 3, 4].map((c) => {
    const f = rules.careerFigures(rom, c);
    const extra = c === 3 ? " Picks a weapon to be better with at every second level." : "";
    return {
      title: CAREERS[c],
      text: `Alone learns ${own[c].toLowerCase()}. 5 to ${4 + f.die} hits a level and more for constitution. Level 8, at ${money(f.last)} experience, hits ${(f.attackLast - f.attackFirst) * 5}% more often than level 2.${extra}`,
    };
  });
  const moves = [0, 8, 10, 6];
  const races = [1, 2, 3].map((r) => {
    const changes = rules
      .raceChanges(rom, r)
      .map((n, i) => (n ? `${rules.ABILITIES[i].toLowerCase()} ${signed(n)}` : ""))
      .filter(Boolean);
    const may = rules.RACE_CAREERS[r];
    return {
      title: RACES[r],
      text: `${changes.join(", ")}. Moves ${moves[r]}. ${may.length === 4 ? "Any career" : may.map((c) => CAREERS[c]).join(" or ")}.`.replace(
        /^./,
        (c) => c.toUpperCase(),
      ),
    };
  });
  return [...races, ...careers];
}

export function skillsView(ram: Uint8Array, rom: Uint8Array, playing: boolean): SkillsView {
  const h = rules.handing(ram);
  const everyone = playing ? standing(ram).map((m) => rules.grown(ram, rom, m.place)) : [];
  let hand: SkillsView["hand"] = null;
  if (h) {
    const m = rules.grown(ram, rom, h.place);
    // A new member is at level 2 when it is done.
    const level = m.level || 2;
    const rows = [...h.points].map(([skill, points]) => {
      const given = h.given.get(skill) ?? 0;
      const more = h.left > 0 && given < h.of / 2 && points < rules.SKILL_MOST;
      return {
        name: rules.SKILLS[skill],
        points,
        now: `${rules.skillChance(rom, skill, points, level, m.abilities)}%`,
        next: more ? `${rules.skillChance(rom, skill, points + 1, level, m.abilities)}%` : "",
        on: skill === h.at,
        given,
      };
    });
    hand = {
      name: m.name,
      left: h.left,
      rows,
      use: h.at === null ? "" : `${USES[h.at]} ${rules.skillAbility(rom, h.at)} helps.`,
    };
  }
  const members = everyone.map((m) => {
    const ready = m.next !== null && m.experience >= m.next;
    // Training lets a member keep no more than one short of the level after the next.
    const lost = m.next !== null && m.after !== null ? Math.max(0, m.experience - (m.after - 1)) : 0;
    const gains = [
      `hits +${span(m.hits)}`,
      m.attack > 0 ? `hits foes ${m.attack * 5}% more often` : "",
      m.save ? "escapes blasts 5% more often" : "",
      m.pick ? "picks a weapon: +5% and 1 more harm" : "",
      "4 skill points",
    ].filter(Boolean);
    return {
      name: m.name,
      what: `${CAREERS[m.career]}, level ${m.level}`,
      next: m.next === null ? "The last level" : ready ? "Ready to train" : `${money(m.next - m.experience)} to go`,
      gains: m.next === null ? "" : `Level ${m.level + 1}: ${gains.join(", ")}.`,
      warning: lost ? `Training now loses ${money(lost)} experience: one level a visit, and no more is kept.` : "",
      ready,
    };
  });
  const best = rules.SKILLS.map((skill, i) => {
    const by = everyone
      .map((m) => ({ who: m.name, chance: rules.skillChance(rom, i, m.skills[i], m.level, m.abilities) }))
      .sort((a, b) => b.chance - a.chance)[0];
    return { skill, who: by?.chance ? by.who : "", chance: by?.chance ?? 0 };
  });
  return { hand, members, best: everyone.length ? best : [], make: playing ? [] : making(rom) };
}

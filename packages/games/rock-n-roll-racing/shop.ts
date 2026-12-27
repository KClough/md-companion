// The two shops: what the part or the car pointed at changes in the race, now and after, against what the computer's
// cars get there. Pure: work RAM and the cartridge in, words and figures out.
import type { CompareCell, CompareRow, CompareTable } from "../shared/comparetable.ts";
import { figures, FIGURES, rivals, type Car, type Figures, type Rivals } from "./figures.ts";
import {
  bought,
  BUYER,
  CAR_SHOP,
  carOf,
  carOnShow,
  CARS,
  COLOUR,
  HERO,
  knownLayout,
  MOST_CHARGES,
  NO_CAR,
  PAINT,
  partPointed,
  partPrice,
  PARTS_SHOP,
  players,
  purse,
  screen,
  seasonOf,
  VERSUS,
  WEAPONS,
  weaponPrice,
  weaponsOf,
  type Weapon,
} from "./memory.ts";

const PARTS = ["engine", "armour", "tyres", "shocks"] as const;
type Part = (typeof PARTS)[number];
/** Each level by name, as the shop writes them. */
const PART_NAMES: Record<Part, [string, string, string, string]> = {
  engine: ["Cobra Mark VII", "War Hammer", "Super Charger", "Atlas Power Boss"],
  armour: ["Defender", "Rhino Skin", "Saber Tooth", "Atlas Powerplate"],
  tyres: ["Track Masters", "Road Warriors", "Super Mudwhumpers", "Atlas Power Claws"],
  shocks: ["Grasshoppers", "Hydrosprings", "Hydro Twinpacks", "Atlas Power Lifts"],
};
const KIND: Record<Part, string> = { engine: "engine", armour: "armour", tyres: "tyres", shocks: "shocks" };
const LABELS: Record<(typeof FIGURES)[number], string> = {
  top: "Top speed",
  acceleration: "Acceleration",
  cornering: "Cornering",
  grip: "Grip",
  jumping: "Jumping",
  armour: "Armour",
};

export const dollars = (n: number): string => "$" + n.toLocaleString("en-US");
const percent = (now: number, after: number): number => Math.round((after / now - 1) * 100);
const cell = (now: number | null, after: number): CompareCell => ({
  now: now === null ? "" : String(now),
  after: String(after),
  dir: now === null ? 0 : Math.sign(after - now),
});
const same = (value: number): CompareCell => ({ now: "", after: String(value), dir: 0 });
/** The rivals' figure: they follow the player's own, so buying can move it. */
const against = (now: number, after: number): CompareCell =>
  now === after ? same(after) : { now: String(now), after: String(after), dir: 0 };
const HEADS = ["You", "Rivals"];
const hits = (armour: number, damage: number): number => Math.ceil(armour / damage);

interface Money {
  price: string;
  purse: string;
  short: boolean;
}
function paying(price: number, held: number): Money {
  const rest = held - price;
  return {
    price: dollars(price),
    purse: rest < 0 ? `${dollars(-rest)} short` : `${dollars(rest)} left of ${dollars(held)}`,
    short: rest < 0,
  };
}

interface Facts {
  rom: Uint8Array;
  ram: Uint8Array;
  buyer: number;
  car: Car;
  held: number;
  /** The figures of a car this player would drive, and the rivals' beside it (none in Vs. mode, where nobody else drives). */
  race(car: Car): { mine: Figures; theirs: Rivals | null };
}
function factsOf(rom: Uint8Array, ram: Uint8Array): Facts {
  const buyer = ram[BUYER] & 1;
  const season = seasonOf(ram);
  const race = (car: Car) => {
    const all = Array.from({ length: players(ram) }, (_, p) => (p === buyer ? car : carOf(ram, p))).filter((c) => c.type < CARS.length);
    const lines = all.map((c) => figures(rom, c, ram[HERO + (c === car ? buyer : 1 - buyer)], season.planet));
    return {
      mine: lines[all.indexOf(car)],
      theirs: ram[VERSUS]
        ? null
        : rivals(
            rom,
            season,
            lines,
            all.map((c) => c.armour),
          ),
    };
  };
  return { rom, ram, buyer, car: carOf(ram, buyer), held: purse(ram), race };
}

type Racing = ReturnType<Facts["race"]>;
/** A line for each figure: the player's now and after, and the rivals'. */
function figureTable(now: Racing | null, after: Racing): Pick<CompareTable, "layout" | "heads" | "rows"> {
  const rows: CompareRow[] = FIGURES.map((figure) => {
    const mine = after.mine[figure];
    return {
      label: LABELS[figure],
      cells: [
        now && now.mine[figure] !== mine ? cell(now.mine[figure], mine) : same(mine),
        ...(after.theirs ? [against((now ?? after).theirs![figure], after.theirs[figure])] : []),
      ],
    };
  });
  // What changes stands first.
  rows.sort((a, b) => Number(b.cells[0].now !== "") - Number(a.cells[0].now !== ""));
  return { layout: "many", heads: HEADS.slice(0, after.theirs ? 2 : 1), rows };
}

/** What the change means, in one sentence. */
function meaning(part: Part, now: Figures, after: Figures): string {
  if (part === "engine")
    return `Top speed up ${percent(now.top, after.top)}%, acceleration up ${percent(now.acceleration, after.acceleration)}%.`;
  if (part === "tyres") {
    const more = percent(now.grip * now.cornering, after.grip * after.cornering);
    return after.cornering > now.cornering ? `A slide stops ${more}% sooner: a big step.` : `A slide stops ${more}% sooner: a small step.`;
  }
  if (part === "shocks") return "Harder landings without a bounce. A bounce costs a quarter of your speed.";
  return `You blow up at the ${ordinal(hits(after.armour, 2))} mine or plasma hit, not the ${ordinal(hits(now.armour, 2))}.`;
}
export const ordinal = (n: number): string => n + (["th", "st", "nd", "rd"][n] ?? "th");

function partView(f: Facts, part: Part): CompareTable {
  const level = f.car[part];
  const names = PART_NAMES[part];
  const now = f.race(f.car);
  if (level >= 3)
    return {
      title: names[3],
      sub: `The best ${KIND[part]} there ${part === "tyres" || part === "shocks" ? "are" : "is"}`,
      price: "",
      purse: `You have ${dollars(f.held)}`,
      short: false,
      ...figureTable(null, now),
      verdict: "Nothing left to buy here.",
      tone: 0,
      notes: [],
    };
  const after = f.race({ ...f.car, [part]: level + 1 });
  return {
    title: names[level + 1],
    sub: `Now: ${names[level]}`,
    ...paying(partPrice(f.rom, PARTS.indexOf(part), level), f.held),
    ...figureTable(now, after),
    verdict: meaning(part, now.mine, after.mine),
    tone: 1,
    notes: [],
  };
}

function weaponView(f: Facts, weapon: Weapon): CompareTable {
  const have = bought(f.ram, weapon, f.buyer);
  const full = have >= MOST_CHARGES;
  const each = weapon.each ?? 1;
  const { theirs } = f.race(f.car);
  const rows: CompareRow[] = [
    {
      label: `${weapon.verb} a lap`,
      cells: [full ? same(have * each) : cell(have * each, (have + 1) * each), ...(theirs ? [same(theirs.charges * each)] : [])],
    },
  ];
  if (weapon.damage) {
    // What the same weapon does to either side.
    const { mine } = f.race(f.car);
    const none: CompareCell = { now: "", after: "", dir: 0 };
    rows.push({ label: "Armour", cells: [same(mine.armour), ...(theirs ? [same(theirs.armour)] : [])] });
    rows.push({ label: "One hit takes", cells: [same(weapon.damage), ...(theirs ? [none] : [])] });
  }
  const verdict = full
    ? "You have the most it can hold."
    : weapon.damage
      ? theirs
        ? `${hits(theirs.armour, weapon.damage)} hits blow up a rival.`
        : `One hit takes ${weapon.damage} off the armour.`
      : `One more charge every lap${each > 1 ? `, ${each} slicks` : ""}.`;
  return {
    title: weapon.name,
    sub: "Charges come back every lap",
    ...(full
      ? { price: "", purse: `You have ${dollars(f.held)}`, short: false }
      : paying(weaponPrice(f.rom, WEAPONS.indexOf(weapon)), f.held)),
    layout: "many",
    heads: HEADS.slice(0, theirs ? 2 : 1),
    rows,
    verdict,
    tone: full ? 0 : 1,
    notes: [],
  };
}

/** The way out is pointed at: the car as it stands. */
function carView(f: Facts): CompareTable {
  return {
    title: CARS[f.car.type],
    sub: "Your car in the next race",
    price: "",
    purse: `You have ${dollars(f.held)}`,
    short: false,
    ...figureTable(null, f.race(f.car)),
    verdict: weaponsOf(f.rom, f.car.type)
      .map((w) => `${w.short} ${bought(f.ram, w, f.buyer) * (w.each ?? 1)}`)
      .join(", "),
    tone: 0,
    notes: [],
  };
}

/** The race asks for the car's number before it lets oil turn it ($EACA). */
const oil = (type: number): string => (type > 1 ? "Oil makes it slip." : "Oil does not make it slip.");

function newCarView(f: Facts): CompareTable | null {
  const shown = carOnShow(f.rom, f.ram);
  if (!shown) return null;
  const mine = f.car.type;
  const first = mine >= CARS.length || mine === NO_CAR;
  const own = shown.type === mine && f.ram[PAINT] === f.ram[COLOUR + f.buyer];
  const now = first ? null : f.race(f.car);
  const after = own ? now! : f.race({ type: shown.type, engine: 0, armour: 0, tyres: 0, shocks: 0 });
  const arms = weaponsOf(f.rom, shown.type)
    .map((w) => w.short)
    .join(", ");
  const spent = first ? 0 : PARTS.reduce((n, part, i) => n + sum(f.car[part], (level) => partPrice(f.rom, i, level)), 0);
  const charges = first
    ? 0
    : sum(3, (i) => {
        const weapon = weaponsOf(f.rom, mine)[i];
        return (bought(f.ram, weapon, f.buyer) - 1) * weaponPrice(f.rom, WEAPONS.indexOf(weapon));
      });
  const lost = spent + charges;
  return {
    title: CARS[shown.type],
    sub: arms,
    ...(own ? { price: "", purse: `You have ${dollars(f.held)}`, short: false } : paying(shown.price, f.held)),
    ...figureTable(own ? null : now, after),
    verdict: own ? "This is the car you drive." : lost > 0 ? `You lose all your upgrades, worth ${dollars(lost)}.` : oil(shown.type),
    tone: !own && lost > 0 ? -1 : 0,
    notes: !own && lost > 0 ? [oil(shown.type)] : [],
  };
}
const sum = (n: number, of: (i: number) => number): number => Array.from({ length: n }, (_, i) => of(i)).reduce((a, b) => a + b, 0);

/** The shop's table, or null outside the shops. */
export function shopOf(ram: Uint8Array, rom: Uint8Array): CompareTable | null {
  const at = screen(ram);
  if ((at !== PARTS_SHOP && at !== CAR_SHOP) || !knownLayout(rom)) return null;
  const f = factsOf(rom, ram);
  if (at === CAR_SHOP) return newCarView(f);
  if (f.car.type >= CARS.length) return null;
  const part = partPointed(rom, ram, f.car.type);
  if (part === null) return carView(f);
  return part < PARTS.length ? partView(f, PARTS[part]) : weaponView(f, weaponsOf(rom, f.car.type)[part - 4]);
}

// The Shop page: from the keeper's first word the lower screen shows what the shop sells and who
// gains from each thing, and with the hand on a thing one large before-and-after table (the shared
// ../../shared/comparetable.ts). What it says is the card of ../compare.ts: this only lays it out,
// and leaves out the words that the page says elsewhere, so that the letters stay large.

import type { CompareCell, CompareTable } from "../../shared/comparetable.ts";
import type { Card, Front } from "../compare.ts";

export interface ShopTable extends CompareTable {
  kind: "buy" | "sell" | "list";
}

/** The columns, in this order, of the figures the card's rows show. */
const HEADS = ["AC", "To hit", "Damage"];
/** The card's notes, as short as a cell of the table takes them. */
const SHORT: Record<string, string> = { "Cannot use it": "Cannot use", "Hits from a distance": "From afar", "For the hand": "By hand" };
/** "Same as" the weapon in hand, whatever its name: the row is then as short as the others. */
const brief = (note: string) => SHORT[note] ?? (note.startsWith("Same as ") ? "Same" : note);
const empty: CompareCell = { now: "", after: "", dir: 0 };
const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** The card of a counter as the Shop page's table; null for a card that is no shop's (a find). */
export function shopTable(card: Card | null): ShopTable | null {
  if (!card || card.kind === "found") return null;
  const heads = HEADS.filter((h) => card.rows.some((r) => r.figures.some((f) => f.label === h)));
  const selling = card.kind === "sell";
  const short = !selling && card.price !== null && card.gold !== null && card.price > card.gold;
  // The price and the gold stand in the heading, so the answer leaves its sentence on the cost out.
  const [answer = "", ...notes] = card.lines;
  const verdict = selling ? answer : answer.replace(/ It costs \d+ .*$/, "");
  const gold = card.gold ?? 0;
  const price = card.price ?? 0;
  return {
    kind: card.kind,
    title: card.item,
    sub: selling ? "Selling" : card.place,
    price: card.price === null ? "" : selling ? (price ? `Sells for ${price}` : "Not bought here") : `${price} gold`,
    purse:
      card.gold === null
        ? ""
        : selling
          ? `Gold ${gold} to ${gold + price}`
          : short
            ? `${price - gold} gold short`
            : `Gold ${gold} to ${gold - price}`,
    short,
    layout: "many",
    heads: heads.length ? heads : [""],
    rows: card.rows.map((r) => {
      // A row with no figures says why in the place of the figures; one with figures keeps to them.
      const cells = (heads.length ? heads : [""]).map((h): CompareCell => {
        const f = r.figures.find((x) => x.label === h);
        return f
          ? { now: f.now === "-" ? "" : f.now, after: f.after === "-" ? "None" : f.after, dir: f.better === null ? 0 : f.better ? 1 : -1 }
          : empty;
      });
      if (!r.figures.length && r.note) cells[cells.length - 1] = { now: "", after: brief(r.note), dir: 0 };
      return { label: r.name, cells };
    }),
    verdict,
    tone: /^(Best for|.+ gain alike)/.test(verdict) ? 1 : /^(It harms|Nobody)/.test(verdict) ? -1 : 0,
    // The shop's later stock is said on its first page.
    notes: notes.filter((n) => !/^When /.test(n)),
  };
}

/** How many things the page holds with the names of who gains under each, and how many on one line each. */
const WITH_NAMES = 4;
const ON_LINES = 6;
/** About how many letters of Size 5 the page is wide. */
const LETTERS = 28;

/**
 * The shop's first page: what it sells, what each costs, who gains, and what the party can pay for.
 * A long list shows the things somebody gains from first, and says how many more there are: the
 * letters stay large, and the rest is a press away on the game's own grid.
 */
export function frontTable(front: Front | null): ShopTable | null {
  if (!front?.offers.length) return null;
  const all = front.offers;
  const first = (n: number) => {
    const picked = new Set([...new Set([...all.filter((o) => o.gains.length), ...all])].slice(0, n));
    return all.filter((o) => picked.has(o));
  };
  const short = (gains: string[], measured: boolean) =>
    gains.length ? (gains.length > 1 ? `${gains[0]} +${gains.length - 1}` : gains[0]!) : measured ? "No gain" : "";
  let offers = first(ON_LINES);
  const widest = (of: (o: (typeof all)[number]) => string) => Math.max(...offers.map((o) => of(o).length));
  const lines =
    all.length > WITH_NAMES &&
    widest((o) => o.item) + widest((o) => String(o.price)) + widest((o) => short(o.gains, o.measured)) + 5 <= LETTERS;
  if (!lines) offers = first(WITH_NAMES);
  const payable = offers.filter((o) => o.pays).length;
  const rest = all.length - offers.length;
  const later = /^When .+ reach(?:es)? level (\d+), this shop adds (.+)\.$/.exec(front.later);
  return {
    kind: "list",
    title: front.place,
    sub: "Buy: point at one to compare",
    price: `Gold ${front.gold}`,
    purse: "",
    short: false,
    layout: "many",
    heads: lines ? ["Gold", "Better for"] : ["Gold"],
    rows: offers.map((o) => {
      const price: CompareCell = { now: "", after: String(o.price), dir: o.pays ? 0 : -1, plain: true };
      if (lines) return { label: o.item, cells: [price, { now: "", after: short(o.gains, o.measured), dir: 0 }] };
      const names = o.gains.length ? `Better for ${list(o.gains)}` : o.measured ? "No gain" : "";
      return { label: o.item, ...(names ? { what: names } : {}), cells: [price] };
    }),
    // One short line, so that it never takes a second one from the rows.
    verdict: rest
      ? `And ${rest} more on the grid.`
      : payable === offers.length
        ? "Gold enough for any."
        : payable
          ? "Red: not enough gold."
          : "Not enough gold for any.",
    tone: 0,
    // The least useful line, so it is only said where the page has room to spare.
    notes: later && !lines && offers.length < WITH_NAMES ? [`Level ${later[1]} adds ${later[2]}.`] : [],
  };
}

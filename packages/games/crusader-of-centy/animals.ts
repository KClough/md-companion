import type { PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { u16, u32 } from "../shared/bytes.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";
import { readCentyStyle } from "./gamestyle.ts";
import { journey, type MapView, type NextView } from "./journey.ts";

// The inventory only holds animals on the bench. Moving one to a slot clears its bit.
// Number 16 changes form, with a separate row at the end of the cartridge table.
export function party(ram: Uint8Array) {
  const bench = u32(ram, 0xfe6e);
  const form = (id: number) => (id === 16 && (ram[0xc50e]! & 8) !== 0 ? 20 : id);
  const a = u16(ram, 0xfe72),
    b = u16(ram, 0xfe74);
  if (
    (bench & 31) !== 7 ||
    bench >= 1 << 20 ||
    (a && a === b) ||
    [a, b].some((id) => id !== 0 && (id < 6 || id > 19 || bench & (1 << id))) ||
    !u16(ram, 0xfe60)
  )
    return null;
  const ids = [a, b].filter(Boolean);
  for (let i = 6; i <= 19; i++) if (bench & (1 << i)) ids.push(i);
  return {
    a: form(a),
    b: form(b),
    ids: ids.map(form),
    /** The cat cannot be equipped: she waits for the hero to fall. */
    cat: (bench & (1 << 5)) !== 0,
    cursor: form(u16(ram, 0xb648)),
    slot: u16(ram, 0xb646) === 1 ? u16(ram, 0xb64e) : -1,
  };
}

// Ability summaries in our own words, from RPGClassics' animal page
// (shrines.rpgclassics.com/genesis/centy/animals.shtml) and the game's manual.
// The number is the result of the cartridge lookup, not a second list of pairings.
const names = [
  "Mac",
  "Moa",
  "Inferno",
  "Chilly",
  "Flash",
  "Dippy",
  "Dodo",
  "Leviathan",
  "Wong",
  "Cecil",
  "Pieces",
  "Rio",
  "Batty",
  "Edgar",
  "Monarchy",
];
const actions = [
  "Hold a foe",
  "Boost a partner",
  "Throw fire",
  "Throw ice",
  "Run twice as fast",
  "Ride over hazards",
  "Hook a foe",
  "Faster sword",
  "Draw foes away",
  "Sword bounces off walls",
  "",
  "Make a platform",
  "Brief protection",
  "Hit all foes",
  "Steer a throw",
];
const effects = [
  "",
  "Hold a foe",
  "Stronger fire throw",
  "Stronger ice throw",
  "Run at triple speed",
  "Hook a foe",
  "Triple sword speed",
  "Keep bouncing",
  "Keep steering",
  "Powerful ice throw",
  "Burns the foe over time",
  "Ice saps the foe over time",
  "Faster ride",
  "Steer in circles",
];
export function comboTable(rom: Uint8Array) {
  for (const offset of [0x32538, 0x3255c, 0x325e4, 0x32704]) {
    const t = rom.subarray(offset, offset + 256);
    if (t[18] === 1 && t[37] === 4 && t[255] === 0 && t[175] === 13 && t.every((v, i) => v <= 13 && t[(i % 16) * 16 + (i >> 4)] === v))
      return t;
  }
  return null;
}
export interface Pair {
  names: string[];
  /** Empty while the player has neither tried the pair nor asked for the untried ones. */
  action: string;
}
/** An animal under the menu's cursor, against the partners equipped now. */
export interface Swap {
  name: string;
  alone: string;
  /** For each slot it could take: who leaves ("" for an empty slot) and the pair it would make. */
  slots: { out: string; pair: Pair }[];
}
export interface Views {
  current: Pair | null;
  choices: Pair[];
  selected: string;
  swap: Swap | null;
  /** Every animal that travels along, the equipped ones first. */
  animals: { name: string; alone: string }[];
  /** The game's own animal menu is open. */
  menu: boolean;
  /** The player asked for the pairs not tried yet. */
  allPairs: boolean;
  map: MapView | null;
  next: NextView | null;
  gameStyle?: GameStyleView;
}
export const empty: Views = {
  current: null,
  choices: [],
  selected: "",
  swap: null,
  animals: [],
  menu: false,
  allPairs: false,
  map: null,
  next: null,
};
/** What the pages' buttons ask for. */
export interface Choice {
  pairs?: boolean;
  things?: boolean;
  way?: boolean;
}
const KEPT = "choices.json";

export function openCompanion(setup: PanelSetup): PanelLogic<Views> {
  const { rom, kept, keep } = setup;
  const table = rom && comboTable(rom);
  const wanted = (kept[KEPT] ?? {}) as Choice;
  const choice = { pairs: wanted.pairs === true, things: wanted.things === true, way: wanted.way === true };
  const travels = journey(setup);
  let settled = "",
    seen: number[][] = [],
    menu = false,
    last = -1;
  // From the cartridge, so the very first views already wear the game's letters.
  const style = rom ? readCentyStyle(rom) : null;
  const alone = (id: number): string => actions[id - 6] || "Nothing yet";
  function pair(ids: number[], known = true): Pair {
    const [a, b] = ids;
    const code = known && a && b ? table![(a - 5) * 16 + b - 5]! : 0;
    return {
      names: ids.map((id) => names[id - 6]!),
      action: !known
        ? ""
        : effects[code] ||
          ids
            .filter((id) => id !== 7 || ids.length === 1)
            .map((id) => actions[id - 6])
            .filter(Boolean)
            .map((words, i) => (i ? words!.charAt(0).toLowerCase() + words!.slice(1) : words))
            .join(" and "),
    };
  }
  const tried = (ids: number[]): boolean => ids.length < 2 || choice.pairs || seen.some((s) => s.every((id) => ids.includes(id)));
  function partners(ram: Uint8Array, view: Views): Views {
    const p = party(ram);
    if (!table || !p || (!p.ids.length && !p.cat)) {
      settled = "";
      seen = [];
      return view;
    }
    const { a, b, cursor, slot } = p;
    seen = seen.filter((ids) => ids.every((id) => p.ids.includes(id)));
    const active = [a, b].filter(Boolean);
    // Record only after two field observations. In-menu swaps may never be used.
    const field = !menu && u16(ram, 0xac00) !== 0 && u16(ram, 0xfe76) !== 0xffff && u16(ram, 0xfe76) !== 0;
    const previous = settled;
    settled = field ? active.join() : "";
    if (!menu && !field) return view;
    if (field && settled === previous && active.length === 2 && !seen[0]?.every((id) => active.includes(id))) {
      seen = [active, ...seen.filter((ids) => !ids.every((id) => active.includes(id)))];
    }
    // Compare both possible replacements while hovering. Narrow to the chosen slot
    // at the game's own prompt. An effect not tried yet waits for the player's tap.
    const swapping = menu && p.ids.includes(cursor) && !active.includes(cursor);
    const keepId = slot === 0 ? b : slot === 1 ? a : 0;
    const alternatives = seen.filter(
      (ids) =>
        !ids.every((id) => active.includes(id)) &&
        (swapping ? ids.includes(cursor) && ids.some((id) => (keepId ? id === keepId : active.includes(id))) : true),
    );
    const slots = [
      [a, b],
      [b, a],
    ]
      .filter((_, i) => slot < 0 || slot === i)
      .map(([out, stays]) => {
        const ids = stays ? [cursor, stays] : [cursor];
        return { out: out ? names[out - 6]! : "", pair: pair(ids, tried(ids)) };
      });
    return {
      ...view,
      current: active.length ? pair(active, active.length === 1 || tried(active)) : null,
      selected: swapping ? names[cursor - 6]! : "",
      choices: alternatives.slice(0, 2).map((ids) => pair(ids)),
      swap: swapping ? { name: names[cursor - 6]!, alone: alone(cursor), slots } : null,
      animals: [
        ...p.ids.map((id) => ({ name: names[id - 6]!, alone: alone(id) })),
        ...(p.cat ? [{ name: "Kitty", alone: "Saves you once at no health" }] : []),
      ],
      menu,
    };
  }
  return {
    act(action) {
      const asked = (action ?? {}) as Choice;
      for (const key of ["pairs", "things", "way"] as const) if (typeof asked[key] === "boolean") choice[key] = asked[key];
      keep(KEPT, { ...choice });
    },
    event(ev) {
      if (ev.kind === "jump") {
        settled = "";
        seen = [];
        menu = false;
      }
      if (ev.kind === "panel_refresh" && "animals" in ev.fields) menu = ev.fields.animals === "1";
      travels.event(ev);
    },
    observe(ram, frame) {
      if (frame !== undefined) {
        if (frame < last) {
          settled = "";
          seen = [];
          menu = false;
        }
        last = frame;
      }
      const { map, next } = travels.observe(ram, menu, choice);
      const view: Views = { ...empty, allPairs: choice.pairs, map, next };
      if (style) view.gameStyle = style;
      return partners(ram, view);
    },
  };
}

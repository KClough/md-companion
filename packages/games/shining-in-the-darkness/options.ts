// What the Map panel tells beyond what the player has found: a choice for each thing, none of which
// switches another on, and all of them off for a new player. They stand under this game's name in
// Display > Second screen, and the player's menu keeps them. Pure, apart from `keepLayout`.

import type { PanelDisplaySetting } from "../../companion-kit/src/pagepanels.ts";

export interface MapChoices {
  /** Every square of the floor, without names; chests and secret walls stay hidden. */
  layout: boolean;
  /** What stands on the floor and where it leads, by letter. */
  names: boolean;
  /** The green way to the next goal. */
  way: boolean;
  /** Walls the party can walk through. */
  walls: boolean;
  /** Every chest of the floor, or also what each shut one holds. */
  chests: "off" | "where" | "what";
  /** How the map opens: large squares round the party, or the whole floor. */
  view: "near" | "whole";
}

/** Only what the player has found. */
export const DISCOVER: Readonly<MapChoices> = { layout: false, names: false, way: false, walls: false, chests: "off", view: "near" };

/** The choices now: the menu's rows set them as the game starts and at every change. */
export const choices: MapChoices = { ...DISCOVER };

/** What a row says until the player chooses there: the new default, or what an earlier version kept. */
let before: MapChoices = { ...DISCOVER };

/**
 * The choices an earlier version kept, each as what it showed then: `settings` had the unexplored
 * squares shown or hidden, `guide` the places (names, secret walls and the way) and the chests
 * (what they hold, and the way). Without such a choice, the default.
 */
export function earlierChoices(settings: unknown, guide: unknown): MapChoices {
  const { unexplored, treasure } = (settings ?? {}) as { unexplored?: unknown; treasure?: unknown };
  const shown = unexplored === "shown";
  // That version drew the chests with the squares; a record of this one says itself how it stood.
  const drawn = treasure === undefined ? shown : treasure === "where";
  const { places, chests } = (guide ?? {}) as { places?: unknown; chests?: unknown };
  return {
    ...DISCOVER,
    layout: shown,
    names: places === true,
    walls: places === true,
    way: places === true || chests === true,
    chests: chests === true ? "what" : drawn ? "where" : "off",
  };
}

/** Called as the companion opens, before the menu tells its rows what they are. */
export function startFrom(settings: unknown, guide: unknown): void {
  before = earlierChoices(settings, guide);
  Object.assign(choices, before);
}

/** The companion's own record of the Unexplored button. It says how Treasure stood before, so that the button never brings chests with it. */
export const layoutRecord = (on: boolean) => ({
  unexplored: on ? "shown" : "hidden",
  treasure: before.chests === "off" ? "off" : "where",
});

const keyOf = (name: keyof MapChoices) => `shining-in-the-darkness.map-${name}`;
const storedAs = (name: keyof MapChoices) => `sfp.${keyOf(name)}`;

/** The Map panel's own button for the whole layout: kept where the menu's row reads it. */
export function keepLayout(on: boolean): void {
  choices.layout = on;
  try {
    localStorage.setItem(storedAs("layout"), on ? "on" : "off");
  } catch {
    // No storage here (the PC host): the companion's own record has it.
  }
}

const offOn = (name: "layout" | "names" | "way" | "walls", label: string, hint: string): PanelDisplaySetting => ({
  key: keyOf(name),
  stored: storedAs(name),
  label,
  choices: [
    { value: "off", label: "Off" },
    { value: "on", label: "On" },
  ],
  get normal() {
    return before[name] ? "on" : "off";
  },
  hint: () => hint,
  changed: (v) => {
    choices[name] = v === "on";
  },
});

export const mapSettings: readonly PanelDisplaySetting[] = [
  offOn(
    "layout",
    "Whole layout",
    "Gives away the shape of the floor: every square with its doors, stairs, holes and fountains. No names, no chests, no secret walls. The map's Unexplored button is the same choice.",
  ),
  offOn(
    "names",
    "Names of places",
    "Gives away what you have not found: where stairs and holes lead, which key a door needs, fountains, altars and guardians, by letter.",
  ),
  offOn("way", "Way to the goal", "Gives away where to go next: a green line to the next goal, also over squares you have not walked."),
  offOn(
    "walls",
    "Secret walls",
    "Gives away the walls you can walk through. Off, each looks like any other wall until you have gone through it.",
  ),
  {
    key: keyOf("chests"),
    stored: storedAs("chests"),
    label: "Treasure",
    choices: [
      { value: "off", label: "Off" },
      { value: "where", label: "Where" },
      { value: "what", label: "Where and what" },
    ],
    get normal() {
      return before.chests;
    },
    hint: () =>
      "Where: gives away every chest on the floor. Where and what: also what each shut one holds. Off: a chest once you have faced it.",
    changed: (v) => {
      choices.chests = v === "where" || v === "what" ? v : "off";
    },
  },
  {
    key: keyOf("view"),
    stored: storedAs("view"),
    label: "Map opens",
    choices: [
      { value: "near", label: "Close" },
      { value: "whole", label: "Whole floor" },
    ],
    get normal() {
      return before.view;
    },
    hint: () => "Close: large squares round the party. Whole floor: all of it at once. A pinch or the mouse wheel zooms, a drag moves.",
    changed: (v) => {
      choices.view = v === "whole" ? "whole" : "near";
    },
  },
];

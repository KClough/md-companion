// Ys III's companion for the page: work RAM and the player's own cartridge in, views out. Only read.

import type { PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { gameStyleFromEvent } from "../shared/gamestyle.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { ART_STORE_KEY, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { CRYSTAL, FOE_EVENT, areaKey, areaName, chestsOf, has, namesOf, placeOf, waysOf, whereabouts } from "./areas.ts";
import { GainWatch, IN_TALK, cartridge, compareView, foesView, ringsView, shopWaits, toNextLevel } from "./compare.ts";
import type { Cartridge, FoesView, RingsView, YsCompare } from "./compare.ts";
import { unlit } from "./wideview.ts";
import { storyNow } from "./story.ts";
import type { StoryView } from "./story.ts";

const RINGS = ["Power", "Shield", "Time", "Heal", "Protect"];

export function status(ram: Uint8Array) {
  const max = u16(ram, 0xe298);
  const hp = u16(ram, 0xe296);
  if (!max || hp > max) return null;
  const active = ram[0xe2e3]! & 31;
  return {
    level: u16(ram, 0xe294) + 1,
    hp,
    max,
    experience: u16(ram, 0xe29c),
    gold: u16(ram, 0xe2aa),
    ring: RINGS.find((_, i) => active & (1 << i)) ?? "None",
    power: u16(ram, 0xe29a),
  };
}

/** What a tap has opened, kept between sessions; the marks and the hints wait for the first tap. */
export interface Guide {
  /** Chests and ways on over the map. */
  marks: boolean;
  /** A tall place shown whole instead of large. */
  whole: boolean;
  /** How to reach the next goal. */
  how: boolean;
  /** Things beside the road not found yet. */
  missed: boolean;
  /** Where the rings are that Adol does not have. */
  rings: boolean;
}
export const QUIET: Guide = { marks: false, whole: false, how: false, missed: false, rings: false };

export interface MapView {
  /** The place and the part of it, by name. */
  place: string;
  name: string;
  /** Adol, in dots of the picture, and the picture's height (a tall place opens large). */
  x: number;
  y: number;
  height: number;
  /** What lights this cave while it is too dark to see. */
  dark: string | null;
  /** The key of the picture, or "" while there is none; `stored` once another page can read it. */
  art: string;
  stored: boolean;
  chests: { x: number; y: number; name: string; open: boolean }[];
  /** `next`: it leads to the next goal, told once the player has asked how to get there. */
  ways: { x: number; y: number; mark: string; name: string; fall: boolean; shut: boolean; next: boolean }[];
}
/** A foe's small picture: a character for each dot, "." for none, and the colours they stand for. */
export interface Portrait {
  width: number;
  height: number;
  dots: string;
  colours: string[];
}

export interface YsViews {
  guide?: Guide;
  map?: MapView | null;
  foes?: FoesView | null;
  portraits?: Record<number, Portrait>;
  rings?: RingsView | null;
  story?: StoryView | null;
  status: ReturnType<typeof status>;
  /** Experience still missing for the next level; null at the highest or with no game. */
  toNext: number | null;
  compare?: YsCompare;
  gameStyle?: GameStyleView;
}

/** The shop types its question letter by letter, up to two seconds: the offer stays that long. */
const TYPING = 180;

/** The name a cartridge gives the miners' stone. */
function crystalName(rom: Uint8Array): string {
  let name = "";
  for (let a = u32(rom, 0xa92e + 4 * CRYSTAL); name.length < 24 && rom[a]! >= 32 && rom[a]! < 127; a++)
    name += String.fromCharCode(rom[a]!);
  return name;
}

function mapView(
  rom: Uint8Array,
  t: Cartridge,
  ram: Uint8Array,
  crystal: string,
  guide: Guide,
  story: StoryView | null,
): Omit<MapView, "art" | "stored"> | null {
  const at = whereabouts(ram);
  if (!at) return null;
  const { left, width, height, area } = at;
  const seen = (x: number) => x >= left && x < left + width;
  const chests = guide.marks
    ? (chestsOf(rom).get(area) ?? []).map((c) => ({
        x: c.x - left,
        y: c.y,
        name: has(ram, c.thing) ? "Empty" : c.thing === CRYSTAL ? crystal : t.names[c.thing]!,
        open: has(ram, c.thing),
      }))
    : [];
  const ways: MapView["ways"] = [];
  if (guide.marks || guide.how)
    for (const w of waysOf(rom)[area]!) {
      const next = guide.how && w === story?.next;
      if (!seen(w.x) || (!guide.marks && !next)) continue;
      const x = w.x - left;
      const travel = area === 0 && w.to !== 1;
      const twin = ways.find((o) => o.x === x && o.y === w.y);
      // The bridge's far end opens the travel map: one mark for all it leads to.
      if (twin) twin.next ||= next;
      else
        ways.push({
          x,
          y: w.y,
          mark: "",
          name: travel ? "Travel map" : areaName(w.to),
          fall: w.fall,
          shut: !travel && !!w.open && !w.open(ram),
          next,
        });
    }
  ways.sort((a, b) => a.x - b.x || a.y - b.y);
  for (const [i, w] of ways.entries()) w.mark = String.fromCharCode(65 + i);
  return {
    place: placeOf(area, namesOf(t.names)),
    name: areaName(area),
    x: at.x,
    y: at.y,
    height,
    dark: unlit(ram) ? t.names[24]! : null,
    chests,
    ways,
  };
}

export function openCompanion(setup: Pick<PanelSetup, "rom" | "kept" | "keep" | "store">): PanelLogic<YsViews> {
  const t = cartridge(setup.rom);
  const rom = t ? setup.rom! : null;
  const crystal = rom ? crystalName(rom) : "";
  const guide: Guide = { ...QUIET, ...(setup.kept["guide.json"] as Partial<Guide> | undefined) };
  let art: { key: string; area: string; stored: boolean } = { key: "", area: "", stored: false };
  const portraits: Record<number, Portrait> = {};
  const gains = new GainWatch();
  let gameStyle: GameStyleView | null = null;
  let held: { view: YsCompare; frame: number; gold: number } | null = null;
  return {
    event(ev) {
      if (ev.kind === "jump") {
        gains.clear();
        held = null;
      }
      gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
      const picture = artPictureFromEvent(ev);
      if (picture) {
        const mine = { key: picture.key, area: ev.fields.areaKey ?? "", stored: false };
        art = mine;
        rememberArtPicture(picture.key, picture.bytes);
        void setup.store
          ?.set(ART_STORE_KEY, picture.bytes)
          .then(() => (mine.stored = true))
          .catch(() => {});
      }
      if (ev.kind === FOE_EVENT) {
        const { type, width, height, colours } = ev.fields;
        portraits[Number(type)] = {
          width: Number(width),
          height: Number(height),
          dots: Array.from(ev.data, (dot) => (dot ? String.fromCharCode(48 + dot) : ".")).join(""),
          colours: (colours ?? "").split(","),
        };
      }
    },
    observe(ram, frame = 0) {
      const gain = gains.look(frame, ram, setup.rom);
      let compare = compareView(ram, setup.rom);
      const gold = u16(ram, 0xe2aa);
      if (compare?.kind === "buy") held = { view: compare, frame, gold };
      else if (
        held &&
        !shopWaits(ram) &&
        u32(ram, 0xffdc) === IN_TALK &&
        gold === held.gold &&
        frame >= held.frame &&
        frame - held.frame < TYPING
      )
        compare = { ...held.view, place: null };
      else held = null;
      compare ??= gain;
      const now = status(ram);
      const story = now && t && rom ? storyNow(rom, t, crystal, ram, u16(ram, 0xe236)) : null;
      const map = now && t && rom ? mapView(rom, t, ram, crystal, guide, story) : null;
      const here = art.key !== "" && art.area === areaKey(ram);
      const foes = now && foesView(ram, rom);
      const shown = foes ? [...foes.foes, ...(foes.guardian ? [foes.guardian] : [])].map((f) => f.type) : [];
      return {
        guide: { ...guide },
        map: map && { ...map, art: here ? art.key : "", stored: here && art.stored },
        foes,
        portraits: Object.fromEntries(shown.filter((type) => portraits[type]).map((type) => [type, portraits[type]!])),
        rings: now && ringsView(ram, rom),
        story,
        status: now,
        toNext: now && toNextLevel(ram, setup.rom),
        ...(compare ? { compare } : {}),
        ...(gameStyle ? { gameStyle } : {}),
      };
    },
    act(action) {
      if ((action as { seen?: unknown } | null)?.seen) gains.drop();
      const change = (action as { guide?: Partial<Guide> } | null)?.guide;
      if (!change) return;
      for (const key of Object.keys(QUIET) as (keyof Guide)[]) if (typeof change[key] === "boolean") guide[key] = change[key];
      setup.keep("guide.json", { ...guide });
    },
  };
}

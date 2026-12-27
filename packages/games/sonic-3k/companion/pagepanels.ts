// Status, Map, Moves and Emeralds. The Map shows the whole act, or in a blue ball stage its whole field, with what is
// left in it; Moves sets heroes and shields beside each other and comes up while a hero is chosen. All in the game's own
// look (panelstyle.ts), whose letters are capitals, digits, colon and stop only: the words here use no other marks.
import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { newKeyMap, newPadMap } from "../../../player/controls.ts";
import { type Hands, handsNow } from "../../../player/hands.ts";
import { keyLabel, padButtonLabel } from "../../../player/keymap.ts";
import { recallArtPicture, rememberArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, type ArtOverlayContext, foldRows, viewportLimits } from "../../shared/artmappanel.ts";
import { u16 } from "../../shared/bytes.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready, fitSquares } from "../../shared/panelfit.ts";
import { gameStyleFromEvent, type GameStyleView } from "../../shared/gamestyle.ts";
import { ringPieces } from "../rings.ts";
import {
  type Emeralds,
  type Field,
  type Guardian,
  LAND_EVENT,
  LAND_KEY,
  NAMED_ACT,
  type Place,
  type Self,
  type Spot,
  emeralds,
  field,
  place,
  self,
  wants,
} from "../act.ts";
import { GAME_MODE, MODE_LEVEL, ZONE, OBJECTS, LAYOUT, blockAt } from "../wideview.ts";
import { Land, readLand } from "./land.ts";
import { look } from "./panelstyle.ts";

// skdisasm: Current_zone_and_act, Life_count, Ring_count and Timer.
// Use the upper flags of each block. In Hydrocity even the open water has painted tiles.
const W = 120,
  H = 64;
export function readAct(ram: Uint8Array, rom: Uint8Array | null) {
  if (ram[GAME_MODE] !== MODE_LEVEL || !u16(ram, LAYOUT) || !u16(ram, LAYOUT + 4) || ram[ZONE + 1] > 1 || !u16(ram, OBJECTS.base + 2))
    return null;
  const x = u16(ram, OBJECTS.base + OBJECTS.xAt),
    y = u16(ram, OBJECTS.base + OBJECTS.yAt);
  const left = (x >> 3) - W / 2,
    top = (y >> 3) - H / 2;
  const rows: string[] = [];
  for (let j = 0; j < H; j++) {
    let line = "";
    for (let i = 0; i < W; i++) line += (blockAt(ram, 0, left + i, top + j) ?? 0) & 0xf000 ? "1" : "0";
    rows.push(line);
  }
  const dots = rom
    ? ringPieces({ ram, rom })
        .map((p) => ({ x: p.worldX / 8 - left, y: p.worldY / 8 - top }))
        .filter((p) => p.x >= 0 && p.x < W && p.y >= 0 && p.y < H)
    : [];
  // Title cards checked by bot/cards.ts. Sound Test calls both $16
  // rows Lava Reef, but the second opens Hidden Palace.
  const zone =
    [
      "Angel Island",
      "Hydrocity",
      "Marble Garden",
      "Carnival Night",
      "Flying Battery",
      "IceCap",
      "Launch Base",
      "Mushroom Hill",
      "Sandopolis",
      "Lava Reef",
      "Sky Sanctuary",
      "Death Egg",
    ][ram[ZONE]] ?? "Zone $" + ram[ZONE].toString(16).toUpperCase();
  return {
    place:
      ram[ZONE] === 0x16
        ? ram[ZONE + 1] === 1
          ? "Hidden Palace"
          : "Lava Reef · Act 2"
        : ram[ZONE] === 10
          ? zone
          : zone + " · Act " + (Math.min(ram[ZONE + 1], ram[NAMED_ACT]) + 1),
    lives: ram[0xfe12],
    rings: u16(ram, 0xfe20),
    time: ram[0xfe23] + ":" + String(ram[0xfe24]).padStart(2, "0"),
    rows,
    dots,
    hero: { x: x / 8 - left, y: y / 8 - top },
  };
}
type View = ReturnType<typeof readAct>;
/** What the player has asked for: kept until the next session. */
export interface Shown {
  /** Big rings, and the ways that break open. */
  secrets: boolean;
  /** When a guardian can be hit. */
  timing: boolean;
}
/** The act (null outside one), what is in it, and the game look its watcher sends (gamestyle.ts). */
export type PanelView = {
  act: View;
  gameStyle: GameStyleView | null;
  place: Place | null;
  field: Field | null;
  self: Self | null;
  gems: Emeralds;
  shown: Shown;
  /** The key of the act's land, or "" while there is none, and whether it is in the store yet. */
  land: string;
  stored: boolean;
  wants: string | null;
};

/** The marks' letters, in layout units. */
const LETTER = 5.2;
/** Pixels of the act across the page when it opens round the hero: under three screens. */
const NEAR = 900;
/** An act opens whole where one of its pixels gets this much of a page's; a tall one opens round the hero. */
const READABLE = 0.12;

interface Look {
  mark: string;
  fill: string;
  text: string;
}
const LOOKS: Record<Exclude<Spot["kind"], "monitor">, Look> = {
  post: { mark: "P", fill: "#7db4ff", text: "Star post" },
  end: { mark: "E", fill: "#5dff8a", text: "End" },
  big: { mark: "O", fill: "#ffda58", text: "Big ring" },
  knuckles: { mark: "K", fill: "#ff8a7a", text: "Knuckles only" },
  breaks: { mark: "W", fill: "#ffffff", text: "Spin to break" },
  top: { mark: "T", fill: "#e8b0ff", text: "Top breaks it" },
};
const WALLS: readonly Spot["kind"][] = ["knuckles", "breaks", "top"];
const DIM = "#9aa7bd";

function disc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, line: number, edge = "#000"): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * Math.PI);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = line;
  ctx.strokeStyle = edge;
  ctx.stroke();
}

/** The marks on the land: rings, monitors by what is in them, posts, the end, once asked for the secrets, and the hero. */
function marks(o: ArtOverlayContext, land: Land, times: number, at: Place, letter: number): void {
  const { ctx, dpr } = o;
  const spot = (x: number, y: number, r: number) => o.mark((x - land.left) / times, (y - land.top) / times, r);
  const inView = (p: { x: number; y: number }): boolean => p.x > -40 && p.y > -40 && p.x < o.viewW * dpr + 40 && p.y < o.viewH * dpr + 40;
  const dot = Math.max(2.5 * dpr, (6 * o.scale * dpr) / times);
  for (let i = 0; i < at.rings.length; i += 2) {
    const p = spot(at.rings[i], at.rings[i + 1], dot);
    if (p && inView(p)) disc(ctx, p.x, p.y, dot, "#ffda58", dpr);
  }
  const size = letter * dpr;
  // Seen from far, the many walls are dots in their colours: their letters would hide the act.
  const far = o.scale / times < 0.2;
  const taken: { x: number; y: number }[] = [];
  /** A free place for a mark near its own, with a line to it from there. */
  const free = (x: number, y: number, half: number): { x: number; y: number } | null => {
    const p = spot(x, y, half);
    if (!p || !inView(p)) return null;
    const step = half * 1.9;
    const way = p.y > 3 * step ? -step : step;
    let to = p;
    for (const [dx, dy] of [
      [0, 0],
      [0, way],
      [step, 0],
      [-step, 0],
      [step, way],
      [-step, way],
      [0, 2 * way],
      [2 * step, 0],
      [-2 * step, 0],
    ]) {
      to = { x: p.x + dx, y: p.y + dy };
      if (!taken.some((t) => Math.abs(t.x - to.x) < step * 0.9 && Math.abs(t.y - to.y) < step * 0.9)) break;
    }
    taken.push(to);
    if (to !== p && (to.x !== p.x || to.y !== p.y)) {
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
    }
    return to;
  };
  ctx.font = `bold ${Math.round(size)}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const s of at.spots) {
    if (s.kind === "monitor") {
      const icon = land.icon(s.holds ?? 0);
      if (!icon) continue;
      const half = size * 0.55;
      const p = free(s.x, s.y, half + 2 * dpr);
      if (!p) continue;
      ctx.fillStyle = "#dfe8f5";
      ctx.fillRect(p.x - half - 2 * dpr, p.y - half - 2 * dpr, 2 * half + 4 * dpr, 2 * half + 4 * dpr);
      ctx.fillStyle = "#101828";
      ctx.fillRect(p.x - half, p.y - half, 2 * half, 2 * half);
      ctx.drawImage(icon, p.x - half, p.y - half, 2 * half, 2 * half);
      continue;
    }
    const { mark, fill } = LOOKS[s.kind];
    if (far && WALLS.includes(s.kind)) continue;
    const p = free(s.x, s.y, size * 0.62);
    if (!p) continue;
    disc(ctx, p.x, p.y, size * 0.62, s.used ? DIM : fill, 1.5 * dpr);
    ctx.fillStyle = "#000";
    ctx.fillText(mark, p.x, p.y);
    if (!s.used) continue;
    // Had already: struck through.
    ctx.lineWidth = 2.5 * dpr;
    ctx.strokeStyle = "#000";
    ctx.beginPath();
    ctx.moveTo(p.x - size * 0.45, p.y + size * 0.45);
    ctx.lineTo(p.x + size * 0.45, p.y - size * 0.45);
    ctx.stroke();
  }
  // On top, small as they are: a sign beside them would hide them.
  for (const s of far ? at.spots : []) {
    if (s.kind === "monitor" || !WALLS.includes(s.kind)) continue;
    const p = spot(s.x, s.y, size * 0.25);
    if (p && inView(p)) disc(ctx, p.x, p.y, size * 0.25, LOOKS[s.kind].fill, 1.5 * dpr);
  }
  if (!o.target) return;
  const p = o.mark(o.target.x, o.target.y, size * 0.8);
  if (!p) return;
  for (const [colour, width] of [
    ["#000", 7],
    ["#ff3b30", 4],
  ] as const) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, size * 0.8, 0, 2 * Math.PI);
    ctx.strokeStyle = colour;
    ctx.lineWidth = width * dpr;
    ctx.stroke();
  }
}

/** A guardian's hits and, once asked for, whether a blow counts at this moment. */
function guardianLine(all: Guardian[], timing: boolean, tools?: PanelTools): HTMLElement {
  const line = el("div", "guardian");
  line.append(el("span", "", "Guardian: hits left"), el("b", "", all.map((g) => g.hits).join(" and ")));
  const open = all.some((g) => g.open);
  const button = el("button", timing ? (open ? "now" : "wait") : "", timing ? (open ? "Hit it now" : "Not now") : "When to hit");
  button.type = "button";
  button.setAttribute("aria-pressed", String(timing));
  button.onclick = () => tools?.act({ timing: !timing } satisfies Partial<Shown>);
  line.append(button);
  return line;
}

function badge(l: Look): HTMLElement {
  const b = el("i", "", l.mark);
  b.style.background = l.fill;
  return b;
}

interface MapState {
  key: string;
  loading: string;
  land: Land | null;
  map: ArtMapCanvas | null;
  /** The view the canvas was made for, and the player's own choice of it for this act. */
  mode: string;
  whole: boolean | null;
}
const states = new WeakMap<HTMLElement, MapState>();

function fillWords(words: HTMLElement, v: PanelView, at: Place, s: MapState, whole: boolean, tools?: PanelTools): void {
  const { secrets, timing } = v.shown;
  const kinds = secrets ? (["big", "knuckles", "breaks", "top"] as const).filter((k) => at.spots.some((x) => x.kind === k)) : [];
  const big = at.spots.filter((x) => x.kind === "big");
  const said = JSON.stringify([v.shown, whole, at.rings.length, kinds, big.map((b) => b.used), at.guardians]);
  if (words.dataset.said === said) return;
  words.dataset.said = said;
  const line = el("div", "line");
  const part = (l: Look | null, text: string): void => {
    const span = el("span");
    if (l) span.append(badge(l));
    span.append(text);
    line.append(span);
  };
  part(null, `Rings left ${at.rings.length / 2}`);
  part(LOOKS.post, LOOKS.post.text);
  if (at.spots.some((x) => x.kind === "end")) part(LOOKS.end, LOOKS.end.text);
  const taps = el("div", "taps");
  const tap = (text: string, pressed: boolean, press: () => void): void => {
    const b = el("button", pressed ? "on" : "", text);
    b.type = "button";
    b.setAttribute("aria-pressed", String(pressed));
    b.onclick = press;
    taps.append(b);
  };
  tap(secrets ? "Hide secrets" : "Show secrets", secrets, () => tools?.act({ secrets: !secrets } satisfies Partial<Shown>));
  tap(whole ? "Near me" : "Whole map", false, () => {
    s.whole = !whole;
    tools?.redraw();
  });
  words.replaceChildren(line);
  if (at.guardians.length) words.append(guardianLine(at.guardians, timing, tools));
  if (secrets) {
    const key = el("div", "key");
    for (const k of kinds) {
      const row = el("span");
      const text = k === "big" ? `Big rings: ${big.filter((b) => !b.used).length} left` : LOOKS[k].text;
      row.append(badge(LOOKS[k]), text);
      key.append(row);
    }
    if (!kinds.length) key.append(el("span", "", "No secrets known here"));
    words.append(key);
  }
  words.append(taps);
}

const mapPanel: PagePanel<PanelView> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, v, size, tools) {
    let box = root.querySelector<HTMLElement>(".s3map");
    if (!box) {
      box = el("div", "s3map");
      root.replaceChildren(box);
    }
    const s: MapState = states.get(root) ?? { key: "", loading: "", land: null, map: null, mode: "", whole: null };
    states.set(root, s);
    const wait = (text: string): void => {
      s.map = null;
      s.mode = "";
      box.replaceChildren(el("div", "wait", text));
    };
    if (v.field) {
      s.map = null;
      s.mode = "";
      drawField(box, v.field, size);
      return;
    }
    const at = v.place;
    if (!at) {
      wait(v.act ? "This part has no map." : "Start an act to see its map.");
      return;
    }
    const take = (bytes: Uint8Array): void => {
      const land = readLand(bytes);
      if (!land) return;
      if (s.land?.bytes.grid.length !== land.grid.length) s.whole = null;
      s.land = new Land(land);
      s.key = v.land;
      s.mode = "";
    };
    if (v.land && s.key !== v.land) {
      const bytes = recallArtPicture(v.land);
      if (bytes) take(bytes);
      else if (tools?.store && v.stored && s.loading !== v.land) {
        const key = v.land;
        s.loading = key;
        void tools.store
          .get(LAND_KEY)
          .then((data) => {
            if (s.loading !== key || !data) return;
            take(data);
            tools.redraw();
          })
          .catch(() => {
            s.loading = "";
          });
      }
    }
    const land = s.land;
    if (!v.land || !land) {
      wait("Drawing the act.");
      return;
    }
    // Measured without the words a tap adds, so that a tap never lays the page out anew.
    const room = Math.max(1, size.height - 23 * size.mm);
    const rows = foldRows(land.small.width, land.small.height, size.width, room, "fit");
    const all = (rows?.scale ?? viewportLimits(land.small.width, land.small.height, size.width, room, "fit").fitScale) / land.times;
    const whole = s.whole ?? all >= READABLE;
    let words = box.querySelector<HTMLElement>(".words");
    const mode = `${s.key}/${whole}/${size.width}`;
    if (!words || !s.map || s.mode !== mode) {
      s.mode = mode;
      s.map = new ArtMapCanvas(el("canvas"), whole ? "fit" : size.width / NEAR);
      words = el("div", "words");
      box.replaceChildren(s.map.canvas, words);
    }
    fillWords(words, v, at, s, whole, tools);
    const times = whole ? land.times : 1;
    s.map.update({
      areaKey: mode,
      picture: whole ? land.small : { width: land.width, height: land.height },
      viewW: size.width,
      viewH: Math.max(1, size.height - words.offsetHeight),
      target: { x: (at.x - land.left) / times, y: (at.y - land.top) / times },
      holdMs: 4000,
      fold: whole,
      overlay: (o) => {
        o.ctx.imageSmoothingEnabled = o.scale / times < 1;
        land.under(o, times, whole);
        o.ctx.imageSmoothingEnabled = false;
        marks(o, land, times, at, LETTER * size.mm);
      },
    });
  },
};

const FIELD_LOOKS: Record<string, string> = {
  "1": "#e8483c",
  "2": "#4c86ff",
  "3": "#f2f2f2",
  "4": "#ffda58",
  "5": "#ffef3a",
  "9": "#5dff8a",
};

/** A blue ball stage: its whole field, which goes round on every side, and what is left on it. */
function drawField(box: HTMLElement, f: Field, size: { width: number; height: number; mm: number }): void {
  if (drewAlready(box, f, size) && box.querySelector(".field")) return;
  const dpr = globalThis.devicePixelRatio || 1;
  const wide = size.width > size.height;
  const side = Math.floor((Math.min(wide ? size.width * 0.66 : size.width, wide ? size.height : size.height * 0.7) * dpr) / 32);
  const canvas = el("canvas");
  canvas.width = canvas.height = side * 32;
  canvas.style.width = canvas.style.height = `${(side * 32) / dpr}px`;
  const ctx = canvas.getContext("2d")!;
  for (let i = 0; i < 1024; i++) {
    const [x, y] = [(i & 31) * side, (i >> 5) * side];
    ctx.fillStyle = ((i & 31) + (i >> 5)) & 1 ? "#1a2c4e" : "#101c36";
    ctx.fillRect(x, y, side, side);
    const what = f.squares[i];
    if (what === "0") continue;
    if (what === "4") {
      // A ring is a ring, not another ball.
      ctx.beginPath();
      ctx.arc(x + side / 2, y + side / 2, side * 0.28, 0, 2 * Math.PI);
      ctx.lineWidth = side * 0.16;
      ctx.strokeStyle = FIELD_LOOKS["4"];
      ctx.stroke();
    } else disc(ctx, x + side / 2, y + side / 2, side * 0.38, FIELD_LOOKS[what] ?? FIELD_LOOKS["9"], 1);
  }
  const [x, y] = [(((f.x % 32) + 0.5) % 32) * side, (((f.y % 32) + 0.5) % 32) * side];
  const [dx, dy] = [
    [0, -1],
    [-1, 0],
    [0, 1],
    [1, 0],
  ][f.way];
  const r = side * 1.1;
  // An arrow: the way the hero runs.
  for (const [fill, k] of [
    ["#000", 1.25],
    ["#fff", 0.9],
  ] as const) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(x + dx * r * k, y + dy * r * k);
    ctx.lineTo(x - dx * r * k * 0.7 + dy * r * k * 0.8, y - dy * r * k * 0.7 + dx * r * k * 0.8);
    ctx.lineTo(x - dx * r * k * 0.7 - dy * r * k * 0.8, y - dy * r * k * 0.7 - dx * r * k * 0.8);
    ctx.fill();
  }
  const words = el("div", "left");
  const line = (fill: string, text: string, n: number): void => {
    const row = el("div", "count");
    const figure = el("b", "", String(n));
    figure.style.color = fill;
    row.append(el("span", "", text), figure);
    words.append(row);
  };
  line("#7db4ff", "Blue spheres left", f.blue);
  line(FIELD_LOOKS["4"], "Rings left", f.rings);
  words.append(el("p", "", f.rings ? "Take every ring for a Perfect." : "Perfect: every ring is yours."));
  words.append(el("p", "", "Over one edge you come in at the other."));
  const both = el("div", wide ? "field wide" : "field");
  both.append(canvas, words);
  box.replaceChildren(both);
}

/** The console's jump buttons as the player presses them. */
function jumpWords(hands: Hands): string {
  if (hands === "touch") return "A. B or C";
  const map = hands === "keys" ? newKeyMap() : newPadMap();
  try {
    map.load(localStorage.getItem(hands === "keys" ? "sfp.keys" : "sfp.pad"));
  } catch {
    // No storage: the app's own places.
  }
  const label = hands === "keys" ? keyLabel : padButtonLabel;
  const names = ["A", "B", "C"].flatMap((button) => {
    const code = map.get(button).find((c) => c);
    return code ? [label(code)] : [];
  });
  return names.length ? [...new Set(names)].join(" or ") : "no button set";
}

export const HEROES: readonly { name: string; press: string; more: string }[] = [
  { name: "Sonic", press: "A flash that hits all round him", more: "Only he has the shield moves" },
  { name: "Tails", press: "Flies up for 8 seconds", more: "Every press lifts him. He swims" },
  { name: "Knuckles", press: "Glides while you hold", more: "Climbs. Breaks walls. Jumps lower" },
];
export const SHIELDS: readonly { id: string; name: string; guards: string; move: string }[] = [
  { id: "fire", name: "Fire", guards: "Fire and lava", move: "Dash ahead" },
  { id: "lightning", name: "Lightning", guards: "Sparks. Draws rings", move: "Jump again" },
  { id: "bubble", name: "Bubble", guards: "Air under water", move: "Bounce down" },
];

const movesPanel: PagePanel<PanelView> = {
  id: "moves",
  title: "Heroes",
  draw(root, v, size) {
    let box = root.querySelector<HTMLElement>(".s3moves");
    if (!box) {
      box = el("div", "s3moves");
      root.replaceChildren(box);
    }
    const jump = jumpWords(handsNow());
    if (drewAlready(box, [v.self?.hero, v.self?.shield, jump], size)) return;
    const heroes = el("div", "heroes");
    HEROES.forEach((h, i) => {
      const one = el("div", v.self?.hero === i ? "now" : "");
      one.append(el("b", "", h.name), el("span", "", h.press), el("span", "", h.more));
      heroes.append(one);
    });
    const shields = el("div", "shields");
    shields.append(el("b", "", "Shield"), el("b", "", "Guards from"), el("b", "", "Sonic does"));
    for (const s of SHIELDS) {
      const on = v.self?.shield === s.id ? "now" : "";
      shields.append(el("span", on, s.name), el("span", on, s.guards), el("span", on, s.move));
    }
    box.replaceChildren(
      el("h2", "", "In the air press jump again"),
      el("p", "jump", `Jump: ${jump}`),
      heroes,
      shields,
      el("p", "", "All three turn small shots away. Water puts out Fire and Lightning."),
    );
  },
};

/** The seven stages' own colours, light and dark ($9D1E). */
const GEMS: readonly [string, string][] = [
  ["#44eeaa", "#00aa00"],
  ["#eeaa00", "#ee4444"],
  ["#ee88ee", "#880088"],
  ["#44aaee", "#0022aa"],
  ["#cccccc", "#666666"],
  ["#ee6688", "#aa2222"],
  ["#88ccee", "#4466ee"],
];
const NAMES = ["Sonic", "Tails", "Knuckles"];
const RINGS_FOR_FORM = 50;

/** The sentences under the emeralds: what form is next and what it asks. */
export function formWords(gems: Emeralds, who: Self | null): string[] {
  const name = NAMES[who?.hero ?? 0];
  if (who?.form) return [`${who.rings} rings left`, "One goes each second"];
  if (!gems.next) {
    if (who?.hero === 1) return [`Super Tails: ${7 - gems.supers} Super to go`, "He wants all 7 Super Emeralds"];
    if (gems.given) return [`Hyper ${name}: ${7 - gems.supers} Super to go`, "Until then there is no Super form"];
    return [`Super ${name}: ${7 - gems.had} to go`];
  }
  const lines = [`${gems.next} ${name}: ${RINGS_FOR_FORM} rings`];
  if (who)
    lines.push(
      who.rings >= RINGS_FOR_FORM
        ? `You have ${who.rings}. Jump and press again`
        : `You have ${who.rings}: ${RINGS_FOR_FORM - who.rings} more`,
    );
  // Sonic's second press goes to a shield's own move first.
  if (who?.hero === 0)
    lines.push(
      ["fire", "lightning", "bubble"].includes(who.shield)
        ? "Not with this shield: its move comes first"
        : "Not with Fire. Lightning or Bubble on",
    );
  return lines;
}

const gemsPanel: PagePanel<PanelView> = {
  id: "emeralds",
  title: "Emeralds",
  draw(root, v, size) {
    let box = root.querySelector<HTMLElement>(".s3gems");
    if (!box) {
      box = el("div", "s3gems");
      root.replaceChildren(box);
    }
    const lines = formWords(v.gems, v.self);
    const big = v.shown.secrets ? (v.place?.spots ?? []).filter((s) => s.kind === "big") : [];
    if (drewAlready(box, [v.gems, lines, big], size)) return;
    const dpr = globalThis.devicePixelRatio || 1;
    const canvas = el("canvas");
    // Four over three, so that they are large.
    const w = Math.min(size.width, 104 * size.mm);
    const step = (w / 4) * dpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(step * 1.72);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${canvas.height / dpr}px`;
    const ctx = canvas.getContext("2d")!;
    v.gems.each.forEach((state, i) => {
      const [x, y] = i < 4 ? [step * (i + 0.5), step * 0.43] : [step * (i - 3), step * 1.29];
      const r = step * (state === 3 ? 0.46 : 0.34);
      const shape = (points: readonly (readonly [number, number])[]): void => {
        ctx.beginPath();
        for (const [px, py] of points) ctx.lineTo(x + px * r, y + py * r);
      };
      const whole = [
        [-0.5, -0.8],
        [0.5, -0.8],
        [1, -0.15],
        [0, 0.95],
        [-1, -0.15],
      ] as const;
      const [light, dark] = state === 2 ? ["#b8bcc4", "#70757f"] : GEMS[i];
      if (state) {
        shape(whole);
        ctx.fillStyle = dark;
        ctx.fill();
        shape([
          [-0.5, -0.8],
          [0.5, -0.8],
          [0.45, -0.15],
          [0, 0.95],
          [-0.45, -0.15],
        ]);
        ctx.fillStyle = light;
        ctx.fill();
      }
      shape([...whole, whole[0]]);
      ctx.lineWidth = 3 * dpr;
      ctx.strokeStyle = state ? "#ffffff" : "#8fa6dd";
      ctx.stroke();
    });
    const counts = el("div", "counts");
    for (const [label, n] of [
      ["Emeralds", v.gems.had],
      ["Super", v.gems.supers],
    ] as const) {
      const cell = el("div");
      cell.append(el("span", "", label), el("b", "", `${n} of 7`));
      counts.append(cell);
    }
    box.replaceChildren(canvas, counts, ...lines.map((l, i) => el("p", i ? "" : "lead", l)));
    if (big.length) box.append(el("p", "", `Big rings here: ${big.filter((b) => !b.used).length} of ${big.length} left`));
  },
};

export const pagePanels: PagePanels<PanelView> = {
  oneScreenTabs: {},
  first: "map",
  open({ rom, kept, keep, store }) {
    let gameStyle: GameStyleView | null = null;
    const before = kept.shown as Partial<Shown> | undefined;
    let shown: Shown = { secrets: before?.secrets === true, timing: before?.timing === true };
    let landKey = "";
    let stored = "";
    return {
      observe(ram) {
        const act = readAct(ram, rom);
        const at = rom && place(rom, ram, shown.secrets);
        return {
          act,
          gameStyle,
          place: at,
          field: field(ram),
          self: act ? self(ram) : null,
          gems: emeralds(ram),
          shown,
          land: landKey,
          stored: stored === landKey,
          wants: wants(ram),
        };
      },
      event(ev) {
        gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
        if (ev.kind !== LAND_EVENT || !ev.fields.key || !ev.data.length) return;
        const key = ev.fields.key;
        landKey = key;
        rememberArtPicture(key, ev.data);
        void store
          ?.set(LAND_KEY, ev.data)
          .then(() => {
            stored = key;
          })
          .catch(() => {});
      },
      act(action) {
        const to = action as Partial<Shown> | null;
        shown = {
          secrets: typeof to?.secrets === "boolean" ? to.secrets : shown.secrets,
          timing: typeof to?.timing === "boolean" ? to.timing : shown.timing,
        };
        keep("shown", shown);
      },
    };
  },
  // The heroes while one is chosen, then the act's map.
  follow: (v) => v.wants,
  quick: { panel: "map", key: "n", label: "Map" },
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
  style:
    `
 .s3status {height:100%;overflow:auto;color:#eef6ff;font:600 calc(4 * var(--mm))/1.3 system-ui;text-align:center;}
 .s3status h2{font-size:1.15em;margin:.4em 0}
 .s3status .numbers {display:grid;grid-template-columns:repeat(3,1fr);gap:.3em;margin:.45em 0}
 .s3status .numbers div{background:#132852;padding:.3em;border-bottom:.1em solid #478dea}
 .s3status b {display:block;font-size:1.3em;color:#ffda58}
 .s3status .empty b {color:#ff867c}
 .s3status canvas {display:block;margin:.4em auto;max-width:100%;height:auto}
 .s3status .key{color:#eef6ff}
 .s3status .guard{display:flex;justify-content:center;align-items:baseline;gap:.5em}
 :is(.s3map,.s3moves,.s3gems) {height:100%;color:#fff;font:600 calc(5.2 * var(--mm))/1.15 system-ui;}
 .s3map {display:flex;flex-direction:column;}
 .s3map canvas {display:block;flex:none}
 .s3map .wait {padding:1em}
 .s3map .words {flex:none;padding-top:calc(1 * var(--mm))}
 .s3map .line {display:flex;justify-content:space-between;gap:.6em;white-space:nowrap}
 .s3map i {display:inline-block;width:1.3em;height:1.3em;line-height:1.3em;margin-right:.3em;border-radius:1em;text-align:center;color:#000;font-style:normal}
 .s3map .key {display:grid;grid-template-columns:1fr 1fr;gap:.15em .5em;padding-top:calc(1 * var(--mm));white-space:nowrap}
 .s3map .taps {display:flex;gap:calc(2 * var(--mm));padding-top:calc(1.2 * var(--mm))}
 .s3map button {min-height:calc(12 * var(--mm));padding:0 .5em;font:inherit;color:#fff;background:#132852;border:2px solid #7db4ff;border-radius:.3em;white-space:nowrap}
 .s3map .taps button {flex:1}
 .s3map button.on, .s3map button.now {background:#0c4a22;border-color:#5dff8a}
 .s3map button.wait {background:#5a2410;border-color:#ff9a5a}
 .s3map .guardian {display:flex;align-items:center;justify-content:space-between;gap:.5em;padding-top:calc(1 * var(--mm));white-space:nowrap}
 .s3map .guardian b {font-size:1.6em;line-height:1;color:#ffda58}
 .s3map .field.wide {display:flex;gap:calc(3 * var(--mm))}
 .s3map .count {display:flex;flex-direction:column;padding-bottom:.4em}
 .s3map .count b {font-size:2.4em;line-height:1.05}
 .s3map p {margin:.5em 0}
 .s3moves {display:flex;flex-direction:column;justify-content:space-between}
 .s3moves h2, .s3moves p {margin:0;font-size:1em}
 .s3moves b {color:#ffda58}
 .s3moves .heroes {display:grid;grid-template-columns:repeat(3,1fr);gap:calc(1.5 * var(--mm))}
 .s3moves .heroes div {display:flex;flex-direction:column;gap:.4em;padding:.3em;border:2px solid #478dea}
 .s3moves .heroes .now {border-color:#5dff8a;background:#0c3a22}
 .s3moves .shields {display:grid;grid-template-columns:auto auto auto;justify-content:space-between;gap:.25em .6em}
 .s3moves .shields .now {color:#5dff8a}
 .s3gems {text-align:center;overflow:auto}
 .s3gems canvas {display:block;margin:calc(2 * var(--mm)) auto}
 .s3gems .counts {display:grid;grid-template-columns:1fr 1fr;gap:calc(2 * var(--mm))}
 .s3gems .counts div {display:flex;justify-content:center;align-items:baseline;gap:.6em;border:2px solid #478dea;padding:.3em}
 .s3gems .counts b {font-size:1.25em;color:#ffda58}
 .s3gems p {margin:.6em 0 0}
 .s3gems .lead {color:#ffda58;font-size:1.25em}
 ` + look.css,
  panels: [
    look.wrap({
      id: "status",
      title: "Status",
      draw(root, pv, size) {
        const v = pv.act;
        const foes = pv.place?.guardians ?? [];
        let box = root.querySelector<HTMLElement>(".s3status");
        if (!box) {
          box = el("div", "s3status");
          root.replaceChildren(box);
        }
        if (drewAlready(box, [v, foes.map((g) => g.hits)], size)) return;
        if (!v) {
          box.textContent = "Start an act to see its map and counters.";
          return;
        }
        const numbers = el("div", "numbers");
        for (const [label, n] of [
          ["Rings", v.rings],
          ["Time", v.time],
          ["Lives", v.lives],
        ] as const) {
          const cell = el("div", n === 0 ? "empty" : "", label);
          cell.append(el("b", "", String(n)));
          numbers.append(cell);
        }
        const guard = el("div", "guard", "Guardian: hits left");
        guard.append(el("b", "", foes.map((g) => g.hits).join(" and ")));
        const canvas = el("canvas");
        const below = foes.length ? 54 : 42;
        const unit = fitSquares(canvas, W, H, { width: size.width, height: Math.max(H, size.height - below * size.mm) }, size.mm);
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = "#06152d";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = "#356a99";
        v.rows.forEach((line, y) => {
          for (let x = 0; x < W; x++) if (line[x] === "1") ctx.fillRect(x * unit, y * unit, unit, unit);
        });
        const dot = (x: number, y: number, color: string, radius: number) => {
          ctx.beginPath();
          ctx.arc(x * unit, y * unit, Math.max(2, unit * radius), 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.fill();
          ctx.strokeStyle = "#051228";
          ctx.lineWidth = Math.max(1, unit * 0.2);
          ctx.stroke();
        };
        for (const p of v.dots) dot(p.x, p.y, "#ffda58", 0.85);
        dot(v.hero.x, v.hero.y, "#ffffff", 1.65);
        // No middle dot: the game font has none, but it has a colon.
        box.replaceChildren(
          el("h2", "", v.place.replace(" · ", " ")),
          numbers,
          ...(foes.length ? [guard] : []),
          canvas,
          el("div", "key", "White: You  Gold: Rings  Blue: Land"),
        );
      },
    }),
    look.wrap(mapPanel),
    look.wrap(movesPanel),
    look.wrap(gemsPanel),
  ],
};

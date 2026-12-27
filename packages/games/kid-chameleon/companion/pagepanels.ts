// The three pages: Status (the helmet worn, what its buttons do and what diamonds buy), Map (the level in the game's own
// art, with signs after a tap) and Levels (a chart of the levels, with the ways between them after a tap).
import type { PagePanel, PagePanels, PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import { newKeyMap, newPadMap } from "../../../player/controls.ts";
import { type Hands, handsNow } from "../../../player/hands.ts";
import { keyLabel, padButtonLabel } from "../../../player/keymap.ts";
import { drawArrow } from "../../shared/arrow.ts";
import { ART_STORE_KEY, artPictureFromEvent, decodeArtMap, recallArtPicture, rememberArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { u16 } from "../../shared/bytes.ts";
import { el } from "../../shared/dom.ts";
import { fold, type Fold, folded, foldPoint } from "../../shared/foldedmap.ts";
import { type GameStyleView, gameStyleFromEvent } from "../../shared/gamestyle.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import {
  buys,
  Chart,
  CONTROL_CHOICE,
  CONTROLS,
  ELSEWHERE,
  EXTRA_HITS,
  HELMET_SIGNS,
  HELMETS,
  LAST,
  type Mark,
  type MarkKind,
  marks,
  NAMES,
  SIDE,
  TOUCH_NAMES,
  UNUSED,
  type Way,
} from "../levels.ts";
import { KID_X, KID_Y, LEVEL, pictureLevel, whereabouts, type Whereabouts } from "../map.ts";
import { look } from "./panelstyle.ts";

function next(level: number, x: number, y: number, helmet: number) {
  if (level === LAST) return "Defeat the boss to reveal the flag at the lower left.";
  if (level === 0) return "Cross the slopes and bridges to the flag on the right.";
  if (level === 1) {
    if (y > 400) {
      if (x < 1840) return "Follow the cave to the right.";
      if (x < 1940 && y > 510) return "Break the low ceiling with jumps. Leave room for a running jump.";
      return "Jump onto the pad at the right end and press Down.";
    }
    if (x < 384) return "Drop down the well before the rock wall.";
    return "Cross the woods to the flag on the right.";
  }
  if (level === 2 && y > 1500 && x < 160)
    return helmet === 7 ? "Run right through the wall." : "Jump under the prize blocks for the Berzerker helmet.";
  return "";
}
export function status(r: Uint8Array) {
  if (!whereabouts(r)) return null;
  const level = u16(r, LEVEL),
    helmet = u16(r, 0xfc46);
  const minutes = u16(r, 0xfc22),
    tens = u16(r, 0xfc20),
    ones = u16(r, 0xfc1e);
  return {
    level,
    name: NAMES[level] ?? "Level " + (level + 1),
    helmet: HELMETS[helmet] ? helmet : 0,
    form: HELMETS[helmet]?.name ?? "Changing helmet",
    time: minutes + ":" + tens + ones,
    hp: u16(r, 0xfc40),
    most: (HELMETS[helmet]?.hits ?? 3) + u16(r, EXTRA_HITS),
    lives: u16(r, 0xfc3e),
    diamonds: u16(r, 0xfc42),
    controls: CONTROLS[u16(r, CONTROL_CHOICE)] ? u16(r, CONTROL_CHOICE) : 0,
    goal: next(level, u16(r, KID_X), u16(r, KID_Y), helmet),
  };
}
type Player = NonNullable<ReturnType<typeof status>>;

/** What the player has asked to see, kept with the game's companion records. */
export interface Asked {
  signs: boolean;
  ways: boolean;
  whole: boolean;
}
const ASKED_KEY = "asked-to-see";
const NOTHING_ASKED: Asked = { signs: false, ways: false, whole: true };

export interface View {
  gameStyle: GameStyleView | null;
  player: Player | null;
  hintRevision: number;
  scene: number;
  at: Whereabouts | null;
  /** The key of the level's picture, or "" while there is none, and whether it is in the store. */
  art: string;
  stored: boolean;
  marks: Mark[];
  /** The ways out of the level being played, and of the one picked on the chart. */
  here: Way[];
  picked: number;
  ways: Way[];
  asked: Asked;
}
/** What the pages ask for: what to show, or another level's ways on the chart. */
type Act = Asked | { pick: number };

/** What the player finds the buttons for running, jumping, the special move and Start under: on the keys, the controller or the screen, whichever is in use. */
export function buttonWords(choice: number, hands: Hands): string[] {
  const buttons = [...CONTROLS[choice], "Start" as const];
  if (hands === "touch") return buttons.map((button) => TOUCH_NAMES[button]);
  const map = hands === "keys" ? newKeyMap() : newPadMap();
  try {
    map.load(localStorage.getItem(hands === "keys" ? "sfp.keys" : "sfp.pad"));
  } catch {
    // No storage: the app's own places.
  }
  const label = hands === "keys" ? keyLabel : padButtonLabel;
  return buttons.map((button) => label(map.get(button).find((code) => code) ?? "") || "no button");
}

const row = (className: string, ...parts: (HTMLElement | string)[]): HTMLElement => {
  const line = el("div", className);
  line.append(...parts);
  return line;
};

function powerRows(player: Player, narrow: boolean): HTMLElement[] {
  const helmet = HELMETS[player.helmet];
  const now = buys(helmet, player.diamonds);
  return helmet.powers.map((power, i) => {
    const dear = now !== null && now > i;
    const word = dear
      ? "Now the " + helmet.powers[now].cost + " one"
      : now === i
        ? "Leaves " + (player.diamonds - power.cost)
        : "Needs " + (power.cost - player.diamonds) + " more";
    const line = row(
      "kidPower" + (now === i ? " ready" : ""),
      el("b", "kidCost", String(power.cost)),
      el("span", "kidWhat", power.name),
      el("span", "kidThen", word),
    );
    if (!narrow) line.append(el("span", "kidDoes", power.does));
    return line;
  });
}

/** The level, the time and what Kid has. */
const topLines = (player: Player): HTMLElement[] => [
  row("kidLine", el("strong", "", player.name), el("b", "kidTime", player.time)),
  row(
    "kidLine",
    el("span", "", "Hits " + player.hp + " of " + player.most),
    el("span", "", "Lives " + player.lives),
    el("span", "", "Diamonds " + player.diamonds),
  ),
];

/** The helmet worn: what it does, which buttons do it, and what diamonds buy with it. */
function helmetLines(player: Player, size: PanelSize, buttons: string[]): HTMLElement[] {
  const narrow = size.width < 90 * size.mm;
  const helmet = HELMETS[player.helmet];
  const [speed, jump, special, start] = buttons;
  const lines: HTMLElement[] = [];
  if (helmet.does) lines.push(el("p", "", helmet.does));
  if (helmet.special) lines.push(row("kidMove", el("b", "kidKey", special), el("span", "", helmet.special)));
  // The buttons on the screen say so themselves.
  if (jump !== "Jump" || speed !== "Run")
    lines.push(row("kidMove", el("b", "kidKey", jump), el("span", "", "Jump"), el("b", "kidKey", speed), el("span", "", "Run")));
  lines.push(el("p", "kidHow", `Diamonds buy powers. Hold ${speed}, press ${start}`), ...powerRows(player, narrow));
  return lines;
}

function makeStatus(root: HTMLElement) {
  const box = el("div", "kidStats");
  const button = el("button", "kidButton", "Hint");
  const clue = el("p", "kidClue");
  button.type = "button";
  const show = (on: boolean): void => {
    clue.hidden = !on;
    button.setAttribute("aria-expanded", String(on));
  };
  button.onclick = () => show(!!clue.hidden);
  show(false);
  box.append(el("div", "kidTop"), row("kidLine kidWorn", el("strong", "kidForm"), button), clue, el("div", "kidReadout"));
  root.replaceChildren(box);
  return box;
}

const statusPanel: PagePanel<View> = {
  id: "status",
  title: "Status",
  draw(root, { player, hintRevision }, size) {
    const box = root.querySelector<HTMLElement>(".kidStats") ?? makeStatus(root);
    const buttons = player ? buttonWords(player.controls, handsNow()) : [];
    if (drewAlready(box, [player, hintRevision, buttons], size)) return;
    const [top, worn, readout] = [".kidTop", ".kidWorn", ".kidReadout"].map((name) => box.querySelector<HTMLElement>(name)!);
    const button = box.querySelector("button")!;
    const clue = box.querySelector<HTMLParagraphElement>(".kidClue")!;
    if (box.dataset.hintRevision !== String(hintRevision)) {
      box.dataset.hintRevision = String(hintRevision);
      if (!clue.hidden) button.click();
    }
    clue.textContent = player?.goal ?? "";
    button.hidden = !player?.goal;
    worn.hidden = !player;
    if (!player) {
      top.textContent = "Start a level";
      readout.replaceChildren();
      return;
    }
    worn.querySelector(".kidForm")!.textContent = player.form;
    top.replaceChildren(...topLines(player));
    readout.replaceChildren(...helmetLines(player, size, buttons));
  },
};

/** A sign's colours. */
const LOOKS: Record<MarkKind, { fill: string; ink: string }> = {
  flag: { fill: "#5dff8a", ink: "#000000" },
  pad: { fill: "#ffe25b", ink: "#000000" },
  arrive: { fill: "#000000", ink: "#ffe25b" },
  secret: { fill: "#ff8df0", ink: "#000000" },
  hidden: { fill: "#ff9a5a", ink: "#000000" },
  helmet: { fill: "#8fd0ff", ink: "#000000" },
  prize: { fill: "#ffffff", ink: "#000000" },
};
/** Later ones lie over the earlier. */
const ORDER: MarkKind[] = ["hidden", "prize", "helmet", "arrive", "pad", "secret", "flag"];
/** The signs' letters and the seam between two pieces of a folded level. */
const LETTER = 5.2;
const SEAM = "#4a5aa8";

/** Where a way leads, in words: the level, and the small room before it. */
export const wayWords = (way: Way): string =>
  way.ends.map((e) => `${e.to + 1} ${NAMES[e.to]}`).join(" or ") + (way.over >= 0 ? " by " + NAMES[way.over] : "");

const PRIZES: Record<string, string> = { L: "Extra life", T: "Clock", N: "Extra continue" };
/** The key to the signs that are on this level's map, in the order they are looked for. */
export function mapKey(all: readonly Mark[], ways: readonly Way[]): { kind: MarkKind; sign: string; text: string }[] {
  const has = (kind: MarkKind): string[] => [...new Set(all.filter((m) => m.kind === kind).map((m) => m.sign))].sort();
  const key: { kind: MarkKind; sign: string; text: string }[] = [];
  const pads = ways.filter((w) => w.by === "pad");
  if (has("flag").length) key.push({ kind: "flag", sign: "F", text: "Flag" });
  if (has("arrive").length) key.push({ kind: "arrive", sign: "a", text: "Out of pad a" });
  if (has("hidden").length) key.push({ kind: "hidden", sign: "", text: "Hidden block" });
  for (const sign of has("helmet")) key.push({ kind: "helmet", sign, text: HELMETS[HELMET_SIGNS.indexOf(sign)].name });
  for (const sign of has("prize")) key.push({ kind: "prize", sign, text: PRIZES[sign] });
  if (has("secret").length) key.push({ kind: "secret", sign: "!", text: "Secret way. See Levels" });
  for (const sign of has("pad")) if (/\d/.test(sign)) key.push({ kind: "pad", sign, text: wayWords(pads[Number(sign) - 1]) });
  return key;
}

function badge(kind: MarkKind, sign: string): HTMLElement {
  const mark = el("span", "kidBadge " + kind, sign);
  mark.style.background = LOOKS[kind].fill;
  mark.style.color = LOOKS[kind].ink;
  return mark;
}

function drawSigns(o: ArtOverlayContext, all: readonly Mark[], f: Fold, letter: number): void {
  const { ctx, dpr } = o;
  const r = letter * 0.7 * dpr;
  ctx.font = `bold ${letter * dpr}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const drawn: { x: number; y: number; id: string }[] = [];
  for (const kind of ORDER)
    for (const m of all) {
      if (m.kind !== kind) continue;
      const place = foldPoint(f, m.x, m.y);
      const p = o.toCanvas(place.x, place.y);
      const { fill, ink } = LOOKS[kind];
      if (kind === "hidden") {
        const half = Math.max(5 * dpr, 8 * o.scale * dpr);
        ctx.strokeStyle = "#000";
        ctx.lineWidth = 5 * dpr;
        ctx.strokeRect(p.x - half, p.y - half, 2 * half, 2 * half);
        ctx.strokeStyle = fill;
        ctx.lineWidth = 3 * dpr;
        ctx.strokeRect(p.x - half, p.y - half, 2 * half, 2 * half);
        continue;
      }
      // One sign for several of a kind side by side.
      const id = kind + m.sign;
      if (drawn.some((d) => d.id === id && Math.hypot(d.x - p.x, d.y - p.y) < 2.2 * r)) continue;
      drawn.push({ x: p.x, y: p.y, id });
      // The sign stands on a post, so that the place itself stays in sight; at the top of the page it hangs.
      const up = p.y > 3 * r ? -1 : 1;
      const y = p.y + up * 1.9 * r;
      ctx.fillStyle = fill === "#000000" ? ink : fill;
      ctx.fillRect(p.x - 2 * dpr, Math.min(p.y, y), 4 * dpr, 1.9 * r);
      ctx.beginPath();
      ctx.arc(p.x, y, r, 0, 2 * Math.PI);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = kind === "arrive" ? ink : "#000";
      ctx.lineWidth = (kind === "arrive" ? 3 : 1.5) * dpr;
      ctx.stroke();
      ctx.fillStyle = ink;
      ctx.fillText(m.sign, p.x, y);
    }
}

function drawKid(o: ArtOverlayContext, at: Whereabouts, f: Fold, mm: number): void {
  const { ctx, dpr } = o;
  // The console's picture may lie over the end of a row: a part in each.
  const [x0, y0] = [at.screen.x, at.screen.y];
  const [w, h] = [Math.min(320, at.size[0]), Math.min(224, at.size[1])];
  const cut = f.columns ? f.height - (y0 % f.height) : f.width - (x0 % f.width);
  const parts =
    f.pieces > 1 && cut < (f.columns ? h : w)
      ? f.columns
        ? [
            [x0, y0, w, cut],
            [x0, y0 + cut, w, h - cut],
          ]
        : [
            [x0, y0, cut, h],
            [x0 + cut, y0, w - cut, h],
          ]
      : [[x0, y0, w, h]];
  for (const [colour, width] of [
    ["#000", 5],
    ["#fff", 2.5],
  ] as const) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = width * dpr;
    for (const [x, y, pw, ph] of parts) {
      const from = foldPoint(f, x, y);
      const a = o.toCanvas(from.x, from.y);
      const b = o.toCanvas(from.x + pw, from.y + ph);
      ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
    }
  }
  const kid = foldPoint(f, at.kid.x, at.kid.y);
  const p = o.toCanvas(kid.x, kid.y - 16);
  drawArrow(ctx, p.x, p.y, 90, Math.round(4 * mm * dpr));
}

interface MapState {
  key: string;
  loading: string;
  picture: HTMLCanvasElement | null;
  fold: Fold | null;
  sheet: HTMLCanvasElement | null;
  map: ArtMapCanvas | null;
  whole: boolean | null;
}
const mapStates = new WeakMap<HTMLElement, MapState>();

function makeMap(root: HTMLElement) {
  const box = el("div", "kidMap");
  const controls = el("div", "kidMapControls");
  const kid = el("button", "kidButton", "Kid");
  const level = el("button", "kidButton", "Level");
  const signs = el("button", "kidButton kidSigns");
  kid.title = "Follow Kid";
  level.title = "Show the whole level";
  for (const button of [kid, level, signs]) button.type = "button";
  controls.append(kid, level, signs);
  box.append(controls, el("div", "kidChart"), el("div", "kidKeyList"));
  root.replaceChildren(box);
  return box;
}

const mapPanel: PagePanel<View> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, { at, art, stored, marks: all, here, asked, scene }, size, tools) {
    const box = root.querySelector<HTMLElement>(".kidMap") ?? makeMap(root);
    const [kid, level, signs] = box.querySelectorAll("button");
    const room = box.querySelector<HTMLElement>(".kidChart")!;
    const keyBox = box.querySelector<HTMLElement>(".kidKeyList")!;
    const s: MapState = mapStates.get(box) ?? { key: "", loading: "", picture: null, fold: null, sheet: null, map: null, whole: null };
    mapStates.set(box, s);
    const take = (bytes: Uint8Array): void => {
      s.picture = artMapCanvas(bytes);
      s.key = art;
      s.fold = null;
    };
    if (at && art && s.key !== art) {
      const bytes = recallArtPicture(art);
      if (bytes) take(bytes);
      else if (tools?.store && stored && s.loading !== art) {
        s.loading = art;
        void tools.store
          .get(ART_STORE_KEY)
          .then((data) => {
            if (s.loading !== art || !data || decodeArtMap(data)?.key !== art) return;
            take(data);
            tools.redraw();
          })
          .catch(() => {
            s.loading = "";
          });
      }
    }
    // After a block breaks the picture before it stays until the new one is here.
    const ready = !!at && !!art && !!s.picture && pictureLevel(s.key) === at.level;
    box.querySelector<HTMLElement>(".kidMapControls")!.hidden = !ready;
    if (!ready || !at || !s.picture) {
      s.map = null;
      room.textContent = at ? "Reading the level…" : "Start a level";
      keyBox.hidden = true;
      return;
    }
    kid.onclick = () => tools?.act({ ...asked, whole: false } satisfies Act);
    level.onclick = () => tools?.act({ ...asked, whole: true } satisfies Act);
    signs.onclick = () => tools?.act({ ...asked, signs: !asked.signs } satisfies Act);
    kid.setAttribute("aria-pressed", String(!asked.whole));
    level.setAttribute("aria-pressed", String(asked.whole));
    signs.setAttribute("aria-pressed", String(asked.signs));
    signs.textContent = asked.signs ? "Hide signs" : "Show signs";
    const key = asked.signs ? mapKey(all, here) : [];
    keyBox.hidden = !key.length;
    const text = JSON.stringify(key);
    if (keyBox.dataset.text !== text) {
      keyBox.dataset.text = text;
      keyBox.replaceChildren(...key.map((k) => row("kidKeyItem", badge(k.kind, k.sign), el("span", "", k.text))));
    }
    const width = Math.max(1, room.clientWidth);
    const height = Math.max(1, room.clientHeight);
    // Folded for the room without the key, so that a tap on the button does not lay the level out anew.
    const { width: pw, height: ph } = s.picture;
    const f = asked.whole
      ? fold(pw, ph, width, Math.max(1, size.height - 12 * size.mm))
      : { width: pw, height: ph, pieces: 1, columns: false, gap: 0 };
    if (!s.fold || !s.map || s.whole !== asked.whole || s.fold.pieces !== f.pieces) {
      s.sheet = folded(s.picture, f, SEAM);
      s.fold = f;
      if (!s.map || s.whole !== asked.whole) {
        s.map = new ArtMapCanvas(el("canvas"), "fit");
        s.map.canvas.setAttribute("aria-label", "Map with Kid marked by an arrow and the screen outlined");
        room.replaceChildren(s.map.canvas);
      }
      s.whole = asked.whole;
    }
    s.map.update({
      areaKey: `${scene} ${at.level} ${asked.whole} ${f.pieces}`,
      picture: s.sheet!,
      viewW: width,
      viewH: height,
      baseScale: asked.whole ? "fit" : Math.min(width / Math.min(pw, 480), height / Math.min(ph, 320)),
      target: foldPoint(f, at.kid.x, at.kid.y),
      overlay(o) {
        if (asked.signs) drawSigns(o, all, f, LETTER * size.mm);
        drawKid(o, at, f, size.mm);
      },
    });
  },
};

const LEVELS_ACROSS = 13;
/** The level's place in the game, in words. */
export const numbered = (level: number): string =>
  level <= LAST ? `${level + 1} of ${LAST + 1}` : level < ELSEWHERE ? `Side ${level + 1}` : "Between levels";
const WAY_KIND: Record<Way["by"], MarkKind> = { flag: "flag", pad: "pad", secret: "secret", score: "prize" };
/** The two ways that no pad and no flag shows. */
const HOW: Partial<Record<Way["by"], string>> = {
  secret: "From the hill before the flag, jump along the prize blocks. On the last one hold jump and add down, right and special.",
  score: "Take a points prize here that brings you to 100,000 points or more.",
};

const levelsPanel: PagePanel<View> = {
  id: "levels",
  title: "Levels",
  draw(root, { player, asked, picked, ways: known }, size, tools) {
    let box = root.querySelector<HTMLElement>(".kidLevels");
    if (!box) {
      box = el("div", "kidLevels");
      root.replaceChildren(box);
    }
    if (drewAlready(box, [player?.level, asked.ways, picked, known], size)) return;
    if (!player) {
      box.replaceChildren(el("div", "", "Start a level"));
      return;
    }
    const button = el("button", "kidButton", asked.ways ? "Hide ways" : "Show ways");
    button.type = "button";
    button.setAttribute("aria-pressed", String(asked.ways));
    button.onclick = () => tools?.act({ ...asked, ways: !asked.ways } satisfies Act);
    const ways = asked.ways ? known : [];
    const ahead = new Set(ways.flatMap((w) => w.ends.map((e) => e.to)));
    const grid = el("div", "kidGrid");
    for (let level = 0; level < ELSEWHERE; level++) {
      if (UNUSED.includes(level)) continue;
      if (level === SIDE) grid.append(el("div", "kidSide", "Side levels"));
      const names = ["kidCell"];
      if (level === player.level) names.push("here");
      if (level === picked) names.push("picked");
      if (ahead.has(level)) names.push("ahead");
      const cell = el("button", names.join(" "), String(level + 1));
      cell.type = "button";
      cell.disabled = !asked.ways;
      cell.onclick = () => tools?.act({ pick: level } satisfies Act);
      grid.append(cell);
    }
    const list: HTMLElement[] = [];
    if (asked.ways) {
      list.push(
        row(
          "kidWay kidWayHead",
          el("span", "kidTo", ways.length ? "Way on" : "The last level"),
          el("span", "kidLeft", ways.length ? "Levels left at best" : ""),
        ),
      );
      let pad = 0;
      for (const way of ways) {
        const sign = way.by === "pad" ? String(++pad) : way.by === "flag" ? "F" : way.by === "secret" ? "!" : "P";
        way.ends.forEach((end, i) => {
          const by = way.over >= 0 && i === 0 ? " by " + NAMES[way.over] : "";
          const back = end.to === picked ? "Back here" : `${end.to + 1} ${NAMES[end.to]}`;
          list.push(
            row(
              "kidWay",
              badge(WAY_KIND[way.by], sign),
              el("span", "kidTo", (i ? "or " : "") + back + by),
              el("b", "kidLeft", end.left < 0 ? "" : String(end.left)),
            ),
          );
        });
        const how = HOW[way.by];
        if (how) list.push(el("p", "kidHowTo", how));
      }
    }
    box.replaceChildren(row("kidLine", el("strong", "", NAMES[picked]), el("span", "", numbered(picked)), button), grid, ...list);
  },
};

const all = [statusPanel, mapPanel, levelsPanel];

export const pagePanels: PagePanels<View> = {
  first: "map",
  oneScreenTabs: {},
  panels: all.map((p) => look.wrap(p)),
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
  margin: look.wrap(statusPanel),
  quick: { label: "Map", panel: "map", key: "n" },
  style:
    look.css +
    `.kidStats,.kidTop,.kidReadout,.kidLevels{display:grid;gap:calc(.6 * var(--mm));align-content:start}
    .kidStats,.kidLevels,.kidMap{font-size:calc(5 * var(--mm));line-height:1.2}
    .kidStats p,.kidLevels p{margin:0}.kidClue{color:#8fd0ff}.kidStats strong,.kidLevels strong{color:#ffc74d}.kidTime{font-variant-numeric:tabular-nums}
    .kidLine{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0 1em}
    .kidMove{display:flex;align-items:baseline;gap:.5em}
    .kidKey{flex:none;min-width:1.3em;text-align:center;color:#000;background:#ffe25b;border-radius:.2em}
    .kidPower{display:grid;grid-template-columns:2em 1fr auto;gap:0 .5em;align-items:baseline;border-left:.2em solid transparent;padding-left:.3em}
    .kidPower.ready{border-color:#5dff8a}.kidPower.ready .kidThen,.kidPower.ready .kidWhat{color:#5dff8a}.kidCost{color:#ffe25b}.kidDoes{grid-column:2/4}
    .kidButton{justify-self:start;min-height:calc(10 * var(--mm));padding:.12em .5em;color:inherit;font:inherit;
      background:transparent;border:2px solid #b8c4d8;border-radius:.2em;cursor:pointer}
    .kidButton[aria-pressed=true],.kidButton[aria-expanded=true]{border-color:#ffe25b;background:#263044}
    .kidButton:focus-visible,.kidCell:focus-visible{outline:2px solid currentColor;outline-offset:-3px}
    .kidMap{display:flex;flex-direction:column;height:100%;gap:calc(1 * var(--mm))}
    .kidMapControls{display:flex;gap:calc(2 * var(--mm));flex:none}.kidSigns{margin-left:auto}
    .kidChart{flex:1 1 0;min-height:0;overflow:hidden}.kidChart canvas{display:block;touch-action:none}
    .kidKeyList{display:flex;flex-wrap:wrap;gap:.1em 1em;flex:none}
    .kidKeyItem,.kidWay{display:flex;align-items:center;gap:.5em}
    .kidBadge{flex:none;box-sizing:border-box;min-width:1.35em;height:1.35em;line-height:1.35em;border-radius:1em;text-align:center;font-weight:bold}
    .kidBadge.hidden{border-radius:0;min-width:1em;height:1em}.kidBadge.arrive{border:2px solid #ffe25b;line-height:1.2em}
    .kidGrid{display:grid;grid-template-columns:repeat(${LEVELS_ACROSS},1fr);gap:calc(.6 * var(--mm))}
    .kidSide{grid-column:1/-1}
    .kidCell{min-width:0;height:calc(6 * var(--mm));padding:0;color:#fff;font:inherit;line-height:1;background:#263044;border:2px solid #263044;border-radius:.15em}
    .kidCell.here{background:#ffe25b;color:#000}.kidCell.ahead{border-color:#5dff8a;color:#5dff8a}.kidCell.picked{border-color:#fff}
    .kidTo{flex:1}.kidWayHead{color:#ffc74d}.kidLeft{color:#5dff8a}.kidWayHead .kidLeft{color:inherit}
    .kidStats [hidden],.kidMap [hidden]{display:none}
    `,
  async observe({ rom, store }) {
    let gameStyle: GameStyleView | null = null;
    let player: View["player"] = null;
    let at: Whereabouts | null = null;
    let level: number | null = null;
    let hintRevision = 0;
    let scene = 0;
    let chart: Chart | null = null;
    let found: Mark[] = [];
    let art = "";
    let artLevel = -1;
    let stored = "";
    let asked = NOTHING_ASKED;
    let picked = 0;
    let chose = false;
    try {
      chart = new Chart(rom);
    } catch {
      // A cartridge changed so much that its levels cannot be read: no chart.
    }
    const saved = await store.get(ASKED_KEY).catch(() => null);
    if (saved?.length === 3 && !chose) asked = { signs: saved[0] === 1, ways: saved[1] === 1, whole: saved[2] === 1 };
    return {
      act(action: unknown) {
        const pick = (action as { pick?: unknown } | null)?.pick;
        if (typeof pick === "number" && NAMES[pick]) {
          picked = pick;
          return;
        }
        const to = action as Partial<Asked> | null;
        if (typeof to?.signs !== "boolean" || typeof to.ways !== "boolean" || typeof to.whole !== "boolean") return;
        chose = true;
        asked = { signs: to.signs, ways: to.ways, whole: to.whole };
        void store.set(ASKED_KEY, Uint8Array.of(+to.signs, +to.ways, +to.whole)).catch(() => {});
      },
      take(_frame, ram, events) {
        for (const e of events) {
          gameStyle = gameStyleFromEvent(e) ?? gameStyle;
          const picture = artPictureFromEvent(e);
          if (!picture) continue;
          art = picture.key;
          artLevel = pictureLevel(e.fields.areaKey);
          rememberArtPicture(art, picture.bytes);
          void store
            .set(ART_STORE_KEY, picture.bytes)
            .then(() => {
              if (art === picture.key) stored = picture.key;
            })
            .catch(() => {});
        }
        const jumped = events.some((e) => e.kind === "jump");
        if (!ram && !jumped) return;
        const nextPlayer = ram ? status(ram) : null;
        const nextLevel = nextPlayer?.level ?? null;
        if (jumped || level !== nextLevel) scene++;
        if (jumped || level !== nextLevel || player?.goal !== nextPlayer?.goal) hintRevision++;
        if (jumped || level !== nextLevel) picked = nextLevel ?? 0;
        level = nextLevel;
        player = nextPlayer;
        at = ram ? whereabouts(ram) : null;
        found = ram && player && chart ? marks(ram, chart, rom) : [];
      },
      views() {
        const key = at && at.level === artLevel ? art : "";
        const shown = asked.ways ? picked : (level ?? 0);
        return {
          gameStyle,
          player,
          hintRevision,
          scene,
          at,
          art: key,
          stored: key !== "" && stored === key,
          marks: found,
          here: chart?.ways(level ?? 0) ?? [],
          picked: shown,
          ways: chart?.ways(shown) ?? [],
          asked,
        };
      },
    };
  },
};

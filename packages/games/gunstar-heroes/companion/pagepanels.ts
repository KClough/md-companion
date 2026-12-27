import type { PagePanels, PagePanel, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import {
  ART_SCENE_EVENT,
  ART_STORE_KEY,
  artPictureFromEvent,
  decodeArtMap,
  recallArtPicture,
  rememberArtPicture,
} from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas } from "../../shared/artmappanel.ts";
import { fold, type Fold, folded, foldPoint } from "../../shared/foldedmap.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { el } from "../../shared/dom.ts";
import { Sheet } from "../../shared/sheet.ts";
import { u16, s16 } from "../../shared/bytes.ts";
import { bossMeter, guardian, palace, type Palace } from "../guardians.ts";
import { type Ground, ground } from "../map.ts";
import { drawGuardian, drawPalace, drawWeapons, type GuardianView, inside } from "../pages.ts";
import { type Arms, arms, type Figure, figure, knownShots, NAMES, SHOTS, Switch } from "../weapons.ts";
import { ACTIVE, STAGE, playing } from "../wideview.ts";

import { type GameStyleView, gameStyleFromEvent } from "../../shared/gamestyle.ts";
import { look } from "./panelstyle.ts";

export { bossMeter };
// $AD98 reads the low digit then four packed pairs. $AEFA and $AF28
// select the two icons by $6E and $70 and test bits 0 and 1 at $72.
export function equipment(r: Uint8Array) {
  if (!(r[ACTIVE] & 1) || !playing(r)) return null;
  let score = r[0xa464] & 15;
  for (let i = 0xa465; i <= 0xa468; i++) score = score * 100 + (r[i] >> 4) * 10 + (r[i] & 15);
  const first = NAMES[u16(r, 0xa46e) / 4] || "",
    second = NAMES[u16(r, 0xa470) / 4] || "";
  const mode = r[0xa472] & 3;
  const active = [mode & 1 ? first : "", mode & 2 ? second : ""].filter(Boolean).join(" + ");
  return { score, first, second, active, boss: bossMeter(r) };
}
export function status(r: Uint8Array) {
  const index = u16(r, STAGE);
  if (!playing(r) || index % 4 || index > 20) return null;
  return {
    stage: 1 + index / 4,
    vitality: r[ACTIVE] & 1 ? Math.max(0, s16(r, 0xa424)) : 0,
    ...(!(r[ACTIVE] & 1) ? { firstOut: true } : {}),
    ...(r[ACTIVE] & 2 ? { second: Math.max(0, s16(r, 0xa624)) } : {}),
  };
}
export type View = {
  gear: ReturnType<typeof equipment>;
  gameStyle: GameStyleView | null;
  player: ReturnType<typeof status>;
  arms: Arms | null;
  /** Every shot at the difficulty being played. */
  figures: Figure[];
  guardian: GuardianView | null;
  palace: Palace | null;
  /** The ground of the part the player is in, the key of its picture ("" while there is none), and whether that is kept. */
  ground: Ground | null;
  art: string;
  stored: boolean;
  shown: Shown;
};
/** What the player has asked to see, each kept. */
interface Shown {
  how: boolean;
  squares: boolean;
}
type Asked = { firing: number } | { show: keyof Shown; on: boolean };
const SHOWN_KEY = "gunstar-shown";
const statusPanel: PagePanel<View> = {
  id: "status",
  title: "Status",
  draw(root, { player, gear }, size) {
    const box = root.querySelector<HTMLElement>(".gunstar") ?? el("div", "gunstar ledger");
    if (drewAlready(box, [player, gear], size)) return;
    root.replaceChildren(box);
    if (!player) {
      box.textContent = "Choose a stage";
      return;
    }
    box.replaceChildren(el("strong", "", "Stage " + player.stage));
    const add = (n: number, value: number) => box.append(el("div", "", "Player " + n + " vitality"), el("b", "", String(value)));
    if (!player.firstOut) add(1, player.vitality);
    if (player.second !== undefined) add(2, player.second);
    if (gear) {
      if (gear.boss !== null) box.append(el("strong", "", "Boss " + gear.boss));
      box.append(el("div", "", "Score " + gear.score));
      if (gear.first || gear.second) box.append(el("div", "", "Held " + [gear.first, gear.second].filter(Boolean).join(" / ")));
      if (gear.active) box.append(el("div", "", "Using " + gear.active));
    }
  },
};
// Stage finishes from Deeto’s Genesis walkthrough and the Gunstar Heroes Wiki. These are reference
// entries, so no completion marks are inferred from the stage selector.
export const finishes = ["Pinky Roader", "Seven Force", "Orange", "Black Beat Stepper", "Smash Daisaku", "Core Guard", "Golden Silver"];
const goals: PagePanel<View> = {
  id: "goals",
  title: "Goals",
  draw(root, { player }, size) {
    const box = root.querySelector<HTMLElement>(".ledger") ?? el("div", "gunstar ledger");
    if (drewAlready(box, [player?.stage], size)) return;
    box.replaceChildren(el("strong", "", "Stage bosses"));
    finishes.forEach((boss, i) => {
      box.append(el(player?.stage === i + 1 ? "strong" : "div", "", i + 1 + "  " + boss));
    });
    root.replaceChildren(box);
  },
};
interface Page {
  canvas: HTMLCanvasElement;
  sheet: Sheet;
  drawn: string;
  /** The row or square the player tapped, and what it belonged to. */
  picked: number | null;
  tap: (x: number, y: number) => void;
}
const pages = new WeakMap<HTMLElement, Page>();
/** An element that is one picture of plain pixels. Draws only when `key` changes. */
function picturePage(root: HTMLElement, size: PanelSize, key: unknown, draw: (page: Page, unit: number, again: () => void) => void): void {
  const dpr = globalThis.devicePixelRatio || 1;
  const [w, h] = [Math.floor(size.width * dpr), Math.floor(size.height * dpr)];
  if (w < 1 || h < 1) return;
  let page = pages.get(root);
  if (!page || page.sheet.w !== w || page.sheet.h !== h || !root.contains(page.canvas)) {
    const canvas = el("canvas", "gunstarPage");
    canvas.width = w;
    canvas.height = h;
    canvas.style.width = `${w / dpr}px`;
    canvas.style.height = `${h / dpr}px`;
    const made: Page = { canvas, sheet: new Sheet(w, h), drawn: "", picked: page?.picked ?? null, tap: () => {} };
    canvas.addEventListener("click", (e) => {
      const at = canvas.getBoundingClientRect();
      made.tap((e.clientX - at.left) * dpr, (e.clientY - at.top) * dpr);
    });
    root.replaceChildren(canvas);
    page = made;
    pages.set(root, made);
  }
  const shown = page;
  const paint = (): void => {
    const all = JSON.stringify([key, shown.picked, size.mm]);
    if (shown.drawn === all) return;
    shown.drawn = all;
    draw(shown, size.mm * dpr, paint);
    shown.canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(shown.sheet.px.buffer), w, h), 0, 0);
  };
  paint();
}
function wait(root: HTMLElement, words: string): void {
  pages.delete(root);
  const box = root.querySelector<HTMLElement>(".gunstar") ?? el("div", "gunstar ledger");
  if (box.textContent !== words) box.textContent = words;
  if (box.parentNode !== root) root.replaceChildren(box);
}

const weaponsPanel: PagePanel<View> = {
  id: "weapons",
  title: "Weapons",
  draw(root, { arms: a, figures }, size, tools) {
    if (!a || !figures.length) {
      wait(root, "Your weapons show here in a stage.");
      return;
    }
    picturePage(root, size, a, (page, unit, again) => {
      const taps = drawWeapons(page.sheet, a, figures, page.picked, unit);
      page.tap = (x, y) => {
        const press = taps.firing.find(({ box }) => inside(box, x, y));
        if (press) {
          tools?.act({ firing: press.firing } satisfies Asked);
          return;
        }
        const row = taps.rows.find(({ box }) => inside(box, x, y));
        page.picked = row && row.shot !== page.picked ? row.shot : null;
        again();
      };
    });
  },
};
const guardianPanel: PagePanel<View> = {
  id: "guardian",
  title: "Guardian",
  draw(root, { guardian: g, arms: a, figures, shown }, size, tools) {
    if (!g) {
      wait(root, "A guardian’s strength shows here while you fight one.");
      return;
    }
    picturePage(root, size, [g, a?.hand, shown.how], (page, unit) => {
      const button = drawGuardian(page.sheet, g, a, figures, shown.how, unit);
      page.tap = (x, y) => {
        if (button && inside(button, x, y)) tools?.act({ show: "how", on: !shown.how } satisfies Asked);
      };
    });
  },
};

interface Drawn {
  key: string;
  loading: string;
  picture: HTMLCanvasElement | null;
  /** The picture folded for one room, and the canvas that shows it. */
  fold: Fold | null;
  sheet: HTMLCanvasElement | null;
  map: ArtMapCanvas | null;
}
const maps = new WeakMap<HTMLElement, Drawn>();
/** The line under the map, in layout units. */
const NOTE_MM = 8;
const noMap = (player: View["player"]): string =>
  !player
    ? "Choose a stage"
    : player.stage === 2
      ? "No map here. The mine track loops."
      : player.stage === 3
        ? "No map here. The ship moves in separate columns."
        : player.stage === 6
          ? "No map here. The ship flies freely."
          : "Loading map";
function drawGround(root: HTMLElement, v: View, g: Ground, size: PanelSize, tools?: PanelTools): void {
  pages.delete(root);
  const s: Drawn = maps.get(root) ?? { key: "", loading: "", picture: null, fold: null, sheet: null, map: null };
  maps.set(root, s);
  const take = (bytes: Uint8Array): void => {
    s.picture = artMapCanvas(bytes);
    s.key = v.art;
    s.fold = s.map = null;
  };
  if (v.art && s.key !== v.art) {
    const bytes = recallArtPicture(v.art);
    if (bytes) take(bytes);
    else if (tools?.store && v.stored && s.loading !== v.art) {
      const wanted = (s.loading = v.art);
      void tools.store
        .get(ART_STORE_KEY)
        .then((data) => {
          if (s.loading !== wanted || !data || decodeArtMap(data)?.key !== wanted) return;
          take(data);
          tools.redraw();
        })
        .catch(() => {
          s.loading = "";
        });
    }
  }
  if (!v.art || !s.picture || s.key !== v.art) {
    wait(root, "Loading map");
    return;
  }
  const [width, height] = [Math.max(1, size.width), Math.max(1, size.height - NOTE_MM * size.mm)];
  const f = fold(g.width, g.height, width, height);
  let box = root.querySelector<HTMLElement>(".gunstarMap");
  if (!box || !s.fold || !s.map || s.fold.pieces !== f.pieces || !box.contains(s.map.canvas)) {
    s.fold = f;
    s.sheet = folded(s.picture, f, "#5f86d8");
    // The part is shown whole. A pinch or the wheel changes that until the next one.
    s.map = new ArtMapCanvas(el("canvas"), "fit");
    box = el("div", "gunstarMap");
    box.append(s.map.canvas, el("div", "map-key"));
    root.replaceChildren(box);
  }
  const words = `${g.parts > 1 ? `Part ${g.part} of ${g.parts}   ` : ""}${g.name}`;
  const note = box.querySelector<HTMLElement>(".map-key")!;
  if (note.textContent !== words) note.textContent = words;
  s.map.update({
    areaKey: `${v.art}/${f.pieces}`,
    picture: s.sheet!,
    viewW: width,
    viewH: height,
    target: foldPoint(f, g.x, g.y),
    holdMs: 4000,
    overlay(o) {
      const { ctx, dpr } = o;
      // The console's picture, cut where a row of the page ends.
      for (let left = Math.max(0, g.viewX), end = Math.min(g.width, g.viewX + 320); left < end; ) {
        const stop = f.columns ? end : Math.min(end, (Math.floor(left / f.width) + 1) * f.width);
        const top = Math.max(0, g.viewY);
        const a = foldPoint(f, left, top);
        const [from, to] = [o.toCanvas(a.x, a.y), o.toCanvas(a.x + stop - left, a.y + Math.min(g.height, g.viewY + 224) - top)];
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2 * dpr;
        ctx.strokeRect(from.x, from.y, to.x - from.x, to.y - from.y);
        left = stop;
      }
      if (!o.target) return;
      // The player: a ring, so that nothing under it is lost.
      const p = o.toCanvas(o.target.x, o.target.y);
      for (const [colour, thick] of [
        ["#000000", 7],
        ["#ff4a3d", 4],
      ] as const) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3 * size.mm * dpr, 0, 2 * Math.PI);
        ctx.strokeStyle = colour;
        ctx.lineWidth = thick * dpr;
        ctx.stroke();
      }
    },
  });
}
const mapPanel: PagePanel<View> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, v, size, tools) {
    const { palace: p, ground: g, player, shown } = v;
    if (p) {
      picturePage(root, size, [p, shown.squares], (page, unit, again) => {
        const taps = drawPalace(page.sheet, p, shown.squares, shown.squares ? page.picked : null, unit);
        page.tap = (x, y) => {
          if (inside(taps.names, x, y)) {
            tools?.act({ show: "squares", on: !shown.squares } satisfies Asked);
            return;
          }
          const i = taps.squares.findIndex((box) => inside(box, x, y));
          page.picked = i < 0 || i === page.picked ? null : i;
          again();
        };
      });
      return;
    }
    if (!g || !player) {
      wait(root, noMap(player));
      return;
    }
    drawGround(root, v, g, size, tools);
  },
};
const wants = (v: View): string | null => {
  if (v.guardian) return "guardian";
  if (v.palace) return "map";
  // While there is something to choose: before the first stage, and with a weapon on the ground.
  return v.arms && (v.arms.room || v.arms.lies) ? "weapons" : null;
};
export const pagePanels: PagePanels<View> = {
  oneScreenTabs: {},
  panels: [statusPanel, mapPanel, goals, weaponsPanel, guardianPanel].map((p) => look.wrap(p)),
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
  margin: look.wrap(statusPanel),
  quick: { label: "Map", panel: "map", key: "n" },
  follow: wants,
  style:
    look.css +
    `.gunstarPage,.gunstarMap canvas{display:block}.gunstarMap{height:100%;overflow:hidden}.gunstarMap .map-key{padding-top:calc(1.2 * var(--mm));font-size:calc(5 * var(--mm));line-height:1.1;white-space:pre}.gunstar{display:grid;gap:calc(1.5 * var(--mm));font-size:calc(5 * var(--mm))}.gunstar strong{color:#ffc74d}.gunstar b{font-size:1.7em;font-variant-numeric:tabular-nums}`,
  observe: async ({ rom, store }) => {
    const known = knownShots(rom);
    const tables = known ? [0, 1, 2, 3].map((level) => SHOTS.map((_, i) => figure(rom, i, level))) : [];
    const hands = new Switch();
    let shown: Shown = { how: false, squares: false };
    let asked = false;
    void store
      .get(SHOWN_KEY)
      .then((bytes) => {
        if (!asked && bytes) shown = { how: (bytes[0] & 1) !== 0, squares: (bytes[0] & 2) !== 0 };
      })
      .catch(() => {});
    let player: View["player"] = null,
      gear: View["gear"] = null,
      gameStyle: GameStyleView | null = null,
      mine: Arms | null = null,
      foe: GuardianView | null = null,
      board: Palace | null = null,
      here: Ground | null = null;
    let scene = "",
      built = "",
      art = "",
      stored = "";
    /** The strength was not counting at the last look, so a guardian met now is at the start. */
    let fresh = false;
    return {
      act(action: unknown) {
        const a = action as Partial<{ firing: number; show: string; on: boolean }> | null;
        if (typeof a?.firing === "number") {
          hands.ask(a.firing);
          return;
        }
        if ((a?.show !== "how" && a?.show !== "squares") || typeof a.on !== "boolean") return;
        asked = true;
        shown = { ...shown, [a.show]: a.on };
        void store.set(SHOWN_KEY, Uint8Array.of((shown.how ? 1 : 0) | (shown.squares ? 2 : 0))).catch(() => {});
      },
      pad: (ram: Uint8Array) => (known ? hands.press(ram) : 0),
      take(_frame, ram, events) {
        if (ram) {
          player = status(ram);
          gear = player ? equipment(ram) : null;
          mine = known ? arms(ram) : null;
          board = known ? palace(ram) : null;
          here = player ? ground(ram) : null;
          const g = known && player ? guardian(rom, ram) : null;
          const same = g && foe && g.name === foe.name && g.form?.number === foe.form?.number;
          // Some win strength back, never more than they began with.
          foe = g && { ...g, full: same ? foe!.full : fresh ? g.strength : null };
          fresh = !g && playing(ram);
        }
        for (const event of events) {
          gameStyle = gameStyleFromEvent(event) ?? gameStyle;
          if (event.kind === ART_SCENE_EVENT) scene = event.fields.on === "1" ? event.fields.key : "";
          const picture = artPictureFromEvent(event);
          if (!picture) continue;
          built = event.fields.areaKey;
          art = picture.key;
          rememberArtPicture(art, picture.bytes);
          void store
            .set(ART_STORE_KEY, picture.bytes)
            .then(() => {
              stored = picture.key;
            })
            .catch(() => {});
        }
      },
      views() {
        const key = here && scene === built && built === here.key ? art : "";
        return {
          player,
          gear,
          gameStyle,
          arms: mine,
          figures: mine ? tables[mine.level] : [],
          guardian: foe,
          palace: board,
          ground: here,
          art: key,
          stored: key !== "" && stored === key,
          shown,
        };
      },
    };
  },
};

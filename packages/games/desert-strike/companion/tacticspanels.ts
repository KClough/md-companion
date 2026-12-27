// The Strike games' three pages from the game's own tables (../tactics.ts, drawn by ../pages.ts):
// Weapons, Plan and Crew, and what those tables say of the map (danger zones, what not to shoot, the
// nearest fuel) for the shared map.

import type { PagePanel, PagePanels, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { Sheet } from "../../shared/sheet.ts";
import { drawCrew, drawPlan, drawWeapons, type Extra, type Shown, type Tap } from "../pages.ts";
import type { MapExtras, StrikeViews } from "../panels.ts";
import { type Tactics, type TacticsFacts, tacticsReader } from "../tactics.ts";

export interface TacticsViews extends StrikeViews, Partial<Extra> {
  tactics?: Tactics;
}
/** Where the plan's choice and the codes are kept. */
export const KEPT = "tactics.json";

/** Has the map show one line of its key; the panels' module gives it (it holds the map's state). */
let showOnMap: (line: number) => void = () => {};
const shown: Shown = { foe: 0, zone: false, mission: 0 };
let campaign = -1;

interface Page {
  canvas: HTMLCanvasElement;
  sheet: Sheet;
  drawn: string;
  taps: Tap[];
  act: (tap: Tap) => void;
}
const pages = new WeakMap<HTMLElement, Page>();

/** A panel that is one picture of plain pixels, drawn again only when what it shows changed. */
function picture(
  root: HTMLElement,
  v: TacticsViews,
  size: PanelSize,
  tools: PanelTools | undefined,
  key: unknown,
  draw: (sheet: Sheet, unit: number) => Tap[],
): void {
  const dpr = globalThis.devicePixelRatio || 1;
  const [w, h] = [Math.floor(size.width * dpr), Math.floor(size.height * dpr)];
  if (w < 1 || h < 1) return;
  let page = pages.get(root);
  if (!page || page.sheet.w !== w || page.sheet.h !== h || !root.contains(page.canvas)) {
    const canvas = el("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.style.cssText = `display:block;width:${w / dpr}px;height:${h / dpr}px`;
    const made: Page = { canvas, sheet: new Sheet(w, h), drawn: "", taps: [], act: () => {} };
    canvas.addEventListener("click", (e) => {
      const r = canvas.getBoundingClientRect();
      const [x, y] = [(e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr];
      const tap = made.taps.find(({ box: b }) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
      if (tap) made.act(tap);
    });
    root.replaceChildren(canvas);
    pages.set(root, (page = made));
  }
  const again = page;
  page.act = (tap) => {
    if ("plan" in tap) return void tools?.act({ plan: tap.plan });
    if ("map" in tap) {
      const line = v.map.legend?.findIndex((l) => l.mission === tap.map) ?? -1;
      if (line < 0) return;
      showOnMap(line);
      return void tools?.show("level");
    }
    if ("foe" in tap) shown.foe = tap.foe;
    else if ("mission" in tap) shown.mission = tap.mission;
    else shown.zone = !shown.zone;
    again.drawn = "";
    tools?.redraw();
  };
  if (v.map.campaign !== campaign) [campaign, shown.foe, shown.mission] = [v.map.campaign, 0, 0];
  const all = JSON.stringify([key, shown, size.mm]);
  if (page.drawn === all) return;
  page.drawn = all;
  page.taps = draw(page.sheet, size.mm * dpr);
  page.canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(page.sheet.px.buffer), w, h), 0, 0);
}

const extraOf = (v: TacticsViews): Extra => ({ plan: v.plan === true, codes: v.codes ?? [] });

const weapons: PagePanel<TacticsViews> = {
  id: "weapons",
  title: "Weapons",
  draw(root, v, size, tools) {
    const t = v.tactics;
    if (t)
      picture(root, v, size, tools, [t.on, t.weapons, t.foes, t.near, v.status.armour], (s, unit) =>
        drawWeapons(s, t, shown, v.status.armour, unit),
      );
  },
};
const plan: PagePanel<TacticsViews> = {
  id: "plan",
  title: "Plan",
  draw(root, v, size, tools) {
    const t = v.tactics;
    if (t)
      picture(root, v, size, tools, [t.on, t.goals, t.losses, t.load, t.seats, t.mend, v.plan], (s, unit) =>
        drawPlan(s, t, shown, extraOf(v), unit),
      );
  },
};
const crew: PagePanel<TacticsViews> = {
  id: "crew",
  title: "Crew",
  draw(root, v, size, tools) {
    const t = v.tactics;
    if (t) picture(root, v, size, tools, [t.on, t.copilots, t.vehicles, v.codes], (s, unit) => drawCrew(s, t, extraOf(v), unit));
  },
};

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** What the shared map shows of it. */
export function mapExtras(t: Tactics): MapExtras | undefined {
  if (!t.on) return undefined;
  const figures: MapExtras["figures"] = [];
  if (t.fuelFor >= 0) figures.push(["Lasts", clock(t.fuelFor), t.fuelLow]);
  if (t.fuel) figures.push(["Drum", clock(t.fuel.seconds), t.fuelLow]);
  if (t.landing) figures.push(["Landing", clock(t.landing.seconds), 0]);
  if (t.near && t.near.last <= 8) figures.push(["Hits left", String(t.near.last), t.near.last <= 3 ? 2 : 1]);
  return {
    figures,
    zones: t.zones.map(([x, y]) => [x * 80, y * 80, 80]),
    zoneAt: t.zoneAt,
    keep: t.keep,
    needs: Object.fromEntries(t.goals.map((g) => [g.mission, g.at])),
    way: t.fuel && t.fuelLow ? [Math.round((t.fuel.x / 64) * 10), Math.round((t.fuel.y / 64) * 10)] : null,
  };
}

export const TACTICS_PANELS = [weapons, plan, crew] as unknown as PagePanel<StrikeViews>[];

/** A Strike game's panels, with what its tables say added to what they are given. */
export function withTactics(shared: PagePanels<StrikeViews>, facts: TacticsFacts, onMap: (line: number) => void): PagePanels<StrikeViews> {
  return {
    ...shared,
    open(setup) {
      showOnMap = onMap;
      const inner = shared.open!(setup);
      const read = setup.rom ? tacticsReader(setup.rom, facts) : null;
      const kept = setup.kept[KEPT] as { plan?: unknown; codes?: unknown } | null | undefined;
      let show = kept?.plan === true;
      let codes = (Array.isArray(kept?.codes) ? (kept.codes as Extra["codes"]) : []).filter(
        (c) => setup.rom && typeof c?.letters === "string" && facts.code.campaignOf(setup.rom, c.letters) === c.campaign,
      );
      const keep = () => setup.keep(KEPT, { plan: show, codes });
      return {
        ...inner,
        observe(ram, frame): TacticsViews {
          const v = inner.observe(ram, frame);
          if (!read) return v;
          const tactics = read(ram, v.status);
          const code = tactics.code;
          // The last code met for a campaign: it also holds the score and who is missing.
          if (code && !codes.some((c) => c.campaign === code.campaign && c.letters === code.letters)) {
            codes = [...codes.filter((c) => c.campaign !== code.campaign), code].sort((a, b) => a.campaign - b.campaign);
            keep();
          }
          return { ...v, tactics, plan: show, codes, extras: mapExtras(tactics) };
        },
        act(action) {
          const a = action as { plan?: unknown } | null;
          if (typeof a?.plan !== "boolean") return void inner.act?.(action);
          show = a.plan;
          keep();
        },
      };
    },
  };
}

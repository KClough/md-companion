// The optional guide, live inventory, earned spirit controls and room map.
import { OWN_DRAG_ATTR } from "../../../companion-kit/src/pagepanels.ts";
import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { handsNow } from "../../../player/hands.ts";
import { attachZoom } from "../../shared/mapzoom.ts";
import type { MapZoom } from "../../shared/mapzoom.ts";
import { drewAlready, fitSquares } from "../../shared/panelfit.ts";
import { penFor } from "../../sword-of-vermilion/companion/pages.ts";
import type { Pen } from "../../sword-of-vermilion/companion/pages.ts";
import { buttonWords } from "../../x-men-2/companion/pagepanels.ts";
import type { AreaView } from "../atlas.ts";
import { QUIET } from "../guide.ts";
import type { Guide, WayView } from "../guide.ts";
import { openCompanion } from "../companion.ts";
import { roomLabel } from "../panels.ts";
import type { Held, OasisViews, StatusView } from "../panels.ts";
import { ROOM_LEGEND, drawRoom } from "./draw.ts";
import { el } from "../../shared/dom.ts";
import { INVENTORY_STYLE, drawInventory } from "./inventory.ts";
import { SPIRIT_STYLE, drawSpirits } from "./spirits.ts";
import { areaBox, areaPlan, drawArea, drawArms, drawFoes, drawGems, nearZoom } from "./pages.ts";
import { OASIS_PANEL_STYLE } from "./panelstyle.ts";

/** The gap between a panel's parts, in layout units. */
const MAP_GAP_MM = 1.5;

export const STYLE = `
  .oasis { display: flex; flex-direction: column; gap: calc(var(--mm) * ${MAP_GAP_MM}); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #dfe4ec; }
  .oasis > * { flex: none; }
  .oasis .bars { display: grid; grid-template-columns: auto 1fr auto; gap: calc(var(--mm) * 1) calc(var(--mm) * 2); align-items: center; }
  .oasis .bar { height: calc(var(--mm) * 3.2); background: #2a2f3c; border-radius: calc(var(--mm) * 1); overflow: hidden; }
  .oasis .bar > div { height: 100%; }
  .oasis .hp > div { background: #d84040; }
  .oasis .sp > div { background: #4080e0; }
  .oasis .label { color: #9aa3b5; }
  .oasis .note { color: #9aa3b5; }
  .oasis b { font-weight: 650; color: #f2d488; }
  .oasis canvas { display: block; background: #0b0d12; image-rendering: pixelated; }
  .oasis h3 { margin: 0; font-size: inherit; font-weight: 650; }
  .oasis .cols { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0 calc(var(--mm) * 2); }
  .oasis .cols.one { grid-template-columns: 1fr; }
  .oasis .cols > span { white-space: nowrap; overflow: hidden; }
  .oasis.map canvas { align-self: center; }
  .oasis [hidden] { display: none !important; }
  .oasis.page { overflow: hidden; }
  .oasis.page canvas { flex: 1; min-height: 0; width: 100%; background: none; touch-action: none; }
  .oasis .buttons { display: flex; gap: calc(var(--mm) * 1.5); }
  .oasis .buttons button { min-height: calc(var(--mm) * 12); padding: 0 calc(var(--mm) * 2.5); font: inherit; color: #ffffff; background: #2a2614; border: 2px solid var(--gs-gold, #a58b51); border-radius: calc(var(--mm) * 1); cursor: pointer; white-space: nowrap; }
`;

const held = (h: Held) => (h.count === null ? h.name : `${h.name} ${h.count}`);

/** The status card's lines, plain (also what a test reads). */
export function statusLines(s: StatusView): {
  hp: string;
  sp: string;
  spirit: string;
  weapons: string;
  inHand: string;
  items: string;
  goal: string;
  extras: string;
} {
  const weapons = s.weapons.map((w) => (w.chosen ? `[${held(w)}]` : held(w)) + (w.count === null ? "" : " uses")).join(", ");
  const stones = s.stones.map((n, i) => (n ? `${["Water", "Fire", "Shadow", "Wood"][i]} stone ${n}` : "")).filter(Boolean);
  const extras = [...s.keys.map(held), ...stones, ...s.boons].join(", ");
  return {
    hp: `${s.hp} / ${s.hpMax}`,
    sp: `${s.sp} / ${s.spMax}`,
    spirit: `Spirit: ${s.spirit ?? "none"}` + (s.met.length ? ` (met ${s.met.join(", ")})` : " (none met yet)"),
    weapons: `Weapons: ${weapons || "none"}`,
    inHand: `In hand: ${s.weapons.filter((w) => w.chosen).map((w) => (w.count === null ? w.name : `${held(w)} uses`))[0] ?? "nothing"}`,
    items: `Items: ${s.items.map(held).join(", ") || "none"}`,
    goal: "Next: " + s.goal,
    extras: extras ? `Also: ${extras}` : "",
  };
}

const statusPanel: PagePanel<OasisViews> = {
  id: "status",
  title: "Guide",
  menuOnly: "reference",
  referenceWhen: (views) => !!views.status,
  draw(root, views, size) {
    let box = root.querySelector<HTMLElement>(".oasis.status");
    if (!box) {
      box = el("div", "oasis status");
      const bars = el("div", "bars");
      const hp = el("div", "bar hp");
      hp.append(el("div"));
      const sp = el("div", "bar sp");
      sp.append(el("div"));
      bars.append(el("span", "label", "Health"), hp, el("span", "hpn"), el("span", "label", "Spirit"), sp, el("span", "spn"));
      box.append(
        el("div", "off note", "Not in play: the card fills once Ali walks."),
        bars,
        el("div", "goal note"),
        el("div", "spirit"),
        el("div", "weapons"),
        el("div", "extras note"),
      );
      root.replaceChildren(box);
    }
    if (drewAlready(box, views.status, size)) return;
    const part = (s: string) => box!.querySelector<HTMLElement>(s)!;
    const s = views.status;
    part(".off").hidden = !!s;
    for (const k of [".bars", ".goal", ".spirit", ".weapons", ".extras"]) part(k).hidden = !s;
    if (!s) return;
    const lines = statusLines(s);
    part(".goal").textContent = lines.goal;
    part(".hpn").textContent = lines.hp;
    part(".spn").textContent = lines.sp;
    (part(".hp").firstElementChild as HTMLElement).style.width = `${s.hpMax ? Math.round((100 * s.hp) / s.hpMax) : 0}%`;
    (part(".sp").firstElementChild as HTMLElement).style.width = `${s.spMax ? Math.round((100 * s.sp) / s.spMax) : 0}%`;
    part(".spirit").textContent = lines.spirit;
    part(".weapons").textContent = lines.inHand;
    part(".extras").textContent = lines.extras;
    part(".extras").hidden = !lines.extras;
  },
};

/** The height the Map panel's caption and legend take as drawn, and the gaps beside the room: the Game look's letters wrap the legend. */
export function mapReserve(caption: Element, legend: Element, mm: number): number {
  return caption.getBoundingClientRect().height + legend.getBoundingClientRect().height + 2 * MAP_GAP_MM * mm;
}

const mapPanel: PagePanel<OasisViews> = {
  id: "map",
  title: "Map",
  tabLabel: (views) => (views.room ? `Room ${roomLabel(views.room.room)}` : null),
  draw(root, views, size) {
    let box = root.querySelector<HTMLElement>(".oasis.map");
    if (!box) {
      box = el("div", "oasis map");
      box.append(el("div", "caption"), el("canvas"), el("div", "legend note", ROOM_LEGEND));
      root.replaceChildren(box);
    }
    if (drewAlready(box, [views.room, views.visited.length], size)) return;
    const caption = box.querySelector<HTMLElement>(".caption")!;
    const canvas = box.querySelector("canvas")!;
    const r = views.room;
    canvas.hidden = !r;
    const seen = `${views.visited.length} room${views.visited.length === 1 ? "" : "s"} seen`;
    caption.textContent = r ? seen : views.on ? "No room grid" : `Not in play. ${seen}`;
    if (!r) return;
    const reserve = mapReserve(caption, box.querySelector<HTMLElement>(".legend")!, size.mm);
    const cell = fitSquares(canvas, r.width, r.height, { width: size.width, height: Math.max(1, size.height - reserve) }, size.mm, 3);
    drawRoom(canvas.getContext("2d")!, r, cell);
  },
};

/** A heading over its entries, in columns of whole rows. */
function listed(title: string, entries: string[], columns = "cols"): HTMLElement[] {
  const grid = el("div", columns);
  grid.append(...entries.map((text) => el("span", "", text)));
  return [el("h3", "", title), grid];
}

/** The Items panel's rows, plain (also what a test reads): weapons with their uses, then the items and keys. */
export function itemRows(s: StatusView): { weapons: string[]; items: string[] } {
  return {
    weapons: s.weapons.map((w) => (w.chosen ? `> ${held(w)}` : held(w))),
    items: [...s.items, ...s.keys].map(held),
  };
}

/** The Spirits panel's rows, plain: every spirit of the game in its order, with what is known of it. */
export function spiritRows(s: StatusView, all: string[]): string[] {
  return all.map((name, i) => {
    if (!s.met.includes(name)) return `${name}: not met`;
    return `${name}: stone ${s.stones[i] ?? 0}${s.spirit === name ? ", out now" : ""}`;
  });
}

const itemsPanel: PagePanel<OasisViews> = {
  id: "items",
  title: "Items",
  draw(root, views, size) {
    let box = root.querySelector<HTMLElement>(".oasis.items");
    if (!box) {
      box = el("div", "oasis items");
      root.replaceChildren(box);
    }
    if (views.inventory) return drawInventory(box, views.inventory, size);
    if (drewAlready(box, views.status, size)) return;
    const s = views.status;
    if (!s) return box.replaceChildren(el("div", "note", "Not in play."));
    const rows = itemRows(s);
    box.replaceChildren(
      ...listed("Weapons", rows.weapons.length ? rows.weapons : ["none"]),
      ...listed("Items", rows.items.length ? rows.items : ["none"]),
    );
  },
};

const spiritsPanel: PagePanel<OasisViews> = {
  id: "spirits",
  title: "Spirits",
  draw(root, views, size) {
    let box = root.querySelector<HTMLElement>(".oasis.spirits");
    if (!box) {
      box = el("div", "oasis spirits");
      root.replaceChildren(box);
    }
    if (drewAlready(box, views.status, size)) return;
    const s = views.status;
    if (!s) return box.replaceChildren(el("div", "note", "Not in play."));
    drawSpirits(box, s, size);
  },
};

/** A button for something a tap opens or puts away, kept in the companion's record. */
function guideButton(key: keyof Guide, show: string, hide: string) {
  const button = el("button");
  button.type = "button";
  return Object.assign(button, {
    set(g: Guide, act?: (a: unknown) => void) {
      button.textContent = g[key] ? hide : show;
      button.setAttribute("aria-pressed", String(g[key]));
      button.onclick = () => act?.({ guide: { [key]: !g[key] } });
    },
  });
}
type GuideButton = ReturnType<typeof guideButton>;

/** A page drawn on a canvas over its row of buttons. */
function drawnPage(o: {
  id: string;
  title: string;
  button: (() => GuideButton) | null;
  of(v: OasisViews): unknown;
  /** Whether the button has something to open now; it stays away otherwise. */
  asks?(v: OasisViews): boolean;
  /** False when something found no room: it is drawn again in smaller letters. */
  paint(pen: Pen, v: OasisViews, guide: Guide): boolean;
}): PagePanel<OasisViews> {
  return {
    id: o.id,
    title: o.title,
    draw(root, views, size, tools) {
      let box = root.querySelector<HTMLElement>(`.oasis.${o.id}`);
      if (!box) {
        box = el("div", `oasis page ${o.id}`);
        const bar = el("div", "buttons");
        if (o.button) bar.append(o.button());
        box.append(el("canvas"), bar);
        root.replaceChildren(box);
      }
      const guide = views.guide ?? QUIET;
      const bar = box.querySelector<HTMLElement>(".buttons")!;
      bar.hidden = !o.button || (!!o.asks && !o.asks(views));
      for (const b of Array.from(bar.children)) (b as GuideButton).set(guide, tools?.act.bind(tools));
      const shown = o.of(views);
      if (drewAlready(box, [shown, guide, bar.hidden, handsNow()], size)) return;
      const pen = penFor(box, box.querySelector("canvas")!, size);
      if (!pen) return;
      if (!shown) {
        pen.para(views.on ? "This page needs one of the six known cartridges." : "Not in play.");
        return;
      }
      for (let p: Pen | null = pen; p && !o.paint(p, views, guide); ) p = p.smaller();
    },
  };
}
const foesPanel = drawnPage({
  id: "foes",
  title: "Foes",
  button: () => guideButton("boss", "Show how", "Hide how"),
  of: (v) => v.foes,
  asks: (v) => !!v.foes?.how,
  paint: (pen, v, guide) => drawFoes(pen, v.foes!, guide),
});
const armsPanel = drawnPage({
  id: "weapons",
  title: "Weapons",
  button: null,
  of: (v) => v.arms,
  paint: (pen, v) => drawArms(pen, v.arms!, buttonWords(handsNow())),
});
const gemsPanel = drawnPage({
  id: "gems",
  title: "Gems",
  button: () => guideButton("gems", "Show where", "Hide where"),
  of: (v) => v.gems,
  paint: (pen, v, guide) => drawGems(pen, v.gems!, guide),
});

/** The rooms of the island or a dungeon joined. A drag moves it, a pinch or the wheel makes it larger. */
export function areaPanel(): PagePanel<OasisViews> {
  /** Undefined until the player has chosen: then the rooms round Ali. */
  let zoom: MapZoom | null | undefined;
  type Box = HTMLElement & { again?: () => void; pen?: Pen; seen?: AreaView | null; way?: WayView | null };
  const planFor = (box: Box) => {
    const at = areaBox(box.pen!, box.seen!, box.way ?? null).box;
    return areaPlan(box.seen!, at.w, at.h);
  };
  const current = (box: Box) => (zoom === undefined ? nearZoom(planFor(box), box.pen!.w) : zoom);
  const panel: PagePanel<OasisViews> = {
    id: "area",
    title: "Area",
    draw(root, views, size, tools) {
      let box = root.querySelector<Box>(".oasis.area");
      if (!box) {
        box = el("div", "oasis page area");
        const canvas = el("canvas");
        canvas.setAttribute(OWN_DRAG_ATTR, "");
        const bar = el("div", "buttons");
        const whole = el("button");
        whole.type = "button";
        bar.append(whole, guideButton("signs", "Show signs", "Hide signs"), guideButton("way", "Show way", "Hide way"));
        box.append(canvas, bar);
        root.replaceChildren(box);
        const made = box;
        attachZoom(canvas, {
          plan: () => (made.seen && made.pen ? planFor(made) : null),
          get: () => current(made),
          set: (z) => (zoom = z),
          render: () => made.again?.(),
          ratio: () => globalThis.devicePixelRatio || 1,
        });
      }
      const made = box;
      made.again = () => panel.draw(root, views, size, tools);
      const guide = views.guide ?? QUIET;
      const [whole, ...rest] = Array.from(box.querySelector(".buttons")!.children) as [HTMLButtonElement, ...GuideButton[]];
      for (const b of rest) b.set(guide, tools?.act.bind(tools));
      const area = (made.seen = views.area ?? null);
      made.way = views.way ?? null;
      const label = () => {
        if (!made.pen || !area) return;
        const near = current(made) !== null;
        whole.textContent = near ? "Whole map" : "Round Ali";
        whole.onclick = () => {
          const plan = planFor(made);
          zoom = near ? null : (nearZoom(plan, made.pen!.w) ?? { cell: Math.ceil(plan(null).cell * 1.5), centre: null });
          panel.draw(root, views, size, tools);
        };
      };
      label();
      if (drewAlready(box, [area, made.way, zoom === undefined ? "near" : zoom], size)) return;
      const pen = penFor(box, box.querySelector("canvas")!, size);
      if (!pen) return;
      made.pen = pen;
      if (!area) {
        pen.para(views.on ? "This room is on no map." : "Not in play.");
        return;
      }
      label();
      drawArea(pen, area, made.way, current(made));
    },
  };
  return panel;
}

const look = OASIS_PANEL_STYLE;

/** The first two are also the PC page's (page.ts): keep their order. */
export const pagePanels: PagePanels<OasisViews> = {
  oneScreenTabs: {},
  open: openCompanion,
  style: STYLE + INVENTORY_STYLE + SPIRIT_STYLE + look.css,
  follow: (views) => (views.inventory?.menu ? "items" : null),
  panels: [mapPanel, statusPanel, itemsPanel, spiritsPanel, areaPanel(), foesPanel, armsPanel, gemsPanel].map((p) => look.wrap(p)),
  first: "area",
  displaySettings: [look.display],
  dress: (p) => look.wrap(p),
};

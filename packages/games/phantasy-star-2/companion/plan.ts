// The whole floor of a dungeon on the Map panel, readable at a glance: floor light, walls round it,
// what has not been seen dark. One tap ("Ways", kept) puts a letter on every stair, tube and pit,
// says which floor it comes up on, what is in the chests and the way on. "Near" is the map in the
// game's art as before. The plan itself is worked out in atlas.ts; here it is drawn, folded into
// rows where a floor is far longer than the panel.

import type { PagePanel, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { esc, paint, rootOf } from "../../phantasy-star-4/companion/look.ts";
import type { PlanView } from "../atlas.ts";
import { floorLabel, placeName } from "../atlas.ts";
import type { PanelViews } from "../panels.ts";
import type { GuidePage, GuideView } from "../goals.ts";

export const PLAN_STYLE = `
.ps2-plan .top { display: flex; align-items: baseline; gap: calc(var(--u) * 2); flex: none; }
.ps2-plan .zone { position: relative; flex: 1; min-height: 0; overflow: hidden; cursor: pointer; }
.ps2-plan .zone canvas { position: absolute; left: 0; top: 0; image-rendering: pixelated; }
.ps2-plan .m { position: absolute; line-height: 1; min-width: 0.95em; box-sizing: border-box; text-align: center; padding: 0 0.08em; border: 1px solid #06060c; color: #06060c; background: #7fe3ff; white-space: nowrap; }
.ps2-plan .m.down { background: #ffb35c; }
.ps2-plan .m.out { background: #ffffff; }
.ps2-plan .m.pit { background: #ff8a8a; }
.ps2-plan .m.box { background: #ffe14a; border-color: #06060c; }
.ps2-plan .m.open { background: #7b7f8c; }
.ps2-plan .m.door { background: #ff5d5d; }
.ps2-plan .m.bare { min-width: 0; width: 0.5em; height: 0.5em; padding: 0; }
.ps2-plan .m.on { outline: 3px solid #fff36b; z-index: 2; }
.ps2-plan .say { flex: none; min-height: 2.3em; }
.ps2-plan .say b { font-weight: inherit; color: var(--gold); }
.ps2-plan .way { color: #fff36b; }
.ps2-plan nav, .ps2-guide nav { display: flex; gap: calc(var(--u) * 1); flex: none; }
.ps2-plan nav button, .ps2-guide nav button, .ps2-near { flex: 1; min-height: calc(var(--u) * 12); text-align: center; background: #17264d; color: #fff; border: 2px solid currentColor; font: inherit; cursor: pointer; }
.ps2-plan nav button.set, .ps2-guide nav button.set { color: #fff36b; }
.ps2-plan nav button:disabled { opacity: 0.35; }
.ps2-guide .list { display: flex; flex-direction: column; gap: calc(var(--u) * 1); }
.ps2-guide .list > .box { flex: none; padding: calc(var(--u) * 0.8) calc(var(--u) * 1.4); }
.ps2-near { flex: none; padding: 0 calc(var(--u, var(--mm)) * 2); }
`;

/** Where the plan's cells go in a panel of `w` x `h` pixels: `n` strips under or beside each other, `k` pixels a cell. */
export interface Fold {
  k: number;
  n: number;
  across: boolean;
  /** Cells of the long side in each strip, the last two shown again at the start of the next. */
  part: number;
  width: number;
  height: number;
}
const OVERLAP = 2;
const GAP = 14;
export function foldPlan(cols: number, rows: number, w: number, h: number): Fold {
  let best: Fold | null = null;
  for (const across of [true, false])
    for (let n = 1; n <= 3; n++) {
      if (n === 1 && !across) continue;
      const long = across ? cols : rows;
      const part = n === 1 ? long : Math.ceil((long + OVERLAP * (n - 1)) / n);
      const gaps = (n - 1) * GAP;
      const k = Math.floor(across ? Math.min(w / part, (h - gaps) / (n * rows)) : Math.min(h / part, (w - gaps) / (n * cols)));
      // A fold must earn its break: a fifth larger at the least.
      if (best && k < best.k * 1.2) continue;
      const width = across ? part * k : n * cols * k + gaps;
      const height = across ? n * rows * k + gaps : part * k;
      best = { k: Math.max(1, k), n, across, part, width, height };
    }
  return best!;
}
/** The strips a cell is drawn in, as the pixel of its corner. */
export function placesOf(f: Fold, cols: number, rows: number, x: number, y: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < f.n; i++) {
    const from = i * (f.part - OVERLAP);
    const at = (f.across ? x : y) - from;
    if (at < 0 || at >= f.part) continue;
    out.push(f.across ? [at * f.k, y * f.k + i * (rows * f.k + GAP)] : [x * f.k + i * (cols * f.k + GAP), at * f.k]);
  }
  return out;
}

const INK: Record<string, number> = { "1": 0xd9b071, "2": 0x3a4468, "3": 0xc9566e, "4": 0x7a2f3a, "5": 0x4a2a4a, "6": 0x6d4630 };
const YELLOW = 0xfff36b;

/** The floor as a picture: cells, the way on, the party. */
export function paintPlan(p: PlanView, f: Fold): { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> } {
  const { width, height, k } = f;
  const cols = p.box.width;
  const rows = p.box.height;
  const data = new Uint8ClampedArray(width * height * 4);
  const rect = (x: number, y: number, w: number, h: number, c: number) => {
    for (let j = Math.max(0, y); j < Math.min(height, y + h); j++)
      for (let i = Math.max(0, x); i < Math.min(width, x + w); i++) {
        const o = (j * width + i) * 4;
        data[o] = c >> 16;
        data[o + 1] = (c >> 8) & 255;
        data[o + 2] = c & 255;
        data[o + 3] = 255;
      }
  };
  rect(0, 0, width, height, 0x07070d);
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const ink = INK[p.cells[y * cols + x]];
      if (ink === undefined) continue;
      for (const [px, py] of placesOf(f, cols, rows, x, y)) rect(px, py, k, k, ink);
    }
  // The way: a line through the cells' middles, dark under light so that it shows on any ground.
  const thick = Math.max(3, Math.round(k * 0.34));
  for (const [wide, ink] of [
    [thick + 4, 0x07070d],
    [thick, YELLOW],
  ]) // prettier-ignore
    for (const run of p.route)
      for (let i = 0; i < run.length; i++) {
        let [x, y] = [run[i] % cols, Math.floor(run[i] / cols)];
        const [x1, y1] = i + 1 < run.length ? [run[i + 1] % cols, Math.floor(run[i + 1] / cols)] : [x, y];
        for (;;) {
          for (const [px, py] of placesOf(f, cols, rows, x, y)) {
            const m = (k - wide) >> 1;
            const dx = Math.sign(x1 - x);
            const dy = Math.sign(y1 - y);
            rect(px + m + Math.min(0, dx * k), py + m + Math.min(0, dy * k), wide + Math.abs(dx) * k, wide + Math.abs(dy) * k, ink);
          }
          if (x === x1 && y === y1) break;
          x += Math.sign(x1 - x);
          y += Math.sign(y1 - y);
        }
      }
  if (p.party)
    for (const [px, py] of placesOf(f, cols, rows, p.party.x, p.party.y)) {
      const r = Math.max(16, k * 1.4);
      const cx = px + k / 2;
      const cy = py + k / 2;
      // Facing as the panels say it: 0 down, 4 up, 8 right, 12 left.
      const [ux, uy] = { 0: [0, 1], 4: [0, -1], 8: [1, 0], 12: [-1, 0] }[p.party.facing] ?? [0, -1];
      for (let j = Math.floor(cy - r); j <= cy + r; j++)
        for (let i = Math.floor(cx - r); i <= cx + r; i++) {
          const along = (i - cx) * ux + (j - cy) * uy;
          const side = Math.abs((i - cx) * uy - (j - cy) * ux);
          const edge = (grow: number) => along > -r * 0.7 - grow && side < (r * 0.95 - along) * 0.5 + grow && along < r + grow;
          if (edge(0)) rect(i, j, 1, 1, edge(-3) ? 0xffffff : 0x07070d);
        }
    }
  return { width, height, data };
}

/** The lines under the plan. */
function words(p: PlanView, goal: string | undefined): string {
  if (!p.ways) {
    const left = p.chests.filter((c) => c.state !== "open").length;
    return goal
      ? `<span class="gold">${esc(goal)}</span>`
      : `Ways: where each stair leads.${left ? ` ${left === 1 ? "A chest" : `${left} chests`} seen here.` : ""}`;
  }
  const lines: string[] = [];
  if (p.aim) {
    const [next, ...rest] = p.aim.letters;
    const more = rest.length > 9 ? [...rest.slice(0, 9), "..."] : rest;
    const away = p.here !== p.map || !p.aim.first ? "" : ` to ${esc(p.aim.first)}`;
    lines.push(
      `<div><span class="way">${esc(p.aim.what)}</span>${next ? `: ${esc(next)}${away}${more.length ? `, then ${more.map(esc).join(" ")}` : ""}` : ": on this floor"}</div>`,
    );
  }
  const listed = (chests: PlanView["chests"]) =>
    chests.map((c) => `<b>${c.n}</b>&nbsp;${esc(c.holds).replaceAll(" ", "&nbsp;")}`).join(" &nbsp;");
  const shut = p.chests.filter((c) => c.state === "shut");
  const locked = p.chests.filter((c) => c.state === "locked");
  if (shut.length) lines.push(`<div>${listed(shut)}</div>`);
  if (locked.length) lines.push(`<div>SMALL KEY opens ${listed(locked)}</div>`);
  const doors = [...new Set(p.doors.map((d) => d.needs).filter(Boolean))];
  if (doors.length) lines.push(`<div>Door: ${doors.map(esc).join(", ")}</div>`);
  return lines.join("") || "No chest left on this floor.";
}

interface Live {
  key: string;
  fold: Fold | null;
  plan: PlanView | null;
  tools: PanelTools | undefined;
}
const live = new WeakMap<HTMLElement, Live>();

/** Draws the plan into the Map panel; the wrapper in walk.ts keeps the near map for the rest. */
export function drawPlan(host: HTMLElement, p: PlanView, goal: string | undefined, size: PanelSize, tools?: PanelTools): void {
  const root = rootOf(host, "ps2-plan", size, PLAN_STYLE);
  let s = live.get(root);
  if (!s) {
    root.innerHTML =
      '<div class="top"></div><div class="zone"><canvas></canvas><div class="marks"></div></div><div class="say"></div><nav></nav>';
    const made: Live = { key: "", fold: null, plan: null, tools };
    live.set(root, made);
    s = made;
    root.querySelector(".zone")!.addEventListener("click", (e) => tap(root, made, e as MouseEvent));
    root.querySelector("nav")!.addEventListener("click", (e) => {
      const act = (e.target as HTMLElement).closest?.("button")?.dataset.act;
      if (act) made.tools?.act({ plan: JSON.parse(act) });
    });
  }
  s.plan = p;
  s.tools = tools;
  const away = p.map !== p.here;
  paint(
    root.querySelector(".top")!,
    `<span class="t5">${esc(p.title)}</span>${away ? `<span class="cyan">you: ${esc(floorLabel(p.here) || placeName(p.here))}</span>` : ""}`,
  );
  paint(root.querySelector(".say")!, words(p, goal));
  const button = (label: string, act: object | null, set = false) =>
    `<button type="button"${set ? ' class="set"' : ""}${act ? ` data-act="${esc(JSON.stringify(act))}"` : " disabled"}>${label}</button>`;
  const nav = root.querySelector<HTMLElement>("nav")!;
  nav.hidden = !tools;
  nav.style.display = tools ? "" : "none";
  paint(
    nav,
    (away ? button("Here", { show: null }) : button("Near", { whole: false })) +
      button("Ways", { ways: !p.ways }, p.ways) +
      button("Up", p.above === null ? null : { show: p.above }) +
      button("Down", p.below === null ? null : { show: p.below }),
  );
  const zone = root.querySelector<HTMLElement>(".zone")!;
  const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  const box = zone.getBoundingClientRect();
  const w = Math.max(40, Math.floor((box.width || size.width) * dpr));
  const h = Math.max(40, Math.floor(box.height * dpr));
  const key = `${w}x${h}:${JSON.stringify(p)}`;
  if (s.key === key) return;
  s.key = key;
  const f = foldPlan(p.box.width, p.box.height, w, h);
  s.fold = f;
  const canvas = root.querySelector("canvas")!;
  const pic = paintPlan(p, f);
  canvas.width = pic.width;
  canvas.height = pic.height;
  const left = Math.floor((w - pic.width) / 2) / dpr;
  const top = Math.floor((h - pic.height) / 2) / dpr;
  canvas.style.left = `${left}px`;
  canvas.style.top = `${top}px`;
  canvas.style.width = `${pic.width / dpr}px`;
  canvas.style.height = `${pic.height / dpr}px`;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const img = ctx.createImageData(pic.width, pic.height);
    img.data.set(pic.data);
    ctx.putImageData(img, 0, 0);
  }
  // Every mark at its place, then those that would cover each other or the party moved apart.
  const side = 4.75 * size.mm * dpr;
  const marks: Mark[] = [];
  const mark = (cls: string, text: string, x: number, y: number) => {
    for (const [px, py] of placesOf(f, p.box.width, p.box.height, x, y))
      marks.push({
        cls,
        text,
        x: px + f.k / 2,
        y: py + f.k / 2 + (cls.startsWith("out") && text ? side * 0.4 : 0),
        w: text ? side * (0.42 + 0.58 * Math.max(1, text.length)) : side / 2,
        h: text ? side : side / 2,
      });
  };
  for (const d of p.doors) mark("door bare", "", d.x, d.y);
  for (const g of p.signs) mark(`${g.hole ? "pit" : g.turn}${g.on ? " on" : ""}${g.letter ? "" : " bare"}`, g.letter, g.x, g.y);
  for (const c of p.chests)
    mark(`box${c.state === "open" ? " open" : ""}${c.on ? " on" : ""}${p.ways ? "" : " bare"}`, p.ways ? String(c.n) : "", c.x, c.y);
  const me = p.party ? placesOf(f, p.box.width, p.box.height, p.party.x, p.party.y) : [];
  spread(
    marks,
    me.map(([x, y]) => ({ cls: "", text: "", x: x + f.k / 2, y: y + f.k / 2, w: side * 0.7, h: side * 0.7 })),
    pic.width,
    pic.height,
  );
  paint(
    root.querySelector(".marks")!,
    marks
      .map(
        (m) =>
          `<span class="m ${m.cls}" style="left:${left + m.x / dpr}px;top:${top + m.y / dpr}px;transform:translate(-50%,-50%)">${esc(m.text)}</span>`,
      )
      .join(""),
  );
}

interface Mark {
  cls: string;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Moves marks that cover each other apart, the shorter way, and keeps them on the plan; `fixed` ones stay. */
export function spread(marks: Mark[], fixed: Mark[], width: number, height: number): void {
  const all = [...marks, ...fixed];
  for (let round = 0; round < 24; round++) {
    let moved = false;
    for (let i = 0; i < marks.length; i++)
      for (let k = i + 1; k < all.length; k++) {
        const a = all[i];
        const b = all[k];
        const dx = (a.w + b.w) / 2 - Math.abs(a.x - b.x);
        const dy = (a.h + b.h) / 2 - Math.abs(a.y - b.y);
        if (dx <= 0.5 || dy <= 0.5) continue;
        moved = true;
        const held = k >= marks.length;
        const push = held ? 1 : 0.5;
        if (dx < dy) {
          const s = a.x < b.x ? -1 : 1;
          a.x += s * dx * push;
          if (!held) b.x -= s * dx * push;
        } else {
          const s = a.y < b.y ? -1 : 1;
          a.y += s * dy * push;
          if (!held) b.y -= s * dy * push;
        }
      }
    for (const m of marks) {
      m.x = Math.max(m.w / 2, Math.min(width - m.w / 2, m.x));
      m.y = Math.max(m.h / 2, Math.min(height - m.h / 4, m.y));
    }
    if (!moved) return;
  }
}

/** A tap on a letter shows the floor it leads to; on a chest, the way there. */
function tap(root: HTMLElement, s: Live, e: MouseEvent): void {
  const { plan: p, fold: f, tools } = s;
  if (!p?.ways || !f || !tools) return;
  const canvas = root.querySelector("canvas")!.getBoundingClientRect();
  const px = canvas.width / f.width;
  let best: { far: number; act: object } | null = null;
  const look = (x: number, y: number, act: object) => {
    for (const [cx, cy] of placesOf(f, p.box.width, p.box.height, x, y)) {
      const far = Math.hypot(canvas.left + (cx + f.k / 2) * px - e.clientX, canvas.top + (cy + f.k / 2) * px - e.clientY);
      if (!best || far < best.far) best = { far, act };
    }
  };
  for (const g of p.signs) if (g.turn !== "out") look(g.x, g.y, { show: g.at });
  for (const c of p.chests) if (c.state !== "open") look(c.x, c.y, { chest: c.on ? null : c.id });
  const near = best as { far: number; act: object } | null;
  if (near && near.far < 60) tools.act({ plan: near.act });
}

/** The button back to the whole floor, on the near map's top row. */
export function wholeButton(head: Element, tools: PanelTools): void {
  const b = head.querySelector<HTMLButtonElement>(".ps2-near") ?? document.createElement("button");
  b.className = "ps2-near";
  b.textContent = "Floor";
  b.onclick = () => tools.act({ plan: { whole: true } });
  if (!b.parentElement) head.insertBefore(b, head.querySelector(".ps4-options"));
}

/** The Map panel with the plan in front of it in a dungeon, unless the player prefers the near map. */
export function withPlan(base: PagePanel<PanelViews>): PagePanel<PanelViews> {
  return {
    ...base,
    tabLabel: (v) => (v.area.on && placeName(v.area.map)) || (base.tabLabel?.(v) ?? null),
    draw(root, v, size, tools) {
      if (v.plan) {
        drawPlan(root, v.plan, v.goal, size, tools);
        return;
      }
      root.querySelector(".ps2-near")?.remove();
      base.draw(root, v, size, tools);
      const head = root.querySelector(".ps4-head");
      if (v.near && tools && head) wholeButton(head, tools);
    },
  };
}

const PAGES: [GuidePage, string][] = [
  ["next", "Next"],
  ["friends", "Friends"],
  ["treasure", "Treasure"],
];
const ABOUT =
  "<p>Next: the next step of the story.</p><p>Friends: who comes to your house and when, and what each brings.</p><p>Treasure: chests still shut that are worth a walk.</p>";

function guideWords(g: GuideView): string {
  if (g.page === "next") return `<p>${esc(g.next ?? "Nothing more to say here.")}</p>`;
  if (g.page === "friends")
    return `<div class="list"><div>Four go at a time. In a battle, Party tells which foes are bio-monsters and which robots.</div>${(
      g.friends ?? []
    )
      .map(
        (f) =>
          `<div class="box${f.waits ? " on" : ""}"><div class="line apart"><span class="gold">${esc(f.name)} Lv ${f.level}</span><span class="${f.waits ? "green" : ""}">${esc(f.state)}</span></div><div>${esc(f.note)}</div><div>${esc(f.gear)}</div></div>`,
      )
      .join("")}</div>`;
  if (g.page === "treasure")
    return g.treasure?.length
      ? `<div class="list">${g.treasure.map((t) => `<div class="box"><div class="gold">${esc(t.place)}</div><div>${t.left.map(esc).join(", ")}</div></div>`).join("")}</div>`
      : "<p>Every chest worth having is open.</p>";
  return ABOUT;
}

/** Hints, each behind its own button; the page says nothing of the story until one is pressed. */
export const guidePanel: PagePanel<PanelViews> = {
  id: "guide",
  title: "Guide",
  draw(host, { guide }, size, tools) {
    const root = rootOf(host, "ps2-guide", size, PLAN_STYLE);
    if (!root.firstElementChild) root.innerHTML = '<nav></nav><div class="scroll"></div>';
    const g = guide ?? { page: null };
    const nav = root.querySelector<HTMLElement>("nav")!;
    nav.onclick = (e) => {
      const page = (e.target as HTMLElement).closest?.("button")?.dataset.act as GuidePage | undefined;
      if (page) tools?.act({ plan: { guide: page === g.page ? null : page } });
    };
    paint(
      nav,
      PAGES.map(([id, label]) => `<button type="button" data-act="${id}"${id === g.page ? ' class="set"' : ""}>${label}</button>`).join(""),
    );
    paint(root.querySelector(".scroll")!, guideWords(g));
  },
};

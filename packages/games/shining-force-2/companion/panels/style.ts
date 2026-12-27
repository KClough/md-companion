// The look the panels share: sizes in layout units (--mm, 8.13 device pixels or 0.58 mm on the
// Duo's bottom screen), three sizes of letter (plain, and by class t5 headings, t7
// figures to read at a glance), and cards, bars and buttons. The Game theme (../panelstyle.ts) sets the same
// variables and classes to the game's own letters and colours.

export function addStyle(id: string, css: string): void {
  if (typeof document === "undefined" || document.getElementById(id)) return;
  const style = document.createElement("style");
  style.id = id;
  style.textContent = css;
  document.head.appendChild(style);
}

const painted = new WeakMap<Element, string>();
/** Sets an element's contents only when they differ from what it was last given: a tap is never lost to a redraw. */
export function paint(el: Element, html: string): void {
  if (painted.get(el) === html) return;
  painted.set(el, html);
  el.innerHTML = html;
}

const COMMON = `
.sf { --u: var(--mm, 4px); position: absolute; inset: 0; display: flex; flex-direction: column; gap: calc(var(--u) * 1.5); font-size: calc(var(--u) * 4.4); line-height: 1.15; overflow: hidden; }
.sf .t5 { font-size: calc(var(--u) * 5.4); font-weight: 650; }
.sf .t7 { font-size: calc(var(--u) * 7); font-weight: 700; line-height: 1; }
.sf .gold { color: var(--warn); }
.sf .foe { color: var(--enemy); }
.sf .pal { color: var(--ally); }
.sf .good { color: var(--ok); }
.sf .bad { color: var(--bad); }
.sf .cut { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.sf .row { display: flex; align-items: center; gap: calc(var(--u) * 2); min-width: 0; }
.sf .push { margin-left: auto; }
.sf .grow { flex: 1; min-width: 0; }
.sf .px { display: block; flex: none; image-rendering: pixelated; }
.sf .card { background: rgba(0, 0, 0, 0.26); border: 1px solid var(--line); border-radius: calc(var(--u) * 1); padding: calc(var(--u) * 1.4) calc(var(--u) * 1.8); min-width: 0; }
.sf button { min-height: calc(var(--u) * 12); padding: 0 calc(var(--u) * 2.5); font: inherit; color: var(--text); cursor: pointer; }
.sf a.fr { display: inline-flex; align-items: center; min-height: calc(var(--u) * 12); padding: 0 calc(var(--u) * 2.5); color: var(--text); text-decoration: none; }
.sf button.card { text-align: left; min-height: 0; display: block; width: 100%; }
.sf button.card.on { border-color: #fff; }
.sf button.fr[aria-pressed="true"] { color: var(--warn); }
.sf .scroll { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; scrollbar-width: thin; scrollbar-color: var(--line) transparent; }
.sf .hpb { position: relative; display: block; height: calc(var(--u) * 1.9); background: #000; border: 1px solid var(--line); overflow: hidden; }
.sf .hpb i { position: absolute; left: 0; top: 0; bottom: 0; background: var(--ok); }
.sf .hpb.half i { background: var(--warn); }
.sf .hpb.low i { background: var(--bad); }
.sf .hpb.mp i { background: var(--accent); }
.sf .hpb.xp i { background: var(--ally); }
.sf .hpb i.loss { background: repeating-linear-gradient(135deg, #fff 0 3px, var(--bad) 3px 6px); }
.sf .figs { display: flex; justify-content: space-between; gap: calc(var(--u) * 0.4); text-align: center; }
.sf .figs b { display: block; font-weight: 600; }
.sf .figs span { display: block; }
.sf .note { margin: 0; }
`;

/** Puts the shared look and a panel's own on the page. */
export function dressed(id: string, css: string): void {
  addStyle("sf2-common", COMMON + TILE_CSS);
  addStyle(id, css);
}

/** A bar for hit points: green, gold under half, red under a quarter; `after` marks what an attack would leave. */
export function hpBar(value: number, max: number, after: number | null = null): string {
  const share = (n: number) => (max > 0 ? Math.max(0, Math.min(100, Math.round((n / max) * 100))) : 0);
  const now = share(value);
  const cls = now <= 25 ? " low" : now <= 50 ? " half" : "";
  const loss =
    after === null || after >= value ? "" : `<i class="loss" style="left:${share(after)}%;width:${Math.max(1, now - share(after))}%"></i>`;
  return `<span class="hpb${cls}"><i style="width:${now}%"></i>${loss}</span>`;
}

export const plainBar = (value: number, max: number, cls: string): string =>
  `<span class="hpb ${cls}"><i style="width:${max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0}%"></i></span>`;

/** Figures under their names, side by side. */
export const figures = (list: [name: string, value: string, cls?: string][]): string =>
  `<span class="figs">${list.map(([n, v, c]) => `<span><span>${n}</span><b class="${c ?? ""}">${v}</b></span>`).join("")}</span>`;

/**
 * A member as a tile, two across: name, class and level, a bar, hit and magic points, and the four
 * figures under their names. Six stand on one page of the Duo's lower screen. It needs only --u and the
 * theme's sizes for `.mt-name` and `.mt b` (headings), so another game's page can use it as it is.
 */
export const TILE_CSS = `
.mt-all { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-content: start; gap: calc(var(--u) * 1); }
.mt-all button.mt.mt { display: flex; align-items: center; gap: calc(var(--u) * 0.8); padding: 0 calc(var(--u) * 0.6); line-height: 1; min-width: 0; }
.mt .hpb { height: calc(var(--u) * 1.4); }
.mt-all .mt.down { opacity: 0.6; }
.mt-text { flex: 1; min-width: 0; display: block; }
.mt-text > span { display: block; }
.mt-cut { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mt-text > .mt-points { display: flex; flex-wrap: wrap; justify-content: space-between; column-gap: calc(var(--u) * 0.6); }
.mt-text > .mt-figs { display: flex; justify-content: space-between; text-align: center; }
.mt-figs span { display: block; }
.mt-name, .mt b { font-size: calc(var(--u) * 5.4); }
.mt b { display: block; font-weight: 600; }
.mt-all.few button.mt.mt { padding: calc(var(--u) * 1) calc(var(--u) * 1.2); line-height: 1.15; }
`;

export interface Tile {
  /** The face, as ready markup. */
  picture: string;
  name: string;
  /** Class and level, or what matters more, with its colour's class. */
  second: string;
  tone?: string;
  /** The bar for hit points, as ready markup. */
  bar: string;
  /** "HP 12/12", "MP 8/8"; the first may carry a colour's class. */
  points: [words: string, tone?: string][];
  figures: [name: string, value: string][];
}

/** What stands inside a tile (the page makes the button round it, class "mt"). Names and words come escaped. */
export const tileHtml = (t: Tile): string =>
  `${t.picture}<span class="mt-text"><span class="mt-name mt-cut gold">${t.name}</span><span class="mt-cut ${t.tone ?? ""}">${t.second}</span>${t.bar}<span class="mt-points">${t.points
    .map(([w, tone]) => `<span class="${tone ?? ""}">${w}</span>`)
    .join(
      "",
    )}</span><span class="mt-figs">${t.figures.map(([n, v]) => `<span><span>${n}</span><b>${v}</b></span>`).join("")}</span></span>`;

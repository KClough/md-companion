// Phantasy Star III's own pages: the battle in figures (the Party page while one is on), the family with
// what each marriage brings, and the seven worlds with their tunnels and chests. What gives something
// away waits for a tap; the choices are kept (pagepanels.ts). Letters at the body's Size, names one over.

import type { PagePanel, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { esc, paint } from "../../phantasy-star-4/companion/look.ts";
import { partyPanel } from "../../phantasy-star-4/companion/pagepanels.ts";
import { GAIN, LOSS } from "../../shared/comparetable.ts";
import type { BattleView, Hit } from "../battle.ts";
import { WORLDS } from "../generations.ts";
import type { FamilyView, WorldsView } from "../generations.ts";
import type { PanelViews } from "../panels.ts";

/** What the player asked to see: each off until one tap. */
export interface Asked {
  /** What each marriage brings. */
  brings: boolean;
  /** How the story ends down each line. */
  endings: boolean;
  /** What opens a shut tunnel. */
  gates: boolean;
  /** What the chests hold. */
  insides: boolean;
}
export const NOTHING_ASKED: Asked = { brings: false, endings: false, gates: false, insides: false };
/** The choices as kept, or changed by a page's action; anything unreadable is off. */
export function askedFrom(value: unknown, before: Asked = NOTHING_ASKED): Asked {
  const v = (value ?? {}) as Partial<Record<keyof Asked, unknown>>;
  const one = (key: keyof Asked) => (typeof v[key] === "boolean" ? (v[key] as boolean) : before[key]);
  return { brings: one("brings"), endings: one("endings"), gates: one("gates"), insides: one("insides") };
}

const LINK = 2.2;
export const STORY_STYLE = `
  .ps3 { height: 100%; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); font-size: calc(var(--mm) * 4.92); line-height: 1.12; overflow: hidden; }
  .ps3 .big { font-size: calc(var(--mm) * 6.15); }
  .ps3 .good { color: ${GAIN}; }
  .ps3 .bad { color: ${LOSS}; }
  .ps3 .row { display: flex; gap: calc(var(--mm) * 2); align-items: center; }
  .ps3 .grow { flex: 1 1 0; min-width: 0; }
  .ps3 button { flex: none; min-height: calc(var(--mm) * 10); padding: 0 calc(var(--mm) * 2); border: 2px solid #59606f; background: transparent; color: inherit; font: inherit; cursor: pointer; white-space: nowrap; }
  .ps3 button.on { color: ${GAIN}; outline: 2px solid ${GAIN}; outline-offset: -2px; }
  .ps3 .bar { position: relative; display: block; height: calc(var(--mm) * 5.4); background: #10131a; overflow: hidden; white-space: nowrap; }
  .ps3 .bar i { position: absolute; left: 0; top: 0; bottom: 0; background: #2f7a44; }
  .ps3 .bar.tp i { background: #3d6aa8; }
  .ps3 .bar.foe i { background: #a0502e; }
  .ps3 .bar em { position: relative; display: block; font-style: normal; line-height: calc(var(--mm) * 5.4); text-align: center; color: #ffffff; }
  .ps3-fight .cols { display: grid; column-gap: calc(var(--mm) * 1); align-items: center; }
  .ps3-fight .words { display: flex; }
  .ps3-fight .words .name { flex: none; width: calc(var(--mm) * 29); }
  .ps3-fight .hit { text-align: center; white-space: nowrap; }
  .ps3-fight .fighter { display: flex; flex-direction: column; gap: calc(var(--mm) * 0.6); padding: calc(var(--mm) * 0.5); text-align: center; }
  .ps3-fight .fighter.down { color: ${LOSS}; }
  .ps3-fight .on { background: rgba(255, 255, 255, 0.18); }
  .ps3-fight .kind { border-top: 2px solid var(--gs-text, #dfe4ec); padding-top: calc(var(--mm) * 0.4); display: flex; flex-direction: column; gap: calc(var(--mm) * 0.2); }
  .ps3-fight .foes { display: flex; flex-wrap: wrap; column-gap: calc(var(--mm) * 2); row-gap: 0; align-items: center; }
  .ps3-fight .foes .bar { flex: none; width: calc(var(--mm) * 14); }
  .ps3-fight .kinds { flex: 1 1 0; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: calc(var(--mm) * 0.4); }
  .ps3-fight .kinds > * { flex: none; }
  .ps3-family .hero { flex: none; border: 2px solid var(--gs-text, #dfe4ec); padding: calc(var(--mm) * 1) calc(var(--mm) * 2); min-width: calc(var(--mm) * 24); text-align: center; display: flex; flex-direction: column; }
  .ps3-family .hero.now { background: rgba(255, 255, 255, 0.18); }
  .ps3-family .sides { display: grid; grid-template-columns: minmax(0, 34fr) minmax(0, 56fr) minmax(0, 56fr); column-gap: calc(var(--mm) * 2); row-gap: calc(var(--mm) * 0.6); }
  .ps3-family .sides .on { background: rgba(255, 255, 255, 0.18); }
  .ps3-worlds .map { position: relative; flex: none; height: calc(var(--mm) * 40); }
  .ps3-worlds .map button { position: absolute; width: 28%; height: calc(var(--mm) * 9.6); min-height: 0; padding: 0; }
  .ps3-worlds .map button.moon { width: 16%; }
  .ps3-worlds .map button.here { background: #e8e8e8; color: #101010; border-image: none; }
  .ps3-worlds .map i { display: block; position: absolute; background: ${GAIN}; }
  .ps3-worlds .map i.shut { background: ${LOSS}; }
  .ps3-worlds .map i.never { background: #8a8f9c; }
  /* A column beside the game: the page scrolls, long words of buttons wrap, and the worlds stand in rows without their map. */
  .ps3.slim { overflow-y: auto; }
  .ps3.slim > * { flex: none; }
  .ps3.slim .row { flex-wrap: wrap; }
  .ps3.slim button { flex: 0 1 auto; white-space: normal; }
  .ps3-family.slim .hero { min-width: 0; }
  .ps3-worlds.slim .map { height: auto; display: flex; flex-wrap: wrap; gap: var(--mm); }
  .ps3-worlds.slim .map button { position: static; width: auto; padding: 0 var(--mm); }
  .ps3-worlds.slim .map i { display: none; }
  .ps3-worlds .list { flex: 1 1 0; min-height: 0; overflow-y: auto; }
`;

const bar = (kind: string, now: number, most: number, text = `${now}/${most}`) =>
  `<span class="bar ${kind}"><i style="width:${most > 0 ? Math.min(100, Math.round((now * 100) / most)) : 0}%"></i><em>${text}</em></span>`;
/** Letters a cell holds among so many columns; the game's digits are wide. */
const room = (columns: number) => (columns > 4 ? 5 : columns > 3 ? 6 : 9);
/** A range too long for its cell keeps the end that counts: "148+" for what a blow deals, "to 184" for one taken. */
const hit = (h: Hit, columns: number, extra = "", dealt = true) => {
  const [low, high] = h.text.split("-");
  const text = high && h.text.length > room(columns) ? (dealt ? `${low}+` : `to ${high}`) : h.text;
  return `<span class="hit${h.tone === 1 ? " good" : h.tone < 0 ? " bad" : ""}${extra}">${esc(text)}</span>`;
};

/** The battle page's contents. */
export function fightHtml(v: BattleView): string {
  const cols = (n: number) => `style="grid-template-columns: calc(var(--mm) * 28) repeat(${n}, minmax(0, 1fr))"`;
  const n = v.fighters.length;
  const share = (now: number, most: number) => (`${now}/${most}`.length > room(n) ? String(now) : `${now}/${most}`);
  const heads = v.fighters
    .map(
      (f) =>
        `<span class="fighter${f.on ? " on" : ""}${f.down ? " down" : ""}"><b class="big">${esc(f.name)}</b>${bar("hp", f.hp, f.hpMax, f.down ? "down" : f.poisoned ? "poison" : share(f.hp, f.hpMax))}${bar("tp", f.tp, f.tpMax, f.tpMax ? share(f.tp, f.tpMax) : "no TP")}</span>`,
    )
    .join("");
  const top = `<div class="cols" ${cols(v.fighters.length)}><span>${esc(v.run)}</span>${heads}</div>`;
  // Four kinds, the most a battle has, fill the page: the least needed words go.
  const full = v.foes.length > 3;
  const foe = (i: number, blows: boolean) => {
    const f = v.foes[i]!;
    const line = `<div class="foes"><b class="big">${esc(f.name)}</b>${f.hp.map((hp) => bar("foe", hp, f.hpMax, hp ? String(hp) : "gone")).join("")}${full ? "" : `<span>of ${f.hpMax}</span>`}${
      !blows ? "" : f.casts ? `<span>${esc(f.casts)}</span>` : ""
    }${f.shrugs && (!blows || !full) ? `<span>${esc(f.shrugs)}</span>` : ""}</div>`;
    if (!blows) return `<div class="kind">${line}</div>`;
    const row = (label: string, key: "deals" | "takes") =>
      `<div class="cols" ${cols(v.fighters.length)}><span>${label}</span>${v.fighters.map((x) => hit(x[key][i]!, n, x.on ? " on" : "", key === "deals")).join("")}</div>`;
    return `<div class="kind">${line}${row("Your blow", "deals")}${row("Its blow", "takes")}</div>`;
  };
  if (!v.list)
    return `${top}<div class="kinds">${v.foes.map((_, i) => foe(i, true)).join("")}</div>${full ? "" : `<div><span class="good">Green</span> falls in one round. <span class="bad">Red</span> can fell you.</div>`}`;
  const l = v.list;
  const rows = l.rows
    .map((x) => {
      const name = `<span class="name${x.short ? " bad" : ""}">${esc(x.name)}</span>`;
      const line = x.cells.length
        ? `<div class="cols${x.on ? " on" : ""}" ${cols(l.heads.length)}>${name}${x.cells.map((c) => hit(c, l.heads.length)).join("")}</div>`
        : `<div class="words${x.on ? " on" : ""}">${name}<span>${esc(x.what)}</span></div>`;
      return `${line}${x.on ? `<div>${esc(x.name)}, ${x.tp} TP${x.short ? ", not enough left" : ""}${x.cells.length ? `: ${esc(x.what)}` : ""}</div>` : ""}`;
    })
    .join("");
  return `${top}<div class="kind"><div class="cols" ${cols(l.heads.length)}><b class="big">${esc(l.group)}</b>${l.heads.map((h) => `<b class="hit">${esc(h)}</b>`).join("")}</div>${rows}</div><div class="kinds">${v.foes.map((_, i) => foe(i, false)).join("")}</div>`;
}

/** Room for a page laid out across; else it is a column beside the game. */
const roomy = (size: PanelSize) => size.width >= size.mm * 100;
/** The page's own element inside the panel, made when another page was there. */
function own(root: HTMLElement, name: string, size: PanelSize): HTMLElement {
  let el = root.querySelector<HTMLElement>(`.${name}`);
  if (!el) {
    el = document.createElement("div");
    el.className = `ps3 ${name}`;
    root.replaceChildren(el);
  }
  el.classList.toggle("slim", !roomy(size));
  return el;
}

/** The Party page: in a battle, with room for it, the figures of the fight; else the party's cards as they were. */
export const ps3PartyPanel: PagePanel<PanelViews> = {
  ...partyPanel,
  draw(root, views, size, tools) {
    if (!views.fight || !roomy(size)) return partyPanel.draw(root, views, size, tools);
    paint(own(root, "ps3-fight", size), fightHtml(views.fight));
  },
};

const tap = (el: HTMLElement, act: (button: HTMLElement) => void) => {
  el.onclick = (ev) => {
    const button = (ev.target as HTMLElement).closest<HTMLElement>("button");
    if (button) act(button);
  };
};
const ask = (key: keyof Asked, on: boolean, words: string) =>
  `<button data-ask="${key}" class="${on ? "on" : ""}" aria-pressed="${on}">${words}</button>`;
/** A tap on one of the "show me" buttons: kept by the companion. */
const answer = (button: HTMLElement, asked: Asked, tools?: PanelTools) => {
  const key = button.dataset.ask as keyof Asked | undefined;
  if (!key) return;
  // The figures and the story of the two marriages take the same room: one at a time.
  const other = key === "brings" ? { endings: false } : key === "endings" ? { brings: false } : {};
  tools?.act({ story: { ...other, [key]: !asked[key] } });
};

/** The family page's contents. */
export function familyHtml(v: FamilyView, asked: Asked): string {
  const boxes = [0, 1, 2].map((i) => {
    const hero = v.line[i];
    const under = !hero ? "" : hero.bride ? `and ${hero.bride}` : v.choice ? "and ?" : "";
    return `<span class="hero${i === v.line.length - 1 ? " now" : ""}"><b class="big">${esc(hero?.hero ?? "?")}</b><span>${esc(under) || "&#160;"}</span></span>`;
  });
  const top = `<div class="row">${boxes.join("<b>-</b>")}</div>`;
  const keep = v.choice
    ? `<div>After the wedding only Mieu and Wren go on, with what they carry, and your meseta. <span class="good">Give them all you want to keep.</span></div>`
    : "";
  if (!v.choice)
    return `${top}<div class="row">${ask("endings", asked.endings, "How it ends")}</div>${asked.endings ? `<div>${esc(v.ending)}</div>` : ""}`;
  const buttons = `<div class="row">${ask("brings", asked.brings, "What each marriage brings")}${ask("endings", asked.endings, "What follows")}</div>`;
  const { sides, on } = v.choice;
  if (!asked.brings && !asked.endings)
    return `${top}${keep}${buttons}<div>${v.choice.asked ? "Tap to see whom each choice gives you." : `The next wedding decides who comes after ${esc(v.line.at(-1)!.hero)}.`}</div>`;
  const lit = (i: number) => (i === on ? " on" : "");
  if (asked.endings)
    return `${top}${buttons}${sides
      .map(
        (s, i) =>
          `<b class="big${lit(i)}">${esc(s.bride)}: ${esc(s.child)}</b><div>${esc(s.story)}</div><div>${v.now ? "The end: " : ""}${esc(s.after)}</div>`,
      )
      .join("")}`;
  const row = (label: string, cells: string[]) =>
    `<span>${label}</span>${cells.map((c, i) => `<span class="cell${lit(i)}">${esc(c)}</span>`).join("")}`;
  const names = `<span></span>${sides.map((s, i) => `<b class="big${lit(i)}">${esc(s.bride)}: ${esc(s.child)}</b>`).join("")}`;
  return `${top}${keep}${buttons}<div class="sides">${names}${sides[0]!.figures
    .map(([label], i) =>
      row(
        label,
        sides.map((s) => s.figures[i]![1]),
      ),
    )
    .join("")}</div>`;
}

export const familyPanel: PagePanel<PanelViews> = {
  id: "family",
  title: "Family",
  draw(root, views, size, tools) {
    const el = own(root, "ps3-family", size);
    const asked = views.asked ?? NOTHING_ASKED;
    paint(el, views.family ? familyHtml(views.family, asked) : "The family shows here once a game is loaded.");
    tap(el, (button) => answer(button, asked, tools));
  },
};

/** Where each world's box stands: percent from the left, and the row. The two moons in the upper corners. */
const PLACES: readonly [left: number, row: number][] = [
  [18, 0],
  [54, 0],
  [72, 1],
  [54, 2],
  [18, 2],
  [0, 1],
  [36, 1],
  [0, 0],
  [84, 0],
];
const WORLD_NAMES = [...WORLDS, "Azura", "Dahlia"];
const BOX = 9.6;
const STEP = 15.2;

function linkHtml(a: number, b: number, state: string): string {
  const [[xa, ra], [xb, rb]] = [PLACES[a]!, PLACES[b]!].sort((p, q) => p[1] - q[1] || p[0] - q[0]) as [[number, number], [number, number]];
  const at = (n: number) => `calc(var(--mm) * ${n.toFixed(2)})`;
  // A shut one is broken in the middle; one that never opens is thin as well.
  const parts =
    state === "open"
      ? [[0, 1]]
      : [
          [0, 0.3],
          [0.7, 1],
        ];
  return parts
    .map(([from, to]) =>
      ra === rb
        ? `<i class="${state}" style="left:${xa + 28 + 8 * from!}%;width:${8 * (to! - from!)}%;top:${at(ra * STEP + BOX / 2 - LINK / 2)};height:${at(LINK)}"></i>`
        : `<i class="${state}" style="left:${(Math.max(xa, xb) + Math.min(xa, xb) + 28) / 2 - 0.7}%;width:1.4%;top:${at(ra * STEP + BOX + (STEP - BOX) * from!)};height:${at((STEP - BOX) * (to! - from!))}"></i>`,
    )
    .join("");
}

/** Things listed with how many of each: "2 Dimate". */
const counted = (things: string[]) =>
  [...new Set(things)].map((x) => ((n) => (n > 1 ? `${n} ${x}` : x))(things.filter((y) => y === x).length)).join(", ");

/** The worlds page's contents, for the world picked and its tunnels or its chests. */
export function worldsHtml(v: WorldsView, asked: Asked, world: number, chests: boolean): string {
  const map = `<div class="map">${v.tunnels.map((t) => linkHtml(t.a, t.b, t.open ? "open" : t.what ? "shut" : "never")).join("")}${PLACES.map(
    ([left, row], i) =>
      `<button data-world="${i}" class="${i > 6 ? "moon" : ""}${i === v.here ? " here" : ""}${i === world ? " on" : ""}" style="left:${left}%;top:calc(var(--mm) * ${(row * STEP).toFixed(1)})">${WORLD_NAMES[i]}</button>`,
  ).join("")}</div>`;
  const pick = (words: string, on: boolean, value: string) => `<button data-list="${value}" class="${on ? "on" : ""}">${words}</button>`;
  const top = `<div class="row"><b class="big grow">${WORLD_NAMES[world]}${world === v.here ? ": here" : ""}</b>${pick("Tunnels", !chests, "tunnels")}${pick("Chests", chests, "chests")}${
    chests ? ask("insides", asked.insides, "What is inside") : ask("gates", asked.gates, "What opens them")
  }</div>`;
  const lines: string[] = [];
  if (chests) {
    const all = v.chests.filter((c) => c.world === world);
    const left = all.filter((c) => c.left.length);
    for (const c of left)
      lines.push(
        `${esc(c.place)}: <span class="good">${c.left.length} of ${c.of} shut</span>${asked.insides ? `. ${esc(counted(c.left))}` : ""}`,
      );
    if (!left.length) lines.push(all.length ? "Every chest is open." : "No chests here.");
  } else if (world > 6) lines.push(asked.gates ? MOONS[world - 7]! : "A moon: no tunnel leads here.");
  else {
    const ways = v.tunnels.filter((t) => t.a === world || t.b === world);
    const to = (t: WorldsView["tunnels"][number]) => WORLD_NAMES[t.a === world ? t.b : t.a]!;
    for (const t of ways.filter((w) => w.open)) lines.push(`${to(t)}: <span class="good">open</span>`);
    for (const t of ways.filter((w) => !w.open && w.what))
      lines.push(`${to(t)}: <span class="bad">shut</span>${asked.gates ? `. ${esc(t.what)}` : ""}`);
    const never = ways.filter((w) => !w.open && !w.what).map(to);
    if (never.length) lines.push(`${never.join(", ")}: this door never opens.`);
    if (v.palaces) lines.push("With Laya's Pendant her palaces lead to every neighbour.");
    if (v.air) lines.push("Wren can fly from the airfields.");
    else if (asked.gates && !v.palaces && never.length) lines.push("Laya's Pendant, later in the story, leads past the doors.");
  }
  return `${map}${top}<div class="list">${lines.map((l) => `<div>${l}</div>`).join("")}</div>`;
}
const MOONS = ["Azura: by the rocket under Techna castle in Draconia.", "Dahlia: by the shuttle at Aerone in Elysium."];

/** The world and the list each page on show was turned to by hand; a new place takes the world back. */
const turned = new WeakMap<HTMLElement, { here: number; world: number; chests: boolean }>();
export const worldsPanel: PagePanel<PanelViews> = {
  id: "worlds",
  title: "Worlds",
  draw(root, views, size, tools) {
    const el = own(root, "ps3-worlds", size);
    const v = views.worlds;
    const asked = views.asked ?? NOTHING_ASKED;
    const at = turned.get(el) ?? { here: -2, world: 0, chests: false };
    turned.set(el, at);
    if (v && v.here !== at.here) {
      at.here = v.here;
      at.world = Math.max(0, v.here);
    }
    paint(el, v ? worldsHtml(v, asked, at.world, at.chests) : "The seven worlds show here once a game is loaded.");
    tap(el, (button) => {
      if (button.dataset.world) at.world = Number(button.dataset.world);
      else if (button.dataset.list) at.chests = button.dataset.list === "chests";
      else return answer(button, asked, tools);
      worldsPanel.draw(root, views, size, tools);
    });
  },
};

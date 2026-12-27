import type { PagePanel, PagePanels, PanelTools } from "../../companion-kit/src/pagepanels.ts";
import type { GoalView } from "../shared/goals.ts";
import { comparePanel } from "../shared/comparetable.ts";
import { drewAlready } from "../shared/panelfit.ts";
import type { Mw4Compare } from "./compare.ts";
import type { GoalAction, GoalsView } from "./goals.ts";
import { compareHelper } from "./helper.ts";
import { mapPanel, mapStyle, secretWords } from "./mappanel.ts";
import { observer, type Views } from "./panels.ts";
import { chestLine } from "./scripts.ts";
import { friendWords } from "./status.ts";

const style = `
.mw4{box-sizing:border-box;height:100%;display:flex;flex-direction:column;gap:calc(2 * var(--mm));color:#f3f5ff;font:calc(5.2 * var(--mm))/1.2 system-ui,sans-serif}
.mw4 header,.mw4 nav,.mw4 section{display:flex;align-items:center;flex-wrap:wrap;gap:calc(1.3 * var(--mm))}
.mw4 header{justify-content:space-between}
.mw4 strong{font-size:1.13em;color:#f3d58c}
.mw4 button{font:inherit;min-height:calc(10 * var(--mm));min-width:calc(10 * var(--mm));padding:0 .6em;border-radius:.4em;border:1px solid #7595b0;background:#233951;color:inherit;cursor:pointer}
.mw4 small{font:inherit;color:#fff}
.mw4-bag{overflow:auto}
.mw4 section>div{flex:1 0 22%;background:#1c3045;border-radius:.35em;padding:.35em .6em;box-sizing:border-box;overflow-wrap:anywhere}
.mw4 section span{display:block;color:#d9ecfa}
.mw4 dl{margin:0;display:grid;grid-template-columns:auto 1fr;gap:.1em .7em}
.mw4 dt{font-weight:bold;color:#8be0ff;white-space:nowrap}
.mw4 dd{margin:0}
.mw4 button.on{border-color:#5dff8a;background:#1c4a2c}
.mw4 .tell{color:#ffcf4a;font-weight:bold}
.mw4 section b{font-variant-numeric:tabular-nums}
.mw4 ul{margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,10em),1fr));list-style:none;gap:.3em}
.mw4 li{border-left:.18em solid #5fcaba;padding:.2em .5em;background:#172938}
.mw4-goals{overflow:hidden}
.mw4-goals-list{flex:1 1 auto;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:calc(1.3 * var(--mm))}
.mw4-goal{border:1px solid #2e4863;border-radius:.4em;background:#172938;padding:calc(1.2 * var(--mm)) calc(1.6 * var(--mm));display:flex;flex-direction:column;gap:calc(.8 * var(--mm))}
.mw4-goal.next{border-color:#ffcf61;background:#242c24}
.mw4-goal.done{background:#121e2b}
.mw4-goal-row{display:flex;align-items:center;gap:calc(1.4 * var(--mm));width:100%}
.mw4-goal-tick{flex:none;width:calc(4.4 * var(--mm));height:calc(4.4 * var(--mm));border-radius:50%;border:2px solid #5fcaba;display:inline-flex;align-items:center;justify-content:center;font-weight:700;color:#0e1524}
.mw4-goal.next .mw4-goal-tick{border-color:#ffcf61}
.mw4-goal.done .mw4-goal-tick{border-color:#5fcaba;background:#5fcaba}
.mw4-goal-title{flex:1 1 auto;min-width:0;font-weight:650}
.mw4-goal.done .mw4-goal-title{font-weight:500;color:#d9ecfa}
.mw4-goal-tag{flex:none;color:#f3d58c;white-space:nowrap}
.mw4-goal p{margin:0;color:#fff}
.mw4-goal-hint{padding:calc(.8 * var(--mm)) calc(1.2 * var(--mm));border-left:3px solid #ffcf61;background:#2a2515;color:#f7e8bc}
.mw4-goal-acts{display:flex;flex-wrap:wrap;gap:calc(1.2 * var(--mm))}
.mw4-window{box-sizing:border-box;height:100%;color:#eee;background:#000;box-shadow:inset 0 0 0 calc(.7 * var(--mm)) #6e6;border-radius:calc(1.2 * var(--mm))}
.mw4-window[data-place=machine]{background:#024;box-shadow:inset 0 0 0 calc(.7 * var(--mm)) #fff}
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
/** Said until he has eaten: the gate only answers that he does not want to go in. */
const HUNGRY = "He must eat before the next gate opens: press Up at the big tree left of the Palace Steps.";

function bagPanel(root: HTMLElement, bag: Views["bag"]) {
  if (!bag) {
    root.textContent = "Waiting for Asha";
    return;
  }
  const box = el("div");
  box.className = "mw4 mw4-bag";
  function group(...rows: [string, string | number][]) {
    const section = el("section");
    for (const [label, value] of rows) {
      const card = el("div");
      card.append(el("span", label), el("b", String(value)));
      section.append(card);
    }
    box.append(section);
  }
  group(
    ["Hearts", `${bag.hearts} / ${bag.capacity}`],
    ["Red + blue", `${bag.red} + ${bag.blue} of 15`],
    ["Life Drops", `${bag.drops} / 10`],
    ["Gold", bag.gold],
  );
  group(["Sword", bag.sword], ["Shield", bag.shield], ["Armour", bag.armor]);
  const medicine = bag.medicine ? (bag.nurse ? "Medicine ready" : "Medicine: Pepelogoo cannot give it now") : "No medicine";
  box.append(el("strong", `Items · ${bag.carried.length} / 10 · ${medicine}`));
  const list = el("ul");
  for (const item of bag.carried) list.append(el("li", item));
  box.append(list);
  if (bag.friend) {
    box.append(el("strong", bag.friend.size ? `Pepelogoo · size ${bag.friend.size} of 3` : "Pepelogoo"));
    if (bag.friend.hungry) {
      const tell = el("div", HUNGRY);
      tell.className = "tell";
      box.append(tell);
    }
    const words = el("dl");
    for (const { keys, does } of friendWords(bag.friend)) {
      if (keys) words.append(el("dt", keys), el("dd", does));
      else words.append(el("dd", does));
    }
    box.append(words);
  }
  const scroll = root.firstElementChild?.scrollTop ?? 0;
  root.replaceChildren(box);
  box.scrollTop = scroll;
}

function goalCard(g: GoalView, isNext: boolean, send: (action: GoalAction) => void) {
  const card = el("div");
  card.className = `mw4-goal${isNext ? " next" : ""}${g.state === "done" ? " done" : ""}`;
  const row = el("div");
  row.className = "mw4-goal-row";
  const tick = el("span", g.state === "done" ? "✓" : "");
  tick.className = "mw4-goal-tick";
  const title = el("span", g.title);
  title.className = "mw4-goal-title";
  const tagText =
    g.state === "done"
      ? g.doneHow === "player"
        ? "Ticked"
        : "Done"
      : isNext
        ? g.manual
          ? "Next · manual"
          : "Next"
        : g.manual
          ? "Manual"
          : "";
  row.append(tick, title);
  if (tagText) {
    const tag = el("span", tagText);
    tag.className = "mw4-goal-tag";
    row.append(tag);
  }
  card.append(row);
  if (isNext || g.state === "active") {
    card.append(el("p", g.body));
    if (g.hintShown) {
      const hint = el("p", g.hint);
      hint.className = "mw4-goal-hint";
      card.append(hint);
    }
    const acts = el("div");
    acts.className = "mw4-goal-acts";
    const hintBtn = el("button", g.hintShown ? "Hide hint" : "Hint");
    hintBtn.onclick = () => send({ type: "hint", id: g.id });
    acts.append(hintBtn);
    const tickBtn = el("button", "Tick done");
    tickBtn.onclick = () => send({ type: "tick", id: g.id });
    acts.append(tickBtn);
    card.append(acts);
  } else if (g.doneHow === "player") {
    const acts = el("div");
    acts.className = "mw4-goal-acts";
    const untickBtn = el("button", "Untick");
    untickBtn.onclick = () => send({ type: "untick", id: g.id });
    acts.append(untickBtn);
    card.append(acts);
  }
  return card;
}

/** What the chests of every area Asha can still reach hold, after the tap that also shows them on the Map. */
function chestsCard(chests: Views["chests"], tools?: PanelTools): HTMLElement {
  const card = el("div");
  card.className = "mw4-goal";
  const button = el("button", secretWords({ secrets: !!chests }));
  if (chests) button.className = "on";
  button.onclick = () => tools?.act({ map: "secrets" });
  card.append(button);
  if (!chests) return card;
  for (const a of chests) card.append(el("div", chestLine(a)));
  if (!chests.length) card.append(el("div", "Every chest is open."));
  return card;
}

function goalsPanel(root: HTMLElement, view: GoalsView | null, chests: Views["chests"], tools?: PanelTools) {
  if (!view) {
    root.textContent = "Waiting for Asha";
    return;
  }
  const send = (action: GoalAction) => tools?.act({ goals: action });
  const box = el("div");
  box.className = "mw4 mw4-goals";
  const head = el("header");
  head.append(
    el("strong", view.current ? `Next: ${view.current.title}` : "All story goals done"),
    el("small", `${view.done} / ${view.total} done`),
  );
  const list = el("div");
  list.className = "mw4-goals-list";
  const active = view.goals.filter((g) => g.state === "active");
  const done = view.goals.filter((g) => g.state === "done");
  for (const g of active) list.append(goalCard(g, view.current?.id === g.id, send));
  list.append(chestsCard(chests, tools));
  for (const g of done.reverse()) list.append(goalCard(g, false, send));
  box.append(head, list);
  const prevList = root.querySelector(".mw4-goals-list");
  const scroll = prevList?.scrollTop ?? 0;
  root.replaceChildren(box);
  list.scrollTop = scroll;
}

/** From the panel's edge to the table, the coloured edge included, in layout units. */
const WINDOW_RIM = 1.6;
const TABS: Record<Mw4Compare["kind"], string> = { buy: "Shop", worn: "Shop", look: "Shop", jar: "Hearts" };
const table = comparePanel<Mw4Compare>({ tab: (view) => TABS[view.kind] });
/** The table in the window of the place it stands in: the traders' black one with the green edge, or the machine's blue casing. */
const compare: PagePanel<Views> = {
  ...table,
  draw(root, views, size, tools) {
    if (!views.compare) return;
    let box = root.firstElementChild as HTMLElement | null;
    if (!box?.classList.contains("mw4-window")) {
      box = el("div");
      box.className = "mw4-window";
      root.replaceChildren(box);
    }
    box.dataset.place = views.compare.kind === "jar" ? "machine" : "trader";
    const rim = Math.round(WINDOW_RIM * size.mm);
    box.style.padding = `${rim}px`;
    table.draw(box, views, { width: size.width - 2 * rim, height: size.height - 2 * rim, mm: size.mm }, tools);
  },
};

export const pagePanels: PagePanels<Views> = {
  style: style + mapStyle,
  oneScreenTabs: {},
  quick: { label: "Map", panel: "map", key: "n" },
  observe: (context) => observer(context.store, context.now, context.rom),
  // At a trader's stands and at a heart machine the comparison comes forward.
  temporary: (views) => (views.compare ? compare : null),
  beside: compareHelper,
  panels: [
    mapPanel,
    {
      id: "inventory",
      title: "Inventory",
      draw(root, { bag }, size) {
        if (!drewAlready(root, bag, size)) bagPanel(root, bag);
      },
    },
    {
      id: "goals",
      title: "Goals",
      draw(root, { goals, chests }, size, tools) {
        if (!drewAlready(root, [goals, chests], size)) goalsPanel(root, goals, chests, tools);
      },
    },
  ],
};

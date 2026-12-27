// The page Ship turns to while the player stands at a choice in the starport (choice.ts): what is
// there now and what it would be, better and worse by an arrow and a colour, and one sentence. It
// follows the game's own highlight; its buttons look at the other things in the same list.

import type { Choice, ChoiceRow, Comparison } from "../../choice.ts";
import { act } from "../panelstate.ts";
import { esc } from "../html.ts";
import { button } from "./engine.ts";
import { onTap } from "./taps.ts";
import { st } from "./state.ts";

/** Names the highlight: when the game moves it, what the player had turned to is let go. */
const keyOf = (c: Choice): string => `${c.id}|${c.pick}`;
/** The option on show: the one looked at, else the one the game's highlight is on. */
export function lookedAt(c: Choice): number {
  return st.look && st.look.key === keyOf(c) && c.options[st.look.at] ? st.look.at : c.pick;
}

const MARK = { "1": ["ok", "up", "better"], "-1": ["bad", "down", "worse"], "0": ["", "", ""] } as const;
const line = (r: ChoiceRow): string => {
  const [ink, mark, word] = MARK[r.better];
  return (
    `<button type="button" class="cmp${r.on ? " on" : ""}${r.drop === 2 ? " least" : r.drop ? " less" : ""}" disabled><span>${esc(r.name)}</span><b class="h">${esc(r.now)}</b><i class="to"></i>` +
    `<b class="h ${ink}">${esc(r.after)}</b>${mark ? `<i class="mark ${mark}" role="img" aria-label="${word}"></i>` : "<i></i>"}</button>`
  );
};

/** One comparison as it stands on every surface: the price, the answer, then the figures; it scrolls where it must. */
export const comparisonHtml = (o: Comparison, goal = ""): string =>
  `<div class="scroll gap" data-key="cmp"><div class="card row wrap offer"><span class="grow"><b class="h">${esc(o.title)}</b><b class="lead">${esc(o.price)}</b></span>` +
  `${o.purse ? `<b class="h ${o.short ? "bad" : ""}">${esc(o.purse)}</b>` : ""}</div>` +
  `<button type="button" class="card verdict" disabled><b class="h">${esc(o.say)}</b></button><div>` +
  `${o.rows.length ? `<div class="cmp label"><span>${esc(o.about ?? "")}</span><span>${esc(o.heads[0])}</span><i></i><span>${esc(o.heads[1])}</span><i></i></div>` : ""}` +
  `${o.rows.map(line).join("")}${o.more ? `<button type="button" class="more dim" disabled>${esc(o.more)}</button>` : ""}${goal ? `<button type="button" class="more towards" disabled>${esc(goal)}</button>` : ""}</div></div>`;

/**
 * Where that is taller than its room, the pad can walk it: it stops at buttons that are not
 * off, and one it stops at is brought into sight (engine.ts). Where all of it shows, the pad passes it by.
 */
export function openRows(el: HTMLElement): void {
  const list = el.querySelector<HTMLElement>('[data-key="cmp"]');
  if (!list) return;
  list.classList.remove("over");
  const over = list.scrollHeight > list.clientHeight + 1;
  list.classList.toggle("over", over);
  for (const b of list.querySelectorAll("button")) b.disabled = !over;
}

const WAY_BACK = { yard: ["ship", "Ship"], people: ["crew", "Crew"], depot: ["hold", "Hold"] } as const;

/** The words, or in a short place (look.ts) a flag alone. */
const goalWord = (on: boolean) =>
  ((t: string) => `<span class="word">${t}</span><i class="flag" role="img" aria-label="${t}"></i>`)(on ? "Drop goal" : "Set goal");
const step = (way: string, word: string) => `<i class="step ${way}" role="img" aria-label="${word}"></i>`;

/** `buy`: the part saved for now; `goal`: what it still takes, under the figures. */
export function choiceHtml(c: Choice, buy?: string, goal = ""): string {
  const at = lookedAt(c),
    n = c.options.length,
    look = (i: number, label: string, cls = "") => button(label, "lookAt", { at: i, key: keyOf(c) }, { cls });
  const others =
    n < 2
      ? ""
      : c.options.every((o) => o.tag.length < 3)
        ? c.options.map((o, i) => look(i, esc(o.tag), i === at ? "big on" : "big")).join("")
        : look((at + n - 1) % n, step("back", "Previous")) +
          `<span class="count dim">${at + 1} of ${n}</span>` +
          look((at + 1) % n, step("on", "Next"));
  const [page, word] = WAY_BACK[c.room];
  const id = c.options[at].goal,
    mark = id ? button(goalWord(id === buy), "buyGoal", { buy: id === buy ? "" : id }, { cls: id === buy ? "on" : "" }) : "";
  return `${comparisonHtml(c.options[at], goal)}<div class="row acts choose">${others}${mark}${button(word, "shipPage", { page })}</div>`;
}

onTap({
  buyGoal: (d) => act({ on: "plan", body: { do: "buy", id: d.buy ?? "" } }),
  lookAt: (d) => {
    st.look = { key: d.key!, at: Number(d.at) };
  },
});

// The PC server's page of games (packages/player/chooser.ts): the app's own list, for the games the
// server found. Browser only. Nothing in the ROM folders is ever changed from here: a game is only
// hidden, which this browser remembers, and "Show hidden games" in the list's menu brings it back.

import type { ChooserData } from "../player/chooser.ts";
import type { ListEntry } from "./gamelist.ts";
import { LIST_STYLE, mountGameList } from "./listpage.ts";
import { dialogOf, esc } from "./nav.ts";

/** Where the games hidden from the list are remembered: a JSON list of ids. */
export const HIDDEN_KEY = "psc.hiddenGames";

function hiddenGames(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) || "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function serverList(): void {
  const data = JSON.parse(document.getElementById("games")!.textContent!) as ChooserData;
  document.head.appendChild(Object.assign(document.createElement("style"), { textContent: LIST_STYLE }));
  let showHidden = false;
  const entries = (): ListEntry[] => {
    const hidden = new Set(hiddenGames());
    return data.entries
      .filter((e) => showHidden || !hidden.has(e.id))
      .map((e) => ({ ...e, tag: e.tag ?? "", level: e.level ?? null, time: "", ...(hidden.has(e.id) ? { hidden: true } : {}) }));
  };
  const list = mountGameList(document.body, {
    entries: entries(),
    last: data.last,
    dropWord: (entry) => (entry.hidden ? "Show" : "Hide"),
    drop: async (entry, asked) => {
      const answer = await asked(
        dialogOf(`<form method="dialog"><h2>${esc(entry.title)}</h2><ul>
<li><button class="psc-item" value="go"><span class="t">${entry.hidden ? "Show in list" : "Hide from list"}</span></button></li>
<li><button class="psc-item" value=""><span class="t">Cancel</span></button></li></ul></form>`),
      );
      if (answer !== "go") return;
      const others = hiddenGames().filter((id) => id !== entry.id);
      try {
        localStorage.setItem(HIDDEN_KEY, JSON.stringify(entry.hidden ? others : [...others, entry.id]));
      } catch {
        // nothing remembered: the game stays in the list
      }
      list.update(entries());
    },
    menu: (asked) => {
      const known = new Set(data.entries.map((e) => e.id));
      const n = hiddenGames().filter((id) => known.has(id)).length;
      return [
        "sort",
        ...(n
          ? [
              {
                label: showHidden ? `Leave hidden games out (${n})` : `Show hidden games (${n})`,
                run: () => {
                  showHidden = !showHidden;
                  list.update(entries());
                },
              },
            ]
          : []),
        {
          label: "About",
          run: () =>
            void asked(
              dialogOf(
                `<form method="dialog"><h2>About</h2>${data.about}<ul><li><button class="psc-item" value=""><span class="t">Close</span></button></li></ul></form>`,
              ),
            ),
        },
      ];
    },
  });
}

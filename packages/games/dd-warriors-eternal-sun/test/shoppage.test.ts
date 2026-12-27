// The page follows the game: the Map while walking, the Shop from a keeper's first word to Leave,
// the Party in a fight. By button presses from power-on. Skipped without the game.
import assert from "node:assert/strict";
import { test } from "node:test";
import { layout, smallFor } from "../../shared/comparetable.ts";
import { toBridge } from "../bot/bridge.ts";
import { tap, toHall, toShopPassage, toWeaponCounter } from "../bot/castle.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import type { ShopTable } from "../companion/shopview.ts";
import { Live, found } from "./live.ts";

const skip = found ? false : "the game is not here";
const { context } = pagePanels;
type Shown = Parameters<NonNullable<typeof context>["current"]>[0] & { compare?: ShopTable | null; fight?: boolean };
const shown = (g: Live) => (g.look(), g.views as unknown as Shown);
const page = (g: Live) => context!.current(shown(g)).id;
/** The Sizes this game's look gives the table on the handheld's lower screen, and the room inside the frame. */
const SIZES = { small: smallFor(5), body: 5, head: 6 };
const fits = (table: ShopTable) =>
  assert.deepEqual(
    layout(table, 1184, 787, SIZES, (text, px) => text.length * px * 0.7).scales,
    SIZES,
    `${table.title} keeps its Sizes: nothing under Size 4`,
  );

test("the page follows a talk with a shopkeeper, the counter and walking away", { skip }, () => {
  const g = new Live({ render: true });
  g.play([...toHall, ...toShopPassage]);
  assert.equal(page(g), "map", "walking: the Map");
  assert.equal(context!.focus!(shown(g)), "map");
  // Through the door: the keeper's menu is up, and nothing is pointed at yet.
  g.play(toWeaponCounter);
  assert.equal(page(g), "shop", "the Shop takes the Map's place at the first word");
  const front = shown(g).compare!;
  assert.equal(front.kind, "list");
  assert.equal(front.rows.length, 4, "the four things this shop sells to a party of level 1");
  assert.ok(
    front.rows.every((r) => /^\d+$/.test(r.cells[0]!.after)),
    "each with its price",
  );
  assert.ok(
    front.rows.some((r) => /^Better for [A-Z]/.test(r.what ?? "")),
    "and with the names of who gains",
  );
  assert.equal(front.verdict, "Gold enough for any.");
  fits(front);
  // Buy: the hand is on the first thing, and the page is its comparison, with the price the list gave.
  g.play(tap("A", 50));
  const first = shown(g).compare!;
  assert.equal(first.kind, "buy");
  assert.equal(first.title, front.rows[0]!.label);
  assert.equal(first.price, `${front.rows[0]!.cells[0]!.after} gold`);
  assert.equal(first.rows.length, 4, "a row for each of the four");
  fits(first);
  assert.equal(page(g), "shop");
  // Back to the menu and out of the shop.
  for (let i = 0; i < 4 && shown(g).compare?.kind !== "list"; i++) g.play(tap("Start", 40));
  assert.equal(shown(g).compare?.kind, "list", "back on the menu the list is there again");
  for (let i = 0; i < 6 && shown(g).compare; i++) g.play(tap("Start", 40));
  assert.equal(page(g), "map", "after Leave the Map is back");
  // The game's own menu, opened on the very square of the keeper, is no shop.
  g.play(tap("Start", 60));
  assert.equal(page(g), "map", "Camp on the keeper's square leaves the Map");
});

test("the page follows a fight: the Party comes forward, and the Map keeps its place", { skip }, () => {
  const g = new Live({ render: true });
  g.play(toBridge as [number, string][]);
  assert.equal(context!.focus!(shown(g)), "map", "walking above ground: the Map");
  // West of the bridge the first foes come at the party.
  for (let i = 0; i < 12 && !shown(g).fight; i++) g.play([[30, "Left"]]);
  assert.equal(context!.focus!(shown(g)), "party", "in a fight the Party page comes forward");
  assert.equal(page(g), "map", "and the Map stays one arrow away");
});

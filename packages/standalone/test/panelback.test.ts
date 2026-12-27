// Returning from a panel-only view: backToGameTarget chooses the right way back on
// PC popups, inside the Android app (one-screen and two-screen), and in plain browser tabs.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { PagePanel } from "../../companion-kit/src/pagepanels.ts";
import { GAMES } from "../../games/index.ts";
import { backToGameTarget, openingPanel } from "../panelpage.ts";

test("the second screen opens on the page the player last picked, else on the game's own first page, else on the first in the list", () => {
  const panels = ["status", "map"].map((id) => ({ id, title: id, draw: () => {} }) as PagePanel<unknown>);
  assert.equal(openingPanel(null, { panels }), "status");
  assert.equal(openingPanel(null, { panels, first: "map" }), "map");
  assert.equal(openingPanel("status", { panels, first: "map" }), "status", "a page once picked stays");
  assert.equal(openingPanel("gone", { panels, first: "map" }), "map");
  assert.equal(openingPanel(null, { panels, first: "gone" }), "status");
  for (const { game, pagePanels: p } of GAMES)
    if (p?.first) assert.ok(p.first !== p.panels[0].id && p.panels.some((x) => x.id === p.first && !x.menuOnly), game.id);
});

test("only a panel page in the game's place offers the way back to it; a second screen does not", () => {
  const feed = readFileSync(new URL("../panelfeed.ts", import.meta.url), "utf8");
  assert.match(feed, /const inGamesPlace = !query\.has\("size"\);/);
  assert.match(feed, /onBack: inGamesPlace \? goBack : undefined/);
});

test("PC popup with a live opener closes itself to return to the game window", () => {
  assert.deepEqual(
    backToGameTarget({ hasOpener: true, hasBridge: false, historyLength: 1, sameOriginReferrer: false, lastGame: "battletech" }),
    { kind: "close" },
  );
});

test("Android app (one-screen or two-screen) returns through the native bridge", () => {
  assert.deepEqual(
    backToGameTarget({ hasOpener: false, hasBridge: true, historyLength: 2, sameOriginReferrer: true, lastGame: "battletech" }),
    { kind: "bridge" },
  );
});

test("a browser tab that navigated here from the same origin steps back in history", () => {
  assert.deepEqual(
    backToGameTarget({ hasOpener: false, hasBridge: false, historyLength: 2, sameOriginReferrer: true, lastGame: "battletech" }),
    { kind: "history" },
  );
});

test("a panel-only tab with no opener, bridge or history opens the last game or the chooser", () => {
  assert.deepEqual(
    backToGameTarget({ hasOpener: false, hasBridge: false, historyLength: 1, sameOriginReferrer: false, lastGame: "battletech" }),
    { kind: "navigate", url: "/?play=battletech" },
  );
  assert.deepEqual(backToGameTarget({ hasOpener: false, hasBridge: false, historyLength: 1, sameOriginReferrer: false, lastGame: null }), {
    kind: "navigate",
    url: "/",
  });
  assert.deepEqual(
    backToGameTarget({ hasOpener: false, hasBridge: false, historyLength: 1, sameOriginReferrer: false, lastGame: "../bad" }),
    { kind: "navigate", url: "/" },
  );
});

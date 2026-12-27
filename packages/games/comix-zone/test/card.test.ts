// The Moves and Health panels' words, from invented work RAM: runs with no game files on disk.

import assert from "node:assert/strict";
import { test } from "node:test";
import { GAMES } from "../../index.ts";
import { card, COSTS, moves, releaseName, share } from "../companion/card.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { CONTINUES, CONTROL, FULL_HEALTH, HEALTH, ITEM_SLOTS, PAD, REC } from "../memory.ts";
import { copies } from "./copies.ts";

const put16 = (ram: Uint8Array, at: number, value: number) => {
  ram[at] = (value >> 8) & 0xff;
  ram[at + 1] = value & 0xff;
};

/** Work RAM with an item record of this kind at `at`, held in a slot. */
function hold(ram: Uint8Array, slot: number, at: number, kind: number): void {
  put16(ram, at + REC.kind, kind);
  put16(ram, ITEM_SLOTS[slot], at);
}

test("the card names the pad, the buttons as dealt and what the slots hold", () => {
  const ram = new Uint8Array(0x10000);
  put16(ram, PAD, 0x8000);
  put16(ram, HEALTH, 640);
  ram[CONTINUES] = 2;
  ram[CONTROL.us.buttons] = 3;
  ram[CONTROL.us.custom] = 2;
  hold(ram, 0, 0x6000, 0x3004);
  hold(ram, 2, 0x6100, 0x3999);
  const six = card(ram, "us");
  assert.equal(six.pad, "six");
  assert.deepEqual(six.buttons, [
    { button: "A", does: "Jump" },
    { button: "B", does: "Scissor kick" },
    { button: "C", does: "Attack" },
  ]);
  assert.equal(six.attack, "C");
  assert.deepEqual(
    six.items.map((i) => [i.use, i.name]),
    [
      ["X", "Iced tea"],
      ["Y", "Empty"],
      ["Z", "Item"],
    ],
  );
  assert.deepEqual([six.health, six.full, six.continues, six.playing], [640, FULL_HEALTH, 2, false]);
  // Every kind that was seen in a slot has its name; anything else stays "Item".
  const named = (kind: number) => {
    const made = new Uint8Array(0x10000);
    put16(made, PAD, 0x8000);
    hold(made, 0, 0x6000, kind);
    return card(made, "us").items[0].name;
  };
  assert.deepEqual([0x3002, 0x3003, 0x3004, 0x3005, 0x3006, 0x3007, 0x3000, 0x3001, 0x000b].map(named), [
    "Dynamite",
    "Super-hero fist",
    "Iced tea",
    "Knife",
    "Grenade",
    "Mystery item",
    "Item",
    "Item",
    "Rat",
  ]);
  // The other two releases keep both choices one byte later: there these bytes say deal 2, Block.
  assert.deepEqual(
    card(ram, "europe").buttons.map((b) => b.does),
    ["Jump", "Attack", "Block"],
  );
  // A three-button pad: the third button chooses, the attack button uses.
  put16(ram, PAD, 0);
  const three = card(ram, "us");
  assert.equal(three.pad, "three");
  assert.equal(three.buttons[1].does, "Choose an item");
  assert.equal(three.items[0].use, "B, then C");
  // Health below zero and continues below zero (the game's own end marks) never show as such.
  put16(ram, HEALTH, 0xfff0);
  ram[CONTINUES] = 0xff;
  assert.deepEqual([card(ram, null).health, card(ram, null).continues], [0, 0]);
});

test("moves are written with the button that attacks now, and costs as shares of a full bar", () => {
  assert.equal(moves("C", "six")[1].press, "Down + forward + C");
  assert.equal(moves("A", "six").length, moves("A", "three").length + 1);
  assert.deepEqual(
    COSTS.map((c) => share(c.cost)),
    ["0.6%", "1.3%", "2.5%", "7.5%", "14%", "20%", "40%", "half a bar"],
  );
});

test("the release is read from the ROM's header, and the panels are the game's", (t) => {
  assert.equal(releaseName(null), null);
  assert.equal(releaseName(new Uint8Array(0x400)), null);
  assert.deepEqual(
    pagePanels.panels.map((p) => p.title),
    ["Page", "Moves", "Health"],
  );
  assert.equal(GAMES.find((k) => k.game.id === "comix-zone")?.pagePanels, pagePanels);
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  for (const copy of found) assert.equal(releaseName(copy.rom), copy.name);
});

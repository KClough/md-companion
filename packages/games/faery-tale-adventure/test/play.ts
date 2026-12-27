// The cartridge, if there is one here, and scripted presses from power-on to the first steps in Tambry.
import { readFileSync } from "node:fs";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import type { PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { faeryTale } from "../../catalogue/games.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { HELD_UP, inPlay } from "../facts.ts";

const file = findGames().find((g) => g.known.game.id === faeryTale.id && g.identity.support === "supported");
export const rom = file && cartridgeImage(new Uint8Array(readFileSync(file.path)));

export function hold(m: Genesis, buttons: string, frames: number): void {
  for (let i = 0; i < frames; i++) {
    m.setButtons(0, buttons ? buttonMask(buttons.split("+")) : 0);
    m.runFrame();
  }
}
/** Through the logos and the story with Start, to Julian standing in the village. */
export function village(cartridge: Uint8Array): Genesis {
  const m = new Genesis(cartridge, { render: true });
  for (let i = 0; i < 40 && !(inPlay(m.ram) && !m.ram[HELD_UP]); i++) {
    hold(m, inPlay(m.ram) ? "" : "Start", 5);
    hold(m, "", 145);
  }
  hold(m, "", 60);
  if (!inPlay(m.ram) || m.ram[HELD_UP]) throw new Error("the game did not begin");
  return m;
}
export class Shelf implements PanelStore {
  readonly kept = new Map<string, Uint8Array>();
  async get(key: string) {
    return this.kept.get(key) ?? null;
  }
  async set(key: string, bytes: Uint8Array) {
    this.kept.set(key, bytes);
  }
  async keys(prefix: string) {
    return [...this.kept.keys()].filter((k) => k.startsWith(prefix)).sort();
  }
}
export const campaign = (id: string): HookEvent => ({ frame: 0, kind: "campaign", fields: { id }, data: new Uint8Array(0) });

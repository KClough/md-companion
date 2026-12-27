// The Humans on a handheld's controller (GameModule.mapButtons): the human before and the next one,
// the action before and the next one. The game itself knows one button for each, one way round
// only; the other way is that button as often as it takes (orders.ts). Pure.
import type { Genesis } from "../../machine/src/genesis.ts";
import { buttonMask } from "../../machine/src/genesis.ts";
import { humansGame } from "../catalogue/games.ts";
import { inPlay } from "./level.ts";
import { Orders } from "./orders.ts";
import type { Order } from "./orders.ts";

/** Buttons the game never asks for: places for steps of our own. */
const STEPS: [number, Order][] = [
  [buttonMask("X"), { kind: "step", what: "human", way: -1 }],
  [buttonMask("Y"), { kind: "step", what: "human", way: 1 }],
  [buttonMask("Z"), { kind: "step", what: "action", way: -1 }],
  [buttonMask("Mode"), { kind: "step", what: "action", way: 1 }],
];
const OWN = STEPS.reduce((all, [mask]) => all | mask, 0);
const TAKES = buttonMask("A") | buttonMask("B") | buttonMask("C") | buttonMask("Start");

class HumansPad {
  private readonly orders: Orders | null;
  private was = 0;
  constructor(rom: Uint8Array) {
    // Only on the cartridge whose memory was checked.
    this.orders = humansGame.identify(rom).support === "supported" ? new Orders() : null;
  }
  buttons(m: Genesis, mask: number): number {
    const fresh = mask & ~this.was;
    this.was = mask;
    const out = mask & ~OWN;
    const { orders } = this;
    if (!orders) return out;
    if (!inPlay(m.ram)) {
      orders.cancel();
      return out;
    }
    for (const [button, order] of STEPS) if (fresh & button) orders.ask({ ...order });
    // Walking on while the shoulder is pressed is fine; a button of the game's own ends the steps.
    return out | orders.pad(m.ram, { buttons: out & TAKES, any: false });
  }
}

const pads = new WeakMap<Genesis, HumansPad>();
export function mapButtons(m: Genesis, mask: number): number {
  let pad = pads.get(m);
  if (!pad) pads.set(m, (pad = new HumansPad(m.rom)));
  return pad.buttons(m, mask);
}

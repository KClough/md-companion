// Calls a beast by the console's own buttons: the monster button opens the game's choosing screen, where the game stands
// still, up and down go through its five places, and the monster button closes it. Nothing is written to the game.
import { buttonMask } from "../../machine/src/genesis.ts";
import { u16 } from "../shared/bytes.ts";
import { canCall, CHOSEN, inStage, NOBODY, ROUNDS } from "./status.ts";

const UP = buttonMask("Up");
const DOWN = buttonMask("Down");
/** The monster button in each of the game's four layouts ($263A). */
const LAYOUT = 0x04ce;
const MONSTER = [buttonMask("A"), buttonMask("C"), buttonMask("C"), buttonMask("A")] as const;
/** The stage counts its rounds; so long without one, and the choosing screen is up. */
const STILL = 6;
/** Frames a button stays up before the next one, longer than the game takes to turn to the next place. */
const REST = 12;
const GIVE_UP = 90;

type Step = "idle" | "open" | "turn" | "close";

export class Caller {
  private step: Step = "idle";
  private target = NOBODY;
  private waited = 0;
  private rest = 0;
  private still = 0;
  private round = -1;
  private place = NOBODY;

  get busy(): boolean {
    return this.step !== "idle";
  }

  /** Asks for a beast; for the one that is out: sends it away. A fallen one, or no stage: nothing. */
  ask(ram: Uint8Array, place: number): void {
    if (this.busy || !inStage(ram) || ram[CHOSEN] > NOBODY) return;
    const target = place === ram[CHOSEN] ? NOBODY : place;
    if (target < 0 || target > NOBODY || !canCall(ram, target)) return;
    this.target = target;
    this.go("open");
  }

  private go(step: Step): void {
    this.step = step;
    this.waited = this.rest = this.still = 0;
  }

  /** Once for every frame: the buttons to press in it. */
  pad(ram: Uint8Array): number {
    if (this.step === "idle") return 0;
    const running = ram[ROUNDS] !== this.round;
    this.round = ram[ROUNDS];
    this.still = running ? 0 : this.still + 1;
    if (++this.waited > GIVE_UP) return this.stop();
    const monster = MONSTER[u16(ram, LAYOUT) & 3];
    if (this.step === "open") {
      if (this.still < STILL) return monster;
      this.place = ram[CHOSEN];
      this.go("turn");
      return 0;
    }
    if (this.step === "turn") {
      // The stage goes on: the screen was closed by the player, or never opened.
      if (running) return this.stop();
      if (ram[CHOSEN] !== this.place) {
        this.place = ram[CHOSEN];
        this.waited = 0;
        this.rest = REST;
      }
      if (this.rest > 0) {
        this.rest--;
        return 0;
      }
      if (this.place !== this.target) return (this.target - this.place + 5) % 5 <= 2 ? DOWN : UP;
      this.go("close");
      return 0;
    }
    if (running && this.waited > 1) return this.stop();
    return this.waited > REST && this.waited <= REST + 4 ? monster : 0;
  }

  private stop(): number {
    this.go("idle");
    return 0;
  }
}

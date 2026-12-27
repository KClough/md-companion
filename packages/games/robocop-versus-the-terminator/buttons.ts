// Aiming and firing with the right stick, while the left one walks. The game has one direction for both: the pad's
// eight ways walk, turn and aim. It takes a shot only every few turns with fire held, though, and between two shots it
// leaves the gun as it is. So on the turn of a shot the pad says where to aim, and between shots where to walk.
//
// What that cannot do: he turns to the side he walks to, and each start of a walk lets off a shot ahead. So on the
// ground he walks only while firing ahead, up ahead or down ahead; with the stick straight up or behind him the aim wins
// and he stands. In a jump the walk keeps its turns, so that he does not drop short. Straight down while walking is down
// ahead, as down alone makes him duck.
//
// Everything goes through the game's own buttons, wherever its options put them. The game's memory is only read.
import type { Sticks } from "../../machine/src/game.ts";
import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";
import { u16 as word, u32 as long } from "../shared/bytes.ts";
import { DUCKS, FACES_LEFT, FIRE, FLIES, GUNS, HAND, HANGS, knownCode, ON_GROUND, ON_LADDER, RISES, TURN, WAIT, WAITS } from "./memory.ts";

const [UP, DOWN, LEFT, RIGHT, A, B, C, X] = ["Up", "Down", "Left", "Right", "A", "B", "C", "X"].map((b) => buttonMask(b));
const SIDES = LEFT | RIGHT;
const WAYS = UP | DOWN | SIDES;
/** The eight ways, clockwise from up, as the game counts them. */
const EIGHT = [UP, UP | RIGHT, RIGHT, DOWN | RIGHT, DOWN, DOWN | LEFT, LEFT, UP | LEFT];
/** How far the right stick has to be pushed. */
const PUSHED = 0.4;
/** This gun's shot leaves a turn after the others', by the direction of that turn. */
const LATE_GUN = 2;
/** The game's loop has stood still for so many pictures: a menu, a text, a pause. */
const STILL = 6;

/** The pad's button the game has for a use: its routine there is one `btst` of the pad's first or second read. */
function buttonFor(rom: Uint8Array, ram: Uint8Array, use: number): number {
  const at = long(ram, use) & 0xffffff;
  if (at + 8 > rom.length || word(rom, at) !== 0x0839) return 0;
  const bit = word(rom, at + 2);
  if (word(rom, at + 6) === 0xf1e4) return bit === 4 ? A : 0;
  return bit === 4 ? B : bit === 5 ? C : 0;
}

/** The way the right stick points, or 0. */
export function aimOf(sticks?: Sticks): number {
  if (!sticks || Math.hypot(sticks.rightX, sticks.rightY) < PUSHED) return 0;
  return EIGHT[(Math.round((Math.atan2(sticks.rightX, -sticks.rightY) * 4) / Math.PI) + 8) & 7];
}

/** The pad's directions for this turn of the game. */
export function ways(rom: Uint8Array, ram: Uint8Array, aim: number, held: number): number {
  const side = aim & SIDES;
  const walk = held & SIDES;
  // Fire held on a ladder or a wire keeps him in place, so the aim has the pad to itself.
  if (ram[ON_LADDER] || ram[HANGS]) return aim;
  const gun = ram[GUNS + (ram[HAND] & 1)];
  const next = ram[WAIT] === rom[WAITS + gun];
  const shoots = ram[WAIT] === 0 || (next && gun === LATE_GUN);
  const turned = side === 0 || (side === LEFT) === (ram[FACES_LEFT] !== 0);
  if (ram[FLIES]) return shoots && !turned ? side : held & WAYS;
  if (ram[RISES] || !ram[ON_GROUND]) {
    if (shoots) return aim === side && turned && walk === 0 ? 0 : aim;
    // A shot back leaves by the side he faces a turn later: he holds it, but does not fly that way.
    if (next && walk && side && walk !== side) return aim === side ? 0 : aim;
    return held & WAYS;
  }
  // Ducking, by either stick: the shots go along the ground.
  if (!(aim & UP) && (held & DOWN || aim === DOWN) && walk === 0) return DOWN | (turned ? 0 : side);
  if (aim === DOWN) return DOWN | walk;
  if (aim === UP) return UP;
  if (walk === side || !turned) return aim;
  // Standing: level shots need no direction once he faces the right way; the others only as they leave.
  if (aim === side) return 0;
  return shoots ? aim : ram[DUCKS] ? 0 : aim & UP;
}

class Hands {
  private turn = -1;
  private still = STILL;

  give(rom: Uint8Array, ram: Uint8Array, mask: number, sticks?: Sticks): number {
    this.still = ram[TURN] === this.turn ? this.still + 1 : 0;
    this.turn = ram[TURN];
    if (mask & X) mask = (mask & ~X) | (this.still < STILL ? buttonFor(rom, ram, FIRE + 8) : C);
    const aim = aimOf(sticks);
    if (aim === 0 || this.still >= STILL) return mask;
    return (mask & ~WAYS) | ways(rom, ram, aim, mask) | buttonFor(rom, ram, FIRE);
  }
}

const hands = new WeakMap<Uint8Array, Hands>();

export function mapButtons(machine: Genesis, mask: number, sticks?: Sticks): number {
  if (!knownCode(machine.rom)) return mask & X ? (mask & ~X) | C : mask;
  let own = hands.get(machine.ram);
  if (!own) hands.set(machine.ram, (own = new Hands()));
  return own.give(machine.rom, machine.ram, mask, sticks);
}
